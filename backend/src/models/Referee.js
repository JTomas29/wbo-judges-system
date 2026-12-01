// ─── Referee.js — Modelo de árbitros del sistema. CRUD del catálogo de
// ─── árbitros más sus consultas de evaluación: ranking de desempeño,
// ─── perfil con estadísticas agregadas e historial de evaluaciones ───
const { pool } = require('../config/db');

const Referee = {};

// ─── ESCALA DE PRESENTACIÓN ─────────────────────────────────────────────────
// Todas las estadísticas del perfil/ranking se exponen normalizadas a 0-100.
//   * Evaluaciones nuevas (cuatro criterios 1-10): final_score * 10.
//   * Históricas 0-100: se conservan tal cual.
//   * Históricas de la UI de estrellas (score 2,4,6,8,10): * 10.
// Las filas que no se pueden clasificar con certeza NO entran en los promedios
// (se cuentan aparte como ambiguas) para no mezclar escalas silenciosamente.
const SCORE_SCALE = 100;

// La UI de estrellas (score = estrellas * 2, mostrado como /10) se introdujo en
// el commit ec008e0 del 2026-08-02. Antes de esa fecha el formulario guardaba
// score 0-100. Este corte permite distinguir un 8/10 de un 8/100.
const STAR_SCALE_SINCE_SQL = "TIMESTAMPTZ '2026-08-02 23:01:24-03'";

// Clasifica cada fila histórica/nueva y calcula sus valores normalizados.
const CLASSIFIED_CTE = `
  classified AS (
    SELECT
      re.*,
      CASE
        WHEN re.positioning_score IS NOT NULL
         AND re.rules_score IS NOT NULL
         AND re.ring_management_score IS NOT NULL
         AND re.vision_score IS NOT NULL
          THEN (re.positioning_score + re.rules_score + re.ring_management_score + re.vision_score)::NUMERIC / 4
        ELSE NULL
      END AS criteria_avg,
      CASE
        WHEN re.positioning_score IS NOT NULL
         AND re.rules_score IS NOT NULL
         AND re.ring_management_score IS NOT NULL
         AND re.vision_score IS NOT NULL
          THEN 'criteria'
        WHEN re.score IS NOT NULL
         AND re.score > 10
         AND re.score <= 100
         AND re.final_score BETWEEN 0 AND 100
          THEN 'legacy_100'
        -- score = 10 existe en ambas escalas; posterior al corte se asume 5
        -- estrellas (10/10), porque la UI 0-100 dejó de usarse en ese commit.
        WHEN re.score IS NOT NULL
         AND re.score IN (2, 4, 6, 8, 10)
         AND re.created_at >= ${STAR_SCALE_SINCE_SQL}
         AND re.final_score BETWEEN 1 AND 10
          THEN 'legacy_10'
        ELSE 'ambiguous'
      END AS score_kind
    FROM referee_evaluations re
  ),
  normalized AS (
    SELECT
      c.*,
      CASE c.score_kind
        WHEN 'criteria'   THEN c.criteria_avg * 10
        WHEN 'legacy_100' THEN c.final_score
        WHEN 'legacy_10'  THEN c.final_score * 10
      END AS final_score_100,
      CASE c.score_kind
        WHEN 'criteria'   THEN c.criteria_avg * 10
        WHEN 'legacy_100' THEN c.score
        WHEN 'legacy_10'  THEN c.score * 10
      END AS base_score_100,
      CASE c.score_kind
        WHEN 'legacy_100' THEN c.point_deduction
        WHEN 'legacy_10'  THEN c.point_deduction * 10
      END AS deduction_100
    FROM classified c
  )
`;

// Agregados por árbitro sobre las filas comparables. AVG ignora NULL, por lo
// que las ambiguas quedan fuera de todos los promedios automáticamente.
const EVAL_STATS_CTE = `
  eval_stats AS (
    SELECT
      referee_id,
      COUNT(*)::INTEGER AS total_fights,
      COUNT(*) FILTER (WHERE score_kind <> 'ambiguous')::INTEGER AS evaluations_comparable,
      COUNT(*) FILTER (WHERE score_kind = 'criteria')::INTEGER AS evaluations_new_criteria,
      COUNT(*) FILTER (WHERE score_kind = 'legacy_100')::INTEGER AS evaluations_legacy_100,
      COUNT(*) FILTER (WHERE score_kind = 'legacy_10')::INTEGER AS evaluations_legacy_10,
      COUNT(*) FILTER (WHERE score_kind = 'ambiguous')::INTEGER AS evaluations_ambiguous,
      ROUND(AVG(final_score_100)::NUMERIC, 2) AS average_final_score,
      MAX(final_score_100) AS best_score,
      MIN(final_score_100) AS worst_score,
      ROUND(AVG(base_score_100)::NUMERIC, 2) AS average_score,
      ROUND(AVG(deduction_100)::NUMERIC, 2) AS average_deduction,
      ROUND(AVG(CASE WHEN score_kind = 'criteria' THEN criteria_avg END)::NUMERIC, 2) AS average_criteria_score,
      ROUND(AVG(CASE WHEN score_kind = 'criteria' THEN positioning_score END)::NUMERIC, 2) AS average_positioning,
      ROUND(AVG(CASE WHEN score_kind = 'criteria' THEN rules_score END)::NUMERIC, 2) AS average_rules,
      ROUND(AVG(CASE WHEN score_kind = 'criteria' THEN ring_management_score END)::NUMERIC, 2) AS average_ring_management,
      ROUND(AVG(CASE WHEN score_kind = 'criteria' THEN vision_score END)::NUMERIC, 2) AS average_vision,
      MAX(created_at) AS last_evaluation_date
    FROM normalized
    GROUP BY referee_id
  )
`;

// Normaliza a número los agregados del modelo (NULL cuando no hay datos).
const toNumberOrNull = (value) => {
  if (value === null || value === undefined) return null;
  return Number(value);
};

const mapRefereeStats = (row) => ({
  ...row,
  total_fights: Number(row.total_fights || 0),
  evaluations_comparable: Number(row.evaluations_comparable || 0),
  evaluations_new_criteria: Number(row.evaluations_new_criteria || 0),
  evaluations_legacy_100: Number(row.evaluations_legacy_100 || 0),
  evaluations_legacy_10: Number(row.evaluations_legacy_10 || 0),
  evaluations_ambiguous: Number(row.evaluations_ambiguous || 0),
  average_score: toNumberOrNull(row.average_score),
  average_deduction: toNumberOrNull(row.average_deduction),
  average_final_score: toNumberOrNull(row.average_final_score),
  average_criteria_score: toNumberOrNull(row.average_criteria_score),
  average_positioning: toNumberOrNull(row.average_positioning),
  average_rules: toNumberOrNull(row.average_rules),
  average_ring_management: toNumberOrNull(row.average_ring_management),
  average_vision: toNumberOrNull(row.average_vision),
  best_score: toNumberOrNull(row.best_score),
  worst_score: toNumberOrNull(row.worst_score),
  score_scale: SCORE_SCALE,
  position: row.position === undefined ? undefined : Number(row.position),
});

// Columnas base reutilizadas en las consultas CRUD. `full_name` se compone en
// SQL concatenando nombre y apellido, evitando el CONCAT_WS cuando faltan datos.
const SELECT_COLS = `
  id, first_name, last_name,
  first_name || ' ' || last_name AS full_name,
  license_number, federation, phone, active, created_at, updated_at
`;

// Inserta un árbitro nuevo. Los campos opcionales (licencia, federación,
// teléfono) se normalizan con `|| null`; `active` tiene default true si el
// llamador no lo envía. Devuelve el árbitro creado.
Referee.create = async ({ first_name, last_name, license_number, federation, phone, active = true }) => {
  const { rows } = await pool.query(
    `INSERT INTO referees (first_name, last_name, license_number, federation, phone, active)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${SELECT_COLS}`,
    [first_name, last_name, license_number || null, federation || null, phone || null, active]
  );
  return rows[0];
};

// Lista todos los árbitros del catálogo (activos e inactivos), ordenados por
// apellido y luego nombre.
Referee.getAll = async () => {
  const { rows } = await pool.query(
    `SELECT ${SELECT_COLS}
     FROM referees
     ORDER BY last_name, first_name`
  );
  return rows;
};

// Árbitro por id, o null si no existe.
Referee.getById = async (id) => {
  const { rows } = await pool.query(
    `SELECT ${SELECT_COLS}
     FROM referees
     WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
};

// Actualiza los datos editables del árbitro, normalizando campos opcionales.
// Devuelve la fila actualizada o null si el id no existe.
Referee.update = async (id, { first_name, last_name, license_number, federation, phone, active }) => {
  const { rows } = await pool.query(
    `UPDATE referees
     SET first_name = $1, last_name = $2, license_number = $3, federation = $4, phone = $5, active = $6
     WHERE id = $7
     RETURNING ${SELECT_COLS}`,
    [first_name, last_name, license_number || null, federation || null, phone || null, active, id]
  );
  return rows[0] || null;
};

// Desactiva el árbitro (active = FALSE) en lugar de borrarlo físicamente, para
// preservar el historial de peleas y evaluaciones que lo referencian (FK).
Referee.deactivate = async (id) => {
  const { rows } = await pool.query(
    `UPDATE referees
     SET active = FALSE
     WHERE id = $1
     RETURNING ${SELECT_COLS}`,
    [id]
  );
  return rows[0] || null;
};

// ─── RANKING ────────────────────────────────────────────────────────────────

// Ranking de desempeño de los árbitros. Los promedios se calculan únicamente
// sobre evaluaciones comparables (ver CLASSIFIED_CTE). Quienes no tienen datos
// comparables quedan al final (NULLS LAST) y la interfaz muestra "—"; nunca se
// inventa un 0 que parezca un rendimiento real.
Referee.getRanking = async () => {
  const { rows } = await pool.query(`
    WITH ${CLASSIFIED_CTE}, ${EVAL_STATS_CTE}
    SELECT
      r.id,
      r.first_name,
      r.last_name,
      r.license_number,
      r.federation,
      r.active,
      COALESCE(es.total_fights, 0) AS total_fights,
      COALESCE(es.evaluations_comparable, 0) AS evaluations_comparable,
      COALESCE(es.evaluations_new_criteria, 0) AS evaluations_new_criteria,
      COALESCE(es.evaluations_legacy_100, 0) AS evaluations_legacy_100,
      COALESCE(es.evaluations_legacy_10, 0) AS evaluations_legacy_10,
      COALESCE(es.evaluations_ambiguous, 0) AS evaluations_ambiguous,
      es.average_score,
      es.average_deduction,
      es.average_final_score,
      es.average_criteria_score,
      es.average_positioning,
      es.average_rules,
      es.average_ring_management,
      es.average_vision,
      es.best_score,
      es.worst_score,
      es.last_evaluation_date AS last_evaluation,
      ROW_NUMBER() OVER (
        ORDER BY
          es.average_final_score DESC NULLS LAST,
          COALESCE(es.evaluations_comparable, 0) DESC,
          r.last_name ASC,
          r.first_name ASC
      ) AS position
    FROM referees r
    LEFT JOIN eval_stats es ON es.referee_id = r.id
    ORDER BY position
  `);
  return rows.map(mapRefereeStats);
};

// ─── PROFILE ────────────────────────────────────────────────────────────────

// Perfil de un árbitro con las mismas estadísticas comparables que el ranking.
Referee.getProfile = async (id) => {
  const { rows } = await pool.query(`
    WITH ${CLASSIFIED_CTE}, ${EVAL_STATS_CTE}
    SELECT
      r.id,
      r.first_name,
      r.last_name,
      r.license_number,
      r.federation,
      r.phone,
      r.active,
      COALESCE(es.total_fights, 0) AS total_fights,
      COALESCE(es.evaluations_comparable, 0) AS evaluations_comparable,
      COALESCE(es.evaluations_new_criteria, 0) AS evaluations_new_criteria,
      COALESCE(es.evaluations_legacy_100, 0) AS evaluations_legacy_100,
      COALESCE(es.evaluations_legacy_10, 0) AS evaluations_legacy_10,
      COALESCE(es.evaluations_ambiguous, 0) AS evaluations_ambiguous,
      es.average_score,
      es.average_deduction,
      es.average_final_score,
      es.average_criteria_score,
      es.average_positioning,
      es.average_rules,
      es.average_ring_management,
      es.average_vision,
      es.best_score,
      es.worst_score
    FROM referees r
    LEFT JOIN eval_stats es ON es.referee_id = r.id
    WHERE r.id = $1
  `, [id]);
  if (!rows[0]) return null;
  return mapRefereeStats(rows[0]);
};

// Historial de evaluaciones de un árbitro para su ficha. Devuelve los valores
// originales (sin tocarlos) más `score_kind` y `final_score_100`, que permiten a
// la interfaz mostrar la escala real de cada fila y usar una escala común sólo
// para el gráfico de evolución.
Referee.getEvaluationHistory = async (refereeId) => {
  const { rows } = await pool.query(`
    WITH ${CLASSIFIED_CTE}
    SELECT
      n.id,
      n.fight_id,
      n.positioning_score,
      n.rules_score,
      n.ring_management_score,
      n.vision_score,
      n.positioning_comment,
      n.rules_comment,
      n.ring_management_comment,
      n.vision_comment,
      n.final_score,
      n.score,
      n.point_deduction,
      n.comments,
      n.score_kind,
      n.final_score_100,
      n.created_at AS evaluation_date,
      f.event_name,
      f.scheduled_date AS fight_date,
      u.name AS supervisor_name
    FROM normalized n
    JOIN fights f ON f.id = n.fight_id
    JOIN users u ON u.id = n.supervisor_id
    WHERE n.referee_id = $1
    ORDER BY n.created_at DESC
  `, [refereeId]);
  return rows.map((row) => ({
    ...row,
    final_score: toNumberOrNull(row.final_score),
    final_score_100: toNumberOrNull(row.final_score_100),
    score: toNumberOrNull(row.score),
    point_deduction: toNumberOrNull(row.point_deduction),
  }));
};

module.exports = Referee;
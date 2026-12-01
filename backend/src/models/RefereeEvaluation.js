// ─── RefereeEvaluation.js — Modelo de evaluación de árbitros por pelea.
// ─── Única por par (fight_id, referee_id): si ya existe, se actualiza.
// ─── La evaluación se compone de CUATRO criterios (posicionamiento,
// ─── reglamento, manejo del ring, visión), cada uno con su puntaje entero
// ─── (1-10) y su comentario opcional. El puntaje final es el promedio
// ─── aritmético de los cuatro puntajes, con hasta dos decimales, y se
// ─── calcula y persiste aquí mismo (nunca lo ingresa el usuario).
// ─── Las filas históricas (previas a esta versión) conservan su score/
// ─── point_deduction/final_score y no tienen criterios.
const { pool } = require('../config/db');

const RefereeEvaluation = {};

// Orden canónico de los cuatro criterios y sus columnas asociadas en la tabla.
const CRITERIA = [
  { key: 'positioning',     scoreCol: 'positioning_score',     commentCol: 'positioning_comment' },
  { key: 'rules',           scoreCol: 'rules_score',           commentCol: 'rules_comment' },
  { key: 'ring_management', scoreCol: 'ring_management_score', commentCol: 'ring_management_comment' },
  { key: 'vision',          scoreCol: 'vision_score',          commentCol: 'vision_comment' },
];

// Puntaje final = promedio aritmético de los cuatro puntajes. No se redondean
// los puntajes individuales (ya son enteros); el promedio se conserva con
// hasta dos decimales.
const computeFinalScore = (positioning, rules, ringManagement, vision) => {
  const avg = (positioning + rules + ringManagement + vision) / 4;
  return Math.round(avg * 100) / 100;
};

// Columnas de la evaluación que se devuelven en las consultas de lectura. Se
// incluyen tanto los criterios nuevos como las columnas legadas (score,
// point_deduction, comments) para poder mostrar las filas históricas.
const SELECT_COLS = `
  re.id,
  re.fight_id,
  re.referee_id,
  re.supervisor_id,
  re.positioning_score,
  re.rules_score,
  re.ring_management_score,
  re.vision_score,
  re.positioning_comment,
  re.rules_comment,
  re.ring_management_comment,
  re.vision_comment,
  re.final_score,
  re.score,
  re.point_deduction,
  re.comments,
  re.created_at,
  re.updated_at
`;

// Crea una evaluación a partir de los cuatro puntajes y sus comentarios. El
// puntaje final se calcula aquí (promedio de los cuatro). Los comentarios se
// guardan como null si vienen vacíos. Devuelve la fila completa (RETURNING *).
RefereeEvaluation.create = async ({
  fight_id,
  referee_id,
  supervisor_id,
  positioning_score,
  rules_score,
  ring_management_score,
  vision_score,
  positioning_comment,
  rules_comment,
  ring_management_comment,
  vision_comment,
}) => {
  const finalScore = computeFinalScore(positioning_score, rules_score, ring_management_score, vision_score);
  const { rows } = await pool.query(`
    INSERT INTO referee_evaluations (
      fight_id, referee_id, supervisor_id,
      positioning_score, rules_score, ring_management_score, vision_score,
      positioning_comment, rules_comment, ring_management_comment, vision_comment,
      final_score
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
    RETURNING *
  `, [
    fight_id, referee_id, supervisor_id,
    positioning_score, rules_score, ring_management_score, vision_score,
    positioning_comment || null, rules_comment || null, ring_management_comment || null, vision_comment || null,
    finalScore,
  ]);
  return rows[0];
};

// Recalcula una evaluación existente con la misma regla de puntaje final que
// el create. Devuelve la fila actualizada o null si el id no existe.
RefereeEvaluation.update = async (id, {
  positioning_score,
  rules_score,
  ring_management_score,
  vision_score,
  positioning_comment,
  rules_comment,
  ring_management_comment,
  vision_comment,
}) => {
  const finalScore = computeFinalScore(positioning_score, rules_score, ring_management_score, vision_score);
  const { rows } = await pool.query(`
    UPDATE referee_evaluations
    SET positioning_score = $1,
        rules_score = $2,
        ring_management_score = $3,
        vision_score = $4,
        positioning_comment = $5,
        rules_comment = $6,
        ring_management_comment = $7,
        vision_comment = $8,
        final_score = $9
    WHERE id = $10
    RETURNING *
  `, [
    positioning_score, rules_score, ring_management_score, vision_score,
    positioning_comment || null, rules_comment || null, ring_management_comment || null, vision_comment || null,
    finalScore,
    id,
  ]);
  return rows[0] || null;
};

// Evaluación de una pelea y un árbitro concretos. Es la clave lógica de la
// evaluación: si ya existe se actualiza en lugar de duplicarse.
RefereeEvaluation.findByFightAndReferee = async (fightId, refereeId) => {
  const { rows } = await pool.query(`
    SELECT ${SELECT_COLS}
    FROM referee_evaluations re
    WHERE re.fight_id = $1 AND re.referee_id = $2
  `, [fightId, refereeId]);
  return rows[0] || null;
};

// Evaluación de una pelea (se asume una por pelea). LEFT JOIN a `referees` para
// el nombre completo del árbitro (CONCAT_WS) y a `users` para el del supervisor;
// los LEFT JOIN permiten devolver la evaluación aunque falte alguno de los dos.
RefereeEvaluation.findByFight = async (fightId) => {
  const { rows } = await pool.query(`
    SELECT
      ${SELECT_COLS},
      CONCAT_WS(' ', r.first_name, r.last_name) AS referee_name,
      u.name AS supervisor_name
    FROM referee_evaluations re
    LEFT JOIN referees r ON r.id = re.referee_id
    LEFT JOIN users u ON u.id = re.supervisor_id
    WHERE re.fight_id = $1
  `, [fightId]);
  return rows[0] || null;
};

// Evaluación individual por id, con el mismo enriquecimiento de nombres
// (árbitro y supervisor) que `findByFight`. Devuelve null si no existe.
RefereeEvaluation.getById = async (id) => {
  const { rows } = await pool.query(`
    SELECT
      ${SELECT_COLS},
      CONCAT_WS(' ', r.first_name, r.last_name) AS referee_name,
      u.name AS supervisor_name
    FROM referee_evaluations re
    LEFT JOIN referees r ON r.id = re.referee_id
    LEFT JOIN users u ON u.id = re.supervisor_id
    WHERE re.id = $1
  `, [id]);
  return rows[0] || null;
};

// Elimina la evaluación por id. RETURNING id confirma el borrado: devuelve la
// fila eliminada o null si el id no existía.
RefereeEvaluation.deleteById = async (id) => {
  const { rows } = await pool.query(`
    DELETE FROM referee_evaluations
    WHERE id = $1
    RETURNING id
  `, [id]);
  return rows[0] || null;
};

module.exports = RefereeEvaluation;
module.exports.CRITERIA = CRITERIA;
module.exports.computeFinalScore = computeFinalScore;

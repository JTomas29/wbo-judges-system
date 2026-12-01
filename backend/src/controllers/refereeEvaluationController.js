// ─── refereeEvaluationController.js — Evaluaciones de árbitros ───
// Responsabilidad: gestión de las evaluaciones que el supervisor o un admin
// hace del árbitro asignado a una pelea. La evaluación es única por par
// (pelea, árbitro), sólo está disponible una vez finalizada la pelea y se
// compone de CUATRO criterios:
//   posición, reglamento, manejo del ring y visión.
// Cada criterio tiene un puntaje entero (1-10) obligatorio y un comentario
// opcional. El puntaje final (promedio de los cuatro) lo calcula el modelo.

const RefereeEvaluation = require('../models/RefereeEvaluation');
const Fight = require('../models/Fight');

// Helper de validación de ids: devuelve mensaje de error o null si es válido.
const validateId = (id) => {
  const num = parseInt(id, 10);
  if (!Number.isInteger(num) || num < 1) return 'ID inválido';
  return null;
};

// La evaluación del árbitro está disponible únicamente una vez finalizada la
// pelea: estado 'completed' (finalizada) o 'analyzed' (finalizada y analizada).
const isFightFinalized = (status) => status === 'completed' || status === 'analyzed';

// Los cuatro criterios, en el orden canónico: columna del puntaje, columna del
// comentario y etiqueta en español usada en los mensajes de validación.
const SCORE_FIELDS = [
  { field: 'positioning_score',     commentField: 'positioning_comment',     label: 'Posicionamiento' },
  { field: 'rules_score',           commentField: 'rules_comment',           label: 'Reglamento' },
  { field: 'ring_management_score', commentField: 'ring_management_comment', label: 'Manejo del ring' },
  { field: 'vision_score',          commentField: 'vision_comment',          label: 'Visión' },
];
const MAX_COMMENT = 500;

// El supervisor que creó la pelea y cualquier administrador pueden gestionar
// la evaluación del árbitro.
const canManageFight = (fight, user) =>
  user.role === 'admin' || Number(fight.created_by) === Number(user.id);

// Valida el cuerpo de una evaluación: los cuatro puntajes son obligatorios,
// enteros y entre 1 y 10 (se rechazan decimales, faltantes y fuera de rango).
// Los comentarios son opcionales y no pueden exceder MAX_COMMENT caracteres.
// Devuelve { scores, comments } o { error } con el primer problema encontrado.
const parseEvaluationBody = (body) => {
  const scores = {};
  for (const { field, label } of SCORE_FIELDS) {
    const raw = body[field];
    if (raw === undefined || raw === null || raw === '') {
      return { error: `El puntaje de ${label} es obligatorio` };
    }
    const num = Number(raw);
    if (!Number.isInteger(num)) {
      return { error: `El puntaje de ${label} debe ser un número entero entre 1 y 10 (sin decimales)` };
    }
    if (num < 1 || num > 10) {
      return { error: `El puntaje de ${label} debe estar entre 1 y 10` };
    }
    scores[field] = num;
  }

  const comments = {};
  for (const { commentField, label } of SCORE_FIELDS) {
    const raw = body[commentField];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      comments[commentField] = null;
      continue;
    }
    const text = String(raw);
    if (text.length > MAX_COMMENT) {
      return { error: `El comentario de ${label} no puede exceder los ${MAX_COMMENT} caracteres` };
    }
    comments[commentField] = text;
  }

  return { scores, comments };
};

// POST /api/referee-evaluations
// Registra la evaluación del árbitro de una pelea.
// Espera: req.body = { fight_id, referee_id, positioning_score, rules_score,
//                       ring_management_score, vision_score,
//                       positioning_comment?, rules_comment?,
//                       ring_management_comment?, vision_comment? }.
// Devuelve: 201 con la evaluación creada (incluye final_score calculado).
// Errores: 400 (validaciones), 403 (no es el supervisor ni admin / referee no
// coincide), 404 (pelea no encontrada). Si ya existe una evaluación para la
// pelea y el árbitro, se actualiza y se devuelve 200.
exports.create = async (req, res, next) => {
  try {
    const { fight_id, referee_id } = req.body;

    // Validaciones de identificación de la pelea y el árbitro.
    if (!fight_id || !referee_id) {
      return res.status(400).json({ message: 'Faltan campos obligatorios: fight_id, referee_id' });
    }

    const fightId = parseInt(fight_id, 10);
    if (!Number.isInteger(fightId) || fightId < 1) {
      return res.status(400).json({ message: 'fight_id inválido' });
    }

    const fight = await Fight.getById(fightId);
    if (!fight) {
      return res.status(404).json({ message: 'Pelea no encontrada' });
    }

    // Solo el supervisor que creó la pelea (o un administrador) puede evaluar
    // al árbitro.
    if (!canManageFight(fight, req.user)) {
      return res.status(403).json({ message: 'Solo el supervisor de la pelea o un administrador pueden evaluar al árbitro' });
    }

    // El referee_id debe coincidir con el árbitro asignado a la pelea
    if (parseInt(referee_id, 10) !== Number(fight.referee_id)) {
      return res.status(400).json({ message: 'El referee_id no coincide con el árbitro asignado a la pelea' });
    }

    // No se evalúa a un árbitro de una pelea que no finalizó.
    if (!isFightFinalized(fight.status)) {
      return res.status(400).json({ message: 'La pelea debe estar finalizada (completed o analyzed) para evaluar al árbitro' });
    }

    // Validación de los cuatro puntajes y sus comentarios.
    const parsed = parseEvaluationBody(req.body);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }

    // Si ya existe una evaluación para esta pelea y árbitro, se actualiza en
    // lugar de duplicar (misma regla que PUT).
    const existing = await RefereeEvaluation.findByFightAndReferee(fightId, parseInt(referee_id, 10));
    if (existing) {
      const updated = await RefereeEvaluation.update(existing.id, {
        ...parsed.scores,
        ...parsed.comments,
      });
      return res.json(updated);
    }

    const evaluation = await RefereeEvaluation.create({
      fight_id: fightId,
      referee_id: parseInt(referee_id, 10),
      supervisor_id: req.user.id,
      ...parsed.scores,
      ...parsed.comments,
    });

    res.status(201).json(evaluation);
  } catch (err) {
    next(err);
  }
};

// PUT /api/referee-evaluations/:id
// Actualiza una evaluación existente.
// Espera: req.params.id; req.body = { positioning_score, rules_score,
//   ring_management_score, vision_score, y comentarios opcionales }.
// Devuelve: 200 con la evaluación actualizada.
// Errores: 400 (id/validaciones), 403 (permisos), 404 (evaluación o pelea no
// encontrada).
exports.update = async (req, res, next) => {
  try {
    const { id } = req.params;
    const errMsg = validateId(id);
    if (errMsg) return res.status(400).json({ message: errMsg });

    const existing = await RefereeEvaluation.getById(id);
    if (!existing) {
      return res.status(404).json({ message: 'Evaluación no encontrada' });
    }

    // Solo el supervisor que creó la pelea (o un administrador) puede editarla.
    const fight = await Fight.getById(existing.fight_id);
    if (!fight || !canManageFight(fight, req.user)) {
      return res.status(403).json({ message: 'Solo el supervisor de la pelea o un administrador pueden modificar la evaluación' });
    }

    // Solo se puede modificar la evaluación de una pelea finalizada
    if (!isFightFinalized(fight.status)) {
      return res.status(400).json({ message: 'La pelea debe estar finalizada (completed o analyzed) para modificar la evaluación' });
    }

    // Mismas reglas de validación que en create.
    const parsed = parseEvaluationBody(req.body);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }

    const evaluation = await RefereeEvaluation.update(id, {
      ...parsed.scores,
      ...parsed.comments,
    });

    res.json(evaluation);
  } catch (err) {
    next(err);
  }
};

// GET /api/referee-evaluations/fight/:fightId
// Devuelve la evaluación de una pelea.
// Espera: req.params.fightId = pelea.
// Devuelve: 200 con la evaluación.
// Errores: 400 (id inválido), 403 (no es el supervisor),
//          404 (pelea o evaluación no encontrada).
exports.getByFight = async (req, res, next) => {
  try {
    const { fightId } = req.params;
    const errMsg = validateId(fightId);
    if (errMsg) return res.status(400).json({ message: errMsg });

    const fight = await Fight.getById(fightId);
    if (!fight) {
      return res.status(404).json({ message: 'Pelea no encontrada' });
    }

    // Solo el supervisor de la pelea (o un administrador) puede ver la evaluación
    if (!canManageFight(fight, req.user)) {
      return res.status(403).json({ message: 'Solo el supervisor de la pelea o un administrador pueden ver la evaluación del árbitro' });
    }

    const evaluation = await RefereeEvaluation.findByFight(fightId);
    if (!evaluation) {
      return res.status(404).json({ message: 'No hay evaluación para esta pelea' });
    }

    res.json(evaluation);
  } catch (err) {
    next(err);
  }
};

// DELETE /api/referee-evaluations/:id
// Elimina una evaluación.
// Espera: req.params.id.
// Devuelve: 200 con mensaje de éxito.
// Errores: 400 (id inválido o fallo de eliminación), 403 (permisos),
//          404 (evaluación no encontrada).
exports.remove = async (req, res, next) => {
  try {
    const { id } = req.params;
    const errMsg = validateId(id);
    if (errMsg) return res.status(400).json({ message: errMsg });

    const existing = await RefereeEvaluation.getById(id);
    if (!existing) {
      return res.status(404).json({ message: 'Evaluación no encontrada' });
    }

    // Solo el supervisor de la pelea (o un administrador) puede eliminarla
    const fight = await Fight.getById(existing.fight_id);
    if (!fight || !canManageFight(fight, req.user)) {
      return res.status(403).json({ message: 'Solo el supervisor de la pelea o un administrador pueden eliminar la evaluación del árbitro' });
    }

    const deleted = await RefereeEvaluation.deleteById(id);
    if (!deleted) {
      return res.status(400).json({ message: 'No se pudo eliminar la evaluación' });
    }

    res.json({ message: 'Evaluación eliminada correctamente' });
  } catch (err) {
    next(err);
  }
};

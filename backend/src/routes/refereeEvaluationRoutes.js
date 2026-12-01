// ─── refereeEvaluationRoutes.js — Evaluaciones de árbitros por pelea ───
// Prefijo: /api/referee-evaluations — JWT obligatorio; las operaciones están
// restringidas a los roles 'supervisor' y 'admin'.

const { Router } = require('express');
const { create, update, getByFight, remove } = require('../controllers/refereeEvaluationController');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');

const router = Router();

// Autenticación global del router.
router.use(authMiddleware);

// POST /api/referee-evaluations - Supervisor de la pelea o admin
// Registra la evaluación del árbitro para una pelea (o la actualiza si ya existe).
router.post('/', roleMiddleware('supervisor', 'admin'), create);

// PUT /api/referee-evaluations/:id - Supervisor de la pelea o admin
// Actualiza una evaluación existente.
router.put('/:id', roleMiddleware('supervisor', 'admin'), update);

// DELETE /api/referee-evaluations/:id - Supervisor de la pelea o admin
// Elimina la evaluación indicada.
router.delete('/:id', roleMiddleware('supervisor', 'admin'), remove);

// GET /api/referee-evaluations/fight/:fightId - Supervisor de la pelea o admin
// Consulta la evaluación de una pelea. El segmento literal 'fight'
// evita conflicto con ':id' porque este path tiene dos segmentos.
router.get('/fight/:fightId', roleMiddleware('supervisor', 'admin'), getByFight);

module.exports = router;

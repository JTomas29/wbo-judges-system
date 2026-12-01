-- ============================================================
-- Migración 026: score_red / score_blue entre 6 y 10
-- PostgreSQL 17+
-- Aplicar con: psql -U postgres -d wbo_judges -f migration_026.sql
-- ============================================================
-- CONTEXTO
-- --------
-- Regla de negocio: el puntaje base de un asalto (score_red / score_blue)
-- sólo admite enteros entre 6 y 10, en las tres tablas que guardan asaltos:
--
--   * round_scores                → tarjeta del juez de evaluación (app)
--   * official_round_scores       → tarjeta oficial de la pelea (supervisor)
--   * official_judge_round_scores → tarjeta en papel de un juez oficial
--
-- El CHECK se aplica sobre score_* y NUNCA sobre final_score_* (= score -
-- deducción). Un descuento de 1 o 2 puede dejar final_score por debajo de 6
-- (y hasta 4), y eso es válido: la regla 6..10 es sólo del puntaje base.
--
-- Nota: la migración 024 ya unificó esta regla; la 026 la reafirma de forma
-- idempotente y deja los nombres de constraint canónicos.
--
-- INVÁLIDOS: 5, 11, 0, -1, 7.5 (fuera de 6..10 o no entero)
-- VÁLIDOS:   6..10 en ambos boxeadores, sin exigir el 10-point-must.
-- ============================================================

BEGIN;

-- ── 1. Verificación defensiva ──────────────────────────────────────────────
-- Cuenta filas con score_red o score_blue fuera de 6..10 en las 3 tablas.
-- Si hay al menos una, la migración ABORTA sin modificar el esquema, para que
-- se revisen los datos antes de aplicar el cambio.
DO $$
DECLARE
    v_invalidos INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_invalidos FROM (
        SELECT 'round_scores' AS tabla, id, score_red, score_blue FROM round_scores
        UNION ALL
        SELECT 'official_round_scores', id, score_red, score_blue FROM official_round_scores
        UNION ALL
        SELECT 'official_judge_round_scores', id, score_red, score_blue FROM official_judge_round_scores
    ) AS todos
    WHERE score_red  < 6 OR score_red  > 10
       OR score_blue < 6 OR score_blue > 10;

    IF v_invalidos > 0 THEN
        RAISE EXCEPTION
            'Migración 026 abortada: % fila(s) con score_red/score_blue fuera de 6..10. Revisarlas antes de aplicar.',
            v_invalidos;
    END IF;
END $$;

-- ── 2. Tarjeta del juez (score_cards → round_scores) ───────────────────────
ALTER TABLE round_scores DROP CONSTRAINT IF EXISTS chk_round_scores;

ALTER TABLE round_scores
    ADD CONSTRAINT chk_round_scores CHECK (
        score_red  BETWEEN 6 AND 10
        AND score_blue BETWEEN 6 AND 10
    );

COMMENT ON CONSTRAINT chk_round_scores ON round_scores IS
    'score_red/score_blue en 6..10. final_score_* puede ser menor por descuentos.';

-- ── 3. Tarjeta oficial de la pelea (official_round_scores) ─────────────────
ALTER TABLE official_round_scores DROP CONSTRAINT IF EXISTS chk_official_round_scores;

ALTER TABLE official_round_scores
    ADD CONSTRAINT chk_official_round_scores CHECK (
        score_red  BETWEEN 6 AND 10
        AND score_blue BETWEEN 6 AND 10
    );

COMMENT ON CONSTRAINT chk_official_round_scores ON official_round_scores IS
    'score_red/score_blue en 6..10. final_score_* puede ser menor por descuentos.';

-- ── 4. Tarjeta papel de un juez oficial (official_judge_round_scores) ──────
ALTER TABLE official_judge_round_scores
    DROP CONSTRAINT IF EXISTS official_judge_round_scores_score_red_check;
ALTER TABLE official_judge_round_scores
    DROP CONSTRAINT IF EXISTS official_judge_round_scores_score_blue_check;

ALTER TABLE official_judge_round_scores
    ADD CONSTRAINT official_judge_round_scores_score_red_check CHECK (score_red BETWEEN 6 AND 10);
ALTER TABLE official_judge_round_scores
    ADD CONSTRAINT official_judge_round_scores_score_blue_check CHECK (score_blue BETWEEN 6 AND 10);

COMMIT;

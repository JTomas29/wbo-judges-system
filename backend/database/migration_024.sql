-- ============================================================
-- Migración 024: puntaje de round en {6, 7, 8, 9, 10} (sin 10-point-must)
-- PostgreSQL 17+
-- Aplicar con: psql -U postgres -d wbo_judges -f migration_024.sql
-- ============================================================
-- CONTEXTO
-- --------
-- Hasta ahora la regla del round dependía del flujo:
--
--   * `score_cards` (tarjeta del juez): `chk_round_scores` exigía 6-10 Y
--     obligatoriamente un 10 (10-point-must) — ver migración 021.
--   * `official_round_scores` (tarjeta oficial de la pelea): sólo 1-10.
--   * `official_judge_round_scores` (tarjeta oficial por juez): sólo 1-10.
--
-- Esta migración unifica la regla en las tres tablas:
--
--   * score_red  y score_blue son enteros en {6, 7, 8, 9, 10}.
--   * NO se exige el 10-point-must: ningún boxeador debe recibir 10.
--
-- Válidos: 6-6, 7-7, 8-8, 9-9, 10-10, 6-9, 10-6, etc.
-- Inválidos: 5, 11, 0, -1, 7.5 y cualquier valor fuera de 6..10.
--
-- NO se toca el descuento (`deduction_*` / `point_deduction_*` siguen siendo
-- 0/1/2) ni las columnas generadas `final_score_*`. Con base mínima 6 y
-- descuento máximo 2 el puntaje final mínimo es 4, por lo que las constraints
-- `..._final_..._min >= 1` siguen siendo válidas.
-- ============================================================

BEGIN;

-- Verificación defensiva: la migración falla si ya existieran puntajes que
-- violen la nueva regla, en lugar de dejar la base en un estado inconsistente.
DO $$
DECLARE
    v_invalidos INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_invalidos FROM (
        SELECT score_red, score_blue FROM round_scores
        UNION ALL
        SELECT score_red, score_blue FROM official_round_scores
        UNION ALL
        SELECT score_red, score_blue FROM official_judge_round_scores
    ) AS todos
    WHERE score_red NOT BETWEEN 6 AND 10
       OR score_blue NOT BETWEEN 6 AND 10;

    IF v_invalidos > 0 THEN
        RAISE EXCEPTION
            'Migración 024 abortada: % round(s) con puntaje fuera de {6,7,8,9,10}. Corregilos antes de aplicar.',
            v_invalidos;
    END IF;
END $$;

-- ── 1. Tarjeta del juez (score_cards.round_scores) ─────────────────────────
ALTER TABLE round_scores DROP CONSTRAINT IF EXISTS chk_round_scores;

ALTER TABLE round_scores
    ADD CONSTRAINT chk_round_scores CHECK (
        score_red  BETWEEN 6 AND 10
        AND score_blue BETWEEN 6 AND 10
    );

COMMENT ON CONSTRAINT chk_round_scores ON round_scores IS
    'Puntaje de round en {6,7,8,9,10}: cada boxeador recibe entre 6 y 10 puntos (sin 10-point-must).';

-- ── 2. Tarjeta oficial de la pelea (official_round_scores) ─────────────────
ALTER TABLE official_round_scores DROP CONSTRAINT IF EXISTS chk_official_round_scores;

ALTER TABLE official_round_scores
    ADD CONSTRAINT chk_official_round_scores CHECK (
        score_red  BETWEEN 6 AND 10
        AND score_blue BETWEEN 6 AND 10
    );

COMMENT ON CONSTRAINT chk_official_round_scores ON official_round_scores IS
    'Puntaje de round en {6,7,8,9,10}: cada boxeador recibe entre 6 y 10 puntos (sin 10-point-must).';

-- ── 3. Tarjeta oficial por juez (official_judge_round_scores) ──────────────
ALTER TABLE official_judge_round_scores
    DROP CONSTRAINT IF EXISTS official_judge_round_scores_score_red_check;
ALTER TABLE official_judge_round_scores
    DROP CONSTRAINT IF EXISTS official_judge_round_scores_score_blue_check;

ALTER TABLE official_judge_round_scores
    ADD CONSTRAINT official_judge_round_scores_score_red_check CHECK (score_red BETWEEN 6 AND 10);
ALTER TABLE official_judge_round_scores
    ADD CONSTRAINT official_judge_round_scores_score_blue_check CHECK (score_blue BETWEEN 6 AND 10);

COMMIT;

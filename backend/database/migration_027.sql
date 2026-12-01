-- ============================================================
-- Migración 027: unicidad de referee_evaluations por (fight_id, referee_id)
-- PostgreSQL 17+
-- Aplicar con: psql -U postgres -d wbo_judges -f migration_027.sql
-- ============================================================
-- CONTEXTO
-- --------
-- La migración 009 creó referee_evaluations con UNIQUE (fight_id), es decir,
-- una sola evaluación por pelea. La regla nueva es una evaluación por par
-- (pelea, árbitro): si ya existe para ese par se actualiza, nunca se duplica.
--
-- Esta migración reemplaza la constraint por UNIQUE (fight_id, referee_id).
-- Antes de cambiarla verifica que no haya duplicados; si los hay, ABORTA sin
-- modificar el esquema para que se revisen los datos.
--
-- Qué NO toca: columnas, datos, puntajes, final_score, triggers ni PDFs.
-- Es segura de reejecutar.
-- ============================================================

BEGIN;

-- ── 1. Verificación defensiva: sin duplicados por (fight_id, referee_id) ────
DO $$
DECLARE
    v_duplicados INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_duplicados
    FROM (
        SELECT fight_id, referee_id
        FROM referee_evaluations
        GROUP BY fight_id, referee_id
        HAVING COUNT(*) > 1
    ) AS duplicados;

    IF v_duplicados > 0 THEN
        RAISE EXCEPTION
            'Migración 027 abortada: % par(es) (fight_id, referee_id) duplicado(s) en referee_evaluations. Revisarlos antes de aplicar.',
            v_duplicados;
    END IF;
END $$;

-- ── 2. Reafirmar el rango 1..10 de los cuatro puntajes, permitiendo NULL ────
--    (idempotente; la migración 023 ya los creó, pero 027 deja el contrato
--    completo y verificable en un solo archivo).
ALTER TABLE referee_evaluations
    DROP CONSTRAINT IF EXISTS chk_ref_eval_positioning,
    DROP CONSTRAINT IF EXISTS chk_ref_eval_rules,
    DROP CONSTRAINT IF EXISTS chk_ref_eval_ring_management,
    DROP CONSTRAINT IF EXISTS chk_ref_eval_vision;

ALTER TABLE referee_evaluations
    ADD CONSTRAINT chk_ref_eval_positioning
        CHECK (positioning_score     IS NULL OR positioning_score     BETWEEN 1 AND 10),
    ADD CONSTRAINT chk_ref_eval_rules
        CHECK (rules_score           IS NULL OR rules_score           BETWEEN 1 AND 10),
    ADD CONSTRAINT chk_ref_eval_ring_management
        CHECK (ring_management_score IS NULL OR ring_management_score BETWEEN 1 AND 10),
    ADD CONSTRAINT chk_ref_eval_vision
        CHECK (vision_score          IS NULL OR vision_score          BETWEEN 1 AND 10);

-- ── 3. Reemplazar UNIQUE (fight_id) por UNIQUE (fight_id, referee_id) ───────
ALTER TABLE referee_evaluations
    DROP CONSTRAINT IF EXISTS uq_ref_eval_fight;

ALTER TABLE referee_evaluations
    DROP CONSTRAINT IF EXISTS uq_ref_eval_fight_referee;

ALTER TABLE referee_evaluations
    ADD CONSTRAINT uq_ref_eval_fight_referee
        UNIQUE (fight_id, referee_id);

COMMENT ON CONSTRAINT uq_ref_eval_fight_referee ON referee_evaluations IS
    'Una evaluación por pelea y árbitro; si ya existe se actualiza.';

COMMENT ON TABLE referee_evaluations IS
    'Evaluación del árbitro por pelea. Una sola por par (fight_id, referee_id).';

COMMIT;

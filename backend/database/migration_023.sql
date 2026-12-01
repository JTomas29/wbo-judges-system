-- ============================================================
-- Migración 023: Evaluación de árbitros por cuatro criterios
-- PostgreSQL 17+
-- Aplicar con: psql -U postgres -d wbo_judges -f migration_023.sql
-- ============================================================
-- OBJETIVO
-- -------
-- La evaluación del árbitro pasa de un único puntaje (score 0-100 menos
-- point_deduction) a CUATRO criterios, cada uno con su propio puntaje
-- (entero 1-10) y su comentario individual:
--
--     positioning      → Posicionamiento
--     rules            → Reglamento
--     ring_management  → Manejo del ring
--     vision           → Visión
--
-- El puntaje final es el promedio aritmético de los cuatro puntajes,
-- conservado con hasta dos decimales:
--
--     final_score = (positioning + rules + ring_management + vision) / 4
--
-- El puntaje final NO se ingresa a mano: lo calcula el backend (modelo
-- RefereeEvaluation) y se persiste en final_score.
--
-- QUÉ AGREGA
-- ----------
-- Ocho columnas nuevas, todas NULLABLE para no inventar datos en las filas
-- históricas que no tienen criterios:
--
--     positioning_score, rules_score, ring_management_score, vision_score
--         SMALLINT, válidas entre 1 y 10 cuando no son NULL
--     positioning_comment, rules_comment, ring_management_comment,
--     vision_comment
--         TEXT, hasta 500 caracteres (mismo tope que el comentario histórico)
--
-- QUÉ MODIFICA
-- ------------
--   * final_score pasa de SMALLINT a NUMERIC(5,2) para poder guardar dos
--     decimales sin truncar el rango histórico 0-100 (p. ej. 8.50, 100.00).
--     Las filas históricas CONSERVAN su valor (cast directo).
--   * score y point_deduction pasan a ser NULLABLE y sin DEFAULT: las
--     evaluaciones nuevas no usan esos campos (quedan NULL). Las filas
--     históricas CONSERVAN sus valores.
--
-- COMPATIBILIDAD
-- --------------
-- Las evaluaciones anteriores (sin criterios) se conservan intactas. La
-- constraint `chk_ref_eval_criteria_or_legacy` garantiza que toda fila tenga
-- O BIEN el juego completo de los cuatro criterios, O BIEN el puntaje legado
-- (score), de modo que nunca quede una evaluación a medias.
--
-- QUÉ NO TOCA
-- -----------
-- NO se modifican: filas históricas, tablas de jueces, ranking de jueces,
-- niveles, scores de rounds, descuentos, asignaciones, estados de peleas ni PDFs.

BEGIN;

-- ────────────────────────────────────────────────────────────────────────────
-- 1. Columnas nuevas: cuatro puntajes y cuatro comentarios
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE referee_evaluations
    ADD COLUMN IF NOT EXISTS positioning_score       SMALLINT,
    ADD COLUMN IF NOT EXISTS rules_score             SMALLINT,
    ADD COLUMN IF NOT EXISTS ring_management_score   SMALLINT,
    ADD COLUMN IF NOT EXISTS vision_score            SMALLINT,
    ADD COLUMN IF NOT EXISTS positioning_comment     TEXT,
    ADD COLUMN IF NOT EXISTS rules_comment           TEXT,
    ADD COLUMN IF NOT EXISTS ring_management_comment TEXT,
    ADD COLUMN IF NOT EXISTS vision_comment          TEXT;

-- ────────────────────────────────────────────────────────────────────────────
-- 2. final_score con decimales (NUMERIC(5,2), hasta 999.99). Histórico: cast
--    directo, sin pérdida de precisión.
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE referee_evaluations
    ALTER COLUMN final_score TYPE NUMERIC(5,2) USING final_score::NUMERIC(5,2);

-- ────────────────────────────────────────────────────────────────────────────
-- 3. score y point_deduction pasan a opcionales (el histórico los conserva)
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE referee_evaluations
    ALTER COLUMN score           DROP NOT NULL,
    ALTER COLUMN score           DROP DEFAULT,
    ALTER COLUMN point_deduction DROP NOT NULL,
    ALTER COLUMN point_deduction DROP DEFAULT;

-- ────────────────────────────────────────────────────────────────────────────
-- 4. Validaciones de rango: cada puntaje nuevo, si viene, entre 1 y 10
-- ────────────────────────────────────────────────────────────────────────────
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

-- ────────────────────────────────────────────────────────────────────────────
-- 5. Tope de 500 caracteres por comentario de criterio
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE referee_evaluations
    DROP CONSTRAINT IF EXISTS chk_ref_eval_positioning_comment,
    DROP CONSTRAINT IF EXISTS chk_ref_eval_rules_comment,
    DROP CONSTRAINT IF EXISTS chk_ref_eval_ring_management_comment,
    DROP CONSTRAINT IF EXISTS chk_ref_eval_vision_comment;

ALTER TABLE referee_evaluations
    ADD CONSTRAINT chk_ref_eval_positioning_comment
        CHECK (char_length(positioning_comment)     <= 500),
    ADD CONSTRAINT chk_ref_eval_rules_comment
        CHECK (char_length(rules_comment)           <= 500),
    ADD CONSTRAINT chk_ref_eval_ring_management_comment
        CHECK (char_length(ring_management_comment) <= 500),
    ADD CONSTRAINT chk_ref_eval_vision_comment
        CHECK (char_length(vision_comment)          <= 500);

-- ────────────────────────────────────────────────────────────────────────────
-- 6. Integridad: criterios completos (nuevo) o puntaje legado (histórico)
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE referee_evaluations
    DROP CONSTRAINT IF EXISTS chk_ref_eval_criteria_or_legacy;

ALTER TABLE referee_evaluations
    ADD CONSTRAINT chk_ref_eval_criteria_or_legacy
        CHECK (
            (positioning_score IS NOT NULL
             AND rules_score IS NOT NULL
             AND ring_management_score IS NOT NULL
             AND vision_score IS NOT NULL)
            OR score IS NOT NULL
        );

-- ────────────────────────────────────────────────────────────────────────────
-- 7. Documentación de columnas
-- ────────────────────────────────────────────────────────────────────────────
COMMENT ON COLUMN referee_evaluations.positioning_score      IS 'Puntaje del criterio Posicionamiento (entero 1-10)';
COMMENT ON COLUMN referee_evaluations.rules_score            IS 'Puntaje del criterio Reglamento (entero 1-10)';
COMMENT ON COLUMN referee_evaluations.ring_management_score  IS 'Puntaje del criterio Manejo del ring (entero 1-10)';
COMMENT ON COLUMN referee_evaluations.vision_score           IS 'Puntaje del criterio Visión (entero 1-10)';
COMMENT ON COLUMN referee_evaluations.positioning_comment    IS 'Comentario del criterio Posicionamiento (opcional)';
COMMENT ON COLUMN referee_evaluations.rules_comment          IS 'Comentario del criterio Reglamento (opcional)';
COMMENT ON COLUMN referee_evaluations.ring_management_comment IS 'Comentario del criterio Manejo del ring (opcional)';
COMMENT ON COLUMN referee_evaluations.vision_comment         IS 'Comentario del criterio Visión (opcional)';
COMMENT ON COLUMN referee_evaluations.final_score            IS 'Puntaje final con 2 decimales: 0-10 en evaluaciones nuevas (promedio de los cuatro criterios) y 0-100 en filas históricas (score - point_deduction)';
COMMENT ON COLUMN referee_evaluations.score                  IS 'Solo histórico: calificación del árbitro (0-100). NULL en evaluaciones nuevas.';
COMMENT ON COLUMN referee_evaluations.point_deduction        IS 'Solo histórico: descuento por penalizaciones (0-5). NULL en evaluaciones nuevas.';

COMMIT;

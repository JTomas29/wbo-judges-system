-- ============================================================
-- Migración 025: ampliar final_score de NUMERIC(4,2) a NUMERIC(5,2)
-- PostgreSQL 17+
-- Aplicar con: psql -U postgres -d wbo_judges -f migration_025.sql
-- ============================================================
-- CONTEXTO
-- --------
-- La migración 023 definió referee_evaluations.final_score como NUMERIC(4,2),
-- cuyo máximo es 99.99. Las filas históricas pueden llegar a 100 (score 100
-- menos point_deduction 0) y el promedio nuevo se conserva con dos decimales.
-- Al intentar guardar 100.00 PostgreSQL falla con "numeric field overflow".
--
-- Esta migración correctiva amplía la columna a NUMERIC(5,2), que admite hasta
-- 999.99 y conserva exactamente los valores existentes (mismo scale 2).
--
-- Requiere que la migración 023 esté aplicada (columnas de criterios creadas).
-- Es segura de reejecutar: si final_score ya es NUMERIC(5,2), no hace nada.
-- No modifica datos, fórmulas de cálculo, constraints ni PDFs.
-- ============================================================

BEGIN;

DO $$
DECLARE
    v_precision INTEGER;
    v_scale     INTEGER;
BEGIN
    -- Verificación defensiva: 025 depende de las columnas agregadas por 023.
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'referee_evaluations'
          AND column_name = 'positioning_score'
    ) THEN
        RAISE EXCEPTION
            'Migración 025 abortada: falta aplicar la migración 023 (no existe referee_evaluations.positioning_score).';
    END IF;

    SELECT numeric_precision, numeric_scale
      INTO v_precision, v_scale
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'referee_evaluations'
       AND column_name = 'final_score';

    IF v_precision IS NULL OR v_scale IS NULL THEN
        RAISE EXCEPTION
            'Migración 025 abortada: referee_evaluations.final_score no es NUMERIC con precisión y escala definidas (precision=%, scale=%).',
            v_precision, v_scale;
    END IF;

    IF v_precision = 5 AND v_scale = 2 THEN
        RAISE NOTICE 'Migración 025: final_score ya es NUMERIC(5,2); no se requieren cambios.';
    ELSIF v_precision = 4 AND v_scale = 2 THEN
        ALTER TABLE referee_evaluations
            ALTER COLUMN final_score TYPE NUMERIC(5,2)
            USING final_score::NUMERIC(5,2);
    ELSE
        RAISE EXCEPTION
            'Migración 025 abortada: final_score tiene NUMERIC(%,%), un estado inesperado. Se esperaba NUMERIC(4,2) o NUMERIC(5,2).',
            v_precision, v_scale;
    END IF;
END $$;

COMMENT ON COLUMN referee_evaluations.final_score IS 'Puntaje final con 2 decimales: 0-10 en evaluaciones nuevas (promedio de los cuatro criterios) y 0-100 en filas históricas (score - point_deduction)';

COMMIT;

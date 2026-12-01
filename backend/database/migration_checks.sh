#!/usr/bin/env bash
# ============================================================
# Verificadores de efectos por migración
# ============================================================
# Cada verificador devuelve una expresión SQL booleana que indica si los
# efectos de la migración están presentes en la base. Se usan para:
#   * reconciliar bases existentes que no tienen registro;
#   * detectar si una migración pendiente ya fue aplicada manualmente;
#   * validar que una migración terminó correctamente antes de registrarla.
#
# Las consultas usan catálogos e information_schema (nunca SELECT directo
# sobre tablas de negocio) para poder ejecutarse incluso en bases parciales.
#
# Si se agrega una migración nueva, también hay que agregar su verificador.
# Si no existe verificador, migrate.sh se detiene en vez de adivinar.
# ============================================================

migration_verify_sql() {
    case "$1" in
        migration_002.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'fight_status'
      AND e.enumlabel = 'analyzed'
)
AND EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'judge_level'
)
AND EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'judge_consistency'
      AND c.relkind = 'r'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'weight_class'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'min_judges_required'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'notes'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'level'
)
AND EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'fn_calculate_winner'
)
SQL
            ;;
        migration_003.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'venue'
)
AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'official_cards' AND column_name = 'card_number'
)
AND EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'assignment_type'
)
SQL
            ;;
        migration_004.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'venue'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'fights'
      AND column_name = 'min_judges_required'
      AND column_default ~ '^\s*\(?3\)?\s*$'
)
SQL
            ;;
        migration_005.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'notifications' AND c.relkind = 'r'
)
SQL
            ;;
        migration_006.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'archived_at'
)
AND EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'fight_status'
      AND e.enumlabel = 'archived'
)
SQL
            ;;
        migration_007.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'referees'
      AND tg.tgname = 'trg_referees_updated_at'
      AND NOT tg.tgisinternal
)
SQL
            ;;
        migration_008.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_class ref ON ref.oid = con.confrelid
    JOIN pg_namespace rn ON rn.oid = ref.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'fights'
      AND con.conname = 'fk_fights_referee'
      AND con.contype = 'f'
      AND rn.nspname = 'public'
      AND ref.relname = 'referees'
)
SQL
            ;;
        migration_009.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'referee_evaluations' AND c.relkind = 'r'
)
AND EXISTS (
    SELECT 1
    FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'referee_evaluations'
      AND tg.tgname = 'trg_referee_evaluations_updated_at'
      AND NOT tg.tgisinternal
)
SQL
            ;;
        migration_010.sql)
            cat <<'SQL'
(
    NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'judge_assignments' AND column_name = 'status'
    )
    OR EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'fn_check_judge_confirmations'
          AND (
              p.prosrc ~ 'v_confirmations[[:space:]]*>=[[:space:]]*1'
              OR p.prosrc ~ 'v_confirmations[[:space:]]*>=[[:space:]]*3'
          )
    )
)
SQL
            ;;
        migration_011.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'result_type'
)
AND EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'fight_result_type'
)
SQL
            ;;
        migration_012.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'round_scores' AND column_name = 'notes'
)
AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'round_scores' AND column_name = 'referee_score'
)
AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'round_scores' AND column_name = 'knockdown_red'
)
SQL
            ;;
        migration_013.sql)
            cat <<'SQL'
(
    NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'judge_assignments' AND column_name = 'status'
    )
    OR EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'fn_check_judge_confirmations'
          AND p.prosrc ~ 'v_confirmations[[:space:]]*>=[[:space:]]*3'
    )
)
SQL
            ;;
        migration_014.sql)
            cat <<'SQL'
NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'judge_assignments' AND column_name = 'status'
)
AND NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'assignment_status'
)
SQL
            ;;
        migration_015.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'round_scores' AND column_name = 'deduction_red'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'round_scores' AND column_name = 'final_score_red'
)
SQL
            ;;
        migration_016.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'round_scores'
      AND column_name = 'deduction_red'
      AND data_type = 'smallint'
)
AND EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'round_scores'
      AND con.conname = 'chk_round_deductions'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'official_round_scores' AND column_name = 'deduction_red'
)
SQL
            ;;
        migration_017.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fights' AND column_name = 'result_round'
)
AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'fights'
      AND con.conname = 'chk_fights_dates'
)
SQL
            ;;
        migration_018.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'official_judge_cards' AND c.relkind = 'r'
)
AND EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'official_judge_round_scores' AND c.relkind = 'r'
)
AND EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'assignment_type'
      AND e.enumlabel = 'official'
)
SQL
            ;;
        migration_019.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'fn_calculate_analysis'
      AND p.prosrc LIKE '%official_judge_cards%'
)
AND EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'fn_calculate_judge_consistency'
      AND p.prosrc LIKE '%official_judge_cards%'
)
SQL
            ;;
        migration_020.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'profile_observations' AND c.relkind = 'r'
)
SQL
            ;;
        migration_021.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'round_scores'
      AND con.conname = 'chk_round_scores'
      AND (
          pg_get_constraintdef(con.oid) LIKE '%GREATEST%'
          OR (
              pg_get_constraintdef(con.oid) LIKE '%score_red >= 6%'
              AND pg_get_constraintdef(con.oid) LIKE '%score_blue >= 6%'
          )
      )
)
SQL
            ;;
        migration_022.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'level'
      AND column_default LIKE '%junior%'
)
AND EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'users'
      AND con.conname = 'chk_users_judge_level'
)
SQL
            ;;
        migration_023.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'referee_evaluations' AND column_name = 'positioning_score'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'referee_evaluations' AND column_name = 'vision_comment'
)
AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'referee_evaluations'
      AND column_name = 'score'
      AND is_nullable = 'YES'
)
SQL
            ;;
        migration_024.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'round_scores'
      AND con.conname = 'chk_round_scores'
      AND pg_get_constraintdef(con.oid) LIKE '%score_red >= 6%'
      AND pg_get_constraintdef(con.oid) LIKE '%score_blue >= 6%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%GREATEST%'
)
AND EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'official_round_scores'
      AND con.conname = 'chk_official_round_scores'
      AND pg_get_constraintdef(con.oid) LIKE '%score_red >= 6%'
      AND pg_get_constraintdef(con.oid) LIKE '%score_blue >= 6%'
)
AND EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'official_judge_round_scores'
      AND con.conname = 'official_judge_round_scores_score_red_check'
      AND pg_get_constraintdef(con.oid) LIKE '%score_red >= 6%'
)
SQL
            ;;
        migration_025.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'referee_evaluations'
      AND column_name = 'final_score'
      AND data_type = 'numeric'
      AND numeric_precision = 5
      AND numeric_scale = 2
)
SQL
            ;;
        migration_027.sql)
            cat <<'SQL'
EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'referee_evaluations'
      AND con.conname = 'uq_ref_eval_fight_referee'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) LIKE '%(fight_id, referee_id)%'
)
AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'referee_evaluations'
      AND con.conname = 'uq_ref_eval_fight'
)
SQL
            ;;
        *)
            return 1
            ;;
    esac
}

# Migraciones históricas que no se ejecutan automáticamente porque contienen
# DML potencialmente destructivo. Se registran sólo si su efecto es seguro.
is_manual_migration() {
    case "$1" in
        migrations/002_remove_gustavo_tomas_judge_add_referee.sql)
            return 0
            ;;
        *)
            return 1
            ;;
    esac
}

# Verificación específica de la migración manual histórica. El script original
# busca cualquier usuario cuyo nombre contenga "Gustavo" y, si lo encuentra,
# elimina sus asignaciones, tarjetas, análisis y finalmente el usuario.
# Por eso el estado seguro es: no existe ningún usuario con "Gustavo".
manual_migration_is_safe() {
    local id="$1"
    case "$id" in
        migrations/002_remove_gustavo_tomas_judge_add_referee.sql)
            local users_exists
            users_exists="$("${PSQL[@]}" -tAc "SELECT to_regclass('public.users') IS NOT NULL")"
            if [ "$users_exists" != "t" ]; then
                return 0
            fi
            local unsafe
            unsafe="$("${PSQL[@]}" -tAc "SELECT EXISTS (SELECT 1 FROM public.users WHERE lower(name) LIKE '%gustavo%')")"
            [ "$unsafe" = "f" ]
            ;;
        *)
            return 2
            ;;
    esac
}

#!/usr/bin/env bash
# ============================================================
# WBO Judges Evaluation System — runner de migraciones
# ============================================================
# Uso:
#   ./migrate.sh up                 Reconciliar (si hace falta) y aplicar pendientes
#   ./migrate.sh up --new-db        Bootstrap de una base recién creada con schema.sql
#   ./migrate.sh baseline           Registrar una base existente sin aplicar pendientes
#   ./migrate.sh status             Mostrar estado del registro y de los archivos
#   ./migrate.sh check              Verificar efectos (solo lectura, no modifica nada)
#   ./migrate.sh accept-checksum <id> --confirm [--note "..."]
#                                   Aceptar explícitamente un checksum cambiado
#   ./migrate.sh help
#
# Variables de entorno:
#   DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, DB_PORT
#   MIGRATIONS_DIR (por defecto, el directorio de este script)
#
# Garantías:
#   * psql siempre se ejecuta con ON_ERROR_STOP=1.
#   * Un fallo devuelve código distinto de cero.
#   * Una migración sólo se registra después de ejecutarse y verificar efectos.
#   * Si un archivo registrado cambia de checksum, el runner se detiene.
#   * Las bases existentes se adoptan sólo verificando efectos; nunca se
#     reejecutan todas las migraciones históricas a ciegas.
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$SCRIPT_DIR}"

DB_NAME="${DB_NAME:-wbo_judges}"
DB_USER="${DB_USER:-postgres}"
DB_PASSWORD="${DB_PASSWORD:-postgres}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"

PSQL=(psql -X -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME")
if [ -n "$DB_HOST" ]; then
    PSQL+=(-h "$DB_HOST")
fi
if [ -n "$DB_PORT" ]; then
    PSQL+=(-p "$DB_PORT")
fi
if [ -n "$DB_PASSWORD" ]; then
    export PGPASSWORD="$DB_PASSWORD"
fi

# shellcheck source=migration_checks.sh
source "$SCRIPT_DIR/migration_checks.sh"

registry_table="public.schema_migrations"

flat_migrations=()
for f in "$MIGRATIONS_DIR"/migration_*.sql; do
    [ -e "$f" ] || continue
    flat_migrations+=("$(basename "$f")")
done

manual_migrations=()
for f in "$MIGRATIONS_DIR"/migrations/*.sql; do
    [ -e "$f" ] || continue
    manual_migrations+=("migrations/$(basename "$f")")
done

usage() {
    sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
    echo "ERROR: $*" >&2
    exit 1
}

sql_scalar() {
    "${PSQL[@]}" -tA -c "$1"
}

file_for_id() {
    printf '%s/%s\n' "$MIGRATIONS_DIR" "$1"
}

checksum_of() {
    local file="$1"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$file" | awk '{print $1}'
    elif command -v shasum >/dev/null 2>&1; then
        shasum -a 256 "$file" | awk '{print $1}'
    else
        die "se requiere sha256sum o shasum para calcular checksums"
    fi
}

registry_exists() {
    [ "$(sql_scalar "SELECT to_regclass('$registry_table') IS NOT NULL")" = "t" ]
}

ensure_registry() {
    "${PSQL[@]}" >/dev/null <<'SQL'
SET client_min_messages = warning;

CREATE TABLE IF NOT EXISTS public.schema_migrations (
    migration_id        TEXT PRIMARY KEY,
    filename            TEXT NOT NULL UNIQUE,
    checksum            TEXT NOT NULL,
    applied_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    applied_by          TEXT NOT NULL DEFAULT CURRENT_USER,
    source              TEXT NOT NULL DEFAULT 'applied'
                        CHECK (source IN ('applied', 'baseline', 'detected', 'legacy_verified')),
    note                TEXT,
    checksum_updated_at TIMESTAMPTZ,
    checksum_note       TEXT
);

ALTER TABLE public.schema_migrations
    ADD COLUMN IF NOT EXISTS source              TEXT NOT NULL DEFAULT 'applied',
    ADD COLUMN IF NOT EXISTS note                TEXT,
    ADD COLUMN IF NOT EXISTS checksum_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS checksum_note       TEXT;
SQL
}

is_recorded() {
    local id="$1"
    local found
    found="$("${PSQL[@]}" -tA -v mid="$id" <<'SQL'
SELECT EXISTS (SELECT 1 FROM public.schema_migrations WHERE migration_id = :'mid');
SQL
)"
    [ "$found" = "t" ]
}

any_flat_recorded() {
    [ "$(sql_scalar "SELECT EXISTS (
        SELECT 1 FROM public.schema_migrations WHERE migration_id NOT LIKE 'migrations/%'
    )")" = "t" ]
}

record_migration() {
    local id="$1"
    local source="$2"
    local note="${3:-}"
    local checksum
    checksum="$(checksum_of "$(file_for_id "$id")")"

    "${PSQL[@]}" >/dev/null -v mid="$id" -v fname="$id" -v chk="$checksum" -v src="$source" -v note="$note" <<'SQL'
INSERT INTO public.schema_migrations (migration_id, filename, checksum, source, note)
VALUES (:'mid', :'fname', :'chk', :'src', NULLIF(:'note', ''));
SQL
}

verify_migration() {
    local id="$1"
    local sql result
    if ! sql="$(migration_verify_sql "$id")"; then
        return 2
    fi
    result="$(sql_scalar "SELECT CASE WHEN ($sql) THEN 't' ELSE 'f' END")"
    [ "$result" = "t" ]
}

validate_recorded_checksums() {
    local failures=0
    local id filename recorded current file

    while IFS=$'\t' read -r id filename recorded; do
        [ -n "$id" ] || continue
        file="$(file_for_id "$filename")"
        if [ ! -f "$file" ]; then
            echo "ERROR: migración registrada pero archivo ausente: $filename" >&2
            failures=$((failures + 1))
            continue
        fi
        current="$(checksum_of "$file")"
        if [ "$current" != "$recorded" ]; then
            echo "ERROR: checksum distinto para $id" >&2
            echo "  registrado: $recorded" >&2
            echo "  actual:     $current" >&2
            failures=$((failures + 1))
        fi
    done < <("${PSQL[@]}" -tA -F $'\t' -c \
        "SELECT migration_id, filename, checksum FROM public.schema_migrations ORDER BY migration_id")

    if [ "$failures" -ne 0 ]; then
        echo "" >&2
        echo "Detenido: hay archivos modificados después de registrarse." >&2
        echo "Revisá el cambio. Si los efectos ya están verificados y el cambio es intencional:" >&2
        echo "  $0 accept-checksum <migration_id> --confirm" >&2
        return 1
    fi
}

validate_registry_prefix() {
    local recorded=()
    local id i=0

    while IFS= read -r id; do
        [ -n "$id" ] || continue
        recorded+=("$id")
    done < <("${PSQL[@]}" -tA -c \
        "SELECT migration_id FROM public.schema_migrations
         WHERE migration_id NOT LIKE 'migrations/%'
         ORDER BY migration_id")

    for id in "${flat_migrations[@]}"; do
        if [ "$i" -lt "${#recorded[@]}" ]; then
            if [ "${recorded[$i]}" != "$id" ]; then
                echo "ERROR: el registro no es un prefijo contiguo de migraciones." >&2
                echo "  esperado en posición $((i + 1)): $id" >&2
                echo "  encontrado:                     ${recorded[$i]}" >&2
                echo "No se aplicará nada hasta reconciliar el registro." >&2
                return 1
            fi
            i=$((i + 1))
        else
            break
        fi
    done

    if [ "$i" -ne "${#recorded[@]}" ]; then
        echo "ERROR: hay migraciones registradas que no existen en el directorio." >&2
        return 1
    fi
}

baseline_detect() {
    local prefix_end=-1
    local saw_false=0
    local i=0
    local id rc

    for id in "${flat_migrations[@]}"; do
        if verify_migration "$id"; then
            rc=0
        else
            rc=$?
        fi

        if [ "$rc" -eq 0 ]; then
            if [ "$saw_false" -eq 1 ]; then
                echo "ERROR: estado inconsistente: $id verifica, pero una migración anterior no." >&2
                echo "Revisá manualmente el esquema antes de continuar." >&2
                return 1
            fi
            prefix_end=$i
        elif [ "$rc" -eq 1 ]; then
            saw_false=1
        else
            echo "ERROR: no hay verificador para $id." >&2
            echo "Agregá el verificador en migration_checks.sh antes de continuar." >&2
            return 1
        fi

        i=$((i + 1))
    done

    echo "$prefix_end"
}

record_baseline_prefix() {
    local prefix="$1"
    local idx id
    for ((idx = 0; idx <= prefix; idx++)); do
        id="${flat_migrations[$idx]}"
        if ! is_recorded "$id"; then
            echo "    registrando baseline: $id"
            record_migration "$id" "baseline" "reconciliación de base existente"
        fi
    done
}

reconcile_manual() {
    local id
    for id in "${manual_migrations[@]}"; do
        if is_recorded "$id"; then
            continue
        fi

        if ! is_manual_migration "$id"; then
            echo "ERROR: migración manual sin verificador: $id" >&2
            return 1
        fi

        if manual_migration_is_safe "$id"; then
            echo "    registrando legacy verificado: $id"
            record_migration "$id" "legacy_verified" \
                "efecto verificado; DML destructivo no ejecutado"
        else
            echo "ERROR: no se puede reconciliar la migración manual: $id" >&2
            echo "Contiene DELETE de usuarios y datos asociados, y la base tiene" >&2
            echo "un usuario cuyo nombre contiene 'Gustavo'." >&2
            echo "No se ejecutó. Revisá manualmente si corresponde eliminarlo." >&2
            echo "Después de resolverlo, volvé a ejecutar este script." >&2
            return 1
        fi
    done
}

file_has_transaction_control() {
    local file="$1"
    grep -Eq '^[[:space:]]*(BEGIN|START[[:space:]]+TRANSACTION)[[:space:]]*;' "$file" \
        || grep -Eq '^[[:space:]]*(COMMIT|ROLLBACK)[[:space:]]*;' "$file"
}

run_migration_file() {
    local file="$1"
    if file_has_transaction_control "$file"; then
        # La migración maneja su propia transacción. Se respeta tal cual.
        "${PSQL[@]}" -f "$file"
    else
        # Sin control transaccional explícito: se envuelve completa.
        "${PSQL[@]}" --single-transaction -f "$file"
    fi
}

apply_one() {
    local id="$1"
    local source="$2"
    local note="$3"

    echo "==> Aplicando $id"
    run_migration_file "$(file_for_id "$id")"

    local rc=0
    if verify_migration "$id"; then
        rc=0
    else
        rc=$?
    fi
    if [ "$rc" -ne 0 ]; then
        echo "ERROR: $id se ejecutó, pero la verificación de efectos no pasó." >&2
        echo "No se registró como aplicada. Revisá el estado de la base." >&2
        return 1
    fi

    record_migration "$id" "$source" "$note"
}

apply_pending() {
    local id rc
    local applied=0

    for id in "${flat_migrations[@]}"; do
        if is_recorded "$id"; then
            continue
        fi

        if verify_migration "$id"; then
            rc=0
        else
            rc=$?
        fi

        if [ "$rc" -eq 0 ]; then
            echo "==> Efectos detectados sin registro: $id (se registra, no se reejecuta)"
            record_migration "$id" "detected" "efectos presentes antes de esta ejecución"
            applied=1
            continue
        elif [ "$rc" -eq 2 ]; then
            echo "ERROR: no hay verificador para $id." >&2
            echo "Agregá el verificador en migration_checks.sh antes de continuar." >&2
            return 1
        fi

        apply_one "$id" "applied" ""
        applied=1
    done

    if [ "$applied" -eq 0 ]; then
        echo "No hay migraciones pendientes."
    fi
}

apply_all_new_db() {
    local id
    echo "==> Bootstrap de base nueva: aplicando migraciones en orden"
    for id in "${flat_migrations[@]}"; do
        apply_one "$id" "applied" "bootstrap de base nueva"
    done
    reconcile_manual
}

cmd_up() {
    local new_db=0
    while [ $# -gt 0 ]; do
        case "$1" in
            --new-db) new_db=1 ;;
            *) die "opción desconocida para up: $1" ;;
        esac
        shift
    done

    if [ "$new_db" -eq 1 ]; then
        if registry_exists && any_flat_recorded; then
            die "--new-db no aplica: ya hay migraciones registradas en esta base"
        fi
        ensure_registry
        apply_all_new_db
        return 0
    fi

    if ! registry_exists; then
        echo "No existe registro de migraciones. Iniciando reconciliación..."
        ensure_registry
    fi

    validate_recorded_checksums || return 1
    validate_registry_prefix || return 1

    if ! any_flat_recorded; then
        local prefix
        if ! prefix="$(baseline_detect)"; then
            return 1
        fi

        if [ "$prefix" -lt 0 ]; then
            cat >&2 <<'MSG'
ERROR: no se pudo verificar ninguna migración conocida en esta base.

El runner no va a ejecutar automáticamente todas las migraciones históricas
sobre una base existente sin registro, porque no puede establecer su estado.

Qué revisar:
  * Si la base es nueva y sólo tiene schema.sql, ejecutá:
        ./migrate.sh up --new-db
  * Si la base es existente pero anterior a la migración 002, hacé un backup,
    revisá el esquema manualmente y aplicá las migraciones en orden. Luego
    volvé a ejecutar este script para registrar los efectos verificados.
  * Si la base debería tener migraciones aplicadas, revisá que los archivos
    de migration_checks.sh correspondan a esta versión del proyecto.

No se modificó ningún dato.
MSG
            return 1
        fi

        echo "Base existente detectada hasta ${flat_migrations[$prefix]}."
        record_baseline_prefix "$prefix"
    fi

    reconcile_manual || return 1
    validate_registry_prefix || return 1
    apply_pending
}

cmd_baseline() {
    if [ $# -ne 0 ]; then
        die "baseline no acepta argumentos"
    fi

    ensure_registry
    validate_recorded_checksums || return 1
    validate_registry_prefix || return 1

    if any_flat_recorded; then
        echo "El registro ya contiene migraciones; no se vuelve a baselinar."
        reconcile_manual || return 1
        return 0
    fi

    local prefix
    if ! prefix="$(baseline_detect)"; then
        return 1
    fi

    if [ "$prefix" -lt 0 ]; then
        cat >&2 <<'MSG'
ERROR: no se pudo verificar ninguna migración conocida.
No se registró nada. Revisá el estado de la base y los verificadores.
MSG
        return 1
    fi

    echo "Registrando baseline hasta ${flat_migrations[$prefix]}..."
    record_baseline_prefix "$prefix"
    reconcile_manual || return 1
    echo "Baseline completado. No se aplicaron migraciones pendientes."
}

cmd_status() {
    local registry=0
    if registry_exists; then
        registry=1
        echo "Registro: $registry_table"
    else
        echo "Registro: no existe (base sin adoptar por migrate.sh)"
    fi
    echo ""

    local id file current row recorded source applied state
    for id in "${flat_migrations[@]}" "${manual_migrations[@]}"; do
        file="$(file_for_id "$id")"
        if [ ! -f "$file" ]; then
            printf '%-62s %s\n' "$id" "ARCHIVO AUSENTE"
            continue
        fi
        current="$(checksum_of "$file")"

        if [ "$registry" -eq 1 ]; then
            row="$("${PSQL[@]}" -tA -F $'\t' -v mid="$id" <<'SQL'
SELECT checksum, source, applied_at
FROM public.schema_migrations
WHERE migration_id = :'mid';
SQL
)"
            if [ -n "$row" ]; then
                IFS=$'\t' read -r recorded source applied <<< "$row"
                if [ "$current" = "$recorded" ]; then
                    state="aplicada [$source] $applied"
                else
                    state="CHECKSUM DISTINTO (registrado $recorded)"
                fi
            else
                state="pendiente"
            fi
        else
            state="sin registro"
        fi

        printf '%-62s %s\n' "$id" "$state"
    done

    if [ "$registry" -eq 1 ]; then
        while IFS= read -r id; do
            [ -n "$id" ] || continue
            if [ ! -f "$(file_for_id "$id")" ]; then
                printf '%-62s %s\n' "$id" "REGISTRADA PERO ARCHIVO AUSENTE"
            fi
        done < <("${PSQL[@]}" -tA -c "SELECT migration_id FROM public.schema_migrations ORDER BY migration_id")
    fi
}

cmd_check() {
    echo "Verificación de efectos (solo lectura):"
    local id rc
    for id in "${flat_migrations[@]}"; do
        if verify_migration "$id"; then
            rc=0
        else
            rc=$?
        fi
        case "$rc" in
            0) printf 'OK     %s\n' "$id" ;;
            1) printf 'FALTA  %s\n' "$id" ;;
            *) printf 'ERROR  %s (sin verificador)\n' "$id" ;;
        esac
    done

    for id in "${manual_migrations[@]}"; do
        if manual_migration_is_safe "$id"; then
            printf 'OK     %s (manual segura; no se ejecuta)\n' "$id"
        else
            rc=$?
            if [ "$rc" -eq 2 ]; then
                printf 'ERROR  %s (manual sin verificador)\n' "$id"
            else
                printf 'RIESGO %s (contiene DML destructivo y hay un usuario Gustavo)\n' "$id"
            fi
        fi
    done
}

cmd_accept_checksum() {
    local id=""
    local confirm=0
    local note=""

    while [ $# -gt 0 ]; do
        case "$1" in
            --confirm) confirm=1 ;;
            --note)
                shift
                [ $# -gt 0 ] || die "--note requiere un valor"
                note="$1"
                ;;
            -*) die "opción desconocida: $1" ;;
            *)
                [ -z "$id" ] || die "indicá un solo migration_id"
                id="$1"
                ;;
        esac
        shift
    done

    [ -n "$id" ] || die "uso: $0 accept-checksum <migration_id> --confirm [--note \"...\"]"
    [ "$confirm" -eq 1 ] || die "accept-checksum requiere --confirm"
    registry_exists || die "no existe registro de migraciones"
    is_recorded "$id" || die "la migración no está registrada: $id"

    if is_manual_migration "$id"; then
        if ! manual_migration_is_safe "$id"; then
            die "no se puede aceptar: la migración manual no está en estado seguro"
        fi
    else
        if ! verify_migration "$id"; then
            die "no se puede aceptar: los efectos de la migración no están presentes"
        fi
    fi

    local file current recorded
    file="$(file_for_id "$id")"
    [ -f "$file" ] || die "archivo ausente: $file"
    current="$(checksum_of "$file")"
    recorded="$("${PSQL[@]}" -tA -v mid="$id" <<'SQL'
SELECT checksum FROM public.schema_migrations WHERE migration_id = :'mid';
SQL
)"

    if [ "$current" = "$recorded" ]; then
        echo "El checksum no cambió; no hay nada que aceptar."
        return 0
    fi

    "${PSQL[@]}" >/dev/null -v mid="$id" -v newchk="$current" -v note="$note" <<'SQL'
UPDATE public.schema_migrations
SET checksum = :'newchk',
    checksum_updated_at = NOW(),
    checksum_note = concat_ws(' | ',
        checksum_note,
        format('checksum anterior %s aceptado explícitamente', checksum),
        NULLIF(:'note', ''))
WHERE migration_id = :'mid';
SQL

    echo "Checksum actualizado para $id."
    echo "  anterior: $recorded"
    echo "  actual:   $current"
}

cmd="${1:-up}"
if [ $# -gt 0 ]; then
    shift
fi

case "$cmd" in
    up) cmd_up "$@" ;;
    baseline) cmd_baseline "$@" ;;
    status) cmd_status "$@" ;;
    check) cmd_check "$@" ;;
    accept-checksum) cmd_accept_checksum "$@" ;;
    help|-h|--help) usage ;;
    *)
        usage >&2
        exit 2
        ;;
esac

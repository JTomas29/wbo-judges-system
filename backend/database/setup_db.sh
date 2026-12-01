#!/usr/bin/env bash
# ============================================================
# WBO - Script de instalación de base de datos PostgreSQL
# Uso (con sudo):
#   sudo bash database/setup_db.sh
# ============================================================
set -euo pipefail

DB_NAME="${DB_NAME:-wbo_judges}"
DB_USER="${DB_USER:-postgres}"
DB_PASSWORD="${DB_PASSWORD:-postgres}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
SCHEMA="database/schema.sql"
MIGRATIONS_DIR="database"

cd "$(dirname "$0")/.."

if ! command -v psql >/dev/null 2>&1; then
  echo "ERROR: psql no está instalado. Corré: sudo apt install -y postgresql"
  exit 1
fi

echo "==> Comprobando que PostgreSQL esté corriendo..."
pg_isready -q || { echo "ERROR: PostgreSQL no está activo. Inicialo con: sudo systemctl start postgresql"; exit 1; }

echo "==> Configurando password del usuario '$DB_USER' a '$DB_PASSWORD'..."
run_psql() {
  # Correr psql como el usuario del sistema 'postgres' (autenticación peer)
  if [ "$(id -un)" = "postgres" ]; then
    psql "$@"
  else
    sudo -u postgres psql "$@"
  fi
}

run_psql -c "ALTER USER $DB_USER WITH PASSWORD '$DB_PASSWORD';" >/dev/null 2>&1 || true

echo "==> Creando base de datos '$DB_NAME' si no existe..."
if ! run_psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -qx 1; then
  run_psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DB_NAME;"
fi

MIGRATE_MODE=(up)
if ! run_psql -d "$DB_NAME" -tAc "SELECT to_regclass('public.users') IS NOT NULL" | grep -qx t; then
  echo "==> Aplicando schema.sql..."
  run_psql -v ON_ERROR_STOP=1 --single-transaction -d "$DB_NAME" -f "$SCHEMA"
  MIGRATE_MODE=(up --new-db)
else
  echo "==> Base existente: no se reaplica schema.sql."
fi

echo "==> Aplicando migraciones..."
DB_NAME="$DB_NAME" \
DB_USER="$DB_USER" \
DB_PASSWORD="$DB_PASSWORD" \
DB_HOST="$DB_HOST" \
DB_PORT="$DB_PORT" \
  bash "$MIGRATIONS_DIR/migrate.sh" "${MIGRATE_MODE[@]}"

echo ""
echo "============================================================"
echo " Base de datos '$DB_NAME' lista."
echo " Host $DB_HOST:$DB_PORT, usuario: $DB_USER, password: $DB_PASSWORD"
echo " Recordá crear el backend/.env (mirá .env.example)"
echo " y luego correr el seed:  node src/seed.js"
echo "============================================================"

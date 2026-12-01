# AGENTS.md

Guía rápida para trabajar en este repositorio.

## Cómo arrancar

Requisitos: Node.js y PostgreSQL local escuchando en `127.0.0.1:5432`.

```bash
cd backend && npm run dev
```

En otra terminal:

```bash
cd frontend && npm run dev
```

- Backend: `http://localhost:4000` (recarga automática con `node --watch`).
- Frontend: `http://localhost:5173` (Vite; proxya `/api` a `http://localhost:4000`).
- La configuración del backend sale de `backend/.env` (copiar `backend/.env.example`).
- El frontend usa `VITE_API_URL=/api` (copiar `frontend/.env.example`).

No hacen falta túneles, Docker ni procesos auxiliares para desarrollo.
`backend/docker-compose.yml` es opcional y sólo sirve para levantar PostgreSQL
en Docker; por defecto usa el mismo puerto `5432`.

## Túnel (opcional, no se usa en desarrollo)

Si alguna vez necesitás exponer el backend fuera de tu red, hay un script
aparte que no interviene en `npm run dev`. Requiere tener `cloudflared`
instalado:

```bash
cd backend && npm run tunnel
```

## Verificación rápida

```bash
curl http://localhost:4000/api/health
```

Debe responder `{"status":"ok", ...}`. Si PostgreSQL no está disponible, el
backend lo informa al arrancar y no acepta peticiones.

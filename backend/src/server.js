// ─── server.js — Punto de entrada del backend (arranque del servidor HTTP) ───
// Responsabilidad: cargar la configuración, verificar PostgreSQL y poner a
// escuchar la aplicación Express.

const path = require('path');

// Carga backend/.env sin depender del directorio desde el que se ejecute npm.
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

// Importa la app Express configurada (middlewares + rutas) desde app.js.
const app = require('./app');
const { pool } = require('./config/db');

// Puerto del servidor: lo define la variable PORT del entorno; por defecto 4000.
const PORT = parseInt(process.env.PORT || '4000', 10);
// Mismo host/puerto que usa el pool, para que el mensaje de error sea útil.
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_PORT = process.env.DB_PORT || '5432';

// Cualquier error no capturado se loguea de forma legible. El proceso no debe
// morir en silencio sin dejar rastro de lo ocurrido.
process.on('unhandledRejection', (reason) => {
  console.error('Promesa rechazada no manejada:', reason instanceof Error ? reason.message : reason);
});

process.on('uncaughtException', (err) => {
  console.error('Excepción no capturada:', err?.message || err);
});

// Verifica la conexión a PostgreSQL antes de aceptar peticiones. Así un error
// de credenciales/puerto se ve al arrancar y no como un 500 en el primer login.
const startServer = async () => {
  try {
    await pool.query('SELECT 1');
    console.log(`PostgreSQL conectado en ${DB_HOST}:${DB_PORT}`);
  } catch (err) {
    console.error(`No se pudo conectar a PostgreSQL en ${DB_HOST}:${DB_PORT}`);
    console.error(`Detalle: ${err.message}`);
    console.error('Revisá DB_HOST, DB_PORT y las credenciales en backend/.env');
    process.exit(1);
  }

  // Arranca el servidor HTTP y se queda escuchando peticiones en el puerto indicado.
  const server = app.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
  });

  // Si el puerto ya está ocupado (p. ej. una instancia anterior quedó viva),
  // mostramos un mensaje claro en vez de un stack trace de Node.
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`El puerto ${PORT} ya está en uso. Cerrá el proceso que lo ocupa y volvé a intentar.`);
      process.exit(1);
    }

    console.error(`No se pudo iniciar el servidor en el puerto ${PORT}: ${err.message}`);
    process.exit(1);
  });
};

startServer();

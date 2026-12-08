'use strict';
/**
 * Conexión a la base de datos MySQL / MariaDB.
 * Se usa un "pool" de conexiones del paquete mysql2 (API con promesas).
 */
const mysql = require('mysql2/promise');
const { db } = require('./index');

const pool = mysql.createPool({
  ...db,
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true, // DECIMAL -> Number de JavaScript
  charset: 'utf8mb4',
});

/**
 * Verifica que la base de datos responda.
 * Lanza un error con un mensaje claro si no es posible conectarse.
 */
async function verificarConexion() {
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    if (error.code === 'ECONNREFUSED') {
      error.message = `No se pudo conectar a MySQL en ${db.host}:${db.port}. ¿Está iniciado? (Windows: Start en MySQL de XAMPP · Raspberry Pi: sudo systemctl start mariadb)`;
    } else if (error.code === 'ER_BAD_DB_ERROR') {
      error.message = `La base de datos "${db.database}" no existe. Ejecuta primero: npm run db:init`;
    } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      error.message = 'Usuario o contraseña de MySQL incorrectos. Revisa DB_USER y DB_PASSWORD en el archivo .env';
    }
    throw error;
  }
}

/** Cierra todas las conexiones del pool (al apagar el servidor). */
async function cerrar() {
  await pool.end();
}

module.exports = { pool, verificarConexion, cerrar };

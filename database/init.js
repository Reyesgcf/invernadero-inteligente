'use strict';
/**
 * Script de inicialización de la base de datos.
 * Uso:  npm run db:init
 *
 * Crea la base de datos indicada en .env (DB_NAME), las tablas y los datos
 * iniciales definidos en database/schema.sql.
 */
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { db } = require('../app/config');

async function inicializar() {
  const ruta = path.join(__dirname, 'schema.sql');
  let sql = fs.readFileSync(ruta, 'utf8');

  // Se reemplaza la creación/selección de la BD por la definida en .env
  sql = sql.replace(/CREATE DATABASE[^;]*;\s*USE[^;]*;/i, '');

  const conexion = await mysql.createConnection({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
    multipleStatements: true,
    charset: 'utf8mb4',
  });

  try {
    const nombre = conexion.escapeId(db.database);
    await conexion.query(`CREATE DATABASE IF NOT EXISTS ${nombre} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conexion.query(`USE ${nombre}`);
    await conexion.query(sql);
    console.log(`✔ Base de datos "${db.database}" inicializada correctamente.`);
  } finally {
    await conexion.end();
  }
}

inicializar().catch((error) => {
  if (error.code === 'ECONNREFUSED') {
    console.error(`✖ No se pudo conectar a MySQL en ${db.host}:${db.port}. Windows: inicia MySQL en XAMPP · Raspberry Pi: sudo systemctl start mariadb`);
  } else {
    console.error('✖ Error al inicializar la base de datos:', error.message);
  }
  process.exit(1);
});

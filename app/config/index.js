'use strict';
/**
 * Configuración central de la aplicación.
 * -----------------------------------------
 * Lee las variables del archivo .env (con el soporte nativo de Node.js,
 * process.loadEnvFile) y expone valores por defecto seguros.
 */
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '..', '.env'));
} catch {
  // Sin archivo .env: se usan los valores por defecto definidos abajo.
}

/** Convierte una variable de entorno a número, con valor por defecto. */
function numero(valor, porDefecto) {
  if (valor === undefined || valor === '' || Number.isNaN(Number(valor))) return porDefecto;
  return Number(valor);
}

const apiBase = (process.env.API_BASE_URL || '').trim();

module.exports = Object.freeze({
  puerto: numero(process.env.PORT, 3000),

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: numero(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'invernadero',
  },

  simulacion: {
    intervaloMs: Math.max(500, numero(process.env.SIM_INTERVALO_MS, 2000)),
    cicloDiaMin: Math.max(1, numero(process.env.SIM_CICLO_DIA_MIN, 10)),
    probFalla: Math.min(1, Math.max(0, numero(process.env.SIM_PROB_FALLA, 0.002))),
    retencionDias: Math.max(1, numero(process.env.RETENCION_DIAS, 7)),
  },

  // Datos que se envían a las vistas (front-end)
  front: {
    apiBase,
    pollMs: Math.max(500, numero(process.env.POLL_INTERVALO_MS, 2000)),
  },

  // Etapa 2: si hay API_BASE_URL, el panel consume el servidor emulado en Mockoon
  modoMockoon: apiBase.length > 0,
});

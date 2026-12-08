'use strict';
/**
 * MODELO: Evento
 * ---------------
 * Acceso a la tabla `eventos`: sobrecargas, desconexiones, fallas,
 * alertas de sensores y normalizaciones.
 */
const { pool } = require('../config/database');

const TIPOS_EVENTO = Object.freeze([
  'SOBRECARGA', 'DESCONEXION', 'FALLA', 'ALERTA', 'FUERA_DE_RANGO', 'NORMALIZADO', 'INFO',
]);

const SEVERIDADES = Object.freeze(['INFO', 'ADVERTENCIA', 'CRITICO']);

/** Convierte un registro de la BD al formato público. */
function mapear(f) {
  return {
    id: f.id,
    tipo: f.tipo,
    severidad: f.severidad,
    mensaje: f.mensaje,
    valor: f.valor === null ? null : Number(f.valor),
    atendido: Boolean(f.atendido),
    atendidoEn: f.atendido_en,
    fecha: f.registrado_en,
    sensor: f.sensor_clave ? { clave: f.sensor_clave, nombre: f.sensor_nombre } : null,
    actuador: f.actuador_clave ? { clave: f.actuador_clave, nombre: f.actuador_nombre } : null,
  };
}

class Evento {
  /**
   * Registra un nuevo evento.
   * @returns {Promise<number>} id del evento creado
   */
  static async registrar({ tipo, severidad, mensaje, sensorId = null, actuadorId = null, valor = null }) {
    if (!TIPOS_EVENTO.includes(tipo)) throw new Error(`Tipo de evento no válido: ${tipo}`);
    if (!SEVERIDADES.includes(severidad)) throw new Error(`Severidad no válida: ${severidad}`);
    const [resultado] = await pool.query(
      'INSERT INTO eventos (tipo, severidad, sensor_id, actuador_id, valor, mensaje) VALUES (?, ?, ?, ?, ?, ?)',
      [tipo, severidad, sensorId, actuadorId, valor, mensaje.slice(0, 255)],
    );
    return resultado.insertId;
  }

  /**
   * Lista eventos recientes.
   * @param {{limite?:number, soloPendientes?:boolean}} opciones
   */
  static async obtener({ limite = 50, soloPendientes = false } = {}) {
    const [filas] = await pool.query(
      `SELECT e.*, s.clave AS sensor_clave, s.nombre AS sensor_nombre,
              a.clave AS actuador_clave, a.nombre AS actuador_nombre
         FROM eventos e
         LEFT JOIN sensores s   ON s.id = e.sensor_id
         LEFT JOIN actuadores a ON a.id = e.actuador_id
        WHERE (? = 0 OR e.atendido = 0)
        ORDER BY e.registrado_en DESC, e.id DESC
        LIMIT ?`,
      [soloPendientes ? 1 : 0, limite],
    );
    return filas.map(mapear);
  }

  /** Número de eventos no atendidos (excluye los informativos). */
  static async contarPendientes() {
    const [filas] = await pool.query(
      "SELECT COUNT(*) AS total FROM eventos WHERE atendido = 0 AND severidad <> 'INFO'",
    );
    return Number(filas[0].total);
  }

  /**
   * Marca un evento como atendido.
   * @returns {Promise<boolean>} false si el evento no existe
   */
  static async marcarAtendido(id) {
    const [resultado] = await pool.query(
      'UPDATE eventos SET atendido = 1, atendido_en = COALESCE(atendido_en, NOW()) WHERE id = ?',
      [id],
    );
    return resultado.affectedRows > 0;
  }

  /** Marca todos los eventos pendientes como atendidos. */
  static async marcarTodosAtendidos() {
    const [resultado] = await pool.query('UPDATE eventos SET atendido = 1, atendido_en = NOW() WHERE atendido = 0');
    return resultado.affectedRows;
  }
}

module.exports = { Evento, TIPOS_EVENTO, SEVERIDADES };

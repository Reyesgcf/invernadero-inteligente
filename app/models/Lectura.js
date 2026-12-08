'use strict';
/**
 * MODELO: Lectura
 * ----------------
 * Acceso a la tabla `lecturas` (histórico de valores de los sensores).
 */
const { pool } = require('../config/database');

class Lectura {
  /**
   * Inserta varias lecturas en una sola consulta.
   * @param {{sensorId:number, valor:number|null, estado:string, fecha:Date}[]} lecturas
   */
  static async registrarLote(lecturas) {
    if (!lecturas.length) return;
    const filas = lecturas.map((l) => [l.sensorId, l.valor, l.estado, l.fecha]);
    await pool.query('INSERT INTO lecturas (sensor_id, valor, estado, registrado_en) VALUES ?', [filas]);
  }

  /**
   * Últimas `limite` lecturas de un sensor, en orden cronológico.
   * @returns {Promise<{valor:number|null, estado:string, fecha:Date}[]>}
   */
  static async obtenerPorSensor(sensorId, limite = 60) {
    const [filas] = await pool.query(
      `SELECT valor, estado, registrado_en
         FROM lecturas
        WHERE sensor_id = ?
        ORDER BY registrado_en DESC, id DESC
        LIMIT ?`,
      [sensorId, limite],
    );
    return filas.reverse().map((f) => ({
      valor: f.valor === null ? null : Number(f.valor),
      estado: f.estado,
      fecha: f.registrado_en,
    }));
  }

  /**
   * Última lectura válida (no nula) de cada sensor registrada en los últimos `minutos`.
   * Sirve para que la simulación continúe desde donde se quedó tras un reinicio.
   * @returns {Promise<Map<number, number>>} sensor_id -> valor
   */
  static async obtenerUltimosValores(minutos = 30) {
    const [filas] = await pool.query(
      `SELECT l.sensor_id, l.valor
         FROM lecturas l
         JOIN (SELECT sensor_id, MAX(id) AS id
                 FROM lecturas
                WHERE valor IS NOT NULL AND registrado_en >= NOW(3) - INTERVAL ? MINUTE
                GROUP BY sensor_id) u ON u.id = l.id`,
      [minutos],
    );
    return new Map(filas.map((f) => [f.sensor_id, Number(f.valor)]));
  }

  /**
   * Estadísticas de un sensor en los últimos `minutos`.
   */
  static async obtenerEstadisticas(sensorId, minutos = 60) {
    const [filas] = await pool.query(
      `SELECT MIN(valor) AS minimo,
              MAX(valor) AS maximo,
              AVG(valor) AS promedio,
              COUNT(*)   AS total,
              COALESCE(SUM(estado <> 'OK'), 0) AS fueraDeNormal
         FROM lecturas
        WHERE sensor_id = ?
          AND registrado_en >= NOW(3) - INTERVAL ? MINUTE`,
      [sensorId, minutos],
    );
    const f = filas[0];
    return {
      minutos,
      minimo: f.minimo === null ? null : Number(f.minimo),
      maximo: f.maximo === null ? null : Number(f.maximo),
      promedio: f.promedio === null ? null : Number(f.promedio),
      total: Number(f.total),
      fueraDeNormal: Number(f.fueraDeNormal),
    };
  }

  /** Elimina lecturas más antiguas que `dias` (política de retención). */
  static async eliminarAntiguas(dias) {
    const [resultado] = await pool.query(
      'DELETE FROM lecturas WHERE registrado_en < NOW() - INTERVAL ? DAY',
      [dias],
    );
    return resultado.affectedRows;
  }
}

module.exports = Lectura;

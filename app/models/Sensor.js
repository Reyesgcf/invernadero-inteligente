'use strict';
/**
 * MODELO: Sensor
 * ---------------
 * Representa la hoja de datos (software) de un sensor emulado:
 * unidades, rango físico, valor nominal y límites de operación.
 * También contiene la regla que clasifica una lectura en un estado.
 */
const { pool } = require('../config/database');

/** Estados posibles de una lectura. */
const ESTADOS_SENSOR = Object.freeze({
  OK: 'OK',
  ALERTA: 'ALERTA',
  FUERA_DE_RANGO: 'FUERA_DE_RANGO',
  DESCONECTADO: 'DESCONECTADO',
});

class Sensor {
  /** @param {object} fila Registro de la tabla `sensores`. */
  constructor(fila) {
    this.id = fila.id;
    this.clave = fila.clave;
    this.nombre = fila.nombre;
    this.magnitud = fila.magnitud;
    this.unidad = fila.unidad;
    this.modeloReferencia = fila.modelo_referencia;
    this.interfaz = fila.interfaz;
    this.descripcion = fila.descripcion;
    this.rangoMin = Number(fila.rango_min);
    this.rangoMax = Number(fila.rango_max);
    this.resolucion = Number(fila.resolucion);
    this.precision = fila.precision_txt;
    this.valorNominal = Number(fila.valor_nominal);
    this.normalMin = Number(fila.normal_min);
    this.normalMax = Number(fila.normal_max);
    this.alertaMin = Number(fila.alerta_min);
    this.alertaMax = Number(fila.alerta_max);
    this.decimales = Number(fila.decimales);
  }

  /**
   * Clasifica una lectura según los límites de la hoja de datos.
   * @param {number|null} valor
   * @returns {string} OK | ALERTA | FUERA_DE_RANGO | DESCONECTADO
   */
  evaluarEstado(valor) {
    if (valor === null || valor === undefined || Number.isNaN(valor)) return ESTADOS_SENSOR.DESCONECTADO;
    if (valor >= this.normalMin && valor <= this.normalMax) return ESTADOS_SENSOR.OK;
    if (valor >= this.alertaMin && valor <= this.alertaMax) return ESTADOS_SENSOR.ALERTA;
    return ESTADOS_SENSOR.FUERA_DE_RANGO;
  }

  /** Satura el valor al rango físico del sensor (como un ADC real). */
  limitarAlRango(valor) {
    return Math.min(this.rangoMax, Math.max(this.rangoMin, valor));
  }

  /** Cuantiza el valor a la resolución del sensor. */
  cuantizar(valor) {
    const pasos = Math.round(valor / this.resolucion);
    const factor = 10 ** this.decimales;
    return Math.round(pasos * this.resolucion * factor) / factor;
  }

  /** Representación pública (JSON) de la hoja de datos. */
  toJSON() {
    return {
      id: this.id,
      clave: this.clave,
      nombre: this.nombre,
      magnitud: this.magnitud,
      unidad: this.unidad,
      modeloReferencia: this.modeloReferencia,
      interfaz: this.interfaz,
      descripcion: this.descripcion,
      rango: { min: this.rangoMin, max: this.rangoMax },
      resolucion: this.resolucion,
      precision: this.precision,
      valorNominal: this.valorNominal,
      normal: { min: this.normalMin, max: this.normalMax },
      alerta: { min: this.alertaMin, max: this.alertaMax },
      decimales: this.decimales,
    };
  }

  /** Obtiene todos los sensores activos. */
  static async obtenerTodos() {
    const [filas] = await pool.query('SELECT * FROM sensores WHERE activo = 1 ORDER BY id');
    return filas.map((fila) => new Sensor(fila));
  }

  /** Busca un sensor activo por su clave (ej. "TEMP"). */
  static async obtenerPorClave(clave) {
    const [filas] = await pool.query('SELECT * FROM sensores WHERE clave = ? AND activo = 1', [clave]);
    return filas.length ? new Sensor(filas[0]) : null;
  }
}

module.exports = { Sensor, ESTADOS_SENSOR };

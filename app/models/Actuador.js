'use strict';
/**
 * MODELO: Actuador
 * -----------------
 * Hoja de datos y estado de un actuador emulado (relevador, LED, motor, alarma).
 * Incluye la persistencia de su estado y la bitácora de comandos.
 */
const { pool } = require('../config/database');

const ESTADOS_ACTUADOR = Object.freeze({
  ENCENDIDO: 'ENCENDIDO',
  APAGADO: 'APAGADO',
  FALLA: 'FALLA',
});

const MODOS_ACTUADOR = Object.freeze({
  MANUAL: 'MANUAL',
  AUTOMATICO: 'AUTOMATICO',
});

class Actuador {
  /** @param {object} fila Registro de la tabla `actuadores`. */
  constructor(fila) {
    this.id = fila.id;
    this.clave = fila.clave;
    this.nombre = fila.nombre;
    this.tipo = fila.tipo;
    this.modeloReferencia = fila.modelo_referencia;
    this.interfaz = fila.interfaz;
    this.descripcion = fila.descripcion;
    this.voltajeNominal = Number(fila.voltaje_nominal);
    this.corrienteNominal = Number(fila.corriente_nominal);
    this.regulable = Boolean(fila.regulable);
    this.estado = fila.estado;
    this.nivel = Number(fila.nivel);
    this.modo = fila.modo;
    this.conectado = Boolean(fila.conectado);
    this.actualizadoEn = fila.actualizado_en;
  }

  /** true si el actuador está entregando potencia. */
  get encendido() {
    return this.estado === ESTADOS_ACTUADOR.ENCENDIDO;
  }

  /** Fracción de salida (0 a 1): 1 si es ON/OFF, nivel/100 si es regulable por PWM. */
  get factorSalida() {
    if (!this.encendido) return 0;
    return this.regulable ? this.nivel / 100 : 1;
  }

  /** Corriente que consume en este momento (A). */
  get corrienteA() {
    return this.corrienteNominal * this.factorSalida;
  }

  /** Representación pública (JSON). */
  toJSON() {
    return {
      id: this.id,
      clave: this.clave,
      nombre: this.nombre,
      tipo: this.tipo,
      modeloReferencia: this.modeloReferencia,
      interfaz: this.interfaz,
      descripcion: this.descripcion,
      voltajeNominal: this.voltajeNominal,
      corrienteNominal: this.corrienteNominal,
      potenciaNominal: Math.round(this.voltajeNominal * this.corrienteNominal * 100) / 100,
      regulable: this.regulable,
      estado: this.estado,
      nivel: this.nivel,
      modo: this.modo,
      conectado: this.conectado,
      corrienteA: Math.round(this.corrienteA * 100) / 100,
      actualizadoEn: this.actualizadoEn,
    };
  }

  /** Obtiene todos los actuadores. */
  static async obtenerTodos() {
    const [filas] = await pool.query('SELECT * FROM actuadores ORDER BY id');
    return filas.map((fila) => new Actuador(fila));
  }

  /** Busca un actuador por su clave (ej. "BOMBA"). */
  static async obtenerPorClave(clave) {
    const [filas] = await pool.query('SELECT * FROM actuadores WHERE clave = ?', [clave]);
    return filas.length ? new Actuador(filas[0]) : null;
  }

  /** Guarda el estado actual (estado, nivel, modo, conexión) en la base de datos. */
  static async guardarEstado(actuador) {
    actuador.actualizadoEn = new Date();
    await pool.query(
      'UPDATE actuadores SET estado = ?, nivel = ?, modo = ?, conectado = ?, actualizado_en = ? WHERE id = ?',
      [actuador.estado, actuador.nivel, actuador.modo, actuador.conectado ? 1 : 0, actuador.actualizadoEn, actuador.id],
    );
  }

  /** Registra un comando en la bitácora `comandos_actuador`. */
  static async registrarComando({ actuador, accion, valor = null, origen }) {
    await pool.query(
      `INSERT INTO comandos_actuador
         (actuador_id, accion, valor, estado_resultante, nivel_resultante, modo_resultante, origen)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [actuador.id, accion, valor === null ? null : String(valor), actuador.estado, actuador.nivel, actuador.modo, origen],
    );
  }

  /** Últimos comandos de un actuador. */
  static async obtenerComandos(actuadorId, limite = 10) {
    const [filas] = await pool.query(
      `SELECT accion, valor, estado_resultante AS estado, nivel_resultante AS nivel,
              modo_resultante AS modo, origen, registrado_en AS fecha
         FROM comandos_actuador
        WHERE actuador_id = ?
        ORDER BY registrado_en DESC, id DESC
        LIMIT ?`,
      [actuadorId, limite],
    );
    return filas;
  }
}

module.exports = { Actuador, ESTADOS_ACTUADOR, MODOS_ACTUADOR };

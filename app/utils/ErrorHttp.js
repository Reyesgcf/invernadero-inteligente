'use strict';
/**
 * Error con código de estado HTTP.
 * Los controladores lo lanzan y el manejador de errores de app.js
 * lo convierte en una respuesta JSON { ok: false, error }.
 */
class ErrorHttp extends Error {
  /**
   * @param {number} status  Código HTTP (400, 404, 409, ...)
   * @param {string} mensaje Mensaje legible para el usuario
   */
  constructor(status, mensaje) {
    super(mensaje);
    this.name = 'ErrorHttp';
    this.status = status;
  }
}

module.exports = ErrorHttp;

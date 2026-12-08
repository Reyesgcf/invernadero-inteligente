'use strict';
/**
 * Utilidades numéricas usadas por la simulación y los controladores.
 */

/** Limita un valor al intervalo [min, max]. */
function limitar(valor, min, max) {
  return Math.min(max, Math.max(min, valor));
}

/**
 * Ruido aleatorio con distribución aproximadamente normal (gaussiana)
 * de media 0 y desviación estándar `sigma` (método de Box-Muller).
 * Emula el ruido eléctrico de un sensor real.
 */
function ruido(sigma) {
  const u = 1 - Math.random();
  const v = Math.random();
  return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Redondea a `decimales` cifras decimales. */
function redondear(valor, decimales = 2) {
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}

/**
 * Convierte un parámetro (query string) a entero dentro de un rango.
 * Si no es válido regresa el valor por defecto.
 */
function enteroEnRango(valor, porDefecto, min, max) {
  const n = Number.parseInt(valor, 10);
  if (Number.isNaN(n)) return porDefecto;
  return limitar(n, min, max);
}

module.exports = { limitar, ruido, redondear, enteroEnRango };

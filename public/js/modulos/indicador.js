/**
 * Indicador tipo "gauge" (medio círculo) en SVG.
 * --------------------------------------------------
 * El arco se pinta por zonas (fuera de rango / alerta / normal) a partir
 * de la hoja de datos del sensor, y una aguja marca el valor actual.
 */
import { formatearNumero } from './ui.js';

/** Escala del indicador: límites de alerta ± 25 % (sin salir del rango físico). */
function escala(sensor) {
  const amplitud = sensor.alerta.max - sensor.alerta.min;
  return {
    min: Math.max(sensor.rango.min, sensor.alerta.min - amplitud * 0.25),
    max: Math.min(sensor.rango.max, sensor.alerta.max + amplitud * 0.25),
  };
}

/** Convierte un valor a porcentaje (0–100) de la escala. */
function porcentaje(valor, { min, max }) {
  if (max === min) return 0;
  return Math.min(100, Math.max(0, ((valor - min) / (max - min)) * 100));
}

const ARCO = 'M10 50 A40 40 0 0 1 90 50';

/** Segmento del arco entre dos porcentajes. */
function segmento(desde, hasta, clase) {
  const largo = Math.max(0, hasta - desde);
  return `<path d="${ARCO}" pathLength="100" fill="none" stroke-width="9" class="${clase}"
            stroke-dasharray="${largo} 100" stroke-dashoffset="${-desde}"></path>`;
}

/** Devuelve el marcado SVG del indicador para un sensor. */
export function crearIndicador(sensor) {
  const e = escala(sensor);
  const a1 = porcentaje(sensor.alerta.min, e);
  const a2 = porcentaje(sensor.alerta.max, e);
  const n1 = porcentaje(sensor.normal.min, e);
  const n2 = porcentaje(sensor.normal.max, e);
  const decimales = e.max - e.min >= 100 ? 0 : 1;

  return `
    <svg viewBox="0 0 100 62" class="block h-auto w-full" role="img" aria-label="Indicador de ${sensor.nombre}">
      <path d="${ARCO}" pathLength="100" fill="none" stroke-width="9" class="stroke-red-200"></path>
      ${segmento(a1, a2, 'stroke-amber-200')}
      ${segmento(n1, n2, 'stroke-emerald-300')}
      <line data-aguja x1="50" y1="50" x2="50" y2="17" stroke-width="2.5" stroke-linecap="round"
            class="stroke-slate-700" style="transform-origin: 50px 50px; transform: rotate(-90deg); transition: transform .6s ease"></line>
      <circle cx="50" cy="50" r="3.5" class="fill-slate-700"></circle>
      <text x="10" y="60" text-anchor="middle" font-size="7" class="fill-slate-400">${formatearNumero(e.min, decimales)}</text>
      <text x="90" y="60" text-anchor="middle" font-size="7" class="fill-slate-400">${formatearNumero(e.max, decimales)}</text>
    </svg>`;
}

/** Mueve la aguja al valor indicado (o la oculta si no hay señal). */
export function actualizarIndicador(contenedor, sensor, valor) {
  const aguja = contenedor.querySelector('[data-aguja]');
  if (!aguja) return;
  if (valor === null || valor === undefined) {
    aguja.style.opacity = '0.25';
    return;
  }
  const angulo = -90 + (porcentaje(valor, escala(sensor)) * 180) / 100;
  aguja.style.opacity = '1';
  aguja.style.transform = `rotate(${angulo}deg)`;
}

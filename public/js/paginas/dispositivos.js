/**
 * Página: Hojas de datos
 * Muestra las especificaciones de sensores y actuadores (GET /api/sensores y /api/actuadores).
 */
import { api } from '../modulos/api.js';
import {
  ESTILO_SENSOR, ESTILO_ACTUADOR, NOMBRE_TIPO_ACTUADOR, pintarInsignia, escaparHtml, formatearNumero, mostrarAviso, indicarConexion,
} from '../modulos/ui.js';

const $ = (id) => document.getElementById(id);

/** Lista de definición (dt/dd) en dos columnas. */
function filas(datos) {
  return `
    <dl class="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      ${datos.map(([etiqueta, valor]) => `
        <div class="min-w-0 border-b border-slate-100 pb-2">
          <dt class="text-xs text-slate-500">${escaparHtml(etiqueta)}</dt>
          <dd class="break-words font-medium text-slate-800">${escaparHtml(valor)}</dd>
        </div>`).join('')}
    </dl>`;
}

function hojaSensor(s) {
  const n = (v) => `${formatearNumero(v, s.decimales)} ${s.unidad}`;
  return `
    <article class="tarjeta">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-emerald-700">${escaparHtml(s.clave)}</p>
          <h3 class="text-lg font-semibold leading-snug text-slate-900">${escaparHtml(s.nombre)}</h3>
          <p class="text-sm text-slate-500">${escaparHtml(s.descripcion)}</p>
        </div>
        <span data-estado="${escaparHtml(s.estado)}"></span>
      </div>
      ${filas([
        ['Modelo de referencia', s.modeloReferencia],
        ['Interfaz', s.interfaz],
        ['Magnitud', s.magnitud],
        ['Unidad', s.unidad],
        ['Rango de medición', `${n(s.rango.min)} a ${n(s.rango.max)}`],
        ['Resolución / precisión', `${s.resolucion} ${s.unidad} / ${s.precision}`],
        ['Valor nominal', n(s.valorNominal)],
        ['Rango normal (OK)', `${n(s.normal.min)} a ${n(s.normal.max)}`],
        ['Límites de alerta', `${n(s.alerta.min)} a ${n(s.alerta.max)}`],
        ['Lectura actual', s.valor === null ? 'Sin señal' : n(s.valor)],
      ])}
    </article>`;
}

function hojaActuador(a) {
  return `
    <article class="tarjeta">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-emerald-700">${escaparHtml(a.clave)}</p>
          <h3 class="text-lg font-semibold leading-snug text-slate-900">${escaparHtml(a.nombre)}</h3>
          <p class="text-sm text-slate-500">${escaparHtml(a.descripcion)}</p>
        </div>
        <span data-estado-actuador="${escaparHtml(a.estado)}"></span>
      </div>
      ${filas([
        ['Tipo', NOMBRE_TIPO_ACTUADOR[a.tipo] ?? a.tipo],
        ['Modelo de referencia', a.modeloReferencia],
        ['Interfaz de control', a.interfaz],
        ['Voltaje nominal', `${formatearNumero(a.voltajeNominal, 1)} V`],
        ['Corriente nominal', `${formatearNumero(a.corrienteNominal, 2)} A`],
        ['Potencia nominal', `${formatearNumero(a.potenciaNominal ?? a.voltajeNominal * a.corrienteNominal, 2)} W`],
        ['Control', a.regulable ? 'Regulable 0–100 % (PWM)' : 'Encendido / apagado'],
        ['Estados posibles', 'Encendido, Apagado, Falla'],
        ['Modo actual', a.modo === 'AUTOMATICO' ? 'Automático' : 'Manual'],
        ['Nivel actual', a.regulable ? `${a.nivel} %` : 'No aplica'],
      ])}
    </article>`;
}

async function iniciar() {
  indicarConexion('cargando');
  try {
    const [sensores, actuadores] = await Promise.all([api.sensores(), api.actuadores()]);
    indicarConexion('ok');
    $('hojas-sensores').innerHTML = sensores.map(hojaSensor).join('');
    $('hojas-actuadores').innerHTML = actuadores.map(hojaActuador).join('');
    document.querySelectorAll('[data-estado]').forEach((el) => pintarInsignia(el, ESTILO_SENSOR[el.dataset.estado] ?? ESTILO_SENSOR.DESCONECTADO));
    document.querySelectorAll('[data-estado-actuador]').forEach((el) => pintarInsignia(el, ESTILO_ACTUADOR[el.dataset.estadoActuador] ?? ESTILO_ACTUADOR.APAGADO));
  } catch (error) {
    indicarConexion('error', error.message);
    mostrarAviso(error.message, 'error');
  }
}

iniciar();

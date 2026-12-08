/**
 * Página: Panel de control
 * ------------------------
 * - Consulta GET /api/estado por poleo y actualiza las tarjetas.
 * - Envía comandos a los actuadores (POST /api/actuadores/:clave/comando)
 *   y muestra la confirmación del servidor.
 * - Dibuja la tendencia del sensor seleccionado.
 *
 * Aquí NO se simula nada: toda la lógica de sensores y actuadores vive en el servidor.
 */
import { api, configuracion } from '../modulos/api.js';
import {
  ESTILO_SENSOR, ESTILO_ACTUADOR, ESTILO_SEVERIDAD, NOMBRE_EVENTO, NOMBRE_TIPO_ACTUADOR,
  pintarInsignia, escaparHtml, formatearNumero, formatearHora, mostrarAviso, indicarConexion, iniciarPoleo,
} from '../modulos/ui.js';
import { crearIndicador, actualizarIndicador } from '../modulos/indicador.js';
import { GraficaSensor } from '../modulos/grafica.js';

const $ = (id) => document.getElementById(id);

const estado = {
  construido: false,
  sensores: new Map(),     // clave -> datos del sensor
  actuadores: new Map(),   // clave -> datos del actuador
  pendientes: new Set(),   // actuadores con un comando en curso
  arrastrando: new Set(),  // actuadores cuyo control deslizante está en uso
  sensorGrafica: null,
  grafica: null,
};

const CLASE_TARJETA = 'min-w-0 rounded-xl bg-white p-5 shadow-sm ring-1 transition-shadow';

/* ===================================================================== */
/*  Construcción inicial de las tarjetas                                 */
/* ===================================================================== */

function plantillaSensor(s) {
  return `
    <article data-sensor="${escaparHtml(s.clave)}" class="${CLASE_TARJETA} ring-slate-200">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-semibold leading-snug text-slate-900">${escaparHtml(s.nombre)}</h3>
          <p class="truncate text-xs text-slate-500">${escaparHtml(s.modeloReferencia)} · normal ${formatearNumero(s.normal.min, s.decimales)}–${formatearNumero(s.normal.max, s.decimales)} ${escaparHtml(s.unidad)}</p>
        </div>
        <span data-campo="insignia"></span>
      </div>
      <div class="mt-4 flex items-center gap-4">
        <div data-campo="indicador" class="w-28 shrink-0 sm:w-32">${crearIndicador(s)}</div>
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-baseline gap-x-1.5">
            <span data-campo="valor" class="text-3xl font-bold tabular-nums text-slate-900">—</span>
            <span class="text-sm font-medium text-slate-500">${escaparHtml(s.unidad)}</span>
          </p>
          <p class="mt-1 text-xs text-slate-500">Nominal: ${formatearNumero(s.valorNominal, s.decimales)} ${escaparHtml(s.unidad)}</p>
          <p class="text-xs text-slate-500">Alerta: ${formatearNumero(s.alerta.min, s.decimales)}–${formatearNumero(s.alerta.max, s.decimales)} ${escaparHtml(s.unidad)}</p>
        </div>
      </div>
    </article>`;
}

function plantillaActuador(a) {
  const id = `act-${a.clave}`;
  const controlNivel = a.regulable ? `
      <div class="mt-4">
        <div class="flex items-center justify-between text-sm">
          <label for="${id}-nivel" class="text-slate-600">Nivel (PWM)</label>
          <span data-campo="nivel" class="font-semibold tabular-nums text-slate-800">${a.nivel} %</span>
        </div>
        <input id="${id}-nivel" data-control="nivel" type="range" min="0" max="100" step="5" value="${a.nivel}"
               class="mt-2 w-full accent-emerald-600 disabled:cursor-not-allowed disabled:opacity-50">
      </div>` : '';

  return `
    <article data-actuador="${escaparHtml(a.clave)}" class="${CLASE_TARJETA} ring-slate-200 flex flex-col">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-semibold leading-snug text-slate-900">${escaparHtml(a.nombre)}</h3>
          <p class="text-xs text-slate-500">${escaparHtml(NOMBRE_TIPO_ACTUADOR[a.tipo] ?? a.tipo)} · ${escaparHtml(a.interfaz)}</p>
        </div>
        <span data-campo="insignia"></span>
      </div>

      <div class="mt-4 flex items-center justify-between gap-3">
        <span id="${id}-etq" class="text-sm text-slate-600">Encendido / apagado</span>
        <button type="button" role="switch" aria-checked="false" aria-label="Encender o apagar ${escaparHtml(a.nombre)}" data-control="interruptor"
                class="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full bg-slate-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
          <span data-campo="perilla" class="inline-block h-5 w-5 translate-x-1 rounded-full bg-white shadow transition-transform"></span>
        </button>
      </div>
      ${controlNivel}

      <div class="mt-4 flex items-center justify-between gap-3">
        <label for="${id}-modo" class="text-sm text-slate-600">Modo</label>
        <select id="${id}-modo" data-control="modo" class="campo-select py-1">
          <option value="MANUAL">Manual</option>
          <option value="AUTOMATICO">Automático</option>
        </select>
      </div>

      <button type="button" data-control="reset" class="boton-peligro mt-4 hidden w-full" aria-label="Restablecer falla de ${escaparHtml(a.nombre)}">Restablecer falla</button>

      <div class="mt-auto pt-4">
        <p data-campo="nota" class="min-h-4 text-xs text-slate-500"></p>
        <div class="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>Consumo: <span data-campo="corriente" class="font-semibold tabular-nums text-slate-700">0.00</span> A</span>
          <span data-campo="confirmacion" class="truncate text-right" aria-live="polite"></span>
        </div>
      </div>
    </article>`;
}

function construir(datos) {
  $('lista-sensores').innerHTML = datos.sensores.map(plantillaSensor).join('');
  $('lista-actuadores').innerHTML = datos.actuadores.map(plantillaActuador).join('');

  const selector = $('selector-sensor');
  selector.innerHTML = datos.sensores
    .map((s) => `<option value="${escaparHtml(s.clave)}">${escaparHtml(s.nombre)}</option>`)
    .join('');
  estado.sensorGrafica = datos.sensores[0]?.clave ?? null;
  selector.addEventListener('change', () => {
    estado.sensorGrafica = selector.value;
    actualizarGrafica();
  });

  estado.grafica = new GraficaSensor($('grafica-tendencia'));
  conectarControles();
  estado.construido = true;
}

/* ===================================================================== */
/*  Actualización por poleo                                              */
/* ===================================================================== */

function pintarSensor(s) {
  estado.sensores.set(s.clave, s);
  const tarjeta = document.querySelector(`[data-sensor="${CSS.escape(s.clave)}"]`);
  if (!tarjeta) return;
  const estilo = ESTILO_SENSOR[s.estado] ?? ESTILO_SENSOR.DESCONECTADO;

  tarjeta.className = `${CLASE_TARJETA} ${estilo.tarjeta}`;
  pintarInsignia(tarjeta.querySelector('[data-campo="insignia"]'), estilo);

  const valor = tarjeta.querySelector('[data-campo="valor"]');
  valor.textContent = s.valor === null ? 'Sin señal' : formatearNumero(s.valor, s.decimales);
  valor.className = `text-3xl font-bold tabular-nums ${estilo.valor}`;
  actualizarIndicador(tarjeta.querySelector('[data-campo="indicador"]'), s, s.valor);
}

function pintarActuador(a) {
  estado.actuadores.set(a.clave, a);
  if (estado.pendientes.has(a.clave)) return; // no sobrescribir mientras hay un comando en curso
  const tarjeta = document.querySelector(`[data-actuador="${CSS.escape(a.clave)}"]`);
  if (!tarjeta) return;

  const enFalla = a.estado === 'FALLA';
  const automatico = a.modo === 'AUTOMATICO';
  const encendido = a.estado === 'ENCENDIDO';

  pintarInsignia(tarjeta.querySelector('[data-campo="insignia"]'), ESTILO_ACTUADOR[a.estado] ?? ESTILO_ACTUADOR.APAGADO);

  // Interruptor
  const interruptor = tarjeta.querySelector('[data-control="interruptor"]');
  interruptor.setAttribute('aria-checked', String(encendido));
  interruptor.classList.toggle('bg-emerald-600', encendido);
  interruptor.classList.toggle('bg-slate-300', !encendido);
  const perilla = tarjeta.querySelector('[data-campo="perilla"]');
  perilla.classList.toggle('translate-x-6', encendido);
  perilla.classList.toggle('translate-x-1', !encendido);
  interruptor.disabled = enFalla || automatico;

  // Nivel PWM
  const deslizador = tarjeta.querySelector('[data-control="nivel"]');
  if (deslizador) {
    deslizador.disabled = enFalla || automatico;
    if (!estado.arrastrando.has(a.clave)) {
      deslizador.value = a.nivel;
      tarjeta.querySelector('[data-campo="nivel"]').textContent = `${a.nivel} %`;
    }
  }

  // Modo
  const modo = tarjeta.querySelector('[data-control="modo"]');
  if (document.activeElement !== modo) modo.value = a.modo;
  modo.disabled = enFalla;

  // Restablecer
  const reset = tarjeta.querySelector('[data-control="reset"]');
  reset.classList.toggle('hidden', !enFalla);
  reset.disabled = false;

  // Nota y consumo
  const nota = tarjeta.querySelector('[data-campo="nota"]');
  if (enFalla) nota.textContent = 'Actuador en falla: restablécelo para volver a operarlo.';
  else if (automatico) nota.textContent = 'Controlado automáticamente por el servidor.';
  else nota.textContent = 'Control manual por el operador.';
  nota.className = `min-h-4 text-xs ${enFalla ? 'text-red-600' : 'text-slate-500'}`;
  tarjeta.querySelector('[data-campo="corriente"]').textContent = formatearNumero(a.corrienteA, 2);
}

function pintarResumen(datos) {
  const contar = (e) => datos.sensores.filter((s) => s.estado === e).length;
  $('resumen-ok').textContent = contar('OK');
  $('resumen-alerta').textContent = contar('ALERTA');
  $('resumen-fuera').textContent = contar('FUERA_DE_RANGO') + contar('DESCONECTADO');
  $('resumen-eventos').textContent = datos.resumen?.eventosPendientes ?? '–';
  $('hora-simulada').textContent = datos.simulacion?.horaSimulada ?? '--:--';
  $('ultima-actualizacion').textContent = formatearHora(datos.fecha ?? new Date());
}

function pintarEventos(eventos = []) {
  const lista = $('lista-eventos');
  if (!eventos.length) {
    lista.innerHTML = '<li class="py-3 text-sm text-slate-400">Sin eventos registrados.</li>';
    return;
  }
  lista.innerHTML = eventos.map((e) => {
    const estilo = ESTILO_SEVERIDAD[e.severidad] ?? ESTILO_SEVERIDAD.INFO;
    return `
      <li class="flex gap-3 py-3">
        <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full ${estilo.punto}" aria-hidden="true"></span>
        <div class="min-w-0 flex-1">
          <p class="break-words text-sm text-slate-700">${escaparHtml(e.mensaje)}</p>
          <p class="mt-0.5 text-xs text-slate-400">${formatearHora(e.fecha)} · ${escaparHtml(NOMBRE_EVENTO[e.tipo] ?? e.tipo)}</p>
        </div>
      </li>`;
  }).join('');
}

async function actualizarGrafica() {
  const clave = estado.sensorGrafica;
  if (!clave || !estado.grafica) return;
  try {
    const { sensor, lecturas } = await api.lecturas(clave, 60);
    if (clave === estado.sensorGrafica) estado.grafica.actualizar(sensor, lecturas);
  } catch {
    /* la gráfica se reintenta en el siguiente ciclo */
  }
}

async function sondear() {
  try {
    const datos = await api.estado();
    indicarConexion('ok');
    if (!estado.construido) construir(datos);
    datos.sensores.forEach(pintarSensor);
    datos.actuadores.forEach(pintarActuador);
    pintarResumen(datos);
    pintarEventos(datos.eventosRecientes);
    await actualizarGrafica();
  } catch (error) {
    indicarConexion('error', error.message);
  }
}

/* ===================================================================== */
/*  Comandos a los actuadores                                            */
/* ===================================================================== */

const DESCRIPCION_ACCION = {
  ENCENDER: 'encendido',
  APAGAR: 'apagado',
  NIVEL: 'nivel ajustado',
  MODO: 'modo cambiado',
  RESET: 'falla restablecida',
};

function marcarPendiente(tarjeta, pendiente) {
  tarjeta.setAttribute('aria-busy', String(pendiente));
  tarjeta.querySelectorAll('[data-control]').forEach((c) => { if (pendiente) c.disabled = true; });
  const confirmacion = tarjeta.querySelector('[data-campo="confirmacion"]');
  if (pendiente) {
    confirmacion.className = 'truncate text-right text-slate-500';
    confirmacion.textContent = 'Enviando…';
  }
}

async function enviarComando(clave, accion, valor) {
  const tarjeta = document.querySelector(`[data-actuador="${CSS.escape(clave)}"]`);
  estado.pendientes.add(clave);
  marcarPendiente(tarjeta, true);
  try {
    const respuesta = await api.comando(clave, accion, valor);
    estado.pendientes.delete(clave);
    const anterior = estado.actuadores.get(clave) ?? {};
    const actuador = { ...anterior, ...respuesta.actuador };
    pintarActuador(actuador);

    // Confirmación visual del estado (respuesta del servidor)
    const confirmacion = tarjeta.querySelector('[data-campo="confirmacion"]');
    confirmacion.className = 'truncate text-right font-medium text-emerald-700';
    confirmacion.textContent = `✓ Confirmado ${formatearHora(new Date())}`;
    tarjeta.classList.add('shadow-lg', 'shadow-emerald-500/30');
    setTimeout(() => tarjeta.classList.remove('shadow-lg', 'shadow-emerald-500/30'), 1200);

    const detalle = actuador.regulable && accion === 'NIVEL' ? ` (${actuador.nivel} %)` : '';
    mostrarAviso(`${actuador.nombre}: ${DESCRIPCION_ACCION[accion] ?? accion}${detalle}. Estado: ${ESTILO_ACTUADOR[actuador.estado]?.etiqueta ?? actuador.estado}.`, 'exito');
  } catch (error) {
    estado.pendientes.delete(clave);
    const confirmacion = tarjeta.querySelector('[data-campo="confirmacion"]');
    confirmacion.className = 'truncate text-right font-medium text-red-600';
    confirmacion.textContent = '✕ Rechazado';
    mostrarAviso(error.message, 'error');
    const actual = estado.actuadores.get(clave);
    if (actual) pintarActuador(actual); // regresa los controles al estado real
  } finally {
    tarjeta.setAttribute('aria-busy', 'false');
  }
}

/** Delegación de eventos para todos los controles de actuadores. */
function conectarControles() {
  const contenedor = $('lista-actuadores');

  contenedor.addEventListener('click', (evento) => {
    const control = evento.target.closest('[data-control]');
    if (!control || control.disabled) return;
    const clave = control.closest('[data-actuador]').dataset.actuador;
    const actuador = estado.actuadores.get(clave);
    if (control.dataset.control === 'interruptor') {
      enviarComando(clave, actuador?.estado === 'ENCENDIDO' ? 'APAGAR' : 'ENCENDER');
    } else if (control.dataset.control === 'reset') {
      enviarComando(clave, 'RESET');
    }
  });

  contenedor.addEventListener('input', (evento) => {
    const control = evento.target;
    if (control.dataset.control !== 'nivel') return;
    const tarjeta = control.closest('[data-actuador]');
    estado.arrastrando.add(tarjeta.dataset.actuador);
    tarjeta.querySelector('[data-campo="nivel"]').textContent = `${control.value} %`;
  });

  contenedor.addEventListener('change', (evento) => {
    const control = evento.target;
    const clave = control.closest('[data-actuador]')?.dataset.actuador;
    if (!clave) return;
    if (control.dataset.control === 'nivel') {
      estado.arrastrando.delete(clave);
      enviarComando(clave, 'NIVEL', Number(control.value));
    } else if (control.dataset.control === 'modo') {
      enviarComando(clave, 'MODO', control.value);
    }
  });
}

/* ===================================================================== */
indicarConexion('cargando');
iniciarPoleo(sondear, configuracion.pollMs);

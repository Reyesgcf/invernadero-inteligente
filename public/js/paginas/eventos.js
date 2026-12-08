/**
 * Página: Eventos
 * Lista eventos (GET /api/eventos), permite atenderlos (PATCH) y
 * provocar fallas emuladas para la demostración (POST /api/simulacion/falla).
 */
import { api } from '../modulos/api.js';
import {
  ESTILO_SEVERIDAD, NOMBRE_EVENTO, pintarInsignia, escaparHtml, formatearFechaHora, mostrarAviso, indicarConexion, iniciarPoleo,
} from '../modulos/ui.js';

const $ = (id) => document.getElementById(id);
const INTERVALO_MS = 3000;
const estado = { filtro: 'todos' };

const CLASE_FILTRO_ACTIVO = 'rounded-md px-3 py-1.5 text-sm font-medium bg-emerald-600 text-white shadow-sm';
const CLASE_FILTRO_INACTIVO = 'rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100';

function pintarFiltros() {
  document.querySelectorAll('[data-filtro]').forEach((boton) => {
    const activo = boton.dataset.filtro === estado.filtro;
    boton.className = activo ? CLASE_FILTRO_ACTIVO : CLASE_FILTRO_INACTIVO;
    boton.setAttribute('aria-pressed', String(activo));
  });
}

function dispositivo(e) {
  if (e.sensor) return escaparHtml(e.sensor.nombre);
  if (e.actuador) return escaparHtml(e.actuador.nombre);
  return '<span class="text-slate-400">Sistema</span>';
}

function pintarTabla(eventos) {
  const cuerpo = $('tabla-eventos');
  if (!eventos.length) {
    cuerpo.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">${estado.filtro === 'pendientes' ? 'No hay eventos pendientes.' : 'Sin eventos registrados.'}</td></tr>`;
    return;
  }
  cuerpo.innerHTML = eventos.map((e) => `
    <tr class="${e.atendido ? 'text-slate-400' : 'text-slate-700'} hover:bg-slate-50">
      <td class="whitespace-nowrap px-5 py-3 tabular-nums">${formatearFechaHora(e.fecha)}</td>
      <td class="px-5 py-3"><span data-severidad="${escaparHtml(e.severidad)}"></span></td>
      <td class="whitespace-nowrap px-5 py-3 font-medium">${escaparHtml(NOMBRE_EVENTO[e.tipo] ?? e.tipo)}</td>
      <td class="whitespace-nowrap px-5 py-3">${dispositivo(e)}</td>
      <td class="min-w-[16rem] px-5 py-3">${escaparHtml(e.mensaje)}</td>
      <td class="whitespace-nowrap px-5 py-3 text-right">
        ${e.atendido
          ? '<span class="text-xs font-medium text-slate-400">✓ Atendido</span>'
          : `<button type="button" data-atender="${e.id}" class="rounded-md px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/30 hover:bg-emerald-50">Atender</button>`}
      </td>
    </tr>`).join('');
  cuerpo.querySelectorAll('[data-severidad]').forEach((el) => {
    pintarInsignia(el, ESTILO_SEVERIDAD[el.dataset.severidad] ?? ESTILO_SEVERIDAD.INFO);
  });
}

async function cargar() {
  try {
    const { eventos, pendientes } = await api.eventos(100, estado.filtro === 'pendientes');
    indicarConexion('ok');
    $('contador-pendientes').textContent = pendientes ? `(${pendientes})` : '';
    pintarTabla(eventos);
  } catch (error) {
    indicarConexion('error', error.message);
  }
}

function conectar() {
  document.querySelectorAll('[data-filtro]').forEach((boton) => {
    boton.addEventListener('click', () => {
      estado.filtro = boton.dataset.filtro;
      pintarFiltros();
      cargar();
    });
  });

  $('tabla-eventos').addEventListener('click', async (evento) => {
    const boton = evento.target.closest('[data-atender]');
    if (!boton) return;
    boton.disabled = true;
    try {
      await api.atenderEvento(boton.dataset.atender);
      mostrarAviso('Evento marcado como atendido.', 'exito');
      await cargar();
    } catch (error) {
      boton.disabled = false;
      mostrarAviso(error.message, 'error');
    }
  });

  $('boton-atender-todos').addEventListener('click', async () => {
    try {
      const { atendidos } = await api.atenderTodos();
      mostrarAviso(`${atendidos} evento(s) marcados como atendidos.`, 'exito');
      await cargar();
    } catch (error) {
      mostrarAviso(error.message, 'error');
    }
  });

  document.querySelectorAll('[data-falla]').forEach((boton) => {
    boton.addEventListener('click', async () => {
      boton.disabled = true;
      try {
        const resultado = await api.inyectarFalla(boton.dataset.falla);
        mostrarAviso(resultado.mensaje, 'info');
        setTimeout(cargar, 2500); // espera a que el servidor procese la falla
      } catch (error) {
        mostrarAviso(error.message, 'error');
      } finally {
        boton.disabled = false;
      }
    });
  });
}

indicarConexion('cargando');
pintarFiltros();
conectar();
iniciarPoleo(cargar, INTERVALO_MS);

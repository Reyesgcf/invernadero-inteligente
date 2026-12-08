/**
 * Página: Historial de lecturas
 * Consulta GET /api/sensores/:clave/lecturas y muestra gráfica, estadísticas y tabla.
 */
import { api } from '../modulos/api.js';
import {
  ESTILO_SENSOR, pintarInsignia, escaparHtml, formatearNumero, formatearFechaHora, mostrarAviso, indicarConexion, iniciarPoleo,
} from '../modulos/ui.js';
import { GraficaSensor } from '../modulos/grafica.js';

const $ = (id) => document.getElementById(id);
const INTERVALO_MS = 5000;

const estado = { sensor: null, lecturas: [] };
const grafica = new GraficaSensor($('grafica-historial'));

async function cargarSensores() {
  const sensores = await api.sensores();
  $('filtro-sensor').innerHTML = sensores
    .map((s) => `<option value="${escaparHtml(s.clave)}">${escaparHtml(s.nombre)} (${escaparHtml(s.unidad)})</option>`)
    .join('');
}

function pintarTabla(sensor, lecturas) {
  const cuerpo = $('tabla-lecturas');
  if (!lecturas.length) {
    cuerpo.innerHTML = '<tr><td colspan="3" class="px-5 py-6 text-center text-slate-400">Sin lecturas registradas.</td></tr>';
    return;
  }
  // Más recientes primero
  cuerpo.innerHTML = [...lecturas].reverse().map((l) => `
    <tr class="hover:bg-slate-50">
      <td class="whitespace-nowrap px-5 py-2.5 tabular-nums text-slate-600">${formatearFechaHora(l.fecha)}</td>
      <td class="whitespace-nowrap px-5 py-2.5 text-right font-medium tabular-nums text-slate-900">${l.valor === null ? '—' : `${formatearNumero(l.valor, sensor.decimales)} ${escaparHtml(sensor.unidad)}`}</td>
      <td class="px-5 py-2.5"><span data-estado="${escaparHtml(l.estado)}"></span></td>
    </tr>`).join('');
  cuerpo.querySelectorAll('[data-estado]').forEach((el) => {
    pintarInsignia(el, ESTILO_SENSOR[el.dataset.estado] ?? ESTILO_SENSOR.DESCONECTADO);
  });
  $('total-registros').textContent = `${lecturas.length} lecturas`;
}

function pintarEstadisticas(sensor, lecturas) {
  const valores = lecturas.map((l) => l.valor).filter((v) => v !== null);
  const u = sensor.unidad;
  const fmt = (v) => (v === null ? '—' : `${formatearNumero(v, sensor.decimales)} ${u}`);
  const fuera = lecturas.filter((l) => l.estado !== 'OK').length;
  $('est-minimo').textContent = fmt(valores.length ? Math.min(...valores) : null);
  $('est-maximo').textContent = fmt(valores.length ? Math.max(...valores) : null);
  $('est-promedio').textContent = fmt(valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null);
  $('est-fuera').textContent = lecturas.length ? `${formatearNumero((fuera / lecturas.length) * 100, 1)} %` : '—';
}

async function cargar() {
  const clave = $('filtro-sensor').value;
  if (!clave) return;
  const limite = Number($('filtro-limite').value);
  try {
    const { sensor, lecturas } = await api.lecturas(clave, limite);
    indicarConexion('ok');
    estado.sensor = sensor;
    estado.lecturas = lecturas;
    $('titulo-grafica').textContent = `${sensor.nombre} — ${sensor.modeloReferencia}`;
    grafica.actualizar(sensor, lecturas);
    pintarEstadisticas(sensor, lecturas);
    pintarTabla(sensor, lecturas);
  } catch (error) {
    indicarConexion('error', error.message);
  }
}

function descargarCsv() {
  const { sensor, lecturas } = estado;
  if (!sensor || !lecturas.length) {
    mostrarAviso('No hay lecturas para exportar.', 'info');
    return;
  }
  const filas = [['fecha', 'sensor', `valor_${sensor.unidad}`, 'estado']];
  lecturas.forEach((l) => filas.push([new Date(l.fecha).toISOString(), sensor.clave, l.valor ?? '', l.estado]));
  const csv = filas.map((f) => f.join(',')).join('\r\n');
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  enlace.download = `lecturas_${sensor.clave}_${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.csv`;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}

async function iniciar() {
  indicarConexion('cargando');
  try {
    await cargarSensores();
  } catch (error) {
    indicarConexion('error', error.message);
    mostrarAviso(error.message, 'error');
    return;
  }
  $('filtro-sensor').addEventListener('change', cargar);
  $('filtro-limite').addEventListener('change', cargar);
  $('boton-actualizar').addEventListener('click', cargar);
  $('boton-csv').addEventListener('click', descargarCsv);
  iniciarPoleo(async () => {
    if ($('filtro-auto').checked || !estado.sensor) await cargar();
  }, INTERVALO_MS);
}

iniciar();

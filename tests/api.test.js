'use strict';
/**
 * Pruebas de integración de la API REST (Etapa 3).
 * Requieren el servidor en ejecución con MySQL:  npm start  (en otra terminal)
 * Ejecutar:  npm test
 *
 * Variable opcional: URL_PRUEBAS (por defecto http://localhost:3000)
 * Nota: las pruebas cambian el estado de algunos actuadores y al final
 * los regresan a su configuración inicial.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.URL_PRUEBAS || 'http://localhost:3000';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(ruta, metodo = 'GET', cuerpo) {
  const r = await fetch(`${BASE}/api${ruta}`, {
    method: metodo,
    headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { status: r.status, json: await r.json() };
}
const comando = (clave, accion, valor) => api(`/actuadores/${clave}/comando`, 'POST', { accion, valor });
const actuador = async (clave) => (await api('/estado')).json.datos.actuadores.find((a) => a.clave === clave);

let disponible = true;
test.before(async () => {
  try {
    await fetch(`${BASE}/api/salud`);
  } catch {
    disponible = false;
    return;
  }
  // Estado inicial limpio: ningún actuador en falla
  const { json } = await api('/estado');
  for (const a of json.datos.actuadores) {
    if (a.estado === 'FALLA') await comando(a.clave, 'RESET');
  }
});
const it = (nombre, fn) => test(nombre, async (t) => {
  if (!disponible) return t.skip(`Servidor no disponible en ${BASE} (ejecuta "npm start")`);
  return fn(t);
});

it('GET /api/salud responde que el servidor y el simulador están activos', async () => {
  const { status, json } = await api('/salud');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.datos.simulador, true);
});

it('GET /api/estado devuelve 6 sensores y 4 actuadores con estados válidos', async () => {
  const { json } = await api('/estado');
  const { sensores, actuadores, resumen, simulacion } = json.datos;
  assert.equal(sensores.length, 6);
  assert.equal(actuadores.length, 4);
  for (const s of sensores) {
    assert.ok(['OK', 'ALERTA', 'FUERA_DE_RANGO', 'DESCONECTADO'].includes(s.estado), s.clave);
    if (s.valor !== null) assert.ok(s.valor >= s.rango.min && s.valor <= s.rango.max, `${s.clave} fuera de su rango físico`);
  }
  assert.match(simulacion.horaSimulada, /^\d{2}:\d{2}$/);
  assert.equal(typeof resumen.eventosPendientes, 'number');
});

it('El simulador genera lecturas nuevas en cada ciclo y las guarda en la BD', async () => {
  const antes = (await api('/sensores/TEMP/lecturas?limite=1')).json.datos.lecturas.at(-1).fecha;
  await esperar(2500);
  const despues = (await api('/sensores/TEMP/lecturas?limite=1')).json.datos.lecturas.at(-1).fecha;
  assert.ok(new Date(despues) > new Date(antes));
});

it('GET /api/sensores/:clave/lecturas respeta el límite y el orden cronológico', async () => {
  const { json } = await api('/sensores/HUM/lecturas?limite=5');
  const { lecturas, estadisticas, sensor } = json.datos;
  assert.equal(sensor.clave, 'HUM');
  assert.ok(lecturas.length <= 5 && lecturas.length > 0);
  for (let k = 1; k < lecturas.length; k += 1) assert.ok(new Date(lecturas[k].fecha) >= new Date(lecturas[k - 1].fecha));
  assert.ok(estadisticas.total >= lecturas.length);
});

it('Rutas inexistentes responden 404 en JSON', async () => {
  assert.equal((await api('/sensores/XYZ')).status, 404);
  assert.equal((await comando('XYZ', 'ENCENDER')).status, 404);
  const { status, json } = await api('/no-existe');
  assert.equal(status, 404);
  assert.equal(json.ok, false);
});

it('Comandos a la lámpara LED: modo, encender, nivel y apagar', async () => {
  assert.equal((await comando('LED', 'MODO', 'MANUAL')).status, 200);
  let r = await comando('LED', 'ENCENDER');
  assert.equal(r.json.datos.actuador.estado, 'ENCENDIDO');
  r = await comando('LED', 'NIVEL', 50);
  assert.equal(r.json.datos.actuador.nivel, 50);
  assert.equal(r.json.datos.actuador.corrienteA, 0.35);
  r = await comando('LED', 'APAGAR');
  assert.equal(r.json.datos.actuador.estado, 'APAGADO');
  assert.equal(r.json.datos.actuador.corrienteA, 0);
});

it('Validaciones: acción, nivel y modo inválidos responden 400', async () => {
  assert.equal((await comando('LED', 'VOLAR')).status, 400);
  assert.equal((await comando('LED', 'NIVEL', 150)).status, 400);
  assert.equal((await comando('BOMBA', 'NIVEL', 50)).status, 400); // la bomba no es regulable
  assert.equal((await comando('LED', 'MODO', 'TURBO')).status, 400);
});

it('Un actuador en modo automático rechaza comandos manuales (409)', async () => {
  await comando('BOMBA', 'MODO', 'AUTOMATICO');
  const r = await comando('BOMBA', 'ENCENDER');
  assert.equal(r.status, 409);
  assert.match(r.json.error, /automático/);
});

it('PUT /api/actuadores/:clave actualiza modo y nivel', async () => {
  const r = await api('/actuadores/VENT', 'PUT', { modo: 'MANUAL', nivel: 30 });
  assert.equal(r.status, 200);
  assert.equal(r.json.datos.actuador.modo, 'MANUAL');
  assert.equal(r.json.datos.actuador.nivel, 30);
  assert.equal(r.json.datos.actuador.estado, 'ENCENDIDO');
  await api('/actuadores/VENT', 'PUT', { modo: 'AUTOMATICO' });
});

it('Falla de actuador: queda en FALLA, rechaza comandos y se restablece', async () => {
  await api('/simulacion/falla', 'POST', { tipo: 'FALLA', clave: 'LED' });
  assert.equal((await actuador('LED')).estado, 'FALLA');
  assert.equal((await comando('LED', 'ENCENDER')).status, 409);
  const r = await comando('LED', 'RESET');
  assert.equal(r.json.datos.actuador.estado, 'APAGADO');
  assert.equal(r.json.datos.actuador.conectado, true);
});

it('Sobrecarga: la protección desconecta la bomba y registra el evento', async () => {
  const r = await api('/simulacion/falla', 'POST', { tipo: 'SOBRECARGA', clave: 'BOMBA' });
  assert.equal(r.status, 202);
  await esperar(4500);
  assert.equal((await actuador('BOMBA')).estado, 'FALLA');
  const eventos = (await api('/eventos?limite=10')).json.datos.eventos;
  assert.ok(eventos.some((e) => e.tipo === 'SOBRECARGA' && e.actuador?.clave === 'BOMBA'));
  assert.equal((await comando('BOMBA', 'RESET')).json.datos.actuador.estado, 'APAGADO');
});

it('Desconexión: el sensor queda sin señal y se registra el evento', async () => {
  await api('/simulacion/falla', 'POST', { tipo: 'DESCONEXION', clave: 'SUELO' });
  await esperar(2500);
  const suelo = (await api('/sensores/SUELO')).json.datos;
  assert.equal(suelo.valor, null);
  assert.equal(suelo.estado, 'DESCONECTADO');
  const eventos = (await api('/eventos?limite=10')).json.datos.eventos;
  assert.ok(eventos.some((e) => e.tipo === 'DESCONEXION' && e.sensor?.clave === 'SUELO'));
});

it('Eventos: se pueden atender uno a uno y todos a la vez', async () => {
  const { eventos } = (await api('/eventos?limite=5')).json.datos;
  const r = await api(`/eventos/${eventos[0].id}/atender`, 'PATCH');
  assert.equal(r.json.datos.atendido, true);
  assert.equal((await api('/eventos/999999/atender', 'PATCH')).status, 404);
  await api('/eventos/atender-todos', 'PATCH');
  assert.equal((await api('/eventos?pendientes=1')).json.datos.pendientes, 0);
});

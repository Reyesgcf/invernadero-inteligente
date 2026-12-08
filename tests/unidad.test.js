'use strict';
/**
 * Pruebas unitarias de la capa Modelo (no requieren base de datos).
 * Ejecutar:  npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { Sensor } = require('../app/models/Sensor');
const { Actuador } = require('../app/models/Actuador');
const { limitar, redondear, enteroEnRango, ruido } = require('../app/utils/numeros');

const temperatura = new Sensor({
  id: 1, clave: 'TEMP', nombre: 'Temperatura ambiente', magnitud: 'Temperatura', unidad: '°C',
  modelo_referencia: 'DHT22', interfaz: '1-Wire', descripcion: '',
  rango_min: -40, rango_max: 80, resolucion: 0.1, precision_txt: '±0.5 °C', valor_nominal: 24,
  normal_min: 18, normal_max: 28, alerta_min: 12, alerta_max: 35, decimales: 1,
});

test('Sensor: clasifica las lecturas según su hoja de datos', () => {
  assert.equal(temperatura.evaluarEstado(24), 'OK');
  assert.equal(temperatura.evaluarEstado(18), 'OK');          // límite inferior normal (inclusivo)
  assert.equal(temperatura.evaluarEstado(28), 'OK');          // límite superior normal (inclusivo)
  assert.equal(temperatura.evaluarEstado(30), 'ALERTA');
  assert.equal(temperatura.evaluarEstado(15), 'ALERTA');
  assert.equal(temperatura.evaluarEstado(35.1), 'FUERA_DE_RANGO');
  assert.equal(temperatura.evaluarEstado(5), 'FUERA_DE_RANGO');
  assert.equal(temperatura.evaluarEstado(null), 'DESCONECTADO');
});

test('Sensor: satura al rango físico y cuantiza a la resolución', () => {
  assert.equal(temperatura.limitarAlRango(120), 80);
  assert.equal(temperatura.limitarAlRango(-60), -40);
  assert.equal(temperatura.cuantizar(23.456), 23.5);
});

test('Sensor: la representación JSON expone la hoja de datos', () => {
  const json = temperatura.toJSON();
  assert.deepEqual(json.normal, { min: 18, max: 28 });
  assert.deepEqual(json.alerta, { min: 12, max: 35 });
  assert.equal(json.unidad, '°C');
});

function ventilador(estado, nivel) {
  return new Actuador({
    id: 2, clave: 'VENT', nombre: 'Ventilador', tipo: 'MOTOR', modelo_referencia: '', interfaz: 'PWM',
    descripcion: '', voltaje_nominal: 12, corriente_nominal: 0.55, regulable: 1,
    estado, nivel, modo: 'MANUAL', conectado: 1,
  });
}

test('Actuador: el consumo depende del estado y del nivel PWM', () => {
  assert.equal(ventilador('APAGADO', 100).corrienteA, 0);
  assert.equal(ventilador('ENCENDIDO', 100).corrienteA, 0.55);
  assert.equal(redondear(ventilador('ENCENDIDO', 50).corrienteA, 3), 0.275);
  assert.equal(ventilador('FALLA', 100).corrienteA, 0);
  assert.equal(ventilador('ENCENDIDO', 60).toJSON().potenciaNominal, 6.6);
});

test('Utilidades numéricas', () => {
  assert.equal(limitar(5, 0, 3), 3);
  assert.equal(redondear(1.23456, 2), 1.23);
  assert.equal(enteroEnRango('abc', 60, 1, 100), 60);
  assert.equal(enteroEnRango('5000', 60, 1, 2000), 2000);
  // el ruido gaussiano tiene media cercana a 0
  const n = 5000;
  let suma = 0;
  for (let k = 0; k < n; k += 1) suma += ruido(1);
  assert.ok(Math.abs(suma / n) < 0.1);
});

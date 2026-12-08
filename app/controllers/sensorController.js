'use strict';
/**
 * CONTROLADOR: Sensores
 * ----------------------
 * Endpoints para obtener los valores de los sensores y su histórico.
 */
const simulador = require('../services/simuladorInvernadero');
const Lectura = require('../models/Lectura');
const { enteroEnRango } = require('../utils/numeros');

/** GET /api/sensores — todos los sensores con su última lectura. */
exports.listar = (req, res) => {
  res.json({ ok: true, datos: simulador.obtenerEstado().sensores });
};

/** GET /api/sensores/:clave — un sensor con su última lectura. */
exports.obtener = (req, res) => {
  const sensor = simulador.buscarSensor(req.params.clave);
  res.json({ ok: true, datos: simulador.sensorConLectura(sensor) });
};

/**
 * GET /api/sensores/:clave/lecturas?limite=60&minutos=60
 * Histórico de lecturas y estadísticas del periodo.
 */
exports.lecturas = async (req, res) => {
  const sensor = simulador.buscarSensor(req.params.clave);
  const limite = enteroEnRango(req.query.limite, 60, 1, 2000);
  const minutos = enteroEnRango(req.query.minutos, 60, 1, 10_080);

  const [lecturas, estadisticas] = await Promise.all([
    Lectura.obtenerPorSensor(sensor.id, limite),
    Lectura.obtenerEstadisticas(sensor.id, minutos),
  ]);
  res.json({ ok: true, datos: { sensor: sensor.toJSON(), lecturas, estadisticas } });
};

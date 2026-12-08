'use strict';
/**
 * CONTROLADOR: Sistema
 * ---------------------
 * Estado general del invernadero (endpoint principal de poleo),
 * verificación de salud e inyección de fallas para pruebas.
 */
const simulador = require('../services/simuladorInvernadero');
const { Evento } = require('../models/Evento');

/** GET /api/estado — instantánea de sensores, actuadores y eventos recientes. */
exports.obtenerEstado = async (req, res) => {
  const estado = simulador.obtenerEstado();
  const [eventosRecientes, pendientes] = await Promise.all([
    Evento.obtener({ limite: 6 }),
    Evento.contarPendientes(),
  ]);
  estado.resumen.eventosPendientes = pendientes;
  estado.eventosRecientes = eventosRecientes;
  res.json({ ok: true, datos: estado });
};

/** GET /api/salud — comprobación rápida del servidor. */
exports.salud = (req, res) => {
  res.json({
    ok: true,
    datos: { servidor: 'activo', simulador: simulador.activo, ciclos: simulador.ciclos, fecha: new Date() },
  });
};

/** POST /api/simulacion/falla — body: { tipo, clave? } */
exports.inyectarFalla = async (req, res) => {
  const { tipo, clave } = req.body ?? {};
  const resultado = await simulador.inyectarFalla(String(tipo ?? '').toUpperCase(), clave ? String(clave) : null);
  res.status(202).json({ ok: true, datos: resultado });
};

'use strict';
/**
 * CONTROLADOR: Actuadores
 * ------------------------
 * Endpoints para consultar actuadores, enviarles comandos y actualizar su estado.
 */
const simulador = require('../services/simuladorInvernadero');
const { Actuador } = require('../models/Actuador');
const ErrorHttp = require('../utils/ErrorHttp');

/** GET /api/actuadores */
exports.listar = (req, res) => {
  res.json({ ok: true, datos: simulador.obtenerEstado().actuadores });
};

/** GET /api/actuadores/:clave — incluye los últimos comandos recibidos. */
exports.obtener = async (req, res) => {
  const actuador = simulador.buscarActuador(req.params.clave);
  const comandos = await Actuador.obtenerComandos(actuador.id, 10);
  res.json({ ok: true, datos: { ...actuador.toJSON(), comandos } });
};

/**
 * POST /api/actuadores/:clave/comando
 * body: { "accion": "ENCENDER" | "APAGAR" | "ALTERNAR" | "NIVEL" | "MODO" | "RESET", "valor": ... }
 */
exports.enviarComando = async (req, res) => {
  const { accion, valor } = req.body ?? {};
  const actuador = await simulador.ejecutarComando(req.params.clave, accion, valor, 'USUARIO');
  res.json({
    ok: true,
    datos: {
      mensaje: `${actuador.nombre}: comando ${String(accion).toUpperCase()} aplicado.`,
      actuador: actuador.toJSON(),
    },
  });
};

/**
 * PUT /api/actuadores/:clave — actualiza el estado.
 * body: { "estado"?: "ENCENDIDO"|"APAGADO", "nivel"?: 0-100, "modo"?: "MANUAL"|"AUTOMATICO" }
 */
exports.actualizar = async (req, res) => {
  const { estado, nivel, modo } = req.body ?? {};
  const clave = req.params.clave;
  if (estado === undefined && nivel === undefined && modo === undefined) {
    throw new ErrorHttp(400, 'Indique al menos uno de: estado, nivel, modo.');
  }

  let actuador = simulador.buscarActuador(clave);
  if (modo !== undefined) actuador = await simulador.ejecutarComando(clave, 'MODO', modo, 'USUARIO');
  if (nivel !== undefined) actuador = await simulador.ejecutarComando(clave, 'NIVEL', nivel, 'USUARIO');
  if (estado !== undefined) {
    const acciones = { ENCENDIDO: 'ENCENDER', APAGADO: 'APAGAR' };
    const accion = acciones[String(estado).toUpperCase()];
    if (!accion) throw new ErrorHttp(400, 'El estado debe ser ENCENDIDO o APAGADO.');
    actuador = await simulador.ejecutarComando(clave, accion, null, 'USUARIO');
  }
  res.json({ ok: true, datos: { mensaje: `${actuador.nombre}: estado actualizado.`, actuador: actuador.toJSON() } });
};

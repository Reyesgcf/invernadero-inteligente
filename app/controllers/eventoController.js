'use strict';
/**
 * CONTROLADOR: Eventos
 * ---------------------
 * Consulta y atención de eventos (sobrecarga, desconexión, falla, alertas).
 */
const { Evento } = require('../models/Evento');
const ErrorHttp = require('../utils/ErrorHttp');
const { enteroEnRango } = require('../utils/numeros');

/** GET /api/eventos?limite=50&pendientes=1 */
exports.listar = async (req, res) => {
  const limite = enteroEnRango(req.query.limite, 50, 1, 500);
  const soloPendientes = ['1', 'true', 'si'].includes(String(req.query.pendientes ?? '').toLowerCase());
  const [eventos, pendientes] = await Promise.all([Evento.obtener({ limite, soloPendientes }), Evento.contarPendientes()]);
  res.json({ ok: true, datos: { eventos, pendientes } });
};

/** PATCH /api/eventos/:id/atender */
exports.atender = async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id < 1) throw new ErrorHttp(400, 'Id de evento no válido.');
  const actualizado = await Evento.marcarAtendido(id);
  if (!actualizado) throw new ErrorHttp(404, `No existe el evento ${id}.`);
  res.json({ ok: true, datos: { id, atendido: true } });
};

/** PATCH /api/eventos/atender-todos */
exports.atenderTodos = async (req, res) => {
  const total = await Evento.marcarTodosAtendidos();
  res.json({ ok: true, datos: { atendidos: total } });
};

'use strict';
/**
 * RUTAS DE LA API REST (respuestas JSON)
 * Formato de respuesta:  { ok: true, datos: ... }  |  { ok: false, error: "..." }
 *
 *  GET    /api/estado                       Estado completo (poleo del panel)
 *  GET    /api/salud                        Comprobación del servidor
 *  GET    /api/sensores                     Sensores + última lectura
 *  GET    /api/sensores/:clave              Un sensor
 *  GET    /api/sensores/:clave/lecturas     Histórico (?limite=60&minutos=60)
 *  GET    /api/actuadores                   Actuadores
 *  GET    /api/actuadores/:clave            Un actuador + últimos comandos
 *  POST   /api/actuadores/:clave/comando    Enviar comando { accion, valor }
 *  PUT    /api/actuadores/:clave            Actualizar estado { estado, nivel, modo }
 *  GET    /api/eventos                      Eventos (?limite=50&pendientes=1)
 *  PATCH  /api/eventos/atender-todos        Marcar todos como atendidos
 *  PATCH  /api/eventos/:id/atender          Marcar un evento como atendido
 *  POST   /api/simulacion/falla             Inyectar falla { tipo, clave? }
 */
const { Router } = require('express');
const sistema = require('../controllers/sistemaController');
const sensores = require('../controllers/sensorController');
const actuadores = require('../controllers/actuadorController');
const eventos = require('../controllers/eventoController');

const router = Router();

router.get('/estado', sistema.obtenerEstado);
router.get('/salud', sistema.salud);
router.post('/simulacion/falla', sistema.inyectarFalla);

router.get('/sensores', sensores.listar);
router.get('/sensores/:clave', sensores.obtener);
router.get('/sensores/:clave/lecturas', sensores.lecturas);

router.get('/actuadores', actuadores.listar);
router.get('/actuadores/:clave', actuadores.obtener);
router.post('/actuadores/:clave/comando', actuadores.enviarComando);
router.put('/actuadores/:clave', actuadores.actualizar);

router.get('/eventos', eventos.listar);
router.patch('/eventos/atender-todos', eventos.atenderTodos);
router.patch('/eventos/:id/atender', eventos.atender);

module.exports = router;

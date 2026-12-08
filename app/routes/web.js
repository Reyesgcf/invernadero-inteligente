'use strict';
/**
 * RUTAS WEB (páginas HTML renderizadas con EJS)
 */
const { Router } = require('express');
const vista = require('../controllers/vistaController');

const router = Router();

router.get('/', vista.panel);
router.get('/historial', vista.historial);
router.get('/eventos', vista.eventos);
router.get('/dispositivos', vista.dispositivos);

module.exports = router;

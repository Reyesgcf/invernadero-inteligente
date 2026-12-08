'use strict';
/**
 * Configuración de la aplicación Express (sin iniciar el servidor).
 * Une las capas: Vistas (EJS + Tailwind), Controladores (rutas) y Modelos.
 */
const path = require('node:path');
const express = require('express');
const config = require('./config');
const rutasWeb = require('./routes/web');
const rutasApi = require('./routes/api');

const RAIZ = path.join(__dirname, '..');

function crearApp() {
  const app = express();

  // Motor de plantillas (Vistas)
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.disable('x-powered-by');

  // Middleware
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(RAIZ, 'public')));
  app.use('/vendor/chartjs', express.static(path.join(RAIZ, 'node_modules', 'chart.js', 'dist')));

  // Variables disponibles en todas las vistas
  app.use((req, res, next) => {
    res.locals.config = { apiBase: config.front.apiBase, pollMs: config.front.pollMs };
    res.locals.modoMockoon = config.modoMockoon;
    next();
  });

  // API sin caché: el panel siempre debe recibir datos frescos
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Rutas
  app.use('/', rutasWeb);
  app.use('/api', rutasApi);

  // 404
  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, error: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
  });
  app.use((req, res) => {
    res.status(404).render('error', { titulo: 'Página no encontrada', pagina: '', codigo: 404, mensaje: 'La página que buscas no existe.' });
  });

  // Manejador de errores (Express 5 captura también los errores de funciones async)
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[Error]', err);
    const mensaje = status >= 500 ? 'Error interno del servidor.' : err.message;
    if (req.originalUrl.startsWith('/api')) {
      return res.status(status).json({ ok: false, error: mensaje });
    }
    return res.status(status).render('error', { titulo: 'Error', pagina: '', codigo: status, mensaje });
  });

  return app;
}

module.exports = crearApp;

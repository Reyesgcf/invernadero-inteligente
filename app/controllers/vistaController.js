'use strict';
/**
 * CONTROLADOR: Vistas web
 * ------------------------
 * Solo selecciona la plantilla EJS a mostrar. Los datos los obtiene la
 * vista (ECMAScript en el navegador) por poleo a la API REST, de modo que
 * la misma vista funciona con el servidor real o con Mockoon (Etapa 2).
 */

exports.panel = (req, res) => {
  res.render('panel', { titulo: 'Panel de control', pagina: 'panel', scripts: ['/js/paginas/panel.js'], usaGraficas: true });
};

exports.historial = (req, res) => {
  res.render('historial', { titulo: 'Historial de lecturas', pagina: 'historial', scripts: ['/js/paginas/historial.js'], usaGraficas: true });
};

exports.eventos = (req, res) => {
  res.render('eventos', { titulo: 'Eventos', pagina: 'eventos', scripts: ['/js/paginas/eventos.js'] });
};

exports.dispositivos = (req, res) => {
  res.render('dispositivos', { titulo: 'Hojas de datos', pagina: 'dispositivos', scripts: ['/js/paginas/dispositivos.js'] });
};

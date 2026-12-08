'use strict';
/**
 * Punto de entrada del sistema "Invernadero Inteligente".
 *   npm start   -> compila Tailwind y arranca el servidor
 *   npm run dev -> arranca el servidor y lo reinicia al guardar cambios
 */
const config = require('./app/config');
const crearApp = require('./app/app');
const simulador = require('./app/services/simuladorInvernadero');
const { verificarConexion, cerrar } = require('./app/config/database');
const os = require('node:os');

/** Direcciones IPv4 de la red local (por ejemplo, la IP de la Raspberry Pi). */
function direccionesDeRed() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

async function iniciar() {
  if (config.modoMockoon) {
    console.log(`[Etapa 2] Modo Mockoon: el panel consumirá la API emulada en ${config.front.apiBase}`);
  } else {
    await verificarConexion();
    console.log('[BD] Conexión a MySQL establecida.');
    await simulador.iniciar();
  }

  const app = crearApp();
  // Escucha en todas las interfaces de red (0.0.0.0) para que el panel se pueda
  // abrir desde otra computadora o un teléfono cuando corre en la Raspberry Pi.
  const servidor = app.listen(config.puerto, '0.0.0.0', () => {
    console.log(`\n  Invernadero Inteligente listo en  http://localhost:${config.puerto}`);
    for (const ip of direccionesDeRed()) console.log(`  Desde otro equipo de la red:      http://${ip}:${config.puerto}`);
    console.log('');
  });

  // Apagado ordenado (Ctrl + C)
  const apagar = async () => {
    console.log('\nDeteniendo el servidor...');
    simulador.detener();
    servidor.close();
    if (!config.modoMockoon) await cerrar().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', apagar);
  process.on('SIGTERM', apagar);
}

iniciar().catch((error) => {
  console.error(`\n✖ No se pudo iniciar el sistema: ${error.message}\n`);
  process.exit(1);
});

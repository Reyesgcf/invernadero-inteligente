/**
 * Cliente de la API REST (módulo ECMAScript).
 * ------------------------------------------------
 * Toda la comunicación del navegador con el servidor pasa por aquí.
 * En la Etapa 2 la URL base apunta a Mockoon; en la Etapa 3 al servidor Express.
 */
const CONFIG = window.APP_CONFIG ?? {};
const URL_BASE = String(CONFIG.apiBase ?? '').replace(/\/+$/, '');
const TIEMPO_LIMITE_MS = 8000;

/** Configuración pública para las páginas. */
export const configuracion = Object.freeze({
  pollMs: Number(CONFIG.pollMs) || 2000,
  urlBase: URL_BASE,
});

/**
 * Realiza una petición HTTP y devuelve `datos` de la respuesta { ok, datos }.
 * Lanza un Error con el mensaje del servidor si la respuesta no es correcta.
 */
async function solicitar(ruta, { metodo = 'GET', cuerpo } = {}) {
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_LIMITE_MS);
  try {
    const respuesta = await fetch(`${URL_BASE}/api${ruta}`, {
      method: metodo,
      headers: cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      signal: controlador.signal,
      cache: 'no-store',
    });

    let json = null;
    try {
      json = await respuesta.json();
    } catch {
      /* respuesta sin JSON */
    }
    if (!respuesta.ok || !json || json.ok === false) {
      const error = new Error(json?.error || `Error HTTP ${respuesta.status}`);
      error.status = respuesta.status;
      throw error;
    }
    return json.datos;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('El servidor no respondió a tiempo.');
    if (error instanceof TypeError) throw new Error('No hay conexión con el servidor.');
    throw error;
  } finally {
    clearTimeout(temporizador);
  }
}

const c = encodeURIComponent;

/** Endpoints disponibles. */
export const api = {
  estado: () => solicitar('/estado'),
  sensores: () => solicitar('/sensores'),
  lecturas: (clave, limite = 60, minutos = 60) => solicitar(`/sensores/${c(clave)}/lecturas?limite=${limite}&minutos=${minutos}`),
  actuadores: () => solicitar('/actuadores'),
  comando: (clave, accion, valor) => solicitar(`/actuadores/${c(clave)}/comando`, { metodo: 'POST', cuerpo: { accion, valor } }),
  eventos: (limite = 50, soloPendientes = false) => solicitar(`/eventos?limite=${limite}&pendientes=${soloPendientes ? 1 : 0}`),
  atenderEvento: (id) => solicitar(`/eventos/${c(id)}/atender`, { metodo: 'PATCH' }),
  atenderTodos: () => solicitar('/eventos/atender-todos', { metodo: 'PATCH' }),
  inyectarFalla: (tipo, clave) => solicitar('/simulacion/falla', { metodo: 'POST', cuerpo: { tipo, clave } }),
};

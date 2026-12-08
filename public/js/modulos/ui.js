/**
 * Utilidades de interfaz (módulo ECMAScript).
 * Estilos por estado, formato de números y fechas, avisos e indicador de conexión.
 *
 * NOTA: las clases de Tailwind se escriben completas para que el compilador
 * de Tailwind las detecte (no se deben construir concatenando texto).
 */

/** Estilos por estado de sensor. */
export const ESTILO_SENSOR = {
  OK: {
    etiqueta: 'OK',
    insignia: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    tarjeta: 'ring-slate-200',
    valor: 'text-slate-900',
  },
  ALERTA: {
    etiqueta: 'Alerta',
    insignia: 'bg-amber-50 text-amber-800 ring-amber-600/30',
    tarjeta: 'ring-amber-300',
    valor: 'text-amber-700',
  },
  FUERA_DE_RANGO: {
    etiqueta: 'Fuera de rango',
    insignia: 'bg-red-50 text-red-700 ring-red-600/20',
    tarjeta: 'ring-red-300',
    valor: 'text-red-700',
  },
  DESCONECTADO: {
    etiqueta: 'Sin señal',
    insignia: 'bg-slate-100 text-slate-600 ring-slate-500/20',
    tarjeta: 'ring-slate-300',
    valor: 'text-slate-400',
  },
};

/** Estilos por estado de actuador. */
export const ESTILO_ACTUADOR = {
  ENCENDIDO: { etiqueta: 'Encendido', insignia: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  APAGADO: { etiqueta: 'Apagado', insignia: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
  FALLA: { etiqueta: 'Falla', insignia: 'bg-red-50 text-red-700 ring-red-600/20' },
};

/** Estilos por severidad de evento. */
export const ESTILO_SEVERIDAD = {
  INFO: { etiqueta: 'Info', insignia: 'bg-sky-50 text-sky-700 ring-sky-600/20', punto: 'bg-sky-500' },
  ADVERTENCIA: { etiqueta: 'Advertencia', insignia: 'bg-amber-50 text-amber-800 ring-amber-600/30', punto: 'bg-amber-500' },
  CRITICO: { etiqueta: 'Crítico', insignia: 'bg-red-50 text-red-700 ring-red-600/20', punto: 'bg-red-500' },
};

/** Nombres legibles de tipos de evento. */
export const NOMBRE_EVENTO = {
  SOBRECARGA: 'Sobrecarga',
  DESCONEXION: 'Desconexión',
  FALLA: 'Falla',
  ALERTA: 'Alerta',
  FUERA_DE_RANGO: 'Fuera de rango',
  NORMALIZADO: 'Normalizado',
  INFO: 'Información',
};

export const NOMBRE_TIPO_ACTUADOR = {
  RELEVADOR: 'Relevador',
  LED: 'LED',
  MOTOR: 'Motor',
  ALARMA: 'Alarma',
};

const BASE_INSIGNIA = 'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset';

/** Aplica estilo de insignia a un elemento. */
export function pintarInsignia(elemento, estilo) {
  elemento.className = `${BASE_INSIGNIA} ${estilo.insignia}`;
  elemento.textContent = estilo.etiqueta;
}

/** Escapa texto para insertarlo de forma segura en HTML. */
export function escaparHtml(texto) {
  return String(texto ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Formatea un número con separador de miles y decimales fijos. */
export function formatearNumero(valor, decimales = 1) {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '—';
  return Number(valor).toLocaleString('es-MX', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

/** Hora HH:MM:SS. */
export function formatearHora(fecha) {
  if (!fecha) return '—';
  return new Date(fecha).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

/** Fecha y hora completas. */
export function formatearFechaHora(fecha) {
  if (!fecha) return '—';
  return new Date(fecha).toLocaleString('es-MX', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

/**
 * Muestra un aviso temporal (toast).
 * @param {string} mensaje
 * @param {'exito'|'error'|'info'} tipo
 */
export function mostrarAviso(mensaje, tipo = 'info') {
  const contenedor = document.getElementById('contenedor-avisos');
  if (!contenedor) return;
  const colores = { exito: 'bg-emerald-500', error: 'bg-red-500', info: 'bg-sky-500' };
  const aviso = document.createElement('div');
  aviso.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  aviso.className = 'pointer-events-auto flex items-start gap-3 rounded-lg bg-white p-4 shadow-lg ring-1 ring-slate-200 transition duration-300';
  aviso.innerHTML = `
    <span class="mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${colores[tipo] ?? colores.info}"></span>
    <p class="min-w-0 flex-1 break-words text-sm text-slate-700">${escaparHtml(mensaje)}</p>
    <button type="button" class="-m-1 shrink-0 rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Cerrar aviso">✕</button>`;
  const cerrar = () => {
    aviso.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => aviso.remove(), 300);
  };
  aviso.querySelector('button').addEventListener('click', cerrar);
  contenedor.appendChild(aviso);
  // Máximo 4 avisos visibles
  while (contenedor.children.length > 4) contenedor.firstElementChild.remove();
  setTimeout(cerrar, tipo === 'error' ? 6000 : 4000);
}

/**
 * Actualiza el indicador de conexión del encabezado.
 * @param {'ok'|'error'|'cargando'} estado
 */
export function indicarConexion(estado, detalle = '') {
  const indicador = document.getElementById('indicador-conexion');
  if (!indicador) return;
  const punto = indicador.querySelector('[data-punto]');
  const texto = indicador.querySelector('[data-texto]');
  const estilos = {
    ok: { caja: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', punto: 'bg-emerald-500 animate-pulse', texto: 'En línea' },
    error: { caja: 'bg-red-50 text-red-700 ring-red-600/20', punto: 'bg-red-500', texto: 'Sin conexión' },
    cargando: { caja: 'bg-slate-100 text-slate-600 ring-slate-500/20', punto: 'bg-slate-400', texto: 'Conectando…' },
  };
  const e = estilos[estado] ?? estilos.cargando;
  indicador.className = `${BASE_INSIGNIA} gap-2 ${e.caja}`;
  punto.className = `h-2 w-2 rounded-full ${e.punto}`;
  texto.textContent = e.texto;
  indicador.title = detalle;
}

/**
 * Ejecuta `tarea` periódicamente (poleo) sin encimar peticiones:
 * la siguiente se programa cuando termina la anterior.
 */
export function iniciarPoleo(tarea, intervaloMs) {
  let activo = true;
  const ciclo = async () => {
    if (!activo) return;
    try {
      await tarea();
    } finally {
      if (activo) setTimeout(ciclo, intervaloMs);
    }
  };
  ciclo();
  return () => { activo = false; };
}

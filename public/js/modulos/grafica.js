/**
 * Gráfica de líneas con Chart.js (cargado globalmente como `Chart`).
 * Muestra las lecturas del sensor junto con los límites del rango normal.
 */
import { formatearHora } from './ui.js';

export class GraficaSensor {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    if (typeof window.Chart === 'undefined') {
      canvas.replaceWith(Object.assign(document.createElement('p'), {
        className: 'text-sm text-red-600',
        textContent: 'No se pudo cargar Chart.js. Ejecuta "npm install".',
      }));
      this.grafica = null;
      return;
    }
    this.grafica = new window.Chart(canvas, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Lectura', data: [], borderColor: '#059669', backgroundColor: 'rgba(5,150,105,0.08)',
            fill: true, tension: 0.3, pointRadius: 0, borderWidth: 2, spanGaps: false,
          },
          { label: 'Normal mínimo', data: [], borderColor: '#f59e0b', borderDash: [6, 4], borderWidth: 1, pointRadius: 0, fill: false },
          { label: 'Normal máximo', data: [], borderColor: '#f59e0b', borderDash: [6, 4], borderWidth: 1, pointRadius: 0, fill: false },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false, // el alto lo define el contenedor (evita que se desborde)
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 2, usePointStyle: false } },
        },
        scales: {
          x: { ticks: { maxTicksLimit: 6, maxRotation: 0, autoSkip: true, autoSkipPadding: 16 }, grid: { display: false } },
          y: { title: { display: true, text: '' }, grace: '5%' },
        },
      },
    });
  }

  /**
   * @param {object} sensor   hoja de datos del sensor
   * @param {{valor:number|null, fecha:string}[]} lecturas
   */
  actualizar(sensor, lecturas) {
    if (!this.grafica) return;
    const g = this.grafica;
    g.data.labels = lecturas.map((l) => formatearHora(l.fecha));
    g.data.datasets[0].data = lecturas.map((l) => l.valor);
    g.data.datasets[0].label = `${sensor.nombre} (${sensor.unidad})`;
    g.data.datasets[1].data = lecturas.map(() => sensor.normal.min);
    g.data.datasets[2].data = lecturas.map(() => sensor.normal.max);
    g.options.scales.y.title.text = `${sensor.magnitud} (${sensor.unidad})`;
    // Menos etiquetas de hora en pantallas angostas para que no se encimen
    g.options.scales.x.ticks.maxTicksLimit = g.width < 420 ? 3 : g.width < 640 ? 4 : 6;
    g.update('none');
  }
}

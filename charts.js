// ==========================================================
// charts.js — gráficos del dashboard con Chart.js (global "Chart")
// ==========================================================
import { formatoCOP, formatoCorto } from './util.js';

let dona = null;
let barras = null;

export const chartsDisponibles = () => typeof window.Chart !== 'undefined';

function css(variable) {
  return getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
}

function aplicarTema() {
  const { Chart } = window;
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css('--texto-2');
  Chart.defaults.borderColor = css('--separador');
}

/** Destruye los gráficos (p. ej. al cambiar entre modo claro y oscuro) para que se redibujen con los colores nuevos. */
export function reiniciarGraficos() {
  dona?.destroy(); dona = null;
  barras?.destroy(); barras = null;
}

/**
 * Dona por categoría.
 * @param {HTMLCanvasElement} canvas
 * @param {{id:string,nombre:string,color:string,total:number}[]} datos
 * @param {(id:string)=>void} alTocar
 */
export function dibujarDona(canvas, datos, alTocar) {
  if (!chartsDisponibles()) return;
  aplicarTema();
  const vacio = datos.length === 0;
  const data = {
    labels: vacio ? ['Sin gastos'] : datos.map((d) => d.nombre),
    datasets: [{
      data: vacio ? [1] : datos.map((d) => d.total),
      backgroundColor: vacio ? [css('--card-2')] : datos.map((d) => d.color),
      borderColor: css('--card'),
      borderWidth: 2,
      hoverOffset: 8,
    }],
  };
  if (dona) {
    dona.data = data;
    dona.$ids = datos.map((d) => d.id);
    dona.$vacio = vacio;
    dona.update();
    return;
  }
  dona = new window.Chart(canvas, {
    type: 'doughnut',
    data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '66%',
      layout: { padding: 8 },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: true,
          filter: () => !dona.$vacio,
          callbacks: { label: (ctx) => ` ${ctx.label}: ${formatoCOP(ctx.parsed)}` },
        },
      },
      onClick: (_evt, elementos) => {
        if (dona.$vacio || !elementos.length) return;
        alTocar(dona.$ids[elementos[0].index]);
      },
    },
  });
  dona.$ids = datos.map((d) => d.id);
  dona.$vacio = vacio;
}

/**
 * Barras de los últimos meses: gastado vs. ingreso.
 * @param {HTMLCanvasElement} canvas
 * @param {{etiqueta:string,gastado:number,ingreso:number}[]} meses
 */
export function dibujarBarras(canvas, meses) {
  if (!chartsDisponibles()) return;
  aplicarTema();
  const azul = css('--azul');
  const rojo = css('--rojo');
  const verde = css('--verde');
  const data = {
    labels: meses.map((m) => m.etiqueta),
    datasets: [
      {
        label: 'Gastado',
        data: meses.map((m) => m.gastado),
        // En rojo los meses en que se gastó más de lo que entró
        backgroundColor: meses.map((m) => (m.ingreso > 0 && m.gastado > m.ingreso ? rojo : azul)),
        borderRadius: 5,
        maxBarThickness: 22,
      },
      {
        label: 'Ingreso',
        data: meses.map((m) => m.ingreso),
        backgroundColor: verde + '66',
        borderColor: verde,
        borderWidth: 1.5,
        borderRadius: 5,
        maxBarThickness: 22,
      },
    ],
  };
  if (barras) {
    barras.data = data;
    barras.update();
    return;
  }
  barras = new window.Chart(canvas, {
    type: 'bar',
    data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, ticks: { callback: (v) => formatoCorto(v), maxTicksLimit: 5 } },
      },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 12, usePointStyle: true, pointStyle: 'rectRounded' } },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${formatoCOP(ctx.parsed.y)}` } },
      },
    },
  });
}

// ==========================================================
// app.js — lógica principal de Mis Gastos
// ==========================================================
import { DB } from './db.js';
import * as U from './util.js';
import { dibujarDona, dibujarBarras, chartsDisponibles, reiniciarGraficos } from './charts.js';

const VERSION = '1.1.1';

const CATEGORIAS_DEFECTO = [
  { id: 'vivienda', nombre: 'Vivienda', color: '#5856D6' },
  { id: 'servicios', nombre: 'Servicios', color: '#007AFF' },
  { id: 'comida', nombre: 'Comida', color: '#FF9500' },
  { id: 'transporte', nombre: 'Transporte', color: '#32ADE6' },
  { id: 'deudas', nombre: 'Deudas', color: '#AF52DE' },
  { id: 'educacion', nombre: 'Educación', color: '#A2845E' },
  { id: 'salud', nombre: 'Salud', color: '#FF2D55' },
  { id: 'entretenimiento', nombre: 'Entretenimiento', color: '#00C7BE' },
  { id: 'otros', nombre: 'Otros', color: '#8E8E93' },
].map((c, i) => ({ ...c, orden: i }));
const COLORES_EXTRA = ['#FF6482', '#64D2FF', '#BF5AF2', '#FFB340', '#5E5CE6', '#AC8E68', '#66D4CF', '#DA8FFF'];
const SIN_CATEGORIA = { id: '', nombre: 'Sin categoría', color: '#8E8E93' };

const estado = {
  mes: U.mesActual(),
  tab: 'gastos',
  filtroEstado: 'todos',
  filtroQuincena: 0, // 0 = mes completo, 1 = días 1–15, 2 = días 16–fin
  filtroCategoria: null,
  categorias: [],
  todos: [],        // todos los gastos (para el gráfico de 6 meses)
  meses: new Map(), // id → { id, ingreso, ingreso1, ingreso2 }
  editando: null,   // gasto que se edita en el formulario
  tipoForm: 'variable',
  respaldo: null,   // File preparado para compartir
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// ---------- Datos derivados ----------
const gastosDelMes = () => estado.todos.filter((g) => g.mes === estado.mes);
/** Ingresos [1ª quincena, 2ª quincena]. Los meses guardados antes de las quincenas quedan en la 1ª. */
function ingresosQ(mes = estado.mes) {
  const m = estado.meses.get(mes);
  if (!m) return [0, 0];
  if (m.ingreso1 != null || m.ingreso2 != null) return [m.ingreso1 || 0, m.ingreso2 || 0];
  return [m.ingreso || 0, 0];
}
const ingresoDelMes = (mes = estado.mes) => ingresosQ(mes)[0] + ingresosQ(mes)[1];
/** Quincena de un gasto según su fecha de vencimiento (1: días 1–15, 2: 16–fin). */
function quincenaDe(g) {
  const f = g.fechaVencimiento;
  if (!f) return 1;
  const mesVenc = f.slice(0, 7);
  if (mesVenc !== g.mes) return mesVenc < g.mes ? 1 : 2;
  return Number(f.slice(8, 10)) <= 15 ? 1 : 2;
}
const catPorId = (id) => estado.categorias.find((c) => c.id === id) || SIN_CATEGORIA;
const suma = (lista) => lista.reduce((t, g) => t + (Number(g.monto) || 0), 0);

// ==========================================================
// Inicio
// ==========================================================
async function iniciar() {
  try {
    await DB.abrir();
    await sembrarSiHaceFalta();
    await cargar();
  } catch (err) {
    console.error(err);
    avisar('No se pudo abrir la base de datos', String(err?.message || err));
  }
  conectarEventos();
  registrarServiceWorker();
  $('#versionApp').textContent = `Mis Gastos v${VERSION}`;
}

async function sembrarSiHaceFalta() {
  const [cats, gastos, meses] = await Promise.all([DB.getAll('categorias'), DB.getAll('gastos'), DB.getAll('meses')]);
  if (cats.length || gastos.length || meses.length) return;
  await DB.putMany('categorias', CATEGORIAS_DEFECTO);
  await crearEjemplos();
}

async function crearEjemplos() {
  const mes = U.mesActual();
  const hoy = new Date().getDate();
  const f = (dia) => U.fechaEnMes(mes, dia);
  const ej = (nombre, monto, categoria, tipo, venc, pagado = false) => ({
    id: U.uuid(), nombre, monto, categoria, tipo, mes,
    fechaVencimiento: venc,
    pagado,
    fechaPago: pagado ? U.fechaEnMes(mes, Math.min(Number(venc.slice(8)), hoy)) : null,
    ejemplo: true,
  });
  const gastos = [
    ej('Arriendo', 1500000, 'vivienda', 'fijo', f(5), true),
    ej('Energía y agua', 185000, 'servicios', 'fijo', f(hoy - 2)),
    ej('Internet y celular', 120000, 'servicios', 'fijo', f(hoy + 2)),
    ej('Tarjeta de crédito', 450000, 'deudas', 'fijo', f(hoy + 3)),
    ej('Mercado', 800000, 'comida', 'variable', f(20)),
    ej('Gasolina', 250000, 'transporte', 'variable', f(25)),
    ej('Curso de inglés', 350000, 'educacion', 'fijo', f(10), true),
    ej('Netflix y Spotify', 65000, 'entretenimiento', 'fijo', f(hoy + 8)),
  ];
  await DB.putMany('gastos', gastos);
  await DB.put('meses', { id: mes, ingreso1: 2600000, ingreso2: 2600000, ingreso: 5200000, ejemplo: true });
}

async function cargar() {
  const [categorias, todos, meses] = await Promise.all([DB.getAll('categorias'), DB.getAll('gastos'), DB.getAll('meses')]);
  estado.categorias = categorias.sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999) || a.nombre.localeCompare(b.nombre, 'es'));
  estado.todos = todos;
  estado.meses = new Map(meses.map((m) => [m.id, m]));
  if (estado.filtroCategoria && !categorias.some((c) => c.id === estado.filtroCategoria)) estado.filtroCategoria = null;
  render();
}

// ==========================================================
// Render
// ==========================================================
function render() {
  renderMes();
  if (estado.tab === 'gastos') renderGastos();
  else renderDashboard();
}

function renderMes() {
  const esActual = estado.mes === U.mesActual();
  $('#mesNombre').innerHTML = U.escapar(U.nombreMes(estado.mes)) + (esActual ? '' : '<span class="hoy-pill">Hoy</span>');
  const anterior = U.nombreMes(U.sumarMeses(estado.mes, -1)).toLowerCase();
  $('#btnNuevoMes').innerHTML = `Iniciar nuevo mes<small>Copia los gastos fijos de ${U.escapar(anterior)}</small>`;

  const [q1, q2] = ingresosQ();
  [[$('#ingreso1'), q1], [$('#ingreso2'), q2]].forEach(([input, valor]) => {
    if (document.activeElement !== input) input.value = valor ? U.formatoCOP(valor) : '';
  });
  $('#ingresoTotal').textContent = U.formatoCOP(q1 + q2);
  actualizarBotonIngreso();
  $('#q2Dias').textContent = `días 16–${U.diasDelMes(estado.mes)}`;

  $('#bannerEjemplo').hidden = !estado.todos.some((g) => g.ejemplo);
}

function estadoVencimiento(g) {
  if (g.pagado) return { clase: 'pagado', texto: g.fechaPago ? `Pagado ${U.fechaCorta(g.fechaPago)}` : 'Pagado' };
  if (!g.fechaVencimiento) return { clase: '', texto: 'Sin fecha' };
  const d = U.diasHasta(g.fechaVencimiento);
  if (d < 0) return { clase: 'vencido', texto: d === -1 ? 'Venció ayer' : `Vencido hace ${-d} días` };
  if (d === 0) return { clase: 'por-vencer', texto: 'Vence hoy' };
  if (d === 1) return { clase: 'por-vencer', texto: 'Vence mañana' };
  if (d <= 3) return { clase: 'por-vencer', texto: `Vence en ${d} días` };
  return { clase: '', texto: `Vence ${U.fechaCorta(g.fechaVencimiento)}` };
}

function ordenar(a, b) {
  if (a.pagado !== b.pagado) return a.pagado ? 1 : -1; // pagados al final
  const fa = a.fechaVencimiento || '9999';
  const fb = b.fechaVencimiento || '9999';
  return fa.localeCompare(fb) || b.monto - a.monto;
}

function renderGastos() {
  const delMes = gastosDelMes();
  const total = suma(delMes);
  const pagado = suma(delMes.filter((g) => g.pagado));
  $('#resumenMini').innerHTML = delMes.length
    ? `Gastos <b>${U.formatoCOP(total)}</b> · Pendiente <b>${U.formatoCOP(total - pagado)}</b>`
    : 'Sin gastos este mes';

  // Resumen por quincena
  ingresosQ().forEach((ingQ, i) => {
    const gastosQ = suma(delMes.filter((g) => quincenaDe(g) === i + 1));
    const saldoQ = ingQ - gastosQ;
    $(`#q${i + 1}Detalle`).innerHTML = `Gastos <b>${U.formatoCOP(gastosQ)}</b><br>Saldo <b class="${saldoQ < 0 ? 'rojo' : ''}">${U.formatoCOP(saldoQ)}</b>`;
  });

  // Filtros
  $$('#filtroEstado button').forEach((b) => b.classList.toggle('activo', b.dataset.estado === estado.filtroEstado));
  $$('#filtroQuincena button').forEach((b) => b.classList.toggle('activo', Number(b.dataset.q) === estado.filtroQuincena));
  const chips = [`<button class="chip ${estado.filtroCategoria ? '' : 'activo'}" data-cat="">Todas</button>`]
    .concat(estado.categorias.map((c) => `<button class="chip ${estado.filtroCategoria === c.id ? 'activo' : ''}" data-cat="${U.escapar(c.id)}"><span class="punto" style="background:${U.escapar(c.color)}"></span>${U.escapar(c.nombre)}</button>`));
  $('#filtroCategoria').innerHTML = chips.join('');

  const lista = delMes
    .filter((g) => estado.filtroEstado === 'todos' || (estado.filtroEstado === 'pagados' ? g.pagado : !g.pagado))
    .filter((g) => !estado.filtroCategoria || g.categoria === estado.filtroCategoria)
    .filter((g) => !estado.filtroQuincena || quincenaDe(g) === estado.filtroQuincena)
    .sort(ordenar);

  $('#listaGastos').innerHTML = lista.map(filaHTML).join('');

  const vacio = lista.length === 0;
  $('#vacio').hidden = !vacio;
  if (vacio) {
    $('#vacioTexto').textContent = delMes.length
      ? 'Ningún gasto coincide con los filtros.'
      : 'Toca + para agregar uno o usa “Iniciar nuevo mes”.';
  }
}

const ICONO_CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function filaHTML(g) {
  const cat = catPorId(g.categoria);
  const ev = estadoVencimiento(g);
  const claseFila = g.pagado ? 'pagado' : ev.clase;
  return `
  <li class="fila-wrap" data-id="${U.escapar(g.id)}">
    <div class="fila-borrar"><button data-borrar="${U.escapar(g.id)}">Eliminar</button></div>
    <div class="fila ${claseFila}" data-id="${U.escapar(g.id)}">
      <button class="check" role="checkbox" aria-checked="${g.pagado}" aria-label="Marcar ${U.escapar(g.nombre)} como pagado"><span>${ICONO_CHECK}</span></button>
      <div class="fila-info">
        <div class="fila-nombre">${U.escapar(g.nombre)}${g.tipo === 'fijo' ? ' <span class="badge">Fijo</span>' : ''}</div>
        <div class="fila-meta">
          <span class="punto" style="background:${U.escapar(cat.color)}"></span>${U.escapar(cat.nombre)} ·
          <span class="estado ${ev.clase}">${ev.texto}</span>
        </div>
      </div>
      <div class="fila-monto">${U.formatoCOP(g.monto)}</div>
    </div>
  </li>`;
}

function renderDashboard() {
  const delMes = gastosDelMes();
  const ingreso = ingresoDelMes();
  const total = suma(delMes);
  const pagado = suma(delMes.filter((g) => g.pagado));
  const pendiente = total - pagado;
  const saldo = ingreso - total;

  $('#tIngreso').textContent = U.formatoCOP(ingreso);
  $('#tTotal').textContent = U.formatoCOP(total);
  $('#tPagado').textContent = U.formatoCOP(pagado);
  $('#tPendiente').textContent = U.formatoCOP(pendiente);
  $('#tSaldo').textContent = U.formatoCOP(saldo);
  $('#tSaldo').classList.toggle('rojo', saldo < 0);
  $('#tSaldo').classList.toggle('verde', saldo >= 0);
  $('#tSaldoSub').textContent = `Ingreso − total de gastos. Hoy te quedan ${U.formatoCOP(ingreso - pagado)} (ingreso − pagado).`;

  // Por quincena
  const dias = U.diasDelMes(estado.mes);
  $('#qDash').innerHTML = ingresosQ().map((ingQ, i) => {
    const gq = delMes.filter((g) => quincenaDe(g) === i + 1);
    const totalQ = suma(gq);
    const pagadoQ = suma(gq.filter((g) => g.pagado));
    const saldoQ = ingQ - totalQ;
    const pctQ = totalQ ? Math.round((pagadoQ / totalQ) * 100) : 0;
    return `<div class="q-col">
      <h3>${i + 1}ª quincena <small>${i ? `16–${dias}` : '1–15'}</small></h3>
      <div class="q-fila"><span>Ingreso</span><span class="verde">${U.formatoCOP(ingQ)}</span></div>
      <div class="q-fila"><span>Gastos</span><span>${U.formatoCOP(totalQ)}</span></div>
      <div class="q-fila"><span>Pagado</span><span>${U.formatoCOP(pagadoQ)}</span></div>
      <div class="q-fila"><span>Pendiente</span><span class="naranja">${U.formatoCOP(totalQ - pagadoQ)}</span></div>
      <div class="q-fila saldo"><span>Saldo</span><span class="${saldoQ < 0 ? 'rojo' : 'verde'}">${U.formatoCOP(saldoQ)}</span></div>
      <div class="q-barra" title="${pctQ}% pagado"><div style="width:${pctQ}%"></div></div>
    </div>`;
  }).join('');

  const pct = total ? Math.round((pagado / total) * 100) : 0;
  const nPagados = delMes.filter((g) => g.pagado).length;
  $('#progresoPct').textContent = `${pct}%`;
  $('#progresoRelleno').style.width = `${pct}%`;
  $('#progresoBar').setAttribute('aria-valuenow', String(pct));
  $('#progresoTexto').textContent = delMes.length
    ? `${nPagados} de ${delMes.length} gastos pagados · faltan ${U.formatoCOP(pendiente)}`
    : 'Aún no hay gastos este mes';

  // Dona por categoría
  const porCat = new Map();
  delMes.forEach((g) => porCat.set(g.categoria, (porCat.get(g.categoria) || 0) + g.monto));
  const datosDona = [...porCat.entries()]
    .map(([id, totalCat]) => ({ ...catPorId(id), id, total: totalCat }))
    .sort((a, b) => b.total - a.total);
  $('#donaCentro').innerHTML = `<div>Total<b>${U.formatoCOP(total)}</b></div>`;
  $('#leyendaDona').innerHTML = datosDona.map((d) => `
    <li><button data-cat="${U.escapar(d.id)}">
      <span class="punto" style="background:${U.escapar(d.color)}"></span>
      <span class="l-nombre">${U.escapar(d.nombre)}</span>
      <span class="l-pct">${total ? Math.round((d.total / total) * 100) : 0}%</span>
      <span class="l-monto">${U.formatoCOP(d.total)}</span>
    </button></li>`).join('');

  // Últimos 6 meses
  const meses6 = Array.from({ length: 6 }, (_, i) => U.sumarMeses(estado.mes, i - 5)).map((m) => ({
    etiqueta: U.etiquetaMesCorta(m),
    gastado: suma(estado.todos.filter((g) => g.mes === m)),
    ingreso: ingresoDelMes(m),
  }));

  // Top 5
  const top = [...delMes].sort((a, b) => b.monto - a.monto).slice(0, 5);
  $('#top5').innerHTML = top.length
    ? top.map((g) => `<li data-id="${U.escapar(g.id)}"><span class="punto" style="background:${U.escapar(catPorId(g.categoria).color)}"></span><span class="tp-nombre">${U.escapar(g.nombre)}</span><span class="tp-monto">${U.formatoCOP(g.monto)}</span></li>`).join('')
    : '<li class="vacio-li t-sub">Sin gastos este mes</li>';

  const hayCharts = chartsDisponibles();
  $('#sinCharts').hidden = hayCharts;
  $('#graficoDona').parentElement.hidden = !hayCharts;
  $('#graficoBarras').closest('.card').hidden = !hayCharts;
  if (hayCharts) {
    dibujarDona($('#graficoDona'), datosDona, filtrarPorCategoria);
    dibujarBarras($('#graficoBarras'), meses6);
  }
}

// ==========================================================
// Acciones
// ==========================================================
async function cambiarTab(tab) {
  document.activeElement?.blur?.();
  await guardarIngreso({ silencioso: true });
  estado.tab = tab;
  $$('.tab').forEach((t) => t.classList.toggle('activo', t.dataset.tab === tab));
  $('#vistaGastos').hidden = tab !== 'gastos';
  $('#vistaDashboard').hidden = tab !== 'dashboard';
  $('#titulo').textContent = tab === 'gastos' ? 'Gastos' : 'Dashboard';
  window.scrollTo({ top: 0 });
  render();
}

function filtrarPorCategoria(id) {
  estado.filtroCategoria = id;
  cambiarTab('gastos');
  toast(`Mostrando: ${catPorId(id).nombre}`);
}

async function cambiarMes(delta) {
  document.activeElement?.blur?.();
  await guardarIngreso({ silencioso: true });
  estado.mes = delta === 0 ? U.mesActual() : U.sumarMeses(estado.mes, delta);
  render();
}

/** ¿Hay valores escritos en los campos de ingreso que aún no se guardaron? */
function ingresoSinGuardar() {
  const [a1, a2] = ingresosQ();
  return U.parseMonto($('#ingreso1').value) !== a1 || U.parseMonto($('#ingreso2').value) !== a2;
}

function actualizarBotonIngreso() {
  const btn = $('#btnGuardarIngreso');
  const pendiente = ingresoSinGuardar();
  btn.disabled = !pendiente;
  btn.textContent = pendiente ? 'Guardar ingresos' : 'Ingresos guardados ✓';
}

let guardandoIngreso = null;
/** Guarda los ingresos de las dos quincenas del mes que se está viendo. */
async function guardarIngreso({ silencioso = false } = {}) {
  if (guardandoIngreso) await guardandoIngreso; // evita guardados dobles (blur + toque en el botón)
  if (!ingresoSinGuardar()) return false;
  const mes = estado.mes;
  const ingreso1 = U.parseMonto($('#ingreso1').value);
  const ingreso2 = U.parseMonto($('#ingreso2').value);
  // al editarlo deja de ser "de ejemplo"; "ingreso" se guarda como total para compatibilidad
  const registro = { id: mes, ingreso1, ingreso2, ingreso: ingreso1 + ingreso2 };
  guardandoIngreso = DB.put('meses', registro);
  try {
    await guardandoIngreso;
  } catch (err) {
    console.error(err);
    avisar('No se pudo guardar', 'Intenta de nuevo. Si el problema sigue, cierra y abre la app.');
    return false;
  } finally {
    guardandoIngreso = null;
  }
  estado.meses.set(mes, registro);
  if (!silencioso) {
    document.activeElement?.blur?.();
    await cargar();
    toast('Ingresos guardados');
  }
  return true;
}

async function alternarPagado(id) {
  const g = estado.todos.find((x) => x.id === id);
  if (!g) return;
  g.pagado = !g.pagado;
  g.fechaPago = g.pagado ? U.hoyISO() : null;
  // Mostrar el check antes de mover la fila al final
  const check = document.querySelector(`.fila[data-id="${CSS.escape(id)}"] .check`);
  check?.setAttribute('aria-checked', String(g.pagado));
  await DB.put('gastos', g);
  setTimeout(render, 250);
}

async function eliminarGasto(id, { confirmar: preguntar = true } = {}) {
  const g = estado.todos.find((x) => x.id === id);
  if (!g) return false;
  if (preguntar) {
    const ok = await confirmar({ titulo: `¿Eliminar “${g.nombre}”?`, mensaje: `${U.formatoCOP(g.monto)} · Esta acción no se puede deshacer.`, ok: 'Eliminar', destructivo: true });
    if (!ok) return false;
  }
  await DB.delete('gastos', id);
  await cargar();
  toast('Gasto eliminado');
  return true;
}

async function iniciarNuevoMes() {
  const anterior = U.sumarMeses(estado.mes, -1);
  const fijos = estado.todos.filter((g) => g.mes === anterior && g.tipo === 'fijo');
  if (!fijos.length) {
    return avisar('Nada que copiar', `${U.nombreMes(anterior)} no tiene gastos fijos. Marca tus gastos como “Fijo” para que se copien cada mes.`);
  }
  const existentes = gastosDelMes();
  const clave = (g) => `${g.nombre.trim().toLowerCase()}|${g.categoria}`;
  const yaEstan = new Set(existentes.map(clave));
  const nuevos = fijos.filter((g) => !yaEstan.has(clave(g)));
  if (!nuevos.length) return avisar('Mes ya iniciado', `Los gastos fijos de ${U.nombreMes(anterior)} ya están en ${U.nombreMes(estado.mes)}.`);

  const copiarIngreso = !ingresoDelMes() && ingresoDelMes(anterior) > 0;
  let mensaje = `Se copiarán ${nuevos.length} gasto${nuevos.length === 1 ? '' : 's'} fijo${nuevos.length === 1 ? '' : 's'} de ${U.nombreMes(anterior)} como pendientes (${U.formatoCOP(suma(nuevos))}).`;
  if (existentes.length) mensaje += `\nEste mes ya tiene ${existentes.length} gasto${existentes.length === 1 ? '' : 's'}; no se duplicarán.`;
  if (copiarIngreso) mensaje += `\nTambién se copiará el ingreso (${U.formatoCOP(ingresoDelMes(anterior))}).`;
  const ok = await confirmar({ titulo: `Iniciar ${U.nombreMes(estado.mes)}`, mensaje, ok: 'Copiar' });
  if (!ok) return;

  const copias = nuevos.map((g) => ({
    id: U.uuid(),
    nombre: g.nombre,
    monto: g.monto,
    categoria: g.categoria,
    tipo: 'fijo',
    mes: estado.mes,
    fechaVencimiento: U.fechaEnMes(estado.mes, Number((g.fechaVencimiento || `${anterior}-01`).slice(8, 10))),
    pagado: false,
    fechaPago: null,
  }));
  await DB.putMany('gastos', copias);
  if (copiarIngreso) {
    const [i1, i2] = ingresosQ(anterior);
    await DB.put('meses', { id: estado.mes, ingreso1: i1, ingreso2: i2, ingreso: i1 + i2 });
  }
  estado.filtroEstado = 'todos';
  await cargar();
  toast(`${copias.length} gastos copiados`);
}

async function borrarEjemplos() {
  const ejemplos = estado.todos.filter((g) => g.ejemplo);
  const mesesEj = [...estado.meses.values()].filter((m) => m.ejemplo);
  if (!ejemplos.length && !mesesEj.length) return toast('No hay datos de ejemplo');
  const ok = await confirmar({ titulo: '¿Borrar datos de ejemplo?', mensaje: `Se eliminarán los ${ejemplos.length} gastos de ejemplo. Tus propios gastos no se tocan.`, ok: 'Borrar', destructivo: true });
  if (!ok) return;
  await DB.deleteMany('gastos', ejemplos.map((g) => g.id));
  await DB.deleteMany('meses', mesesEj.map((m) => m.id));
  await cargar();
  prepararRespaldo();
  toast('Datos de ejemplo borrados');
}

// ==========================================================
// Formulario (hoja)
// ==========================================================
const form = () => $('#formGasto');

function abrirFormulario(gasto = null) {
  estado.editando = gasto;
  const f = form();
  f.reset();
  $('#formError').hidden = true;
  $('#hojaGastoTitulo').textContent = gasto ? 'Editar gasto' : 'Nuevo gasto';
  $('#btnEliminarGasto').hidden = !gasto;

  f.categoria.innerHTML = estado.categorias.map((c) => `<option value="${U.escapar(c.id)}">${U.escapar(c.nombre)}</option>`).join('');
  if (gasto) {
    f.nombre.value = gasto.nombre;
    f.monto.value = U.formatoCOP(gasto.monto);
    if (!estado.categorias.some((c) => c.id === gasto.categoria)) {
      f.categoria.insertAdjacentHTML('beforeend', `<option value="${U.escapar(gasto.categoria)}">${SIN_CATEGORIA.nombre}</option>`);
    }
    f.categoria.value = gasto.categoria;
    f.fechaVencimiento.value = gasto.fechaVencimiento || '';
    f.pagado.checked = !!gasto.pagado;
    estado.tipoForm = gasto.tipo === 'fijo' ? 'fijo' : 'variable';
  } else {
    f.categoria.value = estado.filtroCategoria || estado.categorias[0]?.id || '';
    f.fechaVencimiento.value = U.fechaEnMes(estado.mes, new Date().getDate());
    estado.tipoForm = 'variable';
  }
  marcarTipo();
  abrirHoja($('#hojaGasto'));
  if (!gasto) setTimeout(() => f.nombre.focus(), 350);
}

function marcarTipo() {
  $$('#tipoSeg button').forEach((b) => b.classList.toggle('activo', b.dataset.tipo === estado.tipoForm));
}

async function guardarFormulario(evt) {
  evt.preventDefault();
  const f = form();
  const nombre = f.nombre.value.trim();
  const monto = U.parseMonto(f.monto.value);
  const fechaVencimiento = f.fechaVencimiento.value;
  const error = !nombre ? 'Escribe un nombre.' : monto <= 0 ? 'Escribe un monto mayor a $0.' : !fechaVencimiento ? 'Elige la fecha de vencimiento.' : '';
  if (error) {
    $('#formError').textContent = error;
    $('#formError').hidden = false;
    return;
  }
  const previo = estado.editando;
  const pagado = f.pagado.checked;
  const gasto = {
    ...(previo || {}),
    id: previo?.id || U.uuid(),
    nombre,
    monto,
    categoria: f.categoria.value,
    fechaVencimiento,
    tipo: estado.tipoForm,
    pagado,
    fechaPago: pagado ? (previo?.pagado && previo.fechaPago) || U.hoyISO() : null,
    mes: previo?.mes || estado.mes,
  };
  delete gasto.ejemplo; // al editarlo pasa a ser un gasto propio
  await DB.put('gastos', gasto);
  cerrarHojas();
  await cargar();
  toast(previo ? 'Gasto actualizado' : 'Gasto agregado');
}

// ==========================================================
// Ajustes: categorías y respaldo
// ==========================================================
function abrirAjustes() {
  renderCategorias();
  prepararRespaldo();
  abrirHoja($('#hojaAjustes'));
}

function renderCategorias() {
  $('#listaCategorias').innerHTML = estado.categorias.map((c) => `
    <li class="cat-fila" data-id="${U.escapar(c.id)}">
      <input type="color" value="${U.escapar(c.color)}" aria-label="Color de ${U.escapar(c.nombre)}">
      <input type="text" value="${U.escapar(c.nombre)}" aria-label="Nombre de la categoría" maxlength="30">
      <button class="cat-borrar" aria-label="Eliminar ${U.escapar(c.nombre)}" ${c.id === 'otros' ? 'disabled' : ''}>⊖</button>
    </li>`).join('');
}

async function guardarCategoria(li) {
  const id = li.dataset.id;
  const cat = estado.categorias.find((c) => c.id === id);
  if (!cat) return;
  const nombre = li.querySelector('input[type="text"]').value.trim() || cat.nombre;
  const color = li.querySelector('input[type="color"]').value.toUpperCase();
  if (nombre === cat.nombre && color === cat.color.toUpperCase()) return;
  await DB.put('categorias', { ...cat, nombre, color });
  await cargar();
  prepararRespaldo();
}

async function agregarCategoria() {
  const usados = new Set(estado.categorias.map((c) => c.color.toUpperCase()));
  const color = COLORES_EXTRA.find((c) => !usados.has(c)) || COLORES_EXTRA[estado.categorias.length % COLORES_EXTRA.length];
  const orden = Math.max(...estado.categorias.filter((c) => c.id !== 'otros').map((c) => c.orden ?? 0), 0) + 1;
  const nueva = { id: U.uuid(), nombre: 'Nueva categoría', color, orden };
  // "Otros" siempre al final
  const otros = estado.categorias.find((c) => c.id === 'otros');
  if (otros && (otros.orden ?? 999) <= orden) await DB.put('categorias', { ...otros, orden: orden + 1 });
  await DB.put('categorias', nueva);
  await cargar();
  renderCategorias();
  const input = $(`#listaCategorias li[data-id="${CSS.escape(nueva.id)}"] input[type="text"]`);
  input?.focus();
  input?.select();
}

async function eliminarCategoria(id) {
  const cat = estado.categorias.find((c) => c.id === id);
  if (!cat || id === 'otros') return;
  const afectados = estado.todos.filter((g) => g.categoria === id);
  const ok = await confirmar({
    titulo: `¿Eliminar “${cat.nombre}”?`,
    mensaje: afectados.length ? `${afectados.length} gasto(s) pasarán a “Otros”.` : 'No tiene gastos asociados.',
    ok: 'Eliminar', destructivo: true,
  });
  if (!ok) return;
  if (afectados.length) {
    if (!estado.categorias.some((c) => c.id === 'otros')) await DB.put('categorias', CATEGORIAS_DEFECTO.at(-1));
    await DB.putMany('gastos', afectados.map((g) => ({ ...g, categoria: 'otros' })));
  }
  await DB.delete('categorias', id);
  await cargar();
  renderCategorias();
  prepararRespaldo();
}

/** Prepara el archivo de respaldo con antelación: iOS exige llamar a share() justo en el toque, sin esperas. */
async function prepararRespaldo() {
  const datos = await DB.exportarTodo();
  const json = JSON.stringify({ app: 'mis-gastos', version: 1, exportado: new Date().toISOString(), ...datos }, null, 2);
  const nombre = `mis-gastos-respaldo-${U.hoyISO()}.json`;
  estado.respaldo = new File([json], nombre, { type: 'application/json' });
  return estado.respaldo;
}

async function exportar() {
  const archivo = estado.respaldo || (await prepararRespaldo());
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: 'Respaldo Mis Gastos' });
      toast('Respaldo listo');
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.warn('share falló, se descarga el archivo', err);
        descargar(archivo);
      }
    }
  } else {
    descargar(archivo);
  }
}

function descargar(archivo) {
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url;
  a.download = archivo.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Respaldo descargado');
}

function validarRespaldo(datos) {
  if (!datos || typeof datos !== 'object') throw new Error('El archivo no tiene el formato correcto.');
  const { gastos, categorias = [], meses = [] } = datos;
  if (!Array.isArray(gastos) || !Array.isArray(categorias) || !Array.isArray(meses)) throw new Error('El archivo no es un respaldo de Mis Gastos.');
  const gastoValido = (g) => g && typeof g.id === 'string' && typeof g.nombre === 'string' && Number.isFinite(Number(g.monto)) && /^\d{4}-\d{2}$/.test(g.mes);
  const malos = gastos.filter((g) => !gastoValido(g));
  if (malos.length) throw new Error(`Hay ${malos.length} gasto(s) con datos incompletos.`);
  if (!categorias.every((c) => c && typeof c.id === 'string' && typeof c.nombre === 'string')) throw new Error('Hay categorías con datos incompletos.');
  if (!meses.every((m) => m && /^\d{4}-\d{2}$/.test(m.id))) throw new Error('Hay meses con datos incompletos.');
  return {
    categorias: categorias.length ? categorias.map((c, i) => ({ id: c.id, nombre: c.nombre, color: c.color || '#8E8E93', orden: Number.isFinite(c.orden) ? c.orden : i })) : CATEGORIAS_DEFECTO,
    meses: meses.map((m) => {
      const r = { ...m, ingreso: U.parseMonto(m.ingreso) };
      if (m.ingreso1 != null || m.ingreso2 != null) {
        r.ingreso1 = U.parseMonto(m.ingreso1);
        r.ingreso2 = U.parseMonto(m.ingreso2);
        r.ingreso = r.ingreso1 + r.ingreso2;
      }
      return r;
    }),
    gastos: gastos.map((g) => ({
      ...g,
      monto: U.parseMonto(g.monto),
      pagado: !!g.pagado,
      fechaPago: g.pagado ? g.fechaPago || null : null,
      tipo: g.tipo === 'fijo' ? 'fijo' : 'variable',
    })),
  };
}

async function importar(archivo) {
  let datos;
  try {
    datos = validarRespaldo(JSON.parse(await archivo.text()));
  } catch (err) {
    return avisar('No se pudo importar', err instanceof SyntaxError ? 'El archivo no es un JSON válido.' : err.message);
  }
  const ok = await confirmar({
    titulo: '¿Sobrescribir tus datos?',
    mensaje: `Se reemplazará TODO lo que tienes ahora por el respaldo:\n${datos.gastos.length} gastos, ${datos.meses.length} meses y ${datos.categorias.length} categorías.\nEsta acción no se puede deshacer.`,
    ok: 'Sobrescribir', destructivo: true,
  });
  if (!ok) return;
  await DB.reemplazarTodo(datos);
  estado.filtroCategoria = null;
  await cargar();
  renderCategorias();
  prepararRespaldo();
  toast('Respaldo importado');
}

// ==========================================================
// Hojas, alertas y toast
// ==========================================================
let hojaAbierta = null;

function abrirHoja(hoja) {
  cerrarHojas(true);
  hojaAbierta = hoja;
  const overlay = $('#overlay');
  overlay.hidden = false;
  hoja.hidden = false;
  document.body.classList.add('bloqueado');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    overlay.classList.add('visible');
    hoja.classList.add('visible');
  }));
}

function cerrarHojas(inmediato = false) {
  const hoja = hojaAbierta;
  hojaAbierta = null;
  const overlay = $('#overlay');
  document.activeElement?.blur?.();
  overlay.classList.remove('visible');
  $$('.hoja').forEach((h) => h.classList.remove('visible'));
  document.body.classList.remove('bloqueado');
  const ocultar = () => { if (!hojaAbierta) { overlay.hidden = true; $$('.hoja').forEach((h) => { h.hidden = true; }); } };
  if (inmediato || !hoja) ocultar(); else setTimeout(ocultar, 320);
}

let resolverAlerta = null;

function confirmar({ titulo, mensaje = '', ok = 'Aceptar', destructivo = false, cancelar = true }) {
  $('#alertaTitulo').textContent = titulo;
  $('#alertaMensaje').textContent = mensaje;
  const btnOk = $('#alertaOk');
  btnOk.textContent = ok;
  btnOk.classList.toggle('destructivo', destructivo);
  $('#alertaCancelar').hidden = !cancelar;
  $('#alerta').hidden = false;
  return new Promise((resolve) => { resolverAlerta = resolve; });
}

function avisar(titulo, mensaje) {
  return confirmar({ titulo, mensaje, ok: 'OK', cancelar: false });
}

function cerrarAlerta(valor) {
  $('#alerta').hidden = true;
  resolverAlerta?.(valor);
  resolverAlerta = null;
}

let toastTimer = null;
function toast(texto) {
  const el = $('#toast');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

// ==========================================================
// Deslizar para eliminar (pointer events: funciona con touch en iOS)
// ==========================================================
const ANCHO_BOTON = 92;
let arrastre = null;
let filaAbierta = null;
let ignorarClick = false;

function moverFila(fila, x) {
  fila.style.transform = x ? `translateX(${x}px)` : '';
}

function cerrarFilaAbierta() {
  if (filaAbierta) moverFila(filaAbierta, 0);
  filaAbierta = null;
}

function conectarDeslizar(lista) {
  lista.addEventListener('pointerdown', (e) => {
    const fila = e.target.closest('.fila');
    if (!fila || e.button > 0) return;
    if (filaAbierta && filaAbierta !== fila) cerrarFilaAbierta();
    arrastre = { fila, x0: e.clientX, y0: e.clientY, base: fila === filaAbierta ? -ANCHO_BOTON : 0, x: 0, activo: false, id: e.pointerId };
  });

  lista.addEventListener('pointermove', (e) => {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const dx = e.clientX - arrastre.x0;
    const dy = e.clientY - arrastre.y0;
    if (!arrastre.activo) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { arrastre = null; return; } // es scroll vertical
      if (Math.abs(dx) < 10) return;
      arrastre.activo = true;
      arrastre.fila.classList.add('arrastrando');
      try { arrastre.fila.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
    }
    const ancho = arrastre.fila.offsetWidth;
    arrastre.x = Math.min(0, Math.max(-ancho, arrastre.base + dx));
    moverFila(arrastre.fila, arrastre.x);
  });

  const terminar = async (e) => {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const { fila, activo, x } = arrastre;
    arrastre = null;
    if (!activo) return;
    ignorarClick = true;
    setTimeout(() => { ignorarClick = false; }, 50);
    fila.classList.remove('arrastrando');
    const ancho = fila.offsetWidth;
    if (x < -ancho * 0.55) {
      // Deslizamiento completo: eliminar (con confirmación)
      moverFila(fila, -ancho);
      filaAbierta = fila;
      const borrado = await eliminarGasto(fila.dataset.id);
      if (!borrado) cerrarFilaAbierta();
    } else if (x < -ANCHO_BOTON / 2) {
      moverFila(fila, -ANCHO_BOTON);
      filaAbierta = fila;
    } else {
      moverFila(fila, 0);
      if (filaAbierta === fila) filaAbierta = null;
    }
  };
  lista.addEventListener('pointerup', terminar);
  lista.addEventListener('pointercancel', (e) => {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const { fila } = arrastre;
    fila.classList.remove('arrastrando');
    moverFila(fila, fila === filaAbierta ? -ANCHO_BOTON : 0);
    arrastre = null;
  });

  lista.addEventListener('click', async (e) => {
    if (ignorarClick) return;
    const borrar = e.target.closest('[data-borrar]');
    if (borrar) {
      const ok = await eliminarGasto(borrar.dataset.borrar);
      if (!ok) cerrarFilaAbierta();
      return;
    }
    const fila = e.target.closest('.fila');
    if (!fila) return;
    if (filaAbierta) { cerrarFilaAbierta(); return; }
    if (e.target.closest('.check')) { alternarPagado(fila.dataset.id); return; }
    abrirFormulario(estado.todos.find((g) => g.id === fila.dataset.id));
  });
}

// ==========================================================
// Eventos
// ==========================================================
function conectarEventos() {
  $$('.tab').forEach((t) => t.addEventListener('click', () => cambiarTab(t.dataset.tab)));
  $('#mesAnterior').addEventListener('click', () => cambiarMes(-1));
  $('#mesSiguiente').addEventListener('click', () => cambiarMes(1));
  $('#mesNombre').addEventListener('click', () => cambiarMes(0));

  ['#ingreso1', '#ingreso2'].forEach((sel) => {
    const input = $(sel);
    input.addEventListener('input', () => { U.formatearInputMonto(input); actualizarBotonIngreso(); });
    input.addEventListener('blur', () => guardarIngreso());
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  });
  $('#btnGuardarIngreso').addEventListener('click', async () => {
    if (!(await guardarIngreso())) { document.activeElement?.blur?.(); toast('Ingresos guardados'); }
  });
  $('#filtroQuincena').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    estado.filtroQuincena = Number(b.dataset.q);
    renderGastos();
  });

  $('#btnNuevoMes').addEventListener('click', iniciarNuevoMes);

  $('#filtroEstado').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    estado.filtroEstado = b.dataset.estado;
    renderGastos();
  });
  $('#filtroCategoria').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    estado.filtroCategoria = b.dataset.cat || null;
    renderGastos();
  });

  conectarDeslizar($('#listaGastos'));

  $('#leyendaDona').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (b) filtrarPorCategoria(b.dataset.cat);
  });
  $('#top5').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) abrirFormulario(estado.todos.find((g) => g.id === li.dataset.id));
  });

  $('#fab').addEventListener('click', () => abrirFormulario());
  $('#btnAjustes').addEventListener('click', abrirAjustes);
  $('#overlay').addEventListener('click', () => cerrarHojas());
  $$('[data-cerrar]').forEach((b) => b.addEventListener('click', () => cerrarHojas()));
  $$('[data-accion="borrar-ejemplo"]').forEach((b) => b.addEventListener('click', borrarEjemplos));

  // Formulario
  const f = form();
  f.addEventListener('submit', guardarFormulario);
  f.monto.addEventListener('input', () => U.formatearInputMonto(f.monto));
  $('#tipoSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tipo]');
    if (!b) return;
    estado.tipoForm = b.dataset.tipo;
    marcarTipo();
  });
  $('#btnEliminarGasto').addEventListener('click', async () => {
    if (!estado.editando) return;
    const id = estado.editando.id;
    const nombre = estado.editando.nombre;
    const ok = await confirmar({ titulo: `¿Eliminar “${nombre}”?`, mensaje: 'Esta acción no se puede deshacer.', ok: 'Eliminar', destructivo: true });
    if (!ok) return;
    cerrarHojas();
    await eliminarGasto(id, { confirmar: false });
  });

  // Ajustes
  const listaCat = $('#listaCategorias');
  listaCat.addEventListener('change', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) guardarCategoria(li);
  });
  listaCat.addEventListener('click', (e) => {
    const b = e.target.closest('.cat-borrar');
    if (b) eliminarCategoria(b.closest('li').dataset.id);
  });
  $('#btnNuevaCategoria').addEventListener('click', agregarCategoria);
  $('#btnExportar').addEventListener('click', exportar);
  $('#btnImportar').addEventListener('click', () => $('#inputImportar').click());
  $('#inputImportar').addEventListener('change', async (e) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (archivo) await importar(archivo);
  });

  // Alerta
  $('#alertaOk').addEventListener('click', () => cerrarAlerta(true));
  $('#alertaCancelar').addEventListener('click', () => cerrarAlerta(false));

  // Al volver a la app (p. ej. otro día) se recalculan vencimientos
  // Si la app pasa a segundo plano con ingresos escritos, se guardan antes de que iOS la congele
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) guardarIngreso({ silencioso: true });
    else cargar();
  });
  window.addEventListener('pagehide', () => guardarIngreso({ silencioso: true }));

  // Cambio de modo claro/oscuro: redibujar gráficos con los colores nuevos
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    reiniciarGraficos();
    if (estado.tab === 'dashboard') renderDashboard();
  });
}

// ==========================================================
// Service worker (offline)
// ==========================================================
function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const habiaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker no registrado', err));
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Solo al actualizar una versión anterior (no en la primera instalación)
    if (!habiaControlador || recargando) return;
    recargando = true;
    if (hojaAbierta || !$('#alerta').hidden) {
      toast('Nueva versión lista: se aplicará al reabrir la app');
      return;
    }
    window.location.reload();
  });
}

iniciar();

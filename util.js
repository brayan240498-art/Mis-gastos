// ==========================================================
// util.js — formato de moneda COP, fechas y utilidades
// ==========================================================

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Agrupa miles con punto: 1250000 → "1.250.000" (también para 4 cifras: 1.250). */
export function miles(n) {
  return Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 1250000 → "$1.250.000"; -5000 → "-$5.000" */
export function formatoCOP(n) {
  const valor = Number(n) || 0;
  return (valor < 0 ? '-$' : '$') + miles(valor);
}

/** Formato corto para ejes: $1,2 M, $850 mil */
export function formatoCorto(n) {
  const v = Math.abs(n);
  const signo = n < 0 ? '-' : '';
  if (v >= 1_000_000) return `${signo}$${(v / 1_000_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;
  if (v >= 1_000) return `${signo}$${Math.round(v / 1_000)} mil`;
  return formatoCOP(n);
}

/**
 * Convierte lo que escribe el usuario en un entero de pesos.
 * "$1.250.000" → 1250000 · "1250000,50" → 1250001 (COP no usa centavos)
 */
export function parseMonto(texto) {
  if (typeof texto === 'number') return Math.round(texto);
  const limpio = String(texto ?? '').trim();
  if (!limpio) return 0;
  const [entera, decimal = ''] = limpio.split(',');
  const digitos = entera.replace(/\D/g, '');
  const dec = decimal.replace(/\D/g, '');
  const num = Number(`${digitos || '0'}.${dec || '0'}`);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

/** Formatea un <input> de monto mientras se escribe ("1250000" → "$1.250.000"). */
export function formatearInputMonto(input) {
  const valor = parseMonto(input.value);
  input.value = input.value.trim() === '' ? '' : formatoCOP(valor);
}

// ---------- Fechas (siempre en hora local, formato ISO corto) ----------
const pad = (n) => String(n).padStart(2, '0');

export function hoyISO(fecha = new Date()) {
  return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
}

export function mesDe(fechaISO) {
  return fechaISO.slice(0, 7);
}

export function mesActual() {
  return mesDe(hoyISO());
}

export function sumarMeses(mes, delta) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function diasDelMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(a, m, 0).getDate();
}

/** Fecha ISO de un día dentro de un mes, ajustando si el mes es más corto (31 → 30/28). */
export function fechaEnMes(mes, dia) {
  return `${mes}-${pad(Math.min(Math.max(1, dia), diasDelMes(mes)))}`;
}

export function nombreMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]} ${a}`;
}

export function etiquetaMesCorta(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES_CORTO[m - 1]} ${String(a).slice(2)}`;
}

/** "2026-12-15" → "15 dic" */
export function fechaCorta(fechaISO) {
  if (!fechaISO) return '';
  const [, m, d] = fechaISO.slice(0, 10).split('-').map(Number);
  return `${d} ${MESES_CORTO[m - 1]}`;
}

/** Días entre hoy y la fecha (negativo = ya pasó). */
export function diasHasta(fechaISO) {
  const [a, m, d] = fechaISO.split('-').map(Number);
  const objetivo = new Date(a, m - 1, d);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((objetivo - hoy) / 86_400_000);
}

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function escapar(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

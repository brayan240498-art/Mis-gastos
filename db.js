// ==========================================================
// db.js — pequeño envoltorio de IndexedDB con promesas
// Stores: gastos (índice "mes"), meses, categorias
// ==========================================================

const NOMBRE_DB = 'mis-gastos';
const VERSION_DB = 1;
export const STORES = ['gastos', 'meses', 'categorias'];

let dbPromesa = null;

function abrir() {
  if (dbPromesa) return dbPromesa;
  dbPromesa = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE_DB, VERSION_DB);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('gastos')) {
        const gastos = db.createObjectStore('gastos', { keyPath: 'id' });
        gastos.createIndex('mes', 'mes', { unique: false });
      }
      if (!db.objectStoreNames.contains('meses')) db.createObjectStore('meses', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('categorias')) db.createObjectStore('categorias', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Si otra pestaña actualiza la versión, cerramos para no bloquearla
      db.onversionchange = () => { db.close(); dbPromesa = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromesa = null; reject(req.error); };
    req.onblocked = () => console.warn('IndexedDB bloqueada por otra pestaña');
  });
  return dbPromesa;
}

/** Ejecuta fn(stores) dentro de una transacción y resuelve cuando termina. */
async function transaccion(nombres, modo, fn) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(nombres, modo);
    const stores = Object.fromEntries([].concat(nombres).map((n) => [n, tx.objectStore(n)]));
    let resultado;
    try {
      resultado = fn(stores, tx);
    } catch (err) {
      tx.abort();
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(resultado && resultado.__req ? resultado.__req.result : resultado);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción cancelada'));
  });
}

const conReq = (req) => ({ __req: req });

export const DB = {
  abrir,

  getAll(store) {
    return transaccion(store, 'readonly', (s) => conReq(s[store].getAll()));
  },

  get(store, clave) {
    return transaccion(store, 'readonly', (s) => conReq(s[store].get(clave)));
  },

  put(store, valor) {
    return transaccion(store, 'readwrite', (s) => { s[store].put(valor); return valor; });
  },

  putMany(store, valores) {
    return transaccion(store, 'readwrite', (s) => { valores.forEach((v) => s[store].put(v)); return valores.length; });
  },

  delete(store, clave) {
    return transaccion(store, 'readwrite', (s) => { s[store].delete(clave); });
  },

  deleteMany(store, claves) {
    return transaccion(store, 'readwrite', (s) => { claves.forEach((c) => s[store].delete(c)); });
  },

  /** Gastos de un mes (YYYY-MM) usando el índice "mes". */
  gastosDelMes(mes) {
    return transaccion('gastos', 'readonly', (s) => conReq(s.gastos.index('mes').getAll(mes)));
  },

  /** Todo el contenido de la base (para respaldo). */
  async exportarTodo() {
    const [categorias, meses, gastos] = await Promise.all([
      this.getAll('categorias'), this.getAll('meses'), this.getAll('gastos'),
    ]);
    return { categorias, meses, gastos };
  },

  /** Reemplaza TODO el contenido en una sola transacción (si algo falla, no se cambia nada). */
  reemplazarTodo({ categorias = [], meses = [], gastos = [] }) {
    return transaccion(STORES, 'readwrite', (s) => {
      STORES.forEach((n) => s[n].clear());
      categorias.forEach((c) => s.categorias.put(c));
      meses.forEach((m) => s.meses.put(m));
      gastos.forEach((g) => s.gastos.put(g));
    });
  },
};

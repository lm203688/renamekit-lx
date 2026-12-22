/* Factory module: db — generic IndexedDB CRUD factory.
   Standard interface: MODULE.init(ctx) attaches ctx.db and returns the api. */
export const MODULE = {
  id: 'db',
  title: 'Data',
  order: 10,
  async init(ctx) {
    const api = makeDb(ctx.config.db);
    ctx.db = api;
    return api;
  },
  render(el) {
    el.innerHTML = '<div class="panel narrow"><h2>Data</h2><p class="muted small">Records are stored locally in your browser (IndexedDB). Nothing is uploaded.</p></div>';
  }
};

/* Generic IndexedDB layer. config = { name, version, stores: [{ name, keyPath?, autoIncrement?, indexes?: [{name,keyPath,unique}] }] } */
export function makeDb(config) {
  const cfg = config || {};
  const DB_NAME = cfg.name || 'factory';
  const DB_VERSION = cfg.version || 1;
  let _db = null;

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        for (const s of (cfg.stores || [])) {
          if (db.objectStoreNames.contains(s.name)) continue;
          const store = db.createObjectStore(s.name, {
            keyPath: s.keyPath || 'id',
            autoIncrement: s.autoIncrement !== false
          });
          for (const ix of (s.indexes || [])) store.createIndex(ix.name, ix.keyPath, { unique: !!ix.unique });
        }
      };
      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(store, mode) {
    return open().then((db) => db.transaction(store, mode));
  }

  function getAll(store) {
    return tx(store, 'readonly').then((t) => new Promise((resolve, reject) => {
      const r = t.objectStore(store).getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    }));
  }

  function get(store, id) {
    return tx(store, 'readonly').then((t) => new Promise((resolve, reject) => {
      const r = t.objectStore(store).get(id);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  }

  function add(store, rec) {
    return tx(store, 'readwrite').then((t) => new Promise((resolve, reject) => {
      const r = t.objectStore(store).add(rec);
      r.onsuccess = () => resolve(r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function update(store, id, changes) {
    return tx(store, 'readwrite').then((t) => new Promise((resolve, reject) => {
      const s = t.objectStore(store);
      const g = s.get(id);
      g.onsuccess = () => {
        const cur = g.result || {};
        /* Respect a caller-supplied updatedAt (ISO string, e.g. for sorting/CSV export);
           otherwise refresh to Date.now() as before. */
        const next = Object.assign({}, cur, changes || {});
        if (!Object.prototype.hasOwnProperty.call(changes || {}, 'updatedAt')) next.updatedAt = Date.now();
        s.put(next);
        resolve(next);
      };
      g.onerror = () => reject(g.error);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function remove(store, id) {
    return tx(store, 'readwrite').then((t) => new Promise((resolve, reject) => {
      t.objectStore(store).delete(id);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function clear(store) {
    return tx(store, 'readwrite').then((t) => new Promise((resolve, reject) => {
      t.objectStore(store).clear();
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  return { open, getAll, get, add, update, remove, clear };
}

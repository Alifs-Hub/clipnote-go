// Tiny IndexedDB helper shared by the page and the service worker.
// Stores: notes (note records), media (image blobs), inbox (items shared from other apps).
(function (root) {
  const NAME = "clipnote-go", VER = 1;
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((ok, no) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of ["notes", "media", "inbox"]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: "id" });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(db => new Promise((ok, no) => {
      const t = db.transaction(store, mode), s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => ok(req && req.result);
      t.onerror = () => no(t.error);
      t.onabort = () => no(t.error);
    }));
  }
  root.IDB = {
    put: (store, value) => tx(store, "readwrite", s => s.put(value)),
    get: (store, id) => tx(store, "readonly", s => s.get(id)),
    all: (store) => tx(store, "readonly", s => s.getAll()),
    del: (store, id) => tx(store, "readwrite", s => s.delete(id))
  };
})(self);

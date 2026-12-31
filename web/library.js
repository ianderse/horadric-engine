// Local build library: transactional records + active pointer over a backend.
// Backend contract: get(store, key) / all(store) / transact(ops) where ops are
// {op:"put", store, value} or {op:"del", store, key}, applied atomically.
// Saves are serialized per record; a stale expected revision aborts the write
// and leaves the stored record untouched (conflict recovery is the caller's).

export class ConflictError extends Error {
  constructor(id, expected, actual) {
    super(`Build ${id} was changed elsewhere (expected revision ${expected}, found ${actual ?? "deleted"}).`);
    this.name = "ConflictError"; this.id = id; this.expected = expected; this.actual = actual;
  }
}

export class MemoryBackend {
  constructor() { this.stores = { builds: new Map(), meta: new Map() }; this.delayMs = 0; this.failNext = false; }
  async _tick() { if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs)); }
  async get(store, key) { await this._tick(); return structuredClone(this.stores[store].get(key)); }
  async all(store) { await this._tick(); return [...this.stores[store].values()].map((v) => structuredClone(v)); }
  async transact(ops) {
    await this._tick();
    if (this.failNext) { this.failNext = false; const e = new Error("Storage quota exceeded."); e.name = "QuotaExceededError"; throw e; }
    // Apply to copies first so a bad op cannot leave a partial write.
    const staged = new Map(ops.map((o) => [o, structuredClone(o.value)]));
    for (const o of ops) {
      const store = this.stores[o.store];
      if (o.op === "put") store.set(o.value.key ?? o.value.id, staged.get(o));
      else if (o.op === "del") store.delete(o.key);
      else throw new Error(`Unknown storage op "${o.op}".`);
    }
  }
}

export function indexedDBBackend(dbName = "horadric-engine", version = 1) {
  let dbPromise;
  const open = () => (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, version);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("builds")) req.result.createObjectStore("builds", { keyPath: "id" });
      if (!req.result.objectStoreNames.contains("meta")) req.result.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const run = async (mode, stores, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const out = fn(tx);
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Storage transaction aborted."));
    });
  };
  return {
    async get(store, key) {
      let value;
      await run("readonly", [store], (tx) => {
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => { value = req.result; };
      });
      return value ? structuredClone(value) : undefined;
    },
    async all(store) {
      let values = [];
      await run("readonly", [store], (tx) => {
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => { values = req.result ?? []; };
      });
      return values.map((v) => structuredClone(v));
    },
    async transact(ops) {
      const stores = [...new Set(ops.map((o) => o.store))];
      await run("readwrite", stores, (tx) => {
        for (const o of ops) {
          const store = tx.objectStore(o.store);
          if (o.op === "put") store.put(structuredClone(o.value));
          else if (o.op === "del") store.delete(o.key);
          else throw new Error(`Unknown storage op "${o.op}".`);
        }
      });
    },
  };
}

export class Library {
  constructor(backend, { now = () => Date.now() } = {}) {
    this.backend = backend;
    this.now = now;
    this.chains = new Map(); // record id -> promise tail, serializes writes
  }
  _queue(id, fn) {
    const prev = this.chains.get(id) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.chains.set(id, next);
    const cleanup = () => { if (this.chains.get(id) === next) this.chains.delete(id); };
    next.then(cleanup, cleanup);
    return next;
  }
  async list() {
    const records = await this.backend.all("builds");
    return records.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async load(id) { return this.backend.get("builds", id); }
  async activePointer() { return this.backend.get("meta", "active"); }
  /** Create a brand-new record (revision 1). Returns the stored record. */
  async create(record) {
    return this._queue(record.id, async () => {
      if (await this.backend.get("builds", record.id)) throw new Error(`Record ${record.id} already exists.`);
      record.revision = 1; record.updatedAt = this.now();
      await this.backend.transact([{ op: "put", store: "builds", value: structuredClone(record) }]);
      return structuredClone(record);
    });
  }
  /** Persist edits to an existing record, guarded by its expected revision. */
  async save(record, expectedRevision) {
    return this._queue(record.id, async () => {
      const current = await this.backend.get("builds", record.id);
      if (!current) throw new ConflictError(record.id, expectedRevision, undefined);
      if (current.revision !== expectedRevision) throw new ConflictError(record.id, expectedRevision, current.revision);
      const next = { ...structuredClone(record), revision: current.revision + 1, updatedAt: this.now() };
      await this.backend.transact([{ op: "put", store: "builds", value: next }]);
      return next;
    });
  }
  /** Save a record and move the active pointer in one transaction. */
  async saveActive(record, expectedRevision) {
    return this._queue(record.id, async () => {
      const current = await this.backend.get("builds", record.id);
      if (!current) throw new ConflictError(record.id, expectedRevision, undefined);
      if (current.revision !== expectedRevision) throw new ConflictError(record.id, expectedRevision, current.revision);
      const next = { ...structuredClone(record), revision: current.revision + 1, updatedAt: this.now() };
      await this.backend.transact([
        { op: "put", store: "builds", value: next },
        { op: "put", store: "meta", value: { key: "active", id: record.id, revision: next.revision } },
      ]);
      return next;
    });
  }
  /** Switch the active pointer only (record already saved). */
  async activate(id) {
    const record = await this.backend.get("builds", id);
    if (!record) throw new Error(`No saved build with id ${id}.`);
    await this.backend.transact([{ op: "put", store: "meta", value: { key: "active", id, revision: record.revision } }]);
    return record;
  }
  /** Delete a record; clears the active pointer if it pointed at it. */
  async remove(id) {
    return this._queue(id, async () => {
      const active = await this.activePointer();
      const ops = [{ op: "del", store: "builds", key: id }];
      if (active?.id === id) ops.push({ op: "del", store: "meta", key: "active" });
      await this.backend.transact(ops);
    });
  }
  async loadActive() {
    const active = await this.activePointer();
    if (!active) return null;
    const record = await this.backend.get("builds", active.id);
    return record ?? null; // dangling pointer: caller seeds a fresh scratch
  }
  async seeded() { return !!(await this.backend.get("meta", "seeded")); }
  async markSeeded() {
    await this.backend.transact([{ op: "put", store: "meta", value: { key: "seeded", value: true } }]);
  }
}

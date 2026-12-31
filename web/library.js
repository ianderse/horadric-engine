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
  constructor() { this.stores = { builds: new Map(), meta: new Map(), stash: new Map(), presets: new Map(), shared: new Map() }; this.delayMs = 0; this.failNext = false; }
  async _tick() { if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs)); }
  async get(store, key) { await this._tick(); return structuredClone(this.stores[store].get(key)); }
  async all(store) { await this._tick(); return [...this.stores[store].values()].map((v) => structuredClone(v)); }
  async transact(ops) {
    await this._tick();
    if (this.failNext) { this.failNext = false; const e = new Error("Storage quota exceeded."); e.name = "QuotaExceededError"; throw e; }
    // Revision checks run here, in the same atomic step as the writes, so
    // two writers racing past a read cannot both overwrite each other.
    for (const o of ops) {
      if (o.expectRevision === undefined && !o.expectAbsent) continue;
      const key = o.op === "put" ? o.value.key ?? o.value.id : o.key;
      const current = this.stores[o.store].get(key);
      if (o.expectAbsent && current) {
        const e = new Error(`Record ${key} already exists.`); e.name = "AlreadyExists"; e.actual = current.revision; throw e;
      }
      if (o.expectRevision !== undefined && current?.revision !== o.expectRevision) {
        const e = new Error(`Revision conflict on ${key}.`); e.name = "RevisionConflict"; e.actual = current?.revision; throw e;
      }
    }
    // Apply to copies first so a bad op cannot leave a partial write.
    const staged = new Map(ops.map((o) => [o, structuredClone(o.value)]));
    for (const o of ops) {
      const store = this.stores[o.store] ??= new Map();
      if (o.op === "put") store.set(o.value.key ?? o.value.id, staged.get(o));
      else if (o.op === "del") store.delete(o.key);
      else throw new Error(`Unknown storage op "${o.op}".`);
    }
  }
}

export function indexedDBBackend(dbName = "horadric-engine", version = 2) {
  let dbPromise;
  const open = () => (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, version);
    req.onupgradeneeded = () => {
      for (const [store, keyPath] of [["builds", "id"], ["stash", "key"], ["presets", "key"], ["shared", "key"]])
        if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store, { keyPath });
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
      const db = await open();
      const stores = [...new Set(ops.map((o) => o.store))];
      return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, "readwrite");
        let captured;
        const apply = (o) => new Promise((res, rej) => {
          const store = tx.objectStore(o.store);
          const key = o.op === "put" ? o.value.key ?? o.value.id : o.key;
          const doWrite = () => {
            const r = o.op === "put" ? store.put(structuredClone(o.value)) : store.delete(o.key);
            r.onsuccess = () => res(); r.onerror = () => rej(r.error);
          };
          if (o.expectRevision === undefined && !o.expectAbsent) { doWrite(); return; }
          const req = store.get(key);
          req.onsuccess = () => {
            const current = req.result;
            if (o.expectAbsent && current) {
              const e = new Error(`Record ${key} already exists.`); e.name = "AlreadyExists"; e.actual = current.revision;
              captured ??= e; rej(e); return;
            }
            if (o.expectRevision !== undefined && current?.revision !== o.expectRevision) {
              const e = new Error(`Revision conflict on ${key}.`); e.name = "RevisionConflict"; e.actual = current?.revision;
              captured ??= e; rej(e); return;
            }
            doWrite();
          };
          req.onerror = () => rej(req.error);
        });
        let chain = Promise.resolve();
        for (const o of ops) chain = chain.then(() => apply(o)).catch((e) => { captured ??= e; tx.abort(); throw e; });
        chain.catch(() => {});
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(captured ?? tx.error ?? new Error("Storage transaction aborted."));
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
      record.revision = 1; record.updatedAt = this.now();
      try {
        await this.backend.transact([{ op: "put", store: "builds", value: structuredClone(record), expectAbsent: true }]);
      } catch (e) {
        if (e?.name === "AlreadyExists") throw new Error(`Record ${record.id} already exists.`);
        throw e;
      }
      return structuredClone(record);
    });
  }
  /** Persist edits to an existing record, guarded by its expected revision. */
  async save(record, expectedRevision) {
    return this._queue(record.id, async () => {
      const next = { ...structuredClone(record), revision: expectedRevision + 1, updatedAt: this.now() };
      try {
        await this.backend.transact([{ op: "put", store: "builds", value: next, expectRevision: expectedRevision }]);
      } catch (e) {
        if (e?.name === "RevisionConflict") throw new ConflictError(record.id, expectedRevision, e.actual);
        throw e;
      }
      return next;
    });
  }
  /** Save a record and move the active pointer in one transaction. */
  async saveActive(record, expectedRevision) {
    return this._queue(record.id, async () => {
      const next = { ...structuredClone(record), revision: expectedRevision + 1, updatedAt: this.now() };
      try {
        await this.backend.transact([
          { op: "put", store: "builds", value: next, expectRevision: expectedRevision },
          { op: "put", store: "meta", value: { key: "active", id: record.id, revision: next.revision } },
        ]);
      } catch (e) {
        if (e?.name === "RevisionConflict") throw new ConflictError(record.id, expectedRevision, e.actual);
        throw e;
      }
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
  /** The shared stash document (stored under key "stash"), or undefined. */
  async loadStash() { return this.backend.get("stash", "stash"); }
  /** Save the stash guarded by its expected revision (first save: 0). */
  async saveStash(stash, expectedRevision) {
    const next = { ...structuredClone(stash), revision: expectedRevision + 1, updatedAt: this.now() };
    const op = { op: "put", store: "stash", value: { key: "stash", ...next } };
    if (expectedRevision === 0) op.expectAbsent = true; else op.expectRevision = expectedRevision;
    try {
      await this.backend.transact([op]);
    } catch (e) {
      if (e?.name === "RevisionConflict") throw new ConflictError("stash", expectedRevision, e.actual);
      throw e;
    }
    return next;
  }
  /** All records in a named collection store ("presets" or "shared"). */
  async allNamed(store) {
    const values = await this.backend.all(store);
    return values.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }
  /** Insert or replace a named record, optionally guarded by expected revision. */
  async putNamed(store, value, expectedRevision) {
    const next = { ...structuredClone(value), updatedAt: this.now(), revision: expectedRevision === undefined ? (value.revision ?? 1) : expectedRevision + 1 };
    const op = { op: "put", store, value: next };
    if (expectedRevision !== undefined) op.expectRevision = expectedRevision;
    else if (value.revision === undefined) op.expectAbsent = true;
    try {
      await this.backend.transact([op]);
    } catch (e) {
      if (e?.name === "RevisionConflict") throw new ConflictError(value.key, expectedRevision, e.actual);
      if (e?.name === "AlreadyExists") throw new Error(`Record ${value.key} already exists.`);
      throw e;
    }
    return next;
  }
  async removeNamed(store, key) {
    await this.backend.transact([{ op: "del", store, key }]);
  }
  async seeded() { return !!(await this.backend.get("meta", "seeded")); }
  async markSeeded() {
    await this.backend.transact([{ op: "put", store: "meta", value: { key: "seeded", value: true } }]);
  }
}

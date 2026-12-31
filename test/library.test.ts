import { test } from "node:test";
import assert from "node:assert/strict";
import { ConflictError, Library, MemoryBackend } from "../web/library.js";
import { newRecord } from "../web/builddoc.js";

const starter = () => ({
  class: "Sorceress", level: 30, difficulty: "normal", questsDone: true,
  spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
  skill: "Fire Ball", equipment: {}, locks: [], ranks: {}, keep: {},
});
test("create, save and active recovery round trip", async () => {
  const lib = new Library(new MemoryBackend());
  const rec = await lib.create(newRecord("Main", starter()));
  assert.equal(rec.revision, 1);
  const saved = await lib.saveActive({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level: 31 } } }, 1);
  assert.equal(saved.revision, 2);
  assert.equal(saved.document.draft.level, 31);
  const active = await lib.loadActive();
  assert.equal(active?.id, rec.id);
  assert.equal(active?.revision, 2);
});

test("stale revision conflicts without touching the stored record", async () => {
  const lib = new Library(new MemoryBackend());
  const rec = await lib.create(newRecord("Main", starter()));
  await lib.save({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level: 31 } } }, 1);
  await assert.rejects(
    () => lib.save({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level: 32 } } }, 1),
    (e: unknown) => e instanceof ConflictError && e.actual === 2,
  );
  assert.equal((await lib.load(rec.id))?.document.draft.level, 31);
});

test("two writers racing on one backend: exactly one save wins", async () => {
  const backend = new MemoryBackend();
  backend.delayMs = 10;
  const a = new Library(backend), b = new Library(backend);
  const rec = await a.create(newRecord("Main", starter()));
  const attempt = (lib: Library, level: number) =>
    lib.saveActive({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level } } }, 1);
  const results = await Promise.allSettled([attempt(a, 31), attempt(b, 32)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const loser = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.ok(loser.reason instanceof ConflictError);
  assert.equal((await a.load(rec.id))?.revision, 2);
});

test("concurrent create of the same id: exactly one record is stored", async () => {
  const backend = new MemoryBackend();
  backend.delayMs = 10;
  const a = new Library(backend), b = new Library(backend);
  const base = newRecord("Main", starter());
  const results = await Promise.allSettled([
    a.create({ ...base }),
    b.create({ ...base }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await a.list()).length, 1);
});

test("quota failure leaves the previous record intact", async () => {
  const backend = new MemoryBackend();
  const lib = new Library(backend);
  const rec = await lib.create(newRecord("Main", starter()));
  backend.failNext = true;
  await assert.rejects(() => lib.saveActive({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level: 31 } } }, 1), /quota/i);
  const after = await lib.load(rec.id);
  assert.equal(after?.revision, 1);
  assert.equal(after?.document.draft.level, 30);
  assert.equal(await lib.loadActive(), null);
});

test("concurrent saves serialize per record and delayed writes do not reorder", async () => {
  const backend = new MemoryBackend();
  backend.delayMs = 5;
  const lib = new Library(backend);
  const rec = await lib.create(newRecord("Main", starter()));
  const first = lib.save({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level: 31 } } }, 1);
  const second = lib.save({ ...rec, document: { ...rec.document, draft: { ...rec.document.draft, level: 32 } } }, 1);
  const secondCheck = assert.rejects(second, ConflictError); // second used a stale expectation
  await first;
  await secondCheck;
  assert.equal((await lib.load(rec.id))?.document.draft.level, 31);
});

test("delete clears the active pointer and later saves conflict", async () => {
  const lib = new Library(new MemoryBackend());
  const rec = await lib.create(newRecord("Main", starter()));
  await lib.activate(rec.id);
  await lib.remove(rec.id);
  assert.equal(await lib.loadActive(), null);
  await assert.rejects(() => lib.save(rec, 1), ConflictError);
  assert.equal((await lib.list()).length, 0);
});

test("seeded flag is set once", async () => {
  const lib = new Library(new MemoryBackend());
  assert.equal(await lib.seeded(), false);
  await lib.markSeeded();
  assert.equal(await lib.seeded(), true);
});

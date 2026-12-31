import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCopy, craftShortage, emptyStash, hasFinishedWord, importStash, inventoryFromStash,
  parseStash, removeCopy, serializeStash, setBaseCount, setRuneCount, updateCopy, validateStash,
} from "../web/stash.js";
import { Library, MemoryBackend } from "../web/library.js";
import { validateDraft } from "../web/builddoc.js";
import { Service } from "../src/service.ts";
import { stashToInventory } from "../src/inventory.ts";

const twoRings = () => {
  let s = emptyStash();
  s = addCopy(s, { id: "ring-1", kind: "item", name: "Ring of Engagement", base: "rin", rolls: { "2:hp": 10 } });
  s = addCopy(s, { id: "ring-2", kind: "item", name: "Ring of Engagement", base: "rin", rolls: { "2:hp": 20 } });
  s = addCopy(s, { id: "lore-1", kind: "runeword", name: "Lore", base: "cap" });
  s = setRuneCount(s, "Ort", 1);
  s = setBaseCount(s, "crs", 4, 1);
  return s;
};

test("two unequal rings, a finished word and mixed bases round-trip through a backup", () => {
  const s = twoRings();
  const back = parseStash(JSON.stringify(serializeStash(s)));
  assert.deepEqual(back.copies.map((c) => [c.id, c.rolls]), [["ring-1", { "2:hp": 10 }], ["ring-2", { "2:hp": 20 }], ["lore-1", undefined]]);
  assert.deepEqual(back.runes, { Ort: 1 });
  assert.deepEqual(back.bases, [{ code: "crs", sockets: 4, count: 1 }]);
  // Changing one copy leaves the other intact.
  const changed = updateCopy(back, "ring-1", { rolls: { "2:hp": 15 } });
  assert.equal(changed.copies.find((c) => c.id === "ring-1")!.rolls!["2:hp"], 15);
  assert.equal(changed.copies.find((c) => c.id === "ring-2")!.rolls!["2:hp"], 20);
  assert.deepEqual(removeCopy(changed, "ring-2").copies.map((c) => c.id), ["ring-1", "lore-1"]);
});

test("duplicate copy ids and invalid counts fail the whole restore", () => {
  const bad = { format: "horadric-stash", version: 1, copies: [
    { id: "x", kind: "item", name: "Magefist", base: "tgl" },
    { id: "x", kind: "item", name: "Magefist", base: "tgl" },
  ], runes: {}, bases: [] };
  assert.throws(() => parseStash(JSON.stringify(bad)), /Duplicate copy id "x" at copies\[1\]/);
  assert.throws(() => validateStash({ ...emptyStash(), runes: { Ort: -1 } }), /nonnegative/);
  assert.throws(() => validateStash({ ...emptyStash(), runes: { Ort: 1.5 } }), /nonnegative/);
  assert.throws(() => validateStash({ ...emptyStash(), bases: [{ code: "qui", sockets: 0, count: 1 }] }), /bases\[0\]/);
  assert.throws(() => importStash(" ".repeat(262145)), /exceeds/);
});

test("craft preview: one loose Ort cannot serve two crafts; a finished word costs nothing", () => {
  const s = twoRings(); // one loose Ort; Lore needs El + Ort + Sol
  assert.deepEqual(craftShortage(s, ["El", "Ort", "Sol"]), [
    { rune: "El", missing: 1 }, { rune: "Sol", missing: 1 },
  ]);
  assert.deepEqual(craftShortage(s, ["Ort", "Ort"]), [{ rune: "Ort", missing: 1 }]);
  assert.equal(hasFinishedWord(s, "Lore", "cap"), true);
  assert.equal(hasFinishedWord(s, "Lore", "qui"), false);
});

test("inventoryFromStash expands counts and never releases installed fillers", () => {
  let s = twoRings();
  s = addCopy(s, { id: "spirit", kind: "runeword", name: "Spirit Forge", base: "qui", fillers: ["r01", "r01"] });
  const inv = inventoryFromStash(s);
  assert.deepEqual(inv.items, ["Ring of Engagement", "Ring of Engagement"]);
  assert.deepEqual(inv.runewords, [{ name: "Lore", base: "cap" }, { name: "Spirit Forge", base: "qui" }]);
  assert.deepEqual(inv.runes, ["Ort"]); // installed Tal runes are not loose stock
  assert.deepEqual(inv.bases, [{ code: "crs", sockets: 4 }]);
});

test("stash revision checks reject a stale second writer", async () => {
  const lib = new Library(new MemoryBackend());
  const first = await lib.saveStash(emptyStash(), 0);
  assert.equal(first.revision, 1);
  await assert.rejects(() => lib.saveStash(emptyStash(), 0), /already exists/);
  await lib.saveStash(emptyStash(), 1);
  await assert.rejects(() => lib.saveStash(emptyStash(), 1), /changed elsewhere/);
  assert.equal((await lib.loadStash()).revision, 2);
});

test("stashToInventory validates copies against the tables", () => {
  const svc = new Service();
  const inv = stashToInventory(twoRings(), svc.items, (n) => svc.optimizer.runeNumber(n));
  assert.deepEqual(inv.items, ["Ring of Engagement", "Ring of Engagement"]);
  assert.deepEqual(inv.runewords, [{ name: "Lore", base: "cap" }]);
  assert.throws(() => stashToInventory({ copies: [{ id: "x", kind: "runeword", name: "Lore", base: "qui" }] }, svc.items, (n) => svc.optimizer.runeNumber(n)), /cannot use base/);
  assert.throws(() => stashToInventory({ copies: [{ id: "x", kind: "item", name: "No Such Item" }] }, svc.items, (n) => svc.optimizer.runeNumber(n)), /Unknown or ambiguous/);
  assert.throws(() => stashToInventory({ copies: [], bases: [{ code: "qui", sockets: 3, count: 1 }] }, svc.items, (n) => svc.optimizer.runeNumber(n)), /Invalid socketed base/);
  const withBase = stashToInventory({ copies: [], bases: [{ code: "crs", sockets: 4, count: 2 }] }, svc.items, (n) => svc.optimizer.runeNumber(n));
  assert.deepEqual(withBase.bases, [{ code: "crs", sockets: 4 }, { code: "crs", sockets: 4 }]);
});

test("build documents carry ownership and stash revision without breaking legacy drafts", () => {
  const draft = validateDraft({
    class: "Sorceress", level: 30, difficulty: "normal", questsDone: true, spareStats: "vitality",
    roll: "avg", objective: "hit", constraints: {}, equipment: {}, locks: [], ranks: {}, keep: {},
    ownership: "stash", stashRevision: 3,
  });
  assert.equal(draft.ownership, "stash");
  assert.equal(draft.stashRevision, 3);
  assert.throws(() => validateDraft({ ...draft, ownership: "cloud" }), /ownership/);
});

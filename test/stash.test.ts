import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCopy, craftShortage, emptyStash, hasFinishedWord, importStash, inventoryFromStash,
  parseStash, removeCopy, serializeStash, setBaseCount, setRuneCount, stashDiff, updateCopy, validateStash,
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

test("exact stash ring copies preserve identity and rolls without treating rings as socketed bases", () => {
  const svc = new Service();
  const inventory = stashToInventory(twoRings(), svc.items, (n) => svc.optimizer.runeNumber(n));
  const req = { class: "Sorceress", level: 80, skill: "Fire Ball", difficulty: "normal" as const,
    skillPoints: { "Fire Ball": 1, "Fire Bolt": 1 }, inventory,
    exactGear: {
      ring1: { id: "unique:Ring of Engagement", base: "rin", copyId: "ring-1", rolls: { "2:hp": 10 } },
      ring2: { id: "unique:Ring of Engagement", base: "rin", copyId: "ring-2", rolls: { "2:hp": 20 } },
    } };
  const result = svc.evaluate(req);
  const gear = Object.fromEntries(result.gear.map((g) => [g.slot, g.exact]));
  assert.equal(result.sheet.life, svc.evaluate({ ...req, inventory: undefined, exactGear: {} }).sheet.life + 30);
  assert.deepEqual(gear.ring1, req.exactGear.ring1);
  assert.deepEqual(gear.ring2, req.exactGear.ring2);
  assert.throws(() => svc.evaluate({ ...req, exactGear: { ring1: req.exactGear.ring1, ring2: req.exactGear.ring1 } }), /inventory|available|copy/i);
});

test("stash import rejects invalid roll keys, ranges and socket fillers", () => {
  const svc = new Service();
  const convert = (copy: any) => stashToInventory({ copies: [copy] }, svc.items, (n) => svc.optimizer.runeNumber(n));
  assert.throws(() => convert({ id: "r", kind: "item", name: "Ring of Engagement", base: "rin", rolls: { "99:nope": 1 } }), /Unknown roll override/);
  assert.throws(() => convert({ id: "r", kind: "item", name: "Ring of Engagement", base: "rin", rolls: { "2:hp": 99 } }), /between 10 and 20/);
  assert.throws(() => convert({ id: "r", kind: "item", name: "Magefist", base: "tgl", fillers: ["not-a-gem"] }), /Expected 0 socket fillers|Unknown socket filler/);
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

test("bound rolls, installed fillers and loose crafting resources are independent", () => {
  const svc = new Service();
  const { optimizer } = svc;
  const convert = (stash: Parameters<typeof stashToInventory>[0]) => stashToInventory(stash, svc.items, n => optimizer.runeNumber(n));
  const ring = { id: "unique:Ring of Engagement", base: "rin", copyId: "ring-1", rolls: { "2:hp": 20 } };
  assert.throws(() => optimizer.validateEquipment("Sorceress", 80, "avg", { ring1: ring }, convert(twoRings())), /copy|rolls/);
  const armor = { id: "unique:Spirit Forge", base: "xng", copyId: "forge", fillers: ["r09", "r09"] };
  const lore = svc.items.find("Lore").find(i => i.runes)!;
  const helm = { id: lore.id, base: "cap" };
  const stash = { copies: [{ id: "forge", kind: "item" as const, name: "Spirit Forge", base: "xng", fillers: ["r09", null] }],
    runes: { Ort: 1, Sol: 1 }, bases: [{ code: "cap", sockets: 2, count: 1 }] };
  const stock = optimizer.validateEquipment("Sorceress", 80, "avg", { armor }, convert(stash))!;
  assert.deepEqual(stock.craftShortage(lore, svc.items).missing, [{ code: "r09", count: 1 }]);
  assert.throws(() => optimizer.validateEquipment("Sorceress", 80, "avg", { armor, helm }, convert(stash)), /inventory/);
  assert.throws(() => optimizer.validateEquipment("Sorceress", 80, "avg", { armor: { ...armor, fillers: [null, null] } }, convert(stash)), /Installed/);
  const available = convert({ ...stash, runes: { Ort: 2, Sol: 1 } });
  const result = svc.evaluate({ class: "Sorceress", level: 80, skill: "Fire Ball", exactGear: { armor, helm }, inventory: available });
  assert.ok(result.inventoryUsed?.some(r => r.name === "Lore" && r.source === "craft"));
  assert.deepEqual(stash.runes, { Ort: 1, Sol: 1 });
});

const charmStash = () => {
  let s = emptyStash();
  s = addCopy(s, { id: "anni", kind: "charm", name: "Annihilus", code: "cm1" });
  s = addCopy(s, { id: "small", kind: "charm", name: "Small Charm", code: "cm3" });
  return s;
};

test("charm copies keep their table code, rolls and declared properties through a backup", () => {
  let s = charmStash();
  s = updateCopy(s, "small", { mods: [{ stat: "strength", min: 20, max: 20, param: "char" }], rolls: { "0:str": 20 } });
  assert.deepEqual(s.copies.map((c) => [c.id, c.kind, c.code]), [["anni", "charm", "cm1"], ["small", "charm", "cm3"]]);
  // Export stamps the backup time. Force a distinct source time even on a fast run.
  s = { ...s, updatedAt: 1 };
  const backup = serializeStash(s);
  assert.ok(backup.updatedAt > s.updatedAt);
  const back = importStash(JSON.stringify(backup));
  assert.deepEqual(back, { ...s, updatedAt: backup.updatedAt });
  assert.throws(() => addCopy(s, { kind: "charm", name: "Small Charm" }), /code/);
  assert.throws(() => updateCopy(s, "small", { mods: Array.from({ length: 13 }, (_, i) => ({ stat: "s" + i, min: 0, max: 0 })) }), /12/);
  assert.throws(() => updateCopy(s, "small", { mods: [{ stat: "strength", min: 1 }] }), /numeric/);
  assert.throws(() => updateCopy(s, "small", { rolls: { "0:str": 1.5 } }), /whole number/);
  assert.throws(() => updateCopy(s, "small", { code: "" }), /code/);
  // Clearing an optional field through the editor really removes it, while a
  // stored document may not carry a null in its place.
  const cleared = updateCopy(s, "small", { mods: null, rolls: null }).copies.find((c) => c.id === "small")!;
  assert.equal(cleared.mods, undefined);
  assert.equal(cleared.rolls, undefined);
  const rejected: unknown = { id: "nullmods", kind: "charm", name: "Small Charm", code: "cm3", mods: null };
  assert.throws(() => addCopy(s, rejected as Parameters<typeof addCopy>[1]), /array/);
});

test("charm copies never become gear, socketed bases or loose runes", () => {
  const svc = new Service();
  const stash = { ...charmStash(), runes: { Ort: 1 }, bases: [{ code: "crs", sockets: 4, count: 1 }] };
  const inv = stashToInventory(stash, svc.items, (n) => svc.optimizer.runeNumber(n));
  assert.deepEqual([inv.items, inv.runewords, inv.copies], [[], [], []]);
  assert.deepEqual(inv.runes, ["Ort"]);
  assert.equal(inv.bases?.length, 1);
  // The client-side legacy view agrees: charms are not stock.
  const view = inventoryFromStash(stash);
  assert.deepEqual([view.items, view.runewords], [[], []]);
});

// A restore has to say what it replaces before it is confirmed, and the only
// honest summary is one computed from the two validated documents.
test("a restore preview names both copies when one rolled copy replaces another", () => {
  const before = twoRings();
  // Same three copies, but ring-1 is gone and a differently rolled copy is in
  // its place: the count alone would say "nothing changed".
  let after = removeCopy(before, "ring-1");
  after = addCopy(after, { id: "ring-3", kind: "item", name: "Ring of Engagement", base: "rin", rolls: { "2:hp": 33 } });
  const diff = stashDiff(before, after);
  assert.equal(diff.identical, false);
  assert.deepEqual(diff.removed.map((c) => [c.id, c.rolls]), [["ring-1", { "2:hp": 10 }]]);
  assert.deepEqual(diff.added.map((c) => [c.id, c.rolls]), [["ring-3", { "2:hp": 33 }]]);
  assert.deepEqual(diff.changed, []);
  assert.deepEqual(diff.copyCount, { from: 3, to: 3 }, "equal totals are still a replacement");
});

test("a restore preview separates rolls, runes and base counts from copy identity", () => {
  const before = twoRings();
  let after = updateCopy(before, "ring-2", { rolls: { "2:hp": 21 } });
  after = setRuneCount(after, "Ort", 3);
  after = setRuneCount(after, "Sol", 1);
  after = setBaseCount(after, "crs", 4, 0);
  const diff = stashDiff(before, after);
  assert.deepEqual(diff.changed.map((c) => [c.id, c.name, c.fields]), [["ring-2", "Ring of Engagement", ["rolls"]]]);
  assert.deepEqual(diff.runes, [{ rune: "Ort", from: 1, to: 3, delta: 2 }, { rune: "Sol", from: 0, to: 1, delta: 1 }]);
  assert.deepEqual(diff.bases, [{ code: "crs", sockets: 4, from: 1, to: 0, delta: -1 }]);
  assert.deepEqual(diff.added, []);
  assert.deepEqual(diff.removed, []);
});

test("an unchanged backup is identical even when its revision and timestamp moved", () => {
  const s = twoRings();
  const untouched = { ...structuredClone(s), revision: s.revision + 4, updatedAt: s.updatedAt + 10_000 };
  // Confirming the same backup twice must be recognisable as a no-op.
  assert.equal(stashDiff(s, untouched).identical, true);
  const restored = parseStash(JSON.stringify(serializeStash(s)));
  assert.equal(stashDiff(s, restored).identical, true);
  assert.deepEqual(stashDiff(restored, restored).copyCount, { from: 3, to: 3 });
});

test("a restore preview refuses a backup whose last entry is malformed", () => {
  const bad = { format: "horadric-stash", version: 1, revision: 2, copies: [
    { id: "a", kind: "item", name: "Magefist", base: "tgl" },
    { id: "b", kind: "item", name: "Vox", base: "lgl" },
    { id: "c", kind: "gem", name: "Skull", base: "suw" },
  ], runes: {}, bases: [] };
  assert.throws(() => stashDiff(twoRings(), bad), /copies\[2\]\.kind must be item, runeword or charm/);
});

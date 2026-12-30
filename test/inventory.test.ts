import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";

const s = new Service();
const req = { class: "Sorceress", level: 80, skill: "Fire Ball", restarts: 0 };
test("empty inventory and missing locks cannot conjure gear", () => {
  assert.deepEqual(s.optimize({ ...req, inventory: {} }).inventoryUsed, []);
  assert.throws(() => s.optimize({ ...req, inventory: {}, locked: { gloves: "Magefist" } }), /inventory/);
  assert.throws(() => s.optimize({ ...req, inventory: { items: ["Typo"] } }), /Unknown/);
  const r = s.optimize({ ...req, inventory: { items: ["Magefist"] } });
  assert.deepEqual(r.inventoryUsed?.map(x => x.name), ["Magefist"]);
});

test("a single ring can be used once even when locked", () => {
  const ring = "The Stone of Jordan", locked = { ring1: ring, ring2: ring };
  const one = { items: [ring] };
  const r = s.optimize({ ...req, inventory: one, locked: { ring1: ring }, restarts: 1 });
  assert.equal(r.inventoryUsed?.length, 1);
  assert.equal(r.gear.find(x => x.slot === "ring2")?.name, "(empty)");
  assert.throws(() => s.optimize({ ...req, inventory: one, locked }), /inventory/);
  assert.equal(s.optimize({ ...req, inventory: { items: [ring, ring] }, locked }).inventoryUsed?.length, 2);
});

test("Lore and Spirit compete for Ort unless one is already made", () => {
  const locked = { helm: "Lore", weapon: "Spirit" };
  const bases = [{ code: "cap", sockets: 2 }, { code: "crs", sockets: 4 }];
  const runes = ["Ort","Sol","Tal","Thul","Amn"];
  assert.throws(() => s.optimize({ ...req, locked, inventory: { bases, runes } }), /inventory/);
  const inventory = { bases, runes: [...runes, "Ort"] };
  const first = s.optimize({ ...req, locked, inventory });
  assert.deepEqual(first.inventoryUsed?.map(x => x.base), ["cap", "crs"]);
  assert.deepEqual(s.optimize({ ...req, locked, inventory }).inventoryUsed, first.inventoryUsed);
  const ready = s.optimize({ ...req, locked, inventory: { runewords: [{ name: "Lore", base: "cap" }], bases: [bases[1]], runes } });
  assert.deepEqual(ready.inventoryUsed?.map(x => x.source), ["owned", "craft"]);
  assert.throws(() => s.optimize({ ...req, locked, inventory: { ...inventory, bases: [bases[0], {code:"crs", sockets:3}] } }), /inventory/);
});

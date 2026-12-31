import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { activeCharmMods, charmCatalog, heroGrid, searchCharms, validateLayout, type CharmLayout } from "../src/charms.ts";

const svc = new Service();
const catalog = charmCatalog(svc.data);

test("charm footprints and hero grid come from the tables", () => {
  assert.deepEqual(heroGrid(svc.data), { width: 10, height: 8 });
  assert.equal(catalog.get("cm1")?.width, 1);
  assert.equal(catalog.get("cm1")?.height, 1);
  assert.equal(catalog.get("cm2")?.height, 2);
  assert.equal(catalog.get("cm3")?.height, 3);
  assert.equal(catalog.get("cm3")?.levelReq, 0);
});

test("layout validation rejects collisions, edges, reserved cells and duplicates", () => {
  const grid = { width: 10, height: 8 };
  const layout: CharmLayout = { grid, placements: [
    { copyId: "a", code: "cm3", x: 0, y: 0 },
    { copyId: "b", code: "cm1", x: 0, y: 2 }, // overlaps a
  ]};
  assert.equal(validateLayout(layout, catalog).ok, false);
  const edge: CharmLayout = { grid, placements: [{ copyId: "a", code: "cm3", x: 0, y: 6 }] };
  assert.match(validateLayout(edge, catalog).errors.join(" "), /outside/);
  const reserved: CharmLayout = { grid, reserved: [[1, 1]], placements: [{ copyId: "a", code: "cm1", x: 1, y: 1 }] };
  assert.match(validateLayout(reserved, catalog).errors.join(" "), /reserved/);
  const dup: CharmLayout = { grid, placements: [
    { copyId: "a", code: "cm1", x: 0, y: 0 }, { copyId: "a", code: "cm1", x: 1, y: 0 },
  ]};
  assert.match(validateLayout(dup, catalog).errors.join(" "), /more than once/);
  assert.equal(validateLayout({ grid, placements: [{ copyId: "a", code: "cm3", x: 0, y: 0 }] }, catalog).ok, true);
});

test("active mods apply supported stats once and disclose unknown ones", () => {
  const copies = [{ id: "a", code: "cm1", mods: [
    { stat: "item_fastercastrate", min: 10, max: 10, code: "fcr" },
    { stat: "made_up_stat", min: 1, max: 1, code: "x" },
  ]}];
  const { mods, unsupported } = activeCharmMods(
    { grid: { width: 10, height: 8 }, placements: [{ copyId: "a", code: "cm1", x: 0, y: 0 }] },
    copies, (s) => s === "item_fastercastrate");
  assert.equal(mods.length, 1);
  assert.deepEqual(unsupported, [{ copyId: "a", stat: "made_up_stat" }]);
});

test("charm mods change the sheet through evaluation", () => {
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
  };
  const plain = svc.evaluate(req);
  const withCharm = svc.evaluate({ ...req, charmMods: [{ stat: "item_fastercastrate", min: 10, max: 10, code: "fcr" }] });
  assert.equal(withCharm.sheet.fcr, plain.sheet.fcr + 10);
  assert.equal(withCharm.averageDamagePerHit, plain.averageDamagePerHit);
});

test("bounded search finds the best legal layout on a tiny board", () => {
  const small = new Map([...catalog].filter(([k]) => ["cm1", "cm2"].includes(k)));
  const copies = [
    { id: "a", code: "cm1" }, { id: "b", code: "cm2" },
  ];
  const start: CharmLayout = { grid: { width: 2, height: 2 }, placements: [], reserved: [[0, 0]] };
  // Score rewards placing both, and placing the tall charm in column 1.
  const score = (l: CharmLayout) => l.placements.length * 10 + (l.placements.some((p) => p.copyId === "b" && p.x === 1) ? 5 : 0);
  const out = searchCharms(start, copies, small, score, 500);
  assert.equal(out.layout.placements.length, 2);
  assert.equal(validateLayout(out.layout, small).ok, true);
  assert.equal(out.score, 25);
});

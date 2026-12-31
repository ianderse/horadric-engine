import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { compareUpgrades } from "../src/upgrades.ts";

const base = {
  class: "Sorceress", level: 30, difficulty: "normal" as const, skill: "Fire Ball",
  roll: "avg" as const, spareStats: "vitality" as const, objective: "hit" as const,
  questsDone: true, constraints: {},
  skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
};

test("planner upgrades evaluate one slot against the exact loadout", () => {
  const svc = new Service();
  const exactGear = {
    gloves: { id: "unique:Magefist", base: "tgl" },
    ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 10 } },
    ring2: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 20 } },
  };
  const out = svc.upgradesExact({ ...base, exactGear, locks: ["gloves"], upgradeOptions: { limit: 5 } });
  assert.equal(out.baseline.feasible, true);
  assert.ok(out.recommendations.length > 0);
  for (const r of out.recommendations as { slot: string; exact?: { id: string; base: string }; gain: number }[]) {
    assert.ok(r.exact?.id && r.exact?.base, "recommendation carries an exact replay payload");
    assert.notEqual(r.slot, "gloves", "locked slot is never tested");
    assert.ok(r.gain > 0);
  }
  // Other slots keep their exact copies: re-evaluating a recommendation
  // preserves the untouched ring's rolls.
  const rec = out.recommendations[0] as { slot: string; exact: { id: string; base: string } };
  const replay = svc.evaluate({ ...base, exactGear: { ...exactGear, [rec.slot as "ring1"]: rec.exact } });
  assert.equal(replay.feasible, true);
});

test("budget zero keeps only explicitly free options", () => {
  const svc = new Service();
  const out = svc.upgradesExact({
    ...base, exactGear: { gloves: { id: "unique:Magefist", base: "tgl" } },
    upgradeOptions: { budget: 0, prices: { Magefist: 0, "Ring of Engagement": 3 }, limit: 10 },
  });
  assert.equal(out.recommendations.length, 0, "unpriced and positive-price options are excluded");
});

test("compareUpgrades distinguishes same-name same-base copies by exact key", () => {
  const current = [{ name: "Ring of Engagement", base: { code: "rin" }, vec: [], types: new Set(), twoHanded: false, sockets: 0, apply: 1, reqStr: 0, reqDex: 0, ed: 0, maxEd: 0, eth: false, bonuses: [], levelReq: 0, key: "10" }];
  const candidates = { ring1: [
    { ...current[0], key: "10" }, // identical copy: skipped
    { ...current[0], key: "20" }, // better-rolled copy: evaluated
  ] };
  const baseline = { damage: 10, sheet: {} };
  const out = compareUpgrades({ limit: 10 }, baseline as never, ["ring1"], current as never, candidates as never,
    () => ({ result: { damage: 12, sheet: {} } as never }), (r) => r.damage, false, (c) => (c as never as { key: string }).key);
  assert.equal(out.recommendations.length, 1);
  assert.equal(out.recommendations[0].gain, 2);
});

test("compareUpgrades reports absolute gain with no percentage for a zero baseline", () => {
  const current = [{ name: "A", base: { code: "rin" }, vec: [], types: new Set(), twoHanded: false, sockets: 0, apply: 1, reqStr: 0, reqDex: 0, ed: 0, maxEd: 0, eth: false, bonuses: [], levelReq: 0 }];
  const out = compareUpgrades({ limit: 10 }, { damage: 0, sheet: {} } as never, ["ring1"], current as never,
    { ring1: [{ ...current[0], name: "B" }] } as never,
    () => ({ result: { damage: 5, sheet: {} } as never }), (r) => r.damage, false);
  assert.equal(out.recommendations.length, 1);
  assert.equal(out.recommendations[0].gain, 5);
  assert.equal(out.recommendations[0].percent, null);
});

test("owned and catalog DPS swaps replay independently with prices and fixed IAS hands", () => {
  const svc = new Service();
  const request = { ...base, exactGear: {}, objective: "dps" as const, extraStats: { item_fastercastrate: 100 } };
  const filter = { slots: ["gloves" as const], prices: { Magefist: 5 }, budget: 5 };
  const owned = svc.upgradesExact({ ...request, inventory: { items: ["Magefist"] }, upgradeOptions: { ...filter, source: "owned" } });
  const rec = owned.recommendations[0];
  assert.equal(rec.source, "owned");
  assert.equal(rec.cost, 5);
  const replay = svc.evaluate({ ...request, exactGear: { gloves: { id: "unique:Magefist", base: "tgl" } } });
  assert.equal(rec.after, Math.round(replay.damageExact * 25 / replay.throughput!.frames * 100) / 100);
  assert.ok(Number.isFinite(rec.gain));
  assert.deepEqual(svc.upgradesExact({ ...request, upgradeOptions: { ...filter, source: "owned" } }).recommendations, []);
  for (const source of ["all", "catalog"] as const) {
    const catalog = svc.upgradesExact({ ...request, inventory: {}, upgradeOptions: { ...filter, source } });
    assert.equal(catalog.recommendations[0].source, "catalog");
    assert.equal(catalog.recommendations[0].after, rec.after);
  }
  const ias = svc.upgradesExact({ ...request, timing: { stat: "ias", context: { weapon: "empty", offhand: "empty" },
    breakpoints: [{ minimum: 0, frames: 10 }] }, upgradeOptions: { slots: ["weapon", "offhand"] } });
  assert.deepEqual(ias.recommendations, []);
});

test("craftable upgrades distinguish loose recipe stock from owned gear", () => {
  const svc = new Service();
  const request = { ...base, exactGear: {}, inventory: { runes: ["Ort", "Sol"], bases: [{ code: "cap", sockets: 2 }] } };
  const slots = ["helm" as const];
  const crafts = svc.upgradesExact({ ...request, upgradeOptions: { source: "craft", slots } });
  assert.ok(crafts.recommendations.some(r => r.item === "Lore" && r.source === "craft"));
  assert.deepEqual(svc.upgradesExact({ ...request, upgradeOptions: { source: "owned", slots } }).recommendations, []);
});

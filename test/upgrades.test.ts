import assert from "node:assert/strict";
import { test } from "node:test";
import { Service } from "../src/service.ts";

const s = new Service();
const req = { class: "Sorceress", skill: "Fire Ball", level: 80, gear: {},
  inventory: { items: ["Burning Soul", "Magefist"] }, extraStats: { item_fastercastrate: 100 } };

test("single-slot gains reproduce with the same hard points and target", () => {
  const r = s.upgrades(req);
  assert.equal(r.recommendations.length, 2);
  assert.equal(r.recommendations[0].item, "Burning Soul");
  for (const u of r.recommendations) {
    assert.equal(u.slot, "gloves");
    const check = s.evaluate({ ...req, gear: { gloves: u.item }, skillPoints: r.baseline.skillPoints });
    assert.ok(Math.abs(check.averageDamagePerHit - u.after) < 0.06);
    assert.ok(Math.abs(u.after - r.before - u.gain) < 0.02);
    assert.equal(u.sheetChanges.life, check.sheet.life - r.baseline.sheet.life);
    assert.equal(u.cost, null);
  }
  const dps = s.upgrades({ ...req, objective: "dps", limit: 1 });
  assert.equal(dps.recommendations.length, 1);
  assert.equal(dps.recommendations[0].item, "Magefist");
  assert.equal(dps.recommendations[0].sheetChanges.fcr, 20);
});

test("price ceilings exclude unpriced and expensive swaps, zero means free", () => {
  const prices = { Magefist: 4 };
  assert.deepEqual(s.upgrades({ ...req, prices, budget: 3 }).recommendations, []);
  const r = s.upgrades({ ...req, prices: { ...prices, "Burning Soul": 0 }, budget: 0 });
  assert.equal(r.recommendations.length, 1);
  assert.equal(r.recommendations[0].cost, 0);
  assert.throws(() => s.upgrades({ ...req, budget: -1 }), /nonnegative/);
});

test("filters preserve required stats and do not duplicate equipped items", () => {
  const held = { ...req, gear: { gloves: "Magefist" } };
  assert.equal(s.upgrades(held).recommendations[0].replace, "Magefist");
  assert.deepEqual(s.upgrades({ ...held, constraints: { fcr: 105 } }).recommendations, []);
  assert.deepEqual(s.upgrades({ ...req, slots: ["helm"] }).recommendations, []);
  const ring = "The Stone of Jordan";
  const equipped = { ...req, gear: { ring1: ring }, inventory: { items: [ring] } };
  assert.deepEqual(s.upgrades(equipped).recommendations, []);
  assert.equal(s.upgrades({ ...equipped, inventory: { items: [ring, ring] } }).recommendations[0].slot, "ring2");
});

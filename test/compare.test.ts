import { test } from "node:test";
import assert from "node:assert/strict";
import { buildComparison, comparisonTarget, damageComparable, type CompareRow } from "../web/compare.js";

const draft = (over: Record<string, unknown> = {}) => ({
  class: "Sorceress", level: 30, difficulty: "normal", questsDone: true,
  spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
  skill: "Fire Ball", equipment: {}, locks: [], ranks: { "Fire Ball": 1, "Fire Bolt": 1 }, keep: {},
  ...over,
});
const result = (over: Record<string, unknown> = {}) => ({
  averageDamagePerHit: 11.2, damageExact: 11.2, feasible: true, unmet: [],
  sheet: { life: 100, fireRes: 10, fcr: 104 }, skillLevel: 1,
  ...over,
});
const byLabel = (rows: CompareRow[], label: string) => rows.find((r) => r.label === label)!;
const inSection = (rows: CompareRow[], section: string, label: string) => rows.find((r) => r.section === section && r.label === label)!;

test("104 vs 105 FCR: same per-hit damage, +1pp, 9 vs 8 frames, 12.5% DPS from unrounded values", () => {
  const a = { draft: draft({ objective: "dps", extraStats: { item_fastercastrate: 104 } }), result: result({ sheet: { life: 100, fireRes: 10, fcr: 104 }, throughput: { frames: 9, hitsPerCycle: 1, hitChance: 1, expectedDps: 31.1, nextBreakpoint: 105 } }) };
  const b = { draft: draft({ objective: "dps", extraStats: { item_fastercastrate: 105 } }), result: result({ sheet: { life: 100, fireRes: 10, fcr: 105 }, throughput: { frames: 8, hitsPerCycle: 1, hitChance: 1, expectedDps: 35.0, nextBreakpoint: 105 } }) };
  const { rows, comparable } = buildComparison(a, b);
  assert.equal(comparable, true);
  assert.equal(byLabel(rows, "Average damage per hit").delta, 0);
  assert.equal(byLabel(rows, "Average damage per hit").pct, 0);
  assert.equal(byLabel(rows, "Frames").a, 9);
  assert.equal(byLabel(rows, "Frames").b, 8);
  assert.ok(Math.abs(byLabel(rows, "Expected DPS").pct! - 12.5) < 1e-9);
  assert.equal(byLabel(rows, "fcr").delta, 1);
  assert.equal(byLabel(rows, "fcr").unit, "pp");
});

test("swap reverses signed differences and percentages recalculate from the new A", () => {
  const a = { draft: draft(), result: result({ damageExact: 10, averageDamagePerHit: 10, sheet: { life: 100, fireRes: 10, fcr: 0 } }) };
  const b = { draft: draft(), result: result({ damageExact: 12, averageDamagePerHit: 12, sheet: { life: 120, fireRes: 25, fcr: 0 } }) };
  const fwd = buildComparison(a, b), rev = buildComparison(b, a);
  assert.equal(byLabel(fwd.rows, "Average damage per hit").delta, 2);
  assert.equal(byLabel(rev.rows, "Average damage per hit").delta, -2);
  assert.ok(Math.abs(byLabel(fwd.rows, "Average damage per hit").pct! - 20) < 1e-9);
  assert.ok(Math.abs(byLabel(rev.rows, "Average damage per hit").pct! - (-100 / 6)) < 1e-9);
  assert.equal(byLabel(fwd.rows, "fireRes").delta, 15);
  assert.equal(byLabel(fwd.rows, "fireRes").unit, "pp");
});

test("zero baseline yields no percentage; missing values are not zero", () => {
  const a = { draft: draft(), result: result({ damageExact: 0, averageDamagePerHit: 0, sheet: { life: 100 } }) };
  const b = { draft: draft(), result: result({ damageExact: 5, averageDamagePerHit: 5, sheet: { life: 100, mana: 50 } }) };
  const { rows } = buildComparison(a, b);
  assert.equal(byLabel(rows, "Average damage per hit").pct, null);
  assert.equal(byLabel(rows, "mana").a, null);
  assert.equal(byLabel(rows, "mana").b, 50);
  assert.equal(byLabel(rows, "mana").changed, true);
});

test("mismatched primary or target suppresses damage deltas but keeps per-side values", () => {
  const a = { draft: draft(), result: result() };
  const b = { draft: draft({ skill: "Meteor", monster: "Baal", enemyResist: { fire: 50 } }), result: result({ damageExact: 30, averageDamagePerHit: 30 }) };
  const { rows, comparable } = buildComparison(a, b);
  assert.equal(comparable, false);
  const dmg = byLabel(rows, "Average damage per hit");
  assert.equal(dmg.comparable, false);
  assert.equal(dmg.delta, null);
  assert.equal(dmg.a, 11.2);
  assert.equal(dmg.b, 30);
  assert.match(dmg.reason!, /Assumptions differ/);
});

test("infeasible side suppresses damage deltas even when assumptions match", () => {
  const a = { draft: draft(), result: result({ feasible: false, damageExact: 10, unmet: ["fcr: need 105"] }) };
  const b = { draft: draft(), result: result({ feasible: true, damageExact: 11.07 }) };
  const { rows } = buildComparison(a, b);
  const dmg = byLabel(rows, "Average damage per hit");
  assert.equal(dmg.delta, null);
  assert.equal(dmg.comparable, false);
  assert.match(dmg.reason ?? "", /requirements/);
  assert.equal(byLabel(rows, "Feasible").a, false);
});

test("one failed side keeps the other readable with no misleading gain", () => {
  const a = { draft: draft(), result: result() };
  const b = { draft: draft({ ranks: { "Fire Ball": 1 } }), result: null, error: "Fire Ball requires a hard point in Fire Bolt." };
  const { rows, errors } = buildComparison(a, b);
  assert.equal(errors.b, "Fire Ball requires a hard point in Fire Bolt.");
  assert.equal(byLabel(rows, "Average damage per hit").delta, null);
  assert.equal(byLabel(rows, "life").a, 100);
  assert.equal(byLabel(rows, "life").b, null);
});

test("exact identities: same runeword on different bases stays visible in differences-only", () => {
  const a = { draft: draft({ equipment: { weapon: { id: "runeword:Leaf", base: "sst" } } }), result: result() };
  const b = { draft: draft({ equipment: { weapon: { id: "runeword:Leaf", base: "crs" } } }), result: result() };
  const { rows } = buildComparison(a, b, { diffOnly: true, gearLabels: { weapon: (eq) => `${eq.id} · ${eq.base}` } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, "weapon");
  assert.equal(rows[0].changed, true);
});

test("DPS unavailable on one side is explained, not zeroed", () => {
  const a = { draft: draft({ objective: "dps" }), result: result({ throughput: { frames: 9, hitsPerCycle: 1, hitChance: 1, expectedDps: 31.1 } }) };
  const b = { draft: draft({ objective: "dps" }), result: result() }; // hit-only result
  const { rows } = buildComparison(a, b);
  const dps = byLabel(rows, "Expected DPS");
  assert.equal(dps.comparable, false);
  assert.equal(dps.b, null);
  assert.equal(dps.delta, null);
});

test("canonical target comparisons understand target objects and legacy fields", () => {
  const a = draft({
    difficulty: "hell",
    target: { kind: "monster", id: "mephisto", difficulty: "nightmare", enemyResist: { fire: 50, all: 20 }, sundered: true },
    monster: "stale legacy value", enemyResist: { fire: 1 }, versus: "demon",
  });
  const b = draft({
    difficulty: "hell",
    target: { kind: "monster", id: "mephisto", difficulty: "normal", enemyResist: { all: 20, fire: 50 }, sundered: true },
    monsterId: "stale legacy id", enemyResist: { fire: 99 }, versus: "undead",
  });
  assert.equal(comparisonTarget(a).difficulty, "hell", "top-level difficulty has precedence");
  assert.equal(damageComparable(a, b), true, "when target objects exist, stale legacy fields are ignored");
  const changed = draft({ ...b, target: { ...(b as any).target, enemyResist: { all: 20, fire: 0 } } });
  assert.equal(damageComparable(a, changed), false);
  const comparison = buildComparison(
    { draft: a, result: result() },
    { draft: changed, result: result({ damageExact: 22.4 }) },
  );
  const damage = byLabel(comparison.rows, "Average damage per hit");
  assert.equal(damage.comparable, false);
  assert.equal(damage.delta, null);
  assert.match(damage.reason ?? "", /target/);
  assert.equal(byLabel(comparison.rows, "enemyResist").a, '{"all":20,"fire":50}');
  assert.equal(byLabel(comparison.rows, "enemyResist").b, '{"all":20,"fire":0}');
});

test("legacy target values compare with an equivalent normalized target", () => {
  const legacy = draft({ monster: "Mephisto", enemyResist: { fire: 50 }, sundered: true, versus: "undead" });
  const normalized = draft({ target: { kind: "monster", id: "mephisto", enemyResist: { fire: 50 }, sundered: true, versus: "undead" } });
  assert.equal(damageComparable(legacy, normalized), true);
  const { comparable } = buildComparison({ draft: legacy, result: result() }, { draft: normalized, result: result() });
  assert.equal(comparable, true);
});

test("a hireling is compared on its own rows, with exact copy identity", () => {
  const hire = (copyId: string) => draft({
    mercenary: { variant: "Barbarian|1hs-Hell|5|3", level: 75, effectsEnabled: true, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId } } },
  });
  const { rows } = buildComparison({ draft: draft(), result: result() }, { draft: hire("c2"), result: result() });
  assert.equal(byLabel(rows, "weapon").section, "Equipment", "hireling gear never rides in the hero's slot rows");
  assert.equal(byLabel(rows, "weapon").changed, false);
  assert.equal(inSection(rows, "Hireling", "Variant").a, null);
  assert.equal(inSection(rows, "Hireling", "Variant").b, "Barbarian|1hs-Hell|5|3");
  assert.equal(inSection(rows, "Hireling", "Level").b, 75);
  assert.equal(inSection(rows, "Hireling", "Effects on").b, true);
  const mercRows = rows.filter((r) => r.section === "Hireling");
  assert.equal(mercRows.length, 6);
  assert.equal(mercRows.filter((r) => r.changed).length, 4, "variant, level, effects and the weapon moved");
  // Two copies of the same hireling weapon are distinct, exactly as for the hero.
  const diff = buildComparison({ draft: hire("c1"), result: result() }, { draft: hire("c2"), result: result() }, { diffOnly: true });
  assert.deepEqual(diff.rows.map((r) => r.label), ["weapon"]);
  assert.equal(diff.rows[0].exact, true);
});

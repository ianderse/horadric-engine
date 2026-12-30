import assert from "node:assert/strict";
import { test } from "node:test";
import { Service } from "../src/service.ts";

const s = new Service();
const sor = { class: "Sorceress", level: 12, difficulty: "normal", skill: "Fire Ball", gear: {} } as const;
const points = { "Fire Bolt": 1, "Fire Ball": 1 };

test("manual plans preserve hard points and account for quest rewards", () => {
  for (const questsDone of [undefined, false]) {
    const r = s.evaluate({ ...sor, questsDone, skillPoints: points, extraStats: { item_allskills: 3 } });
    assert.deepEqual(r.skillPoints, points);
    assert.equal(r.unspentSkillPoints, questsDone === false ? 9 : 13);
  }
  assert.throws(() => s.optimize({ ...sor, skillPoints: { "Fire Ball": 25 } }), /Fire Ball.*limit.*1/);
  assert.throws(() => s.evaluate({ ...sor, questsDone: false, skillPoints: { ...points, "Fire Bolt": 11 } }), /12.*11/);
  assert.equal(s.evaluate({ ...sor, questsDone: false, skillPoints: { ...points, "Fire Bolt": 10 } }).unspentSkillPoints, 0);
});

test("hard ranks require valid levels, counts, class and unique skill identities", () => {
  for (const level of [0, 12.5, 100]) assert.throws(() => s.evaluate({ ...sor, level }), /level/);
  for (const n of [-1, 0.5, NaN, Infinity])
    assert.throws(() => s.evaluate({ ...sor, skillPoints: { ...points, "Fire Bolt": n } }), /integer/);
  const check = (skillPoints: Record<string, number>) => s.evaluate({ ...sor, skillPoints });
  assert.throws(() => check({ ...points, Zeal: 1 }), /Zeal/);
  assert.throws(() => check({ ...points, "fire ball": 1 }), /duplicate/i);
  assert.throws(() => check({ "Fire Bolt": 1 }), /Fire Ball/);
  assert.throws(() => check({ ...points, "Fire Ball": 2 }), /Fire Ball.*limit.*1/);
  assert.throws(() => s.evaluate({ ...sor, level: 90, skillPoints: { ...points, "Fire Ball": 26 } }), /limit.*25/);
  assert.equal(s.evaluate({ ...sor, level: 36, skillPoints: { ...points, "Fire Ball": 25 } }).skillLevel, 25);
});

test("bonuses cannot replace direct or indirect prerequisites", () => {
  assert.throws(() => s.evaluate({ ...sor, extraStats: { item_allskills: 5 }, skillPoints: { "Fire Ball": 1 } }), /Fire Bolt/);
  assert.throws(() => s.evaluate({ ...sor, level: 40, skill: "Chain Lightning", skillPoints: { "Chain Lightning": 1, Lightning: 1 } }), /Charged Bolt/);
});

test("automatic plans respect the budget, unlock cap and prerequisites", () => {
  assert.throws(() => s.evaluate({ ...sor, level: 1, skill: "Fire Bolt", questsDone: false }), /0 available/);
  for (const difficulty of ["normal", "nightmare", "hell"] as const) {
    for (const questsDone of [true, false]) {
      const r = s.evaluate({ ...sor, difficulty, questsDone });
      assert.equal(r.skillPoints["Fire Ball"], 1);
      assert.ok(r.skillPoints["Fire Bolt"] >= 1);
      assert.ok(r.unspentSkillPoints >= 0);
      const spent = Object.values(r.skillPoints).reduce((sum, n) => sum + n, 0);
      assert.equal(spent + r.unspentSkillPoints, 11 + (questsDone ? { normal: 4, nightmare: 8, hell: 12 }[difficulty] : 0));
    }
  }
});

test("invalid prerequisite data fails safely in both allocation paths", () => {
  const row = s.data.skill("Fire Bolt")!, saved = row.reqskill1;
  try {
    for (const skillPoints of [points, undefined]) {
      row.reqskill1 = "Fire Ball";
      assert.throws(() => s.evaluate({ ...sor, skillPoints }), /Cyclic prerequisite/);
      row.reqskill1 = "unknown skill";
      assert.throws(() => s.evaluate({ ...sor, skillPoints }), /Invalid prerequisite/);
    }
  } finally { row.reqskill1 = saved; }
});

test("evaluation and optimization reject incompatible gear without dropping locks", () => {
  const high = { ...sor, level: 90 };
  for (const [req, gear] of [
    [high, { helm: "Arreat's Face" }],
    [sor, { helm: "Harlequin Crest" }],
    [high, { boots: "Tarnhelm" }],
    [high, { weapon: "The Chieftain", offhand: "Pelta Lunata" }],
    [{ ...high, class: "Paladin", skill: "Zeal" }, { weapon: "Windforce" }],
  ] as const) {
    assert.throws(() => s.evaluate({ ...req, gear }), /Locked item|No legal gear/);
    assert.throws(() => s.optimize({ ...req, locked: gear, restarts: 1 }), /Locked item|No legal gear/);
  }
});

test("attribute and sheet deficits remain visible", () => {
  const req = { ...sor, level: 13, questsDone: false, gear: { offhand: "Sigon's Guard" } };
  const r = s.evaluate(req);
  assert.equal(r.feasible, false);
  assert.equal(r.attributePoints.short, 5);
  assert.match(r.unmet.join(), /5 stat points short/);
  assert.equal(s.evaluate({ ...req, level: 14 }).feasible, true);
  const constrained = s.optimize({ ...sor, constraints: { life: 99999 }, restarts: 0, locked: { helm: "Biggin's Bonnet" } });
  assert.equal(constrained.gear.find(g => g.slot === "helm")?.name, "Biggin's Bonnet");
  assert.equal(constrained.feasible, false);
  assert.match(constrained.unmet.join(), /life: wanted 99999/);
});

test("misspelled slots cannot silently drop gear", () => {
  const gear = { helm: "Biggin's Bonnet", gloves2: "Tarnhelm" };
  assert.throws(() => s.evaluate({ ...sor, gear }), /Unknown gear slot/);
  assert.throws(() => s.optimize({ ...sor, locked: gear }), /Unknown gear slot/);
});

test("required equipment cannot be bypassed with empty slots", () => {
  const amazon = { class: "Amazon", level: 90, skill: "Strafe" };
  assert.throws(() => s.evaluate({ ...amazon, gear: {} }), /No legal gear/);
  assert.throws(() => s.optimize({ ...amazon, locked: { weapon: "empty" }, restarts: 0 }), /No legal gear/);
  assert.ok(s.evaluate({ ...amazon, gear: { weapon: "Windforce" } }).averageDamagePerHit > 0);
  assert.throws(() => s.evaluate({ class: "Paladin", level: 80, skill: "Smite", gear: {} }), /No legal gear/);
});

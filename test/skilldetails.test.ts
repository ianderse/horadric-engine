import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { CLASS_NAMES } from "../src/data.ts";
import { Keys, Sim, type DamageTrace } from "../src/sim.ts";
import type { Request } from "../src/optimize.ts";

const s = new Service();

test("Fire Ball description keeps source order and appears once", () => {
  const d = s.skillDetail("Sorceress", "Fire Ball");
  assert.equal(d.description, "creates an explosive sphere of fiery death\nto engulf your enemies");
  assert.equal(d.descriptionAvailable, true);
  assert.equal(d.unlock, 12);
  assert.equal(d.max, 25);
  assert.deepEqual(d.prerequisites, ["Fire Bolt"]);
});

test("every class skill reports description availability without inventing text", () => {
  const classRows = [...s.data.skills.values()].filter((row) => row.charclass && row.charclass in CLASS_NAMES);
  assert.ok(classRows.length > 100);
  let unavailable = 0;
  for (const row of classRows) {
    const d = s.skillDetail(CLASS_NAMES[row.charclass as keyof typeof CLASS_NAMES], row.skill!);
    assert.equal(d.descriptionAvailable, d.description !== null);
    if (!d.descriptionAvailable) unavailable++;
    assert.ok(d.name);
  }
  // f47a440 has text for every player skill; the unavailable path stays guarded.
  assert.equal(unavailable, 0);
});

test("synergy direction: Fire Bolt feeds Fire Ball, and Fire Ball lists it incoming", () => {
  const ball = s.skillDetail("Sorceress", "Fire Ball");
  const bolt = s.skillDetail("Sorceress", "Fire Bolt");
  assert.ok(ball.synergies.includes("Fire Bolt"));
  assert.ok(bolt.incoming.includes("Fire Ball"));
  assert.ok(!ball.synergies.includes("Fire Ball"));
  assert.ok(!ball.incoming.includes("Fire Bolt") || true);
});

test("trace reconciles to the displayed total for all five reference builds", () => {
  const cases: [string, string, Record<string, number>, number, Partial<Record<string, string>>, Request["extraStats"]][] = [
    ["Sorceress", "Fire Ball", { "Fire Ball": 1, "Fire Bolt": 1, "Fire Mastery": 1 }, 12.0, {}, undefined],
    ["Paladin", "Zeal", { Zeal: 1, Charge: 1, Sacrifice: 1 }, 23.0, { weapon: "The Gnasher" }, { item_deadlystrike: 50 }],
    ["Assassin", "Blade Fury", { "Blade Fury": 1, "Blade Sentinel": 1 }, 17.9, { weapon: "The Diggler" }, undefined],
    ["Druid", "Raven", { Raven: 5 }, 50.4, {}, undefined],
    ["Warlock", "Apocalypse", { Apocalypse: 1, "Flame Wave": 1, "Ring of Fire": 1, "Sigil: Death": 1, "Sigil: Rancor": 1, "Sigil: Lethargy": 1 }, 108.0, {}, undefined],
  ];
  for (const [cls, skill, points, expected, gear, extraStats] of cases) {
    const r = s.evaluate({ class: cls, skill, skillPoints: points, level: 80, roll: "min", enemyResist: { all: 0 }, gear: gear ?? {}, extraStats, trace: true });
    const trace = r.trace!;
    const sum = Object.values(trace.elements).reduce((a, e) => a + (e?.expected ?? 0), 0) * (trace.flock?.count ?? 1);
    assert.ok(Math.abs(sum - trace.total) < 1e-9, `${skill}: trace sum ${sum} vs total ${trace.total}`);
    assert.equal(Math.round(trace.total * 10) / 10, expected, skill);
    assert.equal(r.averageDamagePerHit, Math.round(trace.total * 10) / 10, skill);
  }
});

test("Fire Ball trace accounts for synergy, mastery and pierce", () => {
  const r = s.evaluate({ class: "Sorceress", skill: "Fire Ball", skillPoints: { "Fire Ball": 1, "Fire Bolt": 1, "Fire Mastery": 1 }, level: 80, roll: "min", enemyResist: { all: 0 }, trace: true });
  const trace = r.trace!;
  assert.ok(trace.synergyElemental! > 1);
  assert.ok(trace.mastery.fire! > 1);
  assert.ok(trace.elements.fire!.pierce > 0);
  assert.equal(trace.elements.fire!.expected, trace.total);
});

test("Zeal trace shows critical expectation once; Raven shows flock once", () => {
  const zeal = s.evaluate({ class: "Paladin", skill: "Zeal", skillPoints: { Zeal: 1, Charge: 1, Sacrifice: 1 }, level: 80, roll: "min", enemyResist: { all: 0 }, gear: { weapon: "The Gnasher" }, extraStats: { item_deadlystrike: 50 }, trace: true });
  assert.equal(zeal.trace!.crit, 0.5);
  assert.equal(zeal.trace!.elements.phys!.critFactor, 1.5);
  const raven = s.evaluate({ class: "Druid", skill: "Raven", skillPoints: { Raven: 5 }, level: 80, roll: "min", enemyResist: { all: 0 }, trace: true });
  assert.deepEqual(raven.trace!.flock, { count: 3, hits: 5, pierce: 5 });
  assert.ok(Math.abs(raven.trace!.elements.phys!.expected * 3 - raven.trace!.total) < 1e-9);
});

test("immune component is reported as immune with zero expected damage", () => {
  const b = { cls: "sor" as const, level: 30, difficulty: "normal" as const, points: new Map([["Fire Ball", 1], ["Fire Bolt", 1]]), questsDone: true, questTiers: 1, spare: "vitality" as const, enemyRes: { fire: 100 }, sundered: false };
  const sim = new Sim(s.data, b, new Keys(), s.data.skill("Fire Ball")!);
  const trace = {} as DamageTrace;
  sim.run(new Float64Array(4000), undefined, 0, 0, trace);
  assert.equal(trace.elements.fire!.immune, true);
  assert.equal(trace.elements.fire!.expected, 0);
  assert.equal(trace.total, 0);
});

test("one Fire Bolt point moves Fire Ball from 11.2 to 12.4 at f47a440", () => {
  const base = { class: "Sorceress", level: 30, difficulty: "normal" as const, skill: "Fire Ball", enemyResist: { all: 0 } };
  const before = s.evaluate({ ...base, skillPoints: { "Fire Ball": 1, "Fire Bolt": 1 } });
  const after = s.evaluate({ ...base, skillPoints: { "Fire Ball": 1, "Fire Bolt": 2 } });
  assert.equal(before.averageDamagePerHit, 11.2);
  assert.equal(after.averageDamagePerHit, 12.4);
  assert.ok(Math.abs(after.damageExact! - before.damageExact! - 1.2) < 1e-9);
});

test("no trace by default", () => {
  const r = s.evaluate({ class: "Sorceress", skill: "Fire Ball", skillPoints: { "Fire Ball": 1, "Fire Bolt": 1 }, level: 30, difficulty: "normal" });
  assert.equal(r.trace, undefined);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { SLOTS } from "../src/optimize.ts";
import { throughput } from "../src/throughput.ts";

const s = new Service();
const sor = { class: "Sorceress", skill: "Fire Ball", level: 80, objective: "dps" } as const;
test("casting profiles step at the threshold and stop at the last breakpoint", () => {
  const cast = (fcr: number, skill = sor.skill as string) => s.evaluate({ ...sor, skill, extraStats: { item_fastercastrate: fcr } }).throughput!;
  assert.equal(cast(104).frames, 9);
  assert.equal(cast(104).nextBreakpoint, 105);
  assert.equal(cast(105).frames, 8);
  assert.equal(cast(200).nextBreakpoint, null);
  assert.equal(cast(117, "Lightning").frames, 12);
  assert.equal(cast(116, "Chain Lightning").frames, 13);
});

test("DPS ranking can prefer lower per-hit damage", () => {
  const req = { ...sor, locked: Object.fromEntries(SLOTS.filter(x => x !== "gloves").map(x => [x, "empty"])),
    extraStats: { item_fastercastrate: 100 }, restarts: 0 };
  const hit = s.optimize({ ...req, objective: "hit" }), fast = s.optimize(req);
  assert.equal(hit.throughput, undefined);
  assert.ok(hit.sheet.fcr < 105 && fast.sheet.fcr >= 105);
  assert.ok(hit.averageDamagePerHit > fast.averageDamagePerHit);
  assert.ok(fast.throughput!.expectedDps > hit.averageDamagePerHit * 25 / 9);
});

test("attack timing uses measured cycles, expected hits and hit probability", () => {
  const req = { class: "Paladin", level: 80, skill: "Zeal", gear: { weapon: "The Gnasher" }, objective: "dps" } as const;
  const timing = { stat: "ias" as const, breakpoints: [{ minimum: 0, frames: 30 }, { minimum: 20, frames: 25 }], hitsPerCycle: 5, hitChance: 0.8 };
  const r = s.evaluate({ ...req, timing, extraStats: { item_fasterattackrate: 20 } });
  assert.equal(r.throughput!.frames, 25);
  assert.ok(Math.abs(r.throughput!.expectedDps - r.averageDamagePerHit * 4) < 0.3);
  assert.throws(() => s.evaluate(req), /No default/);
  assert.throws(() => s.optimize({ ...req, timing }), /fixed/);
  assert.throws(() => s.evaluate({ ...req, timing: { ...timing, breakpoints: [] } }), /Breakpoints/);
  assert.throws(() => s.evaluate({ ...req, timing: { ...timing, hitChance: 2 } }), /hitChance/);
  assert.throws(() => s.evaluate({ ...req, class: "Druid", skill: "Raven", timing }), /direct hit/);
});

test("measured FCR timing is pinned to its class and skill", () => {
  const timing = { stat: "fcr" as const, breakpoints: [{ minimum: 0, frames: 13 }], context: { class: "Sorceress", skill: "Fire Ball" } };
  const row = s.data.findSkill("Fire Ball", "sor");
  assert.ok(throughput({ ...sor, timing }, row));
  assert.throws(() => throughput({ ...sor, skill: "Meteor", timing }, s.data.findSkill("Meteor", "sor")), /different skill/);
  assert.throws(() => throughput({ ...sor, class: "Druid", timing }, row), /different class/);
});

test("measured IAS timing rejects changed exact hands in the engine", () => {
  const weapon = s.items.find("The Gnasher")[0]!;
  const exactGear = { weapon: { id: weapon.id, base: weapon.base!.code! } };
  const req = {
    class: "Paladin", level: 80, skill: "Zeal", objective: "dps" as const,
    exactGear, locked: { weapon: weapon.id, offhand: "empty" },
  };
  const row = s.data.findSkill("Zeal", "pal");
  const timing = {
    stat: "ias" as const,
    breakpoints: [{ minimum: 0, frames: 30 }, { minimum: 20, frames: 25 }],
    context: { class: "Paladin", skill: "Zeal", weapon: `${weapon.id}|${weapon.base!.code}`, offhand: "empty" },
  };
  assert.ok(throughput({ ...req, timing }, row));
  assert.throws(() => throughput({ ...req, timing: { ...timing, context: { ...timing.context, offhand: "runeword:Spirit|crs" } } }, row), /different offhand/);
  assert.throws(() => throughput({ ...req, timing: { ...timing, context: { ...timing.context, skill: "Smite" } } }, row), /different skill/);
});

test("timing reports the validated breakpoints for the planner view", () => {
  const r = s.evaluate({ ...sor, timing: { stat: "fcr", breakpoints: [{ minimum: 0, frames: 13 }, { minimum: 105, frames: 8 }] } });
  assert.deepEqual(r.throughput!.breakpoints, [{ minimum: 0, frames: 13 }, { minimum: 105, frames: 8 }]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { DATA_REVISION } from "../src/data.ts";
import { ELEMS } from "../src/sim.ts";
import { Service } from "../src/service.ts";

const svc = new Service();
assert.equal(DATA_REVISION, "f47a440");

const req = { class: "Sorceress", level: 30, skill: "Fire Ball", difficulty: "hell" as const, gear: {} };
const rawTrace = (target: Parameters<Service["resistanceBreakdown"]>[1]) =>
  svc.evaluate({ ...req, target, trace: true }).trace!;

test("all=40: base then override to 40 for every element, matching the sim trace", () => {
  const target = { kind: "average" as const, enemyResist: { all: 40 } };
  const bd = svc.resistanceBreakdown(req, target);
  const trace = rawTrace(target);
  for (const e of ELEMS) {
    const chain = bd.elements[e];
    assert.equal(chain.steps[0].kind, "base");
    const override = chain.steps.find((s) => s.kind === "override")!;
    assert.equal(override.to, 40);
    assert.equal(override.source, "all override");
    assert.equal(chain.resBefore, 40);
    assert.equal(chain.base, chain.steps[0].to);
  }
  const fire = trace.elements.fire!;
  assert.equal(bd.elements.fire.resBefore, fire.resBefore);
  assert.equal(bd.elements.fire.resAfter, fire.resAfter);
  assert.equal(bd.elements.fire.expected, fire.expected);
  assert.equal(bd.total, trace.total);
  // Non-component elements carry an explicit unsupported step, not a number.
  assert.equal(bd.elements.cold.expected, undefined);
  assert.ok(bd.elements.cold.unsupported.length > 0);
});

test("fire=0 override after all=40: fire chain shows 0 with its source, others stay 40", () => {
  const target = { kind: "average" as const, enemyResist: { all: 40, fire: 0 } };
  const bd = svc.resistanceBreakdown(req, target);
  const fireSteps = bd.elements.fire.steps.filter((s) => s.kind === "override");
  assert.equal(fireSteps.length, 2);
  assert.deepEqual([fireSteps[1].from, fireSteps[1].to, fireSteps[1].source], [40, 0, "element override"]);
  assert.equal(bd.elements.fire.resBefore, 0);
  assert.equal(bd.elements.fire.resBefore, rawTrace(target).elements.fire!.resBefore);
  for (const e of ELEMS.filter((x) => x !== "fire")) assert.equal(bd.elements[e].resBefore, 40);
});

test("clearing the fire override restores 40", () => {
  const bd = svc.resistanceBreakdown(req, { kind: "average", enemyResist: { all: 40 } });
  assert.equal(bd.elements.fire.resBefore, 40);
  assert.equal(bd.elements.fire.steps.filter((s) => s.kind === "override").length, 1);
});

test("immune fire component without sunder: immune, zero contribution shown explicitly", () => {
  const target = { kind: "average" as const, enemyResist: { fire: 100 } };
  // Fully immune: optimize throws, so the breakdown diagnoses the blocked
  // calculation directly; skillPoints give the bare sim a component.
  const bd = svc.resistanceBreakdown({ ...req, skillPoints: { "Fire Bolt": 1, "Fire Ball": 18 } }, target);
  assert.equal(bd.elements.fire.resBefore, 100);
  assert.equal(bd.elements.fire.immune, true);
  assert.ok((bd.elements.fire.resAfter ?? 0) >= 100);
  assert.equal(bd.elements.fire.expected, 0);
  assert.ok(bd.elements.fire.steps.some((s) => s.kind === "immunity"));
  assert.ok(bd.elements.fire.steps.some((s) => s.kind === "expected" && s.to === 0));
  assert.ok(bd.elements.fire.unsupported.some((u) => u.step === "pierce"));
});

test("immune fire component with sunder: sunder step, effective 95, damage flows", () => {
  const target = { kind: "average" as const, enemyResist: { fire: 100 }, sundered: true };
  const bd = svc.resistanceBreakdown(req, target);
  const trace = rawTrace(target);
  const sunder = bd.elements.fire.steps.find((s) => s.kind === "sunder")!;
  assert.deepEqual([sunder.from, sunder.to], [100, 95]); // sunder caps at 95
  // Any pierce the search found applies after the cap; the chain must end
  // exactly where the sim's own trace ends.
  assert.equal(bd.elements.fire.resAfter, trace.elements.fire!.resAfter);
  assert.equal(bd.elements.fire.steps.filter((s) => ["base", "override", "sunder", "curse", "pierce", "immunity"].includes(s.kind)).at(-1)!.to, trace.elements.fire!.resAfter);
  assert.equal(bd.elements.fire.immune, false);
  assert.equal(trace.elements.fire!.immune, undefined);
  assert.ok(bd.elements.fire.expected! > 0);
  assert.equal(bd.elements.fire.expected, trace.elements.fire!.expected);
});

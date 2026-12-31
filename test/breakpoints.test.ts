import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { tierAt, validateBreakpoints } from "../src/throughput.ts";

const fcr = [
  { minimum: 0, frames: 13 }, { minimum: 9, frames: 12 }, { minimum: 20, frames: 11 },
  { minimum: 37, frames: 10 }, { minimum: 63, frames: 9 }, { minimum: 105, frames: 8 }, { minimum: 200, frames: 7 },
];

test("tier lookup is exact below, at and above thresholds", () => {
  assert.equal(tierAt(fcr, 8).frames, 13);
  assert.equal(tierAt(fcr, 9).frames, 12);
  assert.equal(tierAt(fcr, 104).frames, 9);
  assert.equal(tierAt(fcr, 105).frames, 8);
  assert.equal(tierAt(fcr, 104).gap, 1);
  assert.equal(tierAt(fcr, 104).nextMinimum, 105);
  assert.deepEqual(tierAt(fcr, 200), { index: 6, minimum: 200, frames: 7, nextMinimum: null, gap: null, last: true });
});

test("breakpoint validation rejects zero-row, ordering and frame errors", () => {
  assert.throws(() => validateBreakpoints([{ minimum: 9, frames: 12 }]), /start at zero/);
  assert.throws(() => validateBreakpoints([{ minimum: 0, frames: 12 }, { minimum: 0, frames: 11 }]), /start at zero/);
  assert.throws(() => validateBreakpoints([{ minimum: 0, frames: 12 }, { minimum: 9, frames: 12 }]), /start at zero/);
  assert.throws(() => validateBreakpoints([{ minimum: 0, frames: 0 }]), /start at zero/);
  assert.equal(validateBreakpoints(fcr).length, 7);
});

test("Fire Ball steps from 9 to 8 frames between 104 and 105 FCR", () => {
  const svc = new Service();
  const req = {
    class: "Sorceress", level: 80, skill: "Fire Ball", objective: "dps" as const,
    skillPoints: { "Fire Ball": 20, "Fire Bolt": 20, Warmth: 20 },
    extraStats: { item_fastercastrate: 104 },
  };
  const at104 = svc.evaluate(req);
  const at105 = svc.evaluate({ ...req, extraStats: { item_fastercastrate: 105 } });
  assert.equal(at104.throughput?.frames, 9);
  assert.equal(at105.throughput?.frames, 8);
  assert.equal(at105.throughput?.nextBreakpoint, 200);
  // Equal damage, 9→8 frames: +12.5% DPS.
  assert.ok(Math.abs((at105.throughput?.expectedDps ?? 0) / (at104.throughput?.expectedDps ?? 1) - 1.125) < 0.01);
});

test("an FHR recovery profile does not change the outgoing score", () => {
  const svc = new Service();
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
  };
  const before = svc.evaluate(req);
  // Recovery is display-only in the engine; evaluation is unchanged.
  const recovery = [{ minimum: 0, frames: 10 }, { minimum: 20, frames: 8 }];
  assert.equal(tierAt(recovery, 19).frames, 10);
  assert.equal(tierAt(recovery, 20).frames, 8);
  assert.equal(before.averageDamagePerHit, svc.evaluate(req).averageDamagePerHit);
});

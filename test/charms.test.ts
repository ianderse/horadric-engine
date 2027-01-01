import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { DATA_REVISION } from "../src/data.ts";
import { isModeledStat } from "../src/sim.ts";
import {
  cellsFor, charmContributions, charmEvidence, heroGrid, searchCharms, validateLayout,
  type CharmCopy, type CharmEvidence, type CharmGeometry, type CharmLayout, type CharmPlacement,
} from "../src/charms.ts";

const svc = new Service();
const evidence = charmEvidence(svc.data, DATA_REVISION);
/** Isolated test rules: a 4×3 board with one verified 2×2 activation corner.
 *  These footprints exist only here and never describe real Reimagined data. */
const testFootprints = new Map([
  ["t1", { code: "t1", name: "Test 1×1", width: 1, height: 1, levelReq: 0, type: "scha" }],
  ["t2", { code: "t2", name: "Test 1×2", width: 1, height: 2, levelReq: 0, type: "mcha" }],
  ["t3", { code: "t3", name: "Test 1×3", width: 1, height: 3, levelReq: 0, type: "lcha" }],
]);
const testGeometry: CharmGeometry = { grid: { width: 4, height: 3 }, footprints: testFootprints };
const testEvidence = (region: { x: number; y: number; width: number; height: number } | null): CharmEvidence => ({
  ...testGeometry, revision: "test-profile",
  activation: region
    ? { verified: true, region, note: "isolated test rule" }
    : { verified: false, region: null, note: "isolated test rule" },
  sources: { revision: "test-profile", grid: "test", footprints: "test", activation: "test" },
});
const layout = (placements: CharmPlacement[], extra: Partial<CharmLayout> = {}): CharmLayout =>
  ({ grid: { width: 10, height: 8 }, placements, ...extra });

test("charm footprints and hero grid come from the tables", () => {
  assert.deepEqual(heroGrid(svc.data), { width: 10, height: 8 });
  assert.deepEqual(evidence.grid, { width: 10, height: 8 });
  assert.deepEqual([evidence.footprints.get("cm1")?.width, evidence.footprints.get("cm1")?.height], [1, 1]);
  assert.deepEqual([evidence.footprints.get("cm2")?.width, evidence.footprints.get("cm2")?.height], [1, 2]);
  assert.deepEqual([evidence.footprints.get("cm3")?.width, evidence.footprints.get("cm3")?.height], [1, 3]);
  assert.deepEqual([evidence.footprints.get("cs2")?.width, evidence.footprints.get("cs2")?.height], [1, 3]);
});

test("the local evidence profile has no activation region, so no charm scores", () => {
  assert.equal(evidence.activation.verified, false);
  assert.equal(evidence.activation.region, null);
  assert.match(evidence.activation.note, /activation/);
  const copies: CharmCopy[] = [{ id: "a", code: "cm1", mods: [{ stat: "item_fastercastrate", min: 10, max: 10 }] }];
  const report = charmContributions(layout([{ copyId: "a", code: "cm1", x: 0, y: 0 }]), copies, isModeledStat, evidence);
  assert.equal(report.verified, false);
  assert.equal(report.mods.length, 0);
  assert.match(report.excluded[0]!.reason, /activation region/);
});

test("a document cannot certify its own activation: verified grants nothing", () => {
  const copies: CharmCopy[] = [{ id: "a", code: "cm1", mods: [{ stat: "item_fastercastrate", min: 10, max: 10 }] }];
  const claim = layout([{ copyId: "a", code: "cm1", x: 0, y: 0 }], { verified: true });
  const report = charmContributions(claim, copies, isModeledStat, evidence);
  assert.equal(report.verified, false);
  assert.equal(report.mods.length, 0);
  // An oversized grid is rejected outright instead of being quietly accepted.
  const oversized = { grid: { width: 12, height: 8 }, placements: [] };
  assert.match(validateLayout(oversized, evidence).errors.join(" "), /larger than the 10×8/);
});

test("layout validation rejects collisions, edges, reservations, duplicates and drift", () => {
  const owned = new Map<string, CharmCopy>([
    ["a", { id: "a", code: "cm3" }], ["b", { id: "b", code: "cm1" }], ["g", { id: "g", code: "cm3" }],
  ]);
  const overlap = validateLayout(layout([
    { copyId: "a", code: "cm3", x: 0, y: 0 }, { copyId: "b", code: "cm1", x: 0, y: 2 },
  ]), evidence, owned);
  assert.equal(overlap.ok, false);
  assert.match(overlap.errors.join(" "), /overlap/);
  assert.match(validateLayout(layout([{ copyId: "a", code: "cm3", x: 0, y: 6 }]), evidence, owned).errors.join(" "), /outside/);
  assert.match(validateLayout(layout([{ copyId: "b", code: "cm1", x: 1, y: 1 }], { reserved: [[1, 1]] }), evidence, owned).errors.join(" "), /reserved/);
  assert.match(validateLayout(layout([
    { copyId: "b", code: "cm1", x: 0, y: 0 }, { copyId: "b", code: "cm1", x: 1, y: 0 },
  ]), evidence, owned).errors.join(" "), /more than once/);
  assert.match(validateLayout(layout([{ copyId: "b", code: "zz9", x: 0, y: 0 }]), evidence, owned).errors.join(" "), /Unknown charm base zz9/);
  // A grand charm claimed with the small charm code is refused before scoring.
  assert.match(validateLayout(layout([{ copyId: "g", code: "cm1", x: 0, y: 0 }]), evidence, owned).errors.join(" "), /is a Grand Charm \(1×3\) but the placement claims cm1/);
  // Snapshot and copy disagree → the placement code wins the identity check.
  assert.match(validateLayout(layout([{ copyId: "b", code: "cm1", x: 0, y: 0, snapshot: { code: "cm2" } }]), evidence, owned).errors.join(" "), /accepted snapshot is cm2/);
  assert.equal(validateLayout(layout([{ copyId: "a", code: "cm3", x: 0, y: 0 }]), evidence, owned).ok, true);
});

test("removed and changed copies stay visible but unresolved", () => {
  const placements = [
    { copyId: "gone", code: "cm1", x: 0, y: 0 },
    { copyId: "changed", code: "cm1", x: 1, y: 0, snapshot: { code: "cm1", mods: [{ stat: "item_fastercastrate", min: 10, max: 10 }] } },
  ];
  const copies: CharmCopy[] = [{ id: "changed", code: "cm1", mods: [{ stat: "item_fastercastrate", min: 20, max: 20 }] }];
  const check = validateLayout(layout(placements), evidence, new Map(copies.map((c) => [c.id, c])));
  assert.equal(check.ok, true, "unresolved copies are not layout errors");
  assert.deepEqual(check.unresolved.map((u) => u.copyId), ["gone", "changed"]);
  assert.match(check.unresolved[0]!.reason, /no longer in the stash/);
  assert.match(check.unresolved[1]!.reason, /changed after this placement/);
  const report = charmContributions(layout(placements), copies, () => true, testEvidence({ x: 0, y: 0, width: 4, height: 3 }), { check });
  assert.equal(report.mods.length, 0);
  assert.deepEqual(report.excluded.map((e) => e.copyId).sort(), ["changed", "gone"]);
});

test("with a verified region a modeled property counts once and the unknown one is named", () => {
  const copies: CharmCopy[] = [{
    id: "a", code: "t1", mods: [
      { stat: "item_fastercastrate", min: 10, max: 10 },
      { stat: "charm_of_the_season", min: 5, max: 5 },
    ],
  }];
  const inside = charmContributions(
    { grid: { width: 4, height: 3 }, placements: [{ copyId: "a", code: "t1", x: 0, y: 0 }] },
    copies, isModeledStat, testEvidence({ x: 0, y: 0, width: 2, height: 2 }),
    { manualStats: ["item_fastercastrate"], names: new Map([["a", "Test charm"]]) },
  );
  assert.equal(inside.mods.length, 1);
  assert.deepEqual(inside.counted, [{ copyId: "a", name: "Test charm", stat: "item_fastercastrate", value: 10, cells: "0,0 1×1", source: "table" }]);
  assert.deepEqual(inside.excluded, [{ copyId: "a", stat: "charm_of_the_season", reason: "this stat is not simulated by the engine, so it is disclosed only" }]);
  assert.deepEqual(inside.overlap, ["item_fastercastrate"]);
  // Declared properties are labelled so the sheet never calls them table data.
  const declared = charmContributions(
    { grid: { width: 4, height: 3 }, placements: [{ copyId: "a", code: "t1", x: 0, y: 0 }] },
    copies, isModeledStat, testEvidence({ x: 0, y: 0, width: 2, height: 2 }), { declared: new Set(["a"]) },
  );
  assert.equal(declared.counted[0]!.source, "declared");
  // A grand charm hanging outside the region contributes nothing.
  const tail = charmContributions(
    { grid: { width: 4, height: 3 }, placements: [{ copyId: "b", code: "t3", x: 0, y: 0 }] },
    [{ id: "b", code: "t3", mods: [{ stat: "fireresist", min: 10, max: 10 }] }],
    isModeledStat, testEvidence({ x: 0, y: 0, width: 4, height: 2 }),
  );
  assert.equal(tail.mods.length, 0);
  assert.match(tail.excluded[0]!.reason, /2 of 3 cells/);
});

test("charm contributions reach the sheet while manual bonuses stay untouched", () => {
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
  };
  const plain = svc.evaluate({ ...req, extraStats: { item_fastercastrate: 5 } });
  const withCharm = svc.evaluate({
    ...req, extraStats: { item_fastercastrate: 5 },
    charmMods: [{ stat: "item_fastercastrate", min: 10, max: 10, code: "charm" }],
  });
  assert.equal(plain.sheet.fcr, 5);
  assert.equal(withCharm.sheet.fcr, 15);
  assert.equal(withCharm.averageDamagePerHit, plain.averageDamagePerHit);
});

test("declared charm properties on plain charms resolve through the same path", () => {
  const copies: CharmCopy[] = [{ id: "a", code: "cm1", mods: [{ stat: "fireresist", min: 15, max: 15 }] }];
  const report = charmContributions(
    { grid: { width: 4, height: 3 }, placements: [{ copyId: "a", code: "cm1", x: 0, y: 0 }] },
    copies, isModeledStat, { ...testEvidence({ x: 0, y: 0, width: 4, height: 3 }), footprints: evidence.footprints },
    { declared: new Set(["a"]) },
  );
  assert.equal(report.counted[0]!.stat, "fireresist");
  assert.equal(report.counted[0]!.source, "declared");
});

/** Brute force over every legal placement set, for the tiny test boards only. */
function exhaustive(start: CharmLayout, copies: CharmCopy[], score: (l: CharmLayout) => number): number {
  const geometry = testGeometry;
  const placements = start.placements.filter((p) => p.locked);
  const candidates = [
    ...start.placements.filter((p) => !p.locked).map((p) => ({ id: p.copyId, code: p.code })),
    ...copies.filter((c) => !start.placements.some((p) => p.copyId === c.id)).map((c) => ({ id: c.id, code: c.code })),
  ];
  let best = score(start);
  const walk = (i: number, current: CharmLayout) => {
    if (i === candidates.length) { best = Math.max(best, score(current)); return; }
    const c = candidates[i]!;
    const fp = geometry.footprints.get(c.code)!;
    walk(i + 1, { ...current, placements: current.placements.filter((p) => p.copyId !== c.id) });
    for (let y = 0; y + fp.height <= current.grid.height; y++) for (let x = 0; x + fp.width <= current.grid.width; x++) {
      const next: CharmLayout = { ...current, placements: [...current.placements.filter((p) => p.copyId !== c.id), { copyId: c.id, code: c.code, x, y }] };
      if (validateLayout(next, geometry, new Map(copies.map((k) => [k.id, k]))).ok) walk(i + 1, next);
    }
  };
  walk(0, { ...start, placements });
  return best;
}

test("bounded search matches exhaustive enumeration on the test board", () => {
  const copies: CharmCopy[] = [
    { id: "a", code: "t1" }, { id: "b", code: "t2" }, { id: "c", code: "t1" },
  ];
  const start: CharmLayout = { grid: { width: 4, height: 3 }, placements: [], reserved: [[3, 0]] };
  const score = (l: CharmLayout) =>
    l.placements.length * 10 + (l.placements.some((p) => p.copyId === "b" && p.x === 2) ? 5 : 0);
  const out = searchCharms(start, copies, testGeometry, score, { maxWork: 5000 });
  assert.equal(out.score, exhaustive(start, copies, score));
  assert.equal(out.layout.placements.length, 3);
  assert.equal(out.improved, true);
  assert.equal(out.visited, out.work);
  assert.equal(out.truncated, false);
  // Deterministic: the same inputs give the same layout.
  assert.deepEqual(searchCharms(start, copies, testGeometry, score, { maxWork: 5000 }).layout, out.layout);
});

test("bounded search matches exhaustive enumeration when some layouts are infeasible", () => {
  const copies: CharmCopy[] = [
    { id: "a", code: "t1" }, { id: "b", code: "t2" }, { id: "c", code: "t1" },
  ];
  const start: CharmLayout = { grid: { width: 4, height: 3 }, placements: [], reserved: [[3, 0]] };
  // Placing b in column 2 is infeasible (a nonfinite score), so the best
  // feasible board fills the board with b kept out of that column.
  const score = (l: CharmLayout) =>
    l.placements.some((p) => p.copyId === "b" && p.x === 2) ? Number.NEGATIVE_INFINITY : l.placements.length * 10;
  const out = searchCharms(start, copies, testGeometry, score, { maxWork: 5000 });
  assert.equal(out.score, exhaustive(start, copies, score));
  assert.equal(out.truncated, false);
  assert.equal(out.layout.placements.length, 3);
  assert.ok(!out.layout.placements.some((p) => p.copyId === "b" && p.x === 2), "the infeasible column is never chosen");
  for (const p of out.layout.placements) {
    const fp = testGeometry.footprints.get(p.code)!;
    assert.ok(cellsFor(fp, p.x, p.y).every(([cx, cy]) => !(cx === 3 && cy === 0)), "no placement covers the reserved cell");
  }
});

test("a search over an illegal starting layout is refused, not repaired", () => {
  const copies: CharmCopy[] = [{ id: "a", code: "t1" }];
  const start: CharmLayout = { grid: { width: 4, height: 3 }, placements: [{ copyId: "a", code: "t1", x: 3, y: 3 }] };
  assert.throws(() => searchCharms(start, copies, testGeometry, () => 1), /illegal/);
});

test("search honours locks, minimums and the unchanged baseline", () => {
  const copies: CharmCopy[] = [{ id: "a", code: "t1" }, { id: "b", code: "t3" }];
  const lockedStart: CharmLayout = {
    grid: { width: 4, height: 3 },
    placements: [{ copyId: "a", code: "t1", x: 0, y: 0, locked: true }],
  };
  // Only layouts keeping the locked cell legal: the tall charm must use column 1.
  const score = (l: CharmLayout) => (l.placements.some((p) => p.copyId === "b") ? 100 : 0) + l.placements.length;
  const locked = searchCharms(lockedStart, copies, testGeometry, score, { maxWork: 5000 });
  assert.deepEqual(locked.layout.placements.find((p) => p.copyId === "a"), { copyId: "a", code: "t1", x: 0, y: 0, locked: true });
  assert.equal(locked.layout.placements.find((p) => p.copyId === "b")?.x, 1);
  // Only three 1×3 charms fit beside the locked cell, so a fourth is impossible
  // and the baseline must survive untouched.
  const three = [{ id: "x", code: "t3" }, { id: "y", code: "t3" }, { id: "z", code: "t3" }];
  const impossible = searchCharms(lockedStart, three, testGeometry, () => 1,
    { maxWork: 50000, minimums: [{ code: "t3", count: 4 }] });
  assert.deepEqual(impossible.layout, lockedStart);
  assert.equal(impossible.improved, false);
  assert.deepEqual(impossible.minimums, [{ code: "t3", count: 4, placed: 0, met: false }]);
  // The same board does repair a baseline that is below a satisfiable minimum.
  const repaired = searchCharms(lockedStart, three, testGeometry, () => 1,
    { maxWork: 50000, minimums: [{ code: "t3", count: 3 }] });
  assert.equal(repaired.layout.placements.filter((p) => p.code === "t3").length, 3);
  assert.equal(repaired.improved, true);
  // A satisfied minimum is reported as met.
  const met = searchCharms({ ...lockedStart, placements: [] }, [{ id: "z", code: "t1" }], testGeometry, () => 1,
    { maxWork: 5000, minimums: [{ code: "t1", count: 1 }] });
  assert.deepEqual(met.minimums, [{ code: "t1", count: 1, placed: 1, met: true }]);
  // No score improvement keeps the starting layout.
  const flat = searchCharms(lockedStart, copies, testGeometry, () => 1, { maxWork: 5000 });
  assert.deepEqual(flat.layout, lockedStart);
  assert.equal(flat.improved, false);
});

test("a search stopped by the clock keeps the board and admits it was stopped", () => {
  const copies: CharmCopy[] = [{ id: "a", code: "t1" }, { id: "b", code: "t2" }, { id: "c", code: "t1" }];
  const start: CharmLayout = { grid: { width: 4, height: 3 }, placements: [] };
  const score = (l: CharmLayout) => l.placements.length * 10;
  const stopped = searchCharms(start, copies, testGeometry, score, { deadline: Date.now() - 1 });
  assert.equal(stopped.truncated, true);
  assert.equal(stopped.work, 0);
  assert.equal(stopped.improved, false);
  assert.deepEqual(stopped.layout, start);
  // A better layout found before the clock runs out is still kept.
  const partial = searchCharms(start, [{ id: "a", code: "t1" }], testGeometry, score, {
    maxWork: 1, deadline: Number.MAX_SAFE_INTEGER,
  });
  assert.equal(partial.layout.placements.length, 1);
  assert.equal(partial.improved, true);
  assert.throws(() => searchCharms(start, copies, testGeometry, score, { deadline: Number.NaN }), /finite/);
});

test("a tight work budget reports truncation and never an illegal layout", () => {
  const copies: CharmCopy[] = Array.from({ length: 4 }, (_, i) => ({ id: `c${i}`, code: "t1" }));
  const start: CharmLayout = { grid: { width: 4, height: 3 }, placements: [] };
  const out = searchCharms(start, copies, testGeometry, (l) => l.placements.length, { maxWork: 3 });
  assert.equal(out.truncated, true);
  assert.ok(out.work <= 4);
  assert.equal(validateLayout(out.layout, testGeometry, new Map(copies.map((c) => [c.id, c]))).ok, true);
});

test("meeting charm counts cannot promote an unscorable layout", () => {
  const start = { grid: { width: 1, height: 1 }, placements: [] };
  const copies = [{ id: "a", code: "cm1" }];
  const minimums = [{ code: "cm1", count: 1 }];
  for (const invalid of [-Infinity, NaN, Infinity]) {
    const result = searchCharms(start, copies, evidence, l => l.placements.length ? invalid : 10, { minimums });
    assert.equal(result.improved, false);
    assert.equal(result.score, 10);
    assert.equal(result.minimums[0].met, false);
    assert.deepEqual(result.layout, start);
  }
  const recovered = searchCharms(start, copies, evidence, l => l.placements.length ? 5 : NaN);
  assert.equal(recovered.improved, true);
  assert.equal(recovered.score, 5);
});

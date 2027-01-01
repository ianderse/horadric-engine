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

// The row is the disclosure: both exact items, their rolls and socket order, and
// which way timing moved. A name plus a percentage cannot show that a swap loses
// a set bonus or re-rolls a ring you already own.
test("an upgrade row carries both sides of the swap, with rolls, sockets and timing", () => {
  const svc = new Service();
  const out = svc.upgradesExact({
    ...base, exactGear: {}, objective: "dps" as const, extraStats: { item_fastercastrate: 100 },
    upgradeOptions: { slots: ["gloves" as const], prices: { Magefist: 5 }, budget: 5, source: "catalog" as const, limit: 5 },
  });
  const rec = out.recommendations.find((r) => r.item === "Magefist") as Record<string, any>;
  assert.ok(rec, "Magefist is a DPS upgrade at 100 cast rating");
  assert.equal(rec.replaceExact, null, "an empty slot is named as empty, not guessed");
  assert.equal(rec.replaceName, null);
  assert.equal(rec.framesBefore, out.baseline.throughput?.frames, "timing before the swap rides along");
  assert.ok(typeof rec.frames === "number" && typeof rec.framesBefore === "number" && rec.frames <= rec.framesBefore,
    "and the row can show which way it moved");
  assert.equal(rec.fillers, null, "nothing is socketed into it");

  // A worn copy keeps its identity and rolled values through the disclosure.
  const worn = svc.upgradesExact({
    ...base,
    exactGear: { gloves: { id: "set:Iratha's Cuff", base: "tgl" }, amulet: { id: "set:Iratha's Collar", base: "amu" } },
    upgradeOptions: { slots: ["amulet" as const], limit: 10 },
  });
  const swapped = worn.recommendations.find((r) => r.replace === "set:Iratha's Collar") as Record<string, any>;
  assert.ok(swapped, "the amulet slot offers a replacement for the worn set piece");
  assert.equal(swapped.replaceName, "Iratha's Collar");
  assert.equal(swapped.replaceExact.base, "amu");

  // The threshold the row has to name: two Iratha pieces is the 2-piece bonus,
  // and replacing one loses it.
  const lost = svc.setChanges(
    ["set:Iratha's Cuff", "set:Iratha's Collar"],
    ["set:Iratha's Cuff", swapped.exact.id as string],
  );
  assert.ok(lost.some((line) => line.startsWith("Lost ") && line.includes("Iratha's Finery (2 pieces)")),
    `the lost 2-piece bonus is named, got: ${JSON.stringify(lost)}`);
  assert.ok(svc.setChanges(["set:Iratha's Cuff", "set:Iratha's Collar"], ["set:Iratha's Cuff", "set:Iratha's Collar"]).length === 0,
    "and a swap that keeps the set reports no threshold change");
});

// A word you would have to buy is only half the story: the preview has to say
// what a craft of it would still need, measured against the stock the rest of the
// loadout did not take.
test("upgrades state what a craft could not run on, after other reservations", () => {
  const svc = new Service();
  const stock = { runes: ["Io"] };
  const out = svc.upgradesExact({
    ...base, exactGear: {}, inventory: stock,
    upgradeOptions: { slots: ["helm" as const], source: "all" as const, limit: 10 },
  });
  const short = out.shortages as { slot: string; item: string; missing: { rune: string; count: number }[]; base?: string }[];
  assert.ok(short.length, "a craft that could not run is reported, not silently dropped");
  assert.ok(short.every((s) => s.slot === "helm"), "only the tested slot is described");
  // Shortages are named as the gems table names them ("El Rune"); a draft's own
  // inventory list uses the short name ("Io").
  const plain = (n: string) => n.replace(/ Rune$/, "");
  const free = stock.runes.map(plain);
  for (const entry of short) {
    const word = svc.items.all.find((i) => i.name === entry.item)!;
    assert.ok(word?.runes?.length, `${entry.item} is a runeword`);
    for (const m of entry.missing) {
      const inRecipe: number = word.runes!.filter((code: string) => svc.runeName(code) === plain(m.rune)).length;
      assert.ok(inRecipe > 0, `${m.rune} really is in ${entry.item}'s recipe`);
      assert.equal(inRecipe - (free.includes(m.rune) ? 1 : 0), m.count,
        `the ${m.rune} shortfall is the recipe count minus what was unreserved`);
    }
    assert.match(entry.base ?? "", /with \d+ sockets$/, "and the socketed base it would need is named");
  }

  // With the full recipe and a matching socketed base, that word is no longer a deficit.
  const lore = svc.items.all.find((i) => i.name === "Lore")!;
  const stocked = svc.upgradesExact({
    ...base, exactGear: {},
    inventory: { runes: lore.runes!.map((c) => svc.runeName(c)), bases: [{ code: "cap", sockets: lore.runes!.length }] },
    upgradeOptions: { slots: ["helm" as const], source: "all" as const, limit: 10 },
  });
  assert.equal((stocked.shortages as { item: string; missing: unknown[] }[]).some((s) => s.item === "Lore" && s.missing.length), false,
    "a word the stock can actually produce is no longer a deficit");
});

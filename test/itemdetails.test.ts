import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { applyRolls, resolveFillers, type Request } from "../src/optimize.ts";

const s = new Service();
const base: Request = { class: "Sorceress", level: 80, skill: "Fire Ball", difficulty: "normal", skillPoints: { "Fire Ball": 1, "Fire Bolt": 1 } };

test("Magefist: fixed cast rate and damage range are read-only, armor roll editable", () => {
  const d = s.itemDetail({ id: "unique:Magefist", base: "tgl", class: "Sorceress", level: 30, roll: "avg" });
  const byStat = Object.fromEntries(d.props.map((p) => [p.stat, p]));
  assert.equal(byStat.item_fastercastrate.editable, false);
  assert.equal(byStat.firemindam.editable, false);
  assert.equal(byStat.item_armor_percent.editable, true);
});

test("two Rings of Engagement keep distinct life rolls through evaluation", () => {
  const req = {
    ...base,
    exactGear: {
      ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 10 } },
      ring2: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 20 } },
    },
  };
  const both = s.evaluate(req);
  const lo = s.evaluate({ ...base, exactGear: { ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 10 } } } });
  const hi = s.evaluate({ ...base, exactGear: { ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 20 } } } });
  assert.equal(both.sheet.life, lo.sheet.life + 10);
  assert.equal(hi.sheet.life, lo.sheet.life + 10);
  const gear = Object.fromEntries(both.gear.map((g) => [g.slot, g.exact]));
  assert.deepEqual(gear.ring1!.rolls, { "2:hp": 10 });
  assert.deepEqual(gear.ring2!.rolls, { "2:hp": 20 });
});

test("roll overrides reject unknown keys and out-of-range values", () => {
  const mods = s.items.find("Ring of Engagement")[0].mods;
  assert.throws(() => applyRolls(mods, { "99:nope": 1 }), /Unknown roll override/);
  assert.throws(() => applyRolls(mods, { "2:hp": 21 }), /between 10 and 20/);
  assert.throws(() => s.evaluate({ ...base, exactGear: { ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 99 } } } }), /between 10 and 20/);
});

test("mixed Spirit Forge sockets: Thul plus empty, each position counted once", () => {
  const sf = s.items.find("Spirit Forge")[0];
  const mixed = s.evaluate({ ...base, exactGear: { armor: { id: sf.id, base: sf.base!.code!, fillers: ["r08", null] } } });
  const legacy = s.evaluate({ ...base, exactGear: { armor: { id: sf.id, base: sf.base!.code!, filler: "r08" } } });
  const empty = s.evaluate({ ...base, exactGear: { armor: { id: sf.id, base: sf.base!.code!, fillers: [null, null] } } });
  assert.equal(mixed.sheet.fireRes, empty.sheet.fireRes + 30);
  assert.ok(legacy.sheet.fireRes > mixed.sheet.fireRes); // second Thul adds resist, capped at 75
  assert.deepEqual(mixed.gear.find((g) => g.slot === "armor")!.exact, { id: sf.id, base: sf.base!.code!, fillers: ["r08", null] });
});

test("resolveFillers expands legacy, rejects mixed, wrong length, under-level and runeword fillers", () => {
  const exact = (over: Record<string, unknown>) => ({ id: "x", base: "y", ...over });
  assert.deepEqual(resolveFillers(exact({ filler: "r01" }), 2, 80, s.data.gems, s.data.bases, false), ["r01", "r01"]);
  assert.throws(() => resolveFillers(exact({ filler: "r01", fillers: ["r01"] }), 2, 80, s.data.gems, s.data.bases, false), /mixes/);
  assert.throws(() => resolveFillers(exact({ fillers: ["r01"] }), 2, 80, s.data.gems, s.data.bases, false), /Expected 2/);
  assert.throws(() => resolveFillers(exact({ fillers: ["r33"] }), 1, 30, s.data.gems, s.data.bases, false), /needs level/);
  assert.throws(() => resolveFillers(exact({ fillers: ["r01"] }), 1, 80, s.data.gems, s.data.bases, true), /fixed by the recipe/);
});

test("exact socket runes share the inventory pool with crafts", () => {
  const sf = s.items.find("Spirit Forge")[0];
  const req: Request = {
    class: "Sorceress", level: 80, skill: "Fire Ball", difficulty: "normal",
    minimumSkillPoints: { "Fire Ball": 1, "Fire Bolt": 1 },
    inventory: { items: ["Spirit Forge"], runes: ["Ort", "Sol"], bases: [{ code: "cap", sockets: 2 }] },
    exactGear: { armor: { id: sf.id, base: sf.base!.code!, fillers: ["r09", null] } },
    restarts: 0,
  };
  // One Ort exists: the exact socket takes it, so the Lore craft (also Ort) is illegal.
  const one = s.optimize(req);
  assert.ok(!one.inventoryUsed?.some((u) => u.name === "Lore"));
  const two = s.optimize({ ...req, inventory: { ...req.inventory, runes: ["Ort", "Ort", "Sol"] } });
  assert.ok(two.inventoryUsed?.some((u) => u.name === "Lore" && u.source === "craft"));
});

test("locked optimization replay keeps custom rolls and fillers", () => {
  const found = s.optimize({
    ...base,
    exactGear: { ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 17 } } },
    locked: { ring1: "unique:Ring of Engagement" },
    restarts: 0,
  });
  const ring = found.gear.find((g) => g.slot === "ring1")!;
  assert.deepEqual(ring.exact, { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 17 } });
});

test("set progress counts the proposed swap, not the currently worn gear", () => {
  const visor = s.items.find("Sigon's Visor")[0]!;
  const shelter = s.items.find("Sigon's Shelter")[0]!;
  const d = s.itemDetail({
    id: visor.id, base: visor.base!.code!, class: "Sorceress", level: 80, roll: "avg",
    equipped: { armor: { id: shelter.id, base: shelter.base!.code! } },
  });
  // The Visor is not yet worn, so only the Shelter counts.
  assert.equal(d.set!.piecesWorn, 1);
  const proposed = s.itemDetail({
    id: visor.id, base: visor.base!.code!, class: "Sorceress", level: 80, roll: "avg",
    equipped: { armor: { id: shelter.id, base: shelter.base!.code! }, helm: { id: visor.id, base: visor.base!.code! } },
  });
  assert.equal(proposed.set!.piecesWorn, 2);
});

test("set progress counts distinct worn pieces and thresholds", () => {
  const visor = s.items.find("Sigon's Visor")[0]!;
  const shelter = s.items.find("Sigon's Shelter")[0]!;
  const d = s.itemDetail({
    id: visor.id, base: visor.base!.code!, class: "Sorceress", level: 80, roll: "avg",
    equipped: { helm: { id: visor.id, base: visor.base!.code! }, armor: { id: shelter.id, base: shelter.base!.code! } },
  });
  assert.equal(d.set!.piecesWorn, 2);
  assert.ok(d.set!.bonuses.some((b) => b.need === 2 && b.active));
  assert.ok(d.set!.bonuses.some((b) => b.need === 3 && !b.active));
});

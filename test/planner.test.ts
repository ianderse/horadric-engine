import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { catalog } from "../src/catalog.ts";
import { CLASSES } from "../src/data.ts";
import { SLOTS } from "../src/optimize.ts";

const service = new Service();
const sor = { class: "Sorceress", skill: "Fire Ball", level: 30, difficulty: "normal" as const, restarts: 0 };
const minimumSkillPoints = { Teleport: 1, Warmth: 3 };
test("class trees include prerequisites, slot identities and a missing-layout fallback", () => {
  for (const cls of CLASSES) {
    const c = catalog(service, cls, 30, "avg");
    assert.equal(c.skills.length, 30);
    assert.equal(new Set(c.skills.map((s) => s.tab)).size, 3);
    assert.ok(c.skills.every((s) => s.requires.every((r) => c.skills.some((x) => x.id === r))));
    for (const slot of SLOTS) {
      const list = c.gear[slot];
      assert.ok(list.length);
      assert.equal(new Set(list.map((x) => x.id + ":" + x.base)).size, list.length);
    }
  }
  const row = service.data.table("skilldesc").find((x) => x.skilldesc === "fire ball")!,
    saved = row.SkillRow;
  try {
    delete row.SkillRow;
    assert.equal(catalog(service, "sor", 30, "avg").skills.find((x) => x.id === "Fire Ball")?.row, 0);
  } finally {
    row.SkillRow = saved;
  }
});

test("manual replay preserves an exact runeword, socketed armor and empty offhand", () => {
  const exactGear = {
    weapon: { id: "runeword:Spirit1", base: "crs" },
    armor: { id: "unique:Spirit Forge", base: "xng", filler: "r09" },
  };
  const req = { ...sor, level: 80, exactGear, skillPoints: { "Fire Bolt": 1, "Fire Ball": 1 } };
  const a = service.evaluate(req);
  assert.equal(a.gear.find((g) => g.slot === "offhand")?.name, "(empty)");
  assert.equal(a.gear.find((g) => g.slot === "armor")?.sockets, "Ort Rune, Ort Rune");
  const replay = Object.fromEntries(a.gear.filter((g) => g.exact).map((g) => [g.slot, g.exact]));
  assert.deepEqual(JSON.parse(JSON.stringify(replay)), exactGear);
  assert.deepEqual(service.evaluate({ ...req, exactGear: replay }), a);
  const empty = service.evaluate({
    ...req,
    exactGear: { ...exactGear, armor: { ...exactGear.armor, filler: undefined } },
  });
  assert.ok(a.sheet.lightRes > empty.sheet.lightRes);
  assert.throws(
    () => service.evaluate({ ...req, exactGear: { weapon: { ...exactGear.weapon, base: "cap" } } }),
    /base/,
  );
  assert.throws(
    () => service.evaluate({ ...req, exactGear: { armor: { ...exactGear.armor, filler: "zzz" } } }),
    /filler/,
  );
});

test("reserve shared prerequisite paths once and enforce budget and rank floors", () => {
  assert.deepEqual(service.optimizer.reservation({ ...sor, minimumSkillPoints }), {
    reserved: 7,
    total: 33,
    points: { "Fire Bolt": 1, "Fire Ball": 1, Warmth: 3, Telekinesis: 1, Teleport: 1 },
  });
  const path = service.optimizer.reservation({ ...sor, minimumSkillPoints: { Meteor: 1, "Fire Wall": 1 } });
  assert.equal(path.reserved, 6);
  assert.throws(() => service.optimize({ ...sor, minimumSkillPoints, level: 12 }), /Teleport/);
  assert.throws(
    () => service.optimize({ ...sor, minimumSkillPoints: { Warmth: 25, "Fire Bolt": 25 } }),
    /available/,
  );
  assert.throws(() => service.optimize({ ...sor, minimumSkillPoints, skillPoints: { "Fire Ball": 1 } }), /either/);
  const gloves = { id: "unique:Magefist", base: "tgl" };
  const found = service.optimize({
    ...sor,
    minimumSkillPoints,
    exactGear: { gloves },
    objective: "dps",
    inventory: { items: ["Magefist"] },
  });
  assert.ok(found.throughput?.expectedDps);
  assert.ok(found.skillPoints.Teleport >= 1 && found.skillPoints.Warmth >= 3);
  assert.equal(found.gear.find((g) => g.slot === "gloves")?.exact?.id, gloves.id);
});

test("joint search matches exhaustive last-point allocation for two weapons", () => {
  // 42 points. Fire Ball is capped and Meteor's prerequisites cost more than one.
  const floors = { "Fire Ball": 25, "Fire Bolt": 10, "Fire Mastery": 6 };
  const items = ["The Gnasher", "The Salamander"];
  const req = { ...sor, level: 39, inventory: { items }, locked: { offhand: "empty" } };
  const winners = items.map(
    (weapon) =>
      ["Fire Bolt", "Fire Mastery"]
        .map((key) =>
          service.evaluate({
            ...req,
            gear: { weapon },
            skillPoints: { ...floors, [key]: floors[key as keyof typeof floors] + 1 },
          }),
        )
        .sort((a, b) => b.averageDamagePerHit - a.averageDamagePerHit)[0],
  );
  assert.notDeepEqual(winners[0].skillPoints, winners[1].skillPoints);
  const best = winners.sort((a, b) => b.averageDamagePerHit - a.averageDamagePerHit)[0];
  const actual = service.optimize({ ...req, minimumSkillPoints: floors });
  assert.equal(actual.averageDamagePerHit, best.averageDamagePerHit);
  assert.deepEqual(actual.skillPoints, best.skillPoints);
  assert.equal(actual.gear[2].name, best.gear[2].name);
});

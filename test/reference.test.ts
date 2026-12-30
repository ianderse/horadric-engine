import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { Service } from "../src/service.ts";
import type { Request } from "../src/optimize.ts";

// D2RR f47a4405c6d0c594809671a9044622c0277d0cd4. Independent readings of
// skills, charstats, uniqueitems and weapons. No client observations yet.
const s = new Service();
function reference(cls: string, skill: string, skillPoints: Record<string, number>, range: string,
  average: number, weapon?: string, extraStats?: Request["extraStats"]) {
  test(`reference: ${skill}`, () => {
    const req = { class: cls, skill, skillPoints, level: 80, roll: "min" as const,
      enemyResist: { all: 0 }, gear: weapon ? { weapon } : {}, extraStats };
    const r = s.evaluate(req);
    assert.ok(r.feasible);
    assert.deepEqual(r.damageBeforeResists, { [skill === "Fire Ball" || skill === "Apocalypse" ? "fire" : "phys"]: range });
    assert.equal(r.averageDamagePerHit, Math.round(average * 10) / 10);
    if (skill === "Raven") assert.deepEqual([r.ravens, r.hitsPerRavenBeforeItLeaves], [3, 5]);
    const cli = JSON.parse(execFileSync(process.execPath, ["dist/cli.mjs", "evaluate", JSON.stringify(req)], { encoding: "utf8" }));
    assert.deepEqual(cli, JSON.parse(JSON.stringify(r)));
  });
}

// HitShift 7, Fire Bolt synergy, mastery, pierce.
reference("Sorceress", "Fire Ball", { "Fire Ball": 1, "Fire Bolt": 1, "Fire Mastery": 1 },
  "7-17", (12 + 28) / 2 / 2 * 1.12 * 1.06 * 1.01);
// 3–6 axe doubled, 40 strength, Sacrifice boosts both components, 50% deadly strike.
reference("Paladin", "Zeal", { Zeal: 1, Charge: 1, Sacrifice: 1 },
  "10-20", (1.5 * 1.12 + 9 * 1.52) * 1.5, "The Gnasher", { item_deadlystrike: 50 });
// 3–9 dagger with 50% ED floors to 4–13. 20 str and 30 dex at 75%, SrcDam 96/128.
reference("Assassin", "Blade Fury", { "Blade Fury": 1, "Blade Sentinel": 1 },
  "10-24", (7.5 * 1.1 + 8.5 * 1.375 * 0.75) * 1.05, "The Diggler");
// Four increments of 2–3, three birds, 5% pierce.
reference("Druid", "Raven", { Raven: 5 }, "13-19", (6 + 4 * 2.5) * 3 * 1.05);
// Base 80–100 with two 10% synergies.
reference("Warlock", "Apocalypse", { Apocalypse: 1, "Flame Wave": 1, "Ring of Fire": 1,
  "Sigil: Death": 1, "Sigil: Rancor": 1, "Sigil: Lethargy": 1 }, "96-120", 90 * 1.2);

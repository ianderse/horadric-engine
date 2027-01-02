import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

const base = {
  class: "Sorceress", level: 12, difficulty: "normal", skill: "Fire Ball", roll: "avg",
  spareStats: "vitality", objective: "hit", questsDone: false, constraints: {},
  equipment: {}, locks: [], ranks: { "Fire Bolt": 11, "Fire Ball": 1 }, keep: {},
};

test("explicit quest profiles score through real HTTP routes", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const call = async (url: string, body: unknown) => {
    const res = await fetch(root + url, {
      method: "POST", headers: { "Content-Type": "application/json", origin: root },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  // No quest credit: 12 spent against 11 available.
  const noCredit = await call("/inspect", base);
  assert.match(noCredit.body.error, /12.*11/);
  // One earned skill point: legal with zero remaining.
  const explicit = await call("/inspect", { ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } } });
  assert.equal(explicit.body.result?.unspentSkillPoints, 0, explicit.body.error);
  // The same point in two difficulties: budget 13, one left.
  const twoTiers = await call("/inspect", {
    ...base, difficulty: "nightmare",
    questRewards: { mode: "explicit", earned: { normal: ["skill-1"], nightmare: ["skill-1"] } },
  });
  assert.equal(twoTiers.body.result?.unspentSkillPoints, 1, twoTiers.body.error);
  // Duplicate in one difficulty is refused before scoring.
  const dup = await call("/inspect", { ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1", "skill-1"] } } });
  assert.match(dup.body.error, /twice/);
  // Mixed modes are refused.
  const mixed = await call("/inspect", { ...base, questsDone: true, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } } });
  assert.equal(mixed.status, 400);
  // Unresolved stays unscored.
  const unresolved = await call("/inspect", { ...base, questRewards: { mode: "unresolved" } });
  assert.match(unresolved.body.error, /unresolved/i);
  assert.equal(unresolved.body.result, undefined);
  // Unknown reward ids are refused.
  const unknown = await call("/inspect", { ...base, questRewards: { mode: "explicit", earned: { normal: ["izual"] } } });
  assert.match(unknown.body.error, /Unknown quest reward/);
  // Forged totals cannot be expressed: the strict schema rejects the field.
  const forged = await call("/inspect", { ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] }, total: 99 } });
  assert.equal(forged.status, 400);
  // /skill-preview uses the same explicit budget.
  const preview = await call("/skill-preview", {
    ...base, previewSkill: "Fire Bolt",
    questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } },
  });
  assert.equal(preview.body.freeBefore, 0, JSON.stringify(preview.body));
});

test("search surfaces refuse an unresolved draft instead of choosing zero credit", { timeout: 60000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const call = async (url: string, body: unknown) => {
    const res = await fetch(root + url, {
      method: "POST", headers: { "Content-Type": "application/json", origin: root }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const unresolved = { ...base, ranks: { "Fire Bolt": 1, "Fire Ball": 1 }, questRewards: { mode: "unresolved" } };
  const plain = { ...base, ranks: { "Fire Bolt": 1, "Fire Ball": 1 } };

  const upgrades = await call("/upgrades", { draft: unresolved });
  assert.match(String(upgrades.body.error), /unresolved/i, "the upgrade search must refuse, not score");
  const charms = await call("/charms", { draft: unresolved });
  assert.match(String(charms.body.error ?? charms.body.message), /unresolved/i, "the charm search must refuse, not score");
  // An unresolved draft publishes no reservation and no scored result.
  const inspect = await call("/inspect", unresolved);
  assert.match(String(inspect.body.error), /unresolved/i);
  assert.equal(inspect.body.reservation, undefined, "no budget number may accompany an unscored draft");
  // The optimizer and the resistance trace refuse with the same explanation.
  const optimize = await call("/optimize", unresolved);
  assert.match(String(optimize.body.error), /unresolved/i, "the optimizer must refuse, not choose zero credit");
  assert.equal(optimize.body.result, undefined);
  const trace = await call("/resistance-trace", unresolved);
  assert.equal(trace.status, 400, "the resistance trace must refuse");
  assert.match(String(trace.body.error), /unresolved/i);
  // The same drafts without the unresolved marker do score, so the refusal
  // is about the assumption and not about the request shape.
  const scored = await call("/upgrades", { draft: plain });
  assert.equal(scored.body.error, undefined, JSON.stringify(scored.body).slice(0, 200));
  // Explicit credit reaches the search surfaces too.
  const explicit = await call("/skill-preview", {
    ...base, previewSkill: "Fire Bolt", ranks: { "Fire Bolt": 11, "Fire Ball": 1 },
    questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } },
  });
  assert.equal(explicit.body.freeBefore, 0, JSON.stringify(explicit.body));
});

test("a full three-difficulty reward profile reaches the import intact", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const fs = await import("node:fs");
  const { decodeD2s } = await import("../web/d2s.js");
  const decoded = await decodeD2s(new Uint8Array(fs.readFileSync("test/fixtures/d2s/real/TC02-TestABC.d2s")));
  const post = async (body: Record<string, unknown>) => (await fetch(root + "/offline-import", {
    method: "POST", headers: { "content-type": "application/json", origin: root }, body: JSON.stringify({ decoded, ...body }),
  })).json();

  const { FULL_TIER_IDS } = await import("../src/quest-rewards.ts");
  const full = JSON.stringify({
    normal: [...FULL_TIER_IDS], nightmare: [...FULL_TIER_IDS], hell: [...FULL_TIER_IDS],
  });
  assert.ok(full.length > 120, `the profile must be long enough to catch truncation (${full.length})`);
  const plan = await post({ questAssumption: full });
  assert.equal(plan.plan.report.unresolved, null, JSON.stringify(plan.plan.report));
  const earned = plan.plan.draft.questRewards.earned;
  assert.equal(earned.normal.length, 7);
  assert.equal(earned.nightmare.length, 7);
  assert.equal(earned.hell.length, 7);
  // A level-42 character with three claimed tiers: 41 + 12 quest skill points.
  assert.equal(plan.plan.report.budgets.skill.projectedTotal, 53);
  assert.equal(plan.plan.report.budgets.attribute.projectedTotal, 220);

  // A duplicate inside one tier is refused outright, not dropped or zeroed.
  const duplicate = await post({ questAssumption: JSON.stringify({ normal: ["skill-1", "skill-1"] }) });
  assert.equal(duplicate.plan.draft, null);
  assert.match(duplicate.plan.report.unresolved, /invalid/i);
  // An unknown difficulty is named, never accepted as empty credit.
  const unknownTier = await post({ questAssumption: JSON.stringify({ eternal: ["skill-1"] }) });
  assert.equal(unknownTier.plan.draft, null);
  assert.match(unknownTier.plan.report.unresolved, /eternal/);
  // A structured profile is refused, not read as an absent (no-credit) choice.
  const structured = await fetch(root + "/offline-import", {
    method: "POST", headers: { "content-type": "application/json", origin: root },
    body: JSON.stringify({ decoded, questAssumption: { normal: ["skill-1"] } }),
  });
  assert.equal(structured.status, 400, "a non-text profile must not import a build");
  assert.match((await structured.json()).error, /questAssumption must be text/);
});

test("a Warlock save reports its skill pool as unreconcilable", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const fs = await import("node:fs");
  const { decodeD2s } = await import("../web/d2s.js");
  const decoded = await decodeD2s(new Uint8Array(fs.readFileSync("test/fixtures/d2s/real/TC03-TestWarlock.d2s")));
  assert.equal(decoded.skillsDecodable, false, "the fixture must be a class whose ranks are not decoded");
  const res = await fetch(root + "/offline-import", {
    method: "POST", headers: { "content-type": "application/json", origin: root },
    body: JSON.stringify({ decoded, questAssumption: "none" }),
  });
  const { plan } = await res.json();
  assert.equal(plan.report.unresolved, null);
  // The decoder cannot read this class's spent ranks, so the review withholds
  // the skill reconciliation instead of showing 0 spent and a clean match.
  assert.equal(plan.report.budgets.skill, null);
  assert.ok(plan.report.budgets.attribute.sourceTotal > 0);
  assert.match(plan.report.budgets.explanation, /skill pool is not reconciled/);
  assert.doesNotMatch(plan.report.budgets.explanation, /match the projected budget exactly/);
});

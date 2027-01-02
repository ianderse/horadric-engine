import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { legacyCredit, resolveRewards, skillPointBudget, FULL_TIER_IDS, QUEST_DIFFICULTIES, attributePointBudget } from "../src/quest-rewards.ts";

const svc = new Service();
const sor = { class: "Sorceress", level: 12, difficulty: "normal" as const, skill: "Fire Ball", roll: "avg" as const };

test("legacy credit reproduces the historical quanta exactly", () => {
  assert.deepEqual(legacyCredit(0), { skillPoints: 0, attributePoints: 0, life: 0, resistances: 0, grants: [] });
  assert.deepEqual(legacyCredit(1), {
    skillPoints: 4, attributePoints: 5, life: 20, resistances: 10,
    grants: [
      { tier: "normal", id: "skill-1", effect: "skill", amount: 1 },
      { tier: "normal", id: "skill-2", effect: "skill", amount: 1 },
      { tier: "normal", id: "skill-3", effect: "skill", amount: 1 },
      { tier: "normal", id: "skill-4", effect: "skill", amount: 1 },
      { tier: "normal", id: "attribute-points", effect: "attribute", amount: 5 },
      { tier: "normal", id: "max-life", effect: "life", amount: 20 },
      { tier: "normal", id: "all-resistances", effect: "resistance", amount: 10 },
    ],
  });
  assert.equal(legacyCredit(3).skillPoints, 12);
});

test("explicit full tiers resolve to the same credit as legacy", () => {
  const earned = Object.fromEntries(QUEST_DIFFICULTIES.slice(0, 2).map(t => [t, [...FULL_TIER_IDS]]));
  const credit = resolveRewards(earned as Parameters<typeof resolveRewards>[0]);
  assert.equal(credit.skillPoints, legacyCredit(2).skillPoints);
  assert.equal(credit.attributePoints, legacyCredit(2).attributePoints);
  assert.equal(credit.life, legacyCredit(2).life);
  assert.equal(credit.resistances, legacyCredit(2).resistances);
});

test("case 1: level 12 with zero rewards rejects 12 spent against 11 available", () => {
  assert.throws(
    () => svc.evaluate({ ...sor, questsDone: false, skillPoints: { "Fire Bolt": 11, "Fire Ball": 1 } }),
    /12.*11/,
  );
});

test("case 2: one earned skill point makes 12 spent legal with zero remaining", () => {
  const r = svc.evaluate({
    ...sor, questsDone: false,
    questRewards: { earned: { normal: ["skill-1"] } },
    skillPoints: { "Fire Bolt": 11, "Fire Ball": 1 },
  });
  assert.equal(r.unspentSkillPoints, 0);
  assert.throws(
    () => svc.evaluate({
      ...sor, questsDone: false,
      questRewards: { earned: { normal: ["skill-1"] } },
      skillPoints: { "Fire Bolt": 12, "Fire Ball": 1 },
    }),
    /13.*12/,
  );
});

test("case 3: an attribute reward changes only the attribute budget", () => {
  const withAttr = resolveRewards({ normal: ["attribute-points"] });
  const none = resolveRewards({});
  assert.equal(withAttr.attributePoints, 5);
  assert.equal(withAttr.skillPoints, none.skillPoints);
  assert.equal(withAttr.life, none.life);
  assert.equal(withAttr.resistances, none.resistances);
  assert.equal(attributePointBudget(12, 5, withAttr) - attributePointBudget(12, 5, none), 5);
  assert.equal(skillPointBudget(12, withAttr), skillPointBudget(12, none));
  // evaluation: the attribute reward must not create skill room
  assert.throws(
    () => svc.evaluate({
      ...sor, questsDone: false,
      questRewards: { earned: { normal: ["attribute-points"] } },
      skillPoints: { "Fire Bolt": 11, "Fire Ball": 1 },
    }),
    /12.*11/,
  );
});

test("case 4: the same reward in two difficulties counts twice, not once", () => {
  const credit = resolveRewards({ normal: ["skill-1"], nightmare: ["skill-1"] });
  assert.equal(credit.skillPoints, 2);
  assert.equal(credit.grants.length, 2);
  const r = svc.evaluate({
    ...sor, difficulty: "nightmare", questsDone: false,
    questRewards: { earned: { normal: ["skill-1"], nightmare: ["skill-1"] } },
    skillPoints: { "Fire Bolt": 11, "Fire Ball": 1 },
  });
  assert.equal(r.unspentSkillPoints, 1); // 11 + 2 = 13 available
});

test("case 5: a duplicate reward in one difficulty is rejected before scoring", () => {
  assert.throws(() => resolveRewards({ normal: ["skill-1", "skill-1"] }), /twice/);
  assert.throws(
    () => svc.evaluate({
      ...sor, questsDone: false,
      questRewards: { earned: { normal: ["skill-1", "skill-1"] } },
    }),
    /twice/,
  );
});

test("unknown ids, forged totals and mixed modes are rejected", () => {
  assert.throws(() => resolveRewards({ normal: ["izual-skill"] }), /Unknown quest reward/);
  assert.throws(() => resolveRewards({ normal: ["skill-9"] }), /Unknown quest reward/);
  assert.throws(
    () => svc.evaluate({ ...sor, questsDone: true, questRewards: { earned: { normal: ["skill-1"] } } }),
    /conflict/i,
  );
  assert.throws(() => resolveRewards({ normal: ["skill-1", 2 as never] }), /Unknown quest reward/);
  assert.throws(() => resolveRewards({ normal: "skill-1" as never }), /must be a list/);
  assert.throws(() => resolveRewards({ hell: ["skill-1", "skill-2", "skill-3", "skill-4", "attribute-points", "max-life", "all-resistances", "skill-1"] }), /at most 7/);
});

test("case 9: gear bonuses never become hard points", () => {
  const r = svc.evaluate({
    ...sor, questsDone: false,
    skillPoints: { "Fire Bolt": 1, "Fire Ball": 1 },
    extraStats: { item_allskills: 3 },
  });
  assert.equal(r.unspentSkillPoints, 9); // 11 - 2 hard; +3 gear skills are not hard points
});

test("case 13: legacy questsDone defaults are unchanged", () => {
  const withQuests = svc.evaluate({ ...sor, skillPoints: { "Fire Bolt": 1, "Fire Ball": 1 } });
  assert.equal(withQuests.unspentSkillPoints, 13); // 11 + 4 default
  const without = svc.evaluate({ ...sor, questsDone: false, skillPoints: { "Fire Bolt": 1, "Fire Ball": 1 } });
  assert.equal(without.unspentSkillPoints, 9);
  const hell = svc.evaluate({ ...sor, difficulty: "hell", skillPoints: { "Fire Bolt": 1, "Fire Ball": 1 } });
  assert.equal(hell.unspentSkillPoints, 21); // 11 + 12
});

test("life and resistance rewards are independent of skill credit", () => {
  const credit = resolveRewards({ normal: ["max-life", "all-resistances"] });
  assert.equal(credit.life, 20);
  assert.equal(credit.resistances, 10);
  assert.equal(credit.skillPoints, 0);
  assert.equal(credit.attributePoints, 0);
  assert.equal(skillPointBudget(12, credit), 11);
});

test("the automatic search spends earned reward points and never invents them", () => {
  const request = { ...sor, questsDone: false, objective: "hit" as const, restarts: 1 };
  const spent = (r: { skillPoints: Record<string, number> }) => Object.values(r.skillPoints).reduce((a, b) => a + b, 0);
  // Level 12: 11 points with no credit, 13 with two earned skill rewards.
  const plain = svc.optimize(request);
  assert.equal(spent(plain), 11);
  assert.equal(plain.unspentSkillPoints, 0);
  const earned = svc.optimize({ ...request, questRewards: { earned: { normal: ["skill-1", "skill-2"] } } });
  assert.equal(spent(earned), 13);
  assert.equal(earned.unspentSkillPoints, 0);
  // The reservation budget follows the same credit.
  const reserve = (extra: Record<string, unknown> = {}) =>
    svc.optimizer.reservation({ ...request, ...extra, minimumSkillPoints: {} }).total;
  assert.equal(reserve(), 11);
  assert.equal(reserve({ questRewards: { earned: { normal: ["skill-1"] } } }), 12);
});

test("a search rejects a profile that conflicts with the legacy switch", () => {
  assert.throws(
    () => svc.optimize({ ...sor, questsDone: true, objective: "hit" as const, questRewards: { earned: { normal: ["skill-1"] } } }),
    /conflict|cannot be combined/,
  );
});

test("modeled rewards change their own evaluated effects and nothing else", () => {
  const base = { ...sor, questsDone: false } as const;
  const none = svc.evaluate(base);
  const life = svc.evaluate({ ...base, questRewards: { earned: { normal: ["max-life"] } } });
  const resist = svc.evaluate({ ...base, questRewards: { earned: { normal: ["all-resistances"] } } });
  const attributes = svc.evaluate({ ...base, questRewards: { earned: { normal: ["attribute-points"] } } });
  // +20 life is the modeled normal-tier max-life amount; no other pool moves.
  assert.equal(life.sheet.life - none.sheet.life, 20);
  assert.equal(life.sheet.fireRes, none.sheet.fireRes);
  assert.equal(life.unspentSkillPoints, none.unspentSkillPoints);
  assert.equal(life.attributePoints.spare, none.attributePoints.spare);
  // +10 resistance in each element, nothing else.
  for (const k of ["fireRes", "coldRes", "lightRes"] as const) assert.equal(resist.sheet[k] - none.sheet[k], 10);
  assert.equal(resist.sheet.life, none.sheet.life);
  assert.equal(resist.unspentSkillPoints, none.unspentSkillPoints);
  // +5 spare attribute points; no skill or resistance change. (Spare points
  // are allocated to vitality, so the sheet's life does move with the pool.)
  assert.equal(attributes.attributePoints.spare - none.attributePoints.spare, 5);
  assert.equal(attributes.sheet.fireRes, none.sheet.fireRes);
  assert.equal(attributes.unspentSkillPoints, none.unspentSkillPoints);
  // Explicit full normal tiers equal the legacy normal evaluation, field for field.
  const legacy = svc.evaluate({ ...sor, questsDone: true });
  const full = svc.evaluate({ ...base, questRewards: { earned: { normal: [...FULL_TIER_IDS] } } });
  assert.equal(full.sheet.life, legacy.sheet.life);
  assert.equal(full.sheet.fireRes, legacy.sheet.fireRes);
  assert.equal(full.sheet.coldRes, legacy.sheet.coldRes);
  assert.equal(full.sheet.lightRes, legacy.sheet.lightRes);
  assert.equal(full.unspentSkillPoints, legacy.unspentSkillPoints);
  assert.equal(full.attributePoints.spare, legacy.attributePoints.spare);
});

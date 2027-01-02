import { test } from "node:test";
import assert from "node:assert/strict";
import { REWARD_RULES as engineRules, resolveRewards, skillPointBudget } from "../src/quest-rewards.ts";
import { REWARD_RULES as webRules, skillPointTotal, questAssumptionLabel } from "../web/quest-rewards.js";
import { validateDraft, serializeDocument, parseDocument } from "../web/builddoc.js";
import { projectForShare, encodeShare, decodeShare, shareOmissions } from "../web/share.js";
import { buildComparison } from "../web/compare.js";

const base = {
  class: "Sorceress", level: 12, difficulty: "normal", questsDone: false,
  spareStats: "vitality", roll: "avg", objective: "hit", constraints: {}, equipment: {}, locks: [], ranks: {}, keep: {},
};

test("browser vocabulary is identical to the engine vocabulary", () => {
  assert.deepEqual(
    webRules.map(r => [r.id, r.effect, r.amount]),
    engineRules.map(r => [r.id, r.effect, r.amount]),
  );
  assert.equal(skillPointTotal({ ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } } }), 12);
  assert.equal(skillPointBudget(12, resolveRewards({ normal: ["skill-1"] })), 12);
  assert.equal(skillPointTotal({ ...base, questRewards: { mode: "unresolved" } }), 11);
  assert.equal(skillPointTotal({ ...base, questsDone: true }), 15);
  assert.match(questAssumptionLabel({ ...base, questRewards: { mode: "unresolved" } }), /unresolved/);
});

test("explicit profiles survive save, reload and export", () => {
  const draft = validateDraft({
    ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"], nightmare: ["skill-1", "attribute-points"] } },
  });
  assert.deepEqual(draft.questRewards, { mode: "explicit", earned: { normal: ["skill-1"], nightmare: ["skill-1", "attribute-points"] } });
  const roundTrip = parseDocument(JSON.stringify(serializeDocument("Quest Hero", draft, "f47a440"))).draft;
  assert.deepEqual(roundTrip.questRewards, draft.questRewards);
  // Changing target difficulty keeps earned credit intact.
  const moved = validateDraft({ ...roundTrip, difficulty: "hell" });
  assert.deepEqual(moved.questRewards, draft.questRewards);
});

test("build documents reject duplicates, unknown ids and mixed modes", () => {
  assert.throws(() => validateDraft({ ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1", "skill-1"] } } }), /twice/);
  assert.throws(() => validateDraft({ ...base, questRewards: { mode: "explicit", earned: { normal: ["izual"] } } }), /Unknown quest reward/);
  assert.throws(() => validateDraft({ ...base, questsDone: true, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } } }), /conflict/);
  assert.throws(() => validateDraft({ ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"], total: 2 } } }), /Unknown/);
  // Unresolved is preserved as-is and stays unscored until a choice is made.
  assert.deepEqual(validateDraft({ ...base, questRewards: { mode: "unresolved" } }).questRewards, { mode: "unresolved" });
});

test("shares preserve modeled credit but never private notes", () => {
  const draft = validateDraft({
    ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] }, note: "owner's private note" },
  });
  assert.ok(shareOmissions(draft).some((o) => /note/.test(o)));
  const code = encodeShare(projectForShare(draft, { label: "quest" }));
  const decoded = decodeShare(code);
  assert.deepEqual(decoded.draft.questRewards, { mode: "explicit", earned: { normal: ["skill-1"] } });
  assert.equal(decoded.draft.questRewards?.note, undefined);
  // A share carrying a private note is refused, not silently cleaned.
  const tampered = projectForShare(validateDraft({ ...base, questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } } }));
  (tampered.draft.questRewards as Record<string, unknown>).note = "private";
  assert.throws(() => decodeShare(JSON.stringify(tampered)), /questRewards/);
});

test("equal credit is one comparison assumption whatever the written order", async () => {
  const { assumptionsMatch } = await import("../web/compare.js");
  const withCredit = (earned: Record<string, string[]>) => ({ ...base, questRewards: { mode: "explicit", earned } });
  assert.equal(assumptionsMatch(
    withCredit({ normal: ["skill-1", "skill-2"] }),
    withCredit({ normal: ["skill-2", "skill-1"] }),
  ), true, "reward order must not suppress a damage delta");
  assert.equal(assumptionsMatch(
    withCredit({ normal: ["skill-1"], hell: ["max-life"] }),
    withCredit({ hell: ["max-life"], normal: ["skill-1"] }),
  ), true, "difficulty order must not either");
  assert.equal(assumptionsMatch(
    withCredit({ normal: ["skill-1"] }),
    withCredit({ normal: ["skill-1", "skill-2"] }),
  ), false, "different credit is still a different assumption");
});

test("a comparison never publishes a budget for an unresolved draft", () => {
  const ranks = { "Fire Bolt": 11, "Fire Ball": 1 };
  const unresolved = validateDraft({ ...base, ranks, questRewards: { mode: "unresolved" } });
  const noCredit = validateDraft({ ...base, ranks });
  const side = (draft: Record<string, unknown>) => ({ draft, error: "Quest rewards are unresolved: choose an assumption before scoring." });
  const { rows } = buildComparison(
    side(unresolved as unknown as Record<string, unknown>),
    side(noCredit as unknown as Record<string, unknown>),
  );
  const find = (label: string) => rows.find((r) => r.section === "Points" && r.label === label)!;
  assert.equal(find("Total available").a, null, "an unresolved side asserts no total");
  assert.equal(find("Total available").b, null);
  assert.equal(find("Total available").comparable, false);
  assert.equal(find("Free").a, null);
  assert.equal(find("Spent").a, 12, "hard ranks spent remain a fact");
});

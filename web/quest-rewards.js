// Browser-side mirror of src/quest-rewards.ts. The vocabulary and amounts
// are intentionally identical; test/quest-rewards.test.ts pins the two
// together so a change on one side fails the build, not a player.
//
// Evidence: these are the planner's long-standing per-tier credit values
// (4 skill / 5 attribute / 20 life / 10 resistance per difficulty), not an
// in-game measurement of D2R Reimagined. Every entry is labeled a model.
export const QUEST_DIFFICULTIES = ["normal", "nightmare", "hell"];
export const REWARD_RULES = [
  { id: "skill-1", label: "one earned skill point (first reward)", effect: "skill", amount: 1, evidence: "model" },
  { id: "skill-2", label: "one earned skill point (second reward)", effect: "skill", amount: 1, evidence: "model" },
  { id: "skill-3", label: "one earned skill point (third reward)", effect: "skill", amount: 1, evidence: "model" },
  { id: "skill-4", label: "one earned skill point (fourth reward)", effect: "skill", amount: 1, evidence: "model" },
  { id: "attribute-points", label: "the difficulty's attribute reward", effect: "attribute", amount: 5, evidence: "model" },
  { id: "max-life", label: "the difficulty's life reward", effect: "life", amount: 20, evidence: "model" },
  { id: "all-resistances", label: "the difficulty's resistance reward", effect: "resistance", amount: 10, evidence: "model" },
];
export const REWARD_RULE_BY_ID = new Map(REWARD_RULES.map((r) => [r.id, r]));
export const LEGACY_TIER_QUANTA = { skill: 4, attribute: 5, life: 20, resistance: 10 };

/** Skill-point total for a draft: level - 1 plus credited skill rewards.
 *  Explicit profiles count only their listed ids; the legacy switch counts
 *  full tiers through the draft difficulty; unresolved counts nothing. */
export function skillPointTotal(draft) {
  if (draft.questRewards?.mode === "explicit") {
    let bonus = 0;
    for (const tier of QUEST_DIFFICULTIES)
      for (const id of draft.questRewards.earned?.[tier] ?? [])
        if (REWARD_RULE_BY_ID.get(id)?.effect === "skill") bonus += REWARD_RULE_BY_ID.get(id).amount;
    return draft.level - 1 + bonus;
  }
  if (draft.questRewards?.mode === "unresolved") return draft.level - 1;
  return draft.level - 1 + (draft.questsDone ? LEGACY_TIER_QUANTA.skill * (QUEST_DIFFICULTIES.indexOf(draft.difficulty) + 1) : 0);
}

/** One-line description of a draft's quest-credit assumption, for settings
 *  and comparison rows. Unresolved is named, never hidden. */
export function questAssumptionLabel(draft) {
  if (draft.questRewards?.mode === "unresolved") return "Quest rewards unresolved";
  if (draft.questRewards?.mode === "explicit") {
    const parts = QUEST_DIFFICULTIES
      .filter(tier => draft.questRewards.earned?.[tier]?.length)
      .map(tier => `${tier}: ${draft.questRewards.earned[tier].join(", ")}`);
    return parts.length ? `Explicit quest rewards (${parts.join("; ")})` : "Explicit quest rewards (none claimed)";
  }
  return draft.questsDone ? `Quest rewards through ${draft.difficulty} (legacy)` : "No quest rewards (legacy)";
}

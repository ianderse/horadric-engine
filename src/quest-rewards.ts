/** Single source of truth for quest-reward accounting.

 *  Two ways to model quest credit exist and never mix:
 *
 *  - the legacy switch (`questsDone`, internal `questTiers`): four skill
 *    points, five attribute points, twenty life and ten resistance to every
 *    element for each difficulty credited. Every number here reproduces that
 *    credit exactly, so an existing build keeps its behaviour;
 *  - an explicit profile: a set of reward identities per difficulty. Amounts
 *    are never supplied by the caller, they come from REWARD_RULES below, so
 *    a forged total cannot be expressed. Identities are unique inside a
 *    difficulty, which also caps each difficulty at the legacy quanta.
 *
 *  Evidence: the four quanta are the planner's long-standing model, not an
 *  in-game measurement of D2R Reimagined. docs/offline-character-import.md
 *  records what the save format does and does not prove; no save state is
 *  credited here until a mapping is attested.
 */
import type { RewardCredit, RewardEffect, RewardGrant, RewardRule } from "./quest-rewards-types.ts";

export type { RewardCredit, RewardEffect, RewardGrant, RewardRule } from "./quest-rewards-types.ts";

/** Difficulties in credit order. A tier is credited "through" a difficulty. */
export const QUEST_DIFFICULTIES = ["normal", "nightmare", "hell"] as const;
export type QuestDifficulty = (typeof QUEST_DIFFICULTIES)[number];

/** Credit a legacy full-credit difficulty contributes, per effect. */
export const LEGACY_TIER_QUANTA: Record<RewardEffect, number> = { skill: 4, attribute: 5, life: 20, resistance: 10 };

const rule = (id: string, label: string, effect: RewardEffect, amount: number): RewardRule => ({
  id, label, effect, amount,
  evidence: "model",
  source: "planner legacy per-tier credit; not attested against Reimagined quest data",
});

/** The whole vocabulary a profile may name. Ids are per-difficulty: the same
 *  id claimed in two difficulties is two rewards, listed twice in one
 *  difficulty is a duplicate. `skill-1` .. `skill-4` are distinct identities
 *  for the four separate skill-point rewards a difficulty contains, which is
 *  what lets a partially cleared difficulty be modeled at all. */
export const REWARD_RULES: readonly RewardRule[] = [
  rule("skill-1", "one earned skill point (first reward)", "skill", 1),
  rule("skill-2", "one earned skill point (second reward)", "skill", 1),
  rule("skill-3", "one earned skill point (third reward)", "skill", 1),
  rule("skill-4", "one earned skill point (fourth reward)", "skill", 1),
  rule("attribute-points", "the difficulty's attribute reward", "attribute", LEGACY_TIER_QUANTA.attribute),
  rule("max-life", "the difficulty's life reward", "life", LEGACY_TIER_QUANTA.life),
  rule("all-resistances", "the difficulty's resistance reward", "resistance", LEGACY_TIER_QUANTA.resistance),
];

export const REWARD_RULE_BY_ID: ReadonlyMap<string, RewardRule> = new Map(REWARD_RULES.map((r) => [r.id, r]));

/** Ids that make up one fully credited difficulty. */
export const FULL_TIER_IDS: readonly string[] = REWARD_RULES.map((r) => r.id);

export function isQuestDifficulty(value: unknown): value is QuestDifficulty {
  return typeof value === "string" && (QUEST_DIFFICULTIES as readonly string[]).includes(value);
}

function emptyCredit(): RewardCredit {
  return { skillPoints: 0, attributePoints: 0, life: 0, resistances: 0, grants: [] };
}

/** Legacy credit by number of credited difficulties (0 none .. 3 hell).
 *  Frozen and cached so the hot simulation path allocates nothing. */
const LEGACY_CREDIT: readonly RewardCredit[] = [0, 1, 2, 3].map((tiers) => Object.freeze({
  skillPoints: LEGACY_TIER_QUANTA.skill * tiers,
  attributePoints: LEGACY_TIER_QUANTA.attribute * tiers,
  life: LEGACY_TIER_QUANTA.life * tiers,
  resistances: LEGACY_TIER_QUANTA.resistance * tiers,
  grants: Object.freeze(tiers
    ? QUEST_DIFFICULTIES.slice(0, tiers).flatMap(tier => FULL_TIER_IDS.map(id => Object.freeze({
        tier, id, effect: REWARD_RULE_BY_ID.get(id)!.effect, amount: REWARD_RULE_BY_ID.get(id)!.amount,
      })))
    : []),
}));

export function legacyCredit(tiers: number): RewardCredit {
  if (!Number.isInteger(tiers) || tiers < 0 || tiers > QUEST_DIFFICULTIES.length)
    throw new Error(`Quest tier credit must be an integer from 0 to ${QUEST_DIFFICULTIES.length}, got ${tiers}.`);
  return LEGACY_CREDIT[tiers]!;
}

/** The identities claimed in one difficulty, validated.
 *  Rejects unknown ids, repeats, non-arrays and oversized tiers; the caller
 *  never gets a half-accepted profile. */
function validateTier(tier: string, ids: unknown): { tier: QuestDifficulty; ids: string[] } {
  if (!isQuestDifficulty(tier)) throw new Error(`Unknown difficulty "${tier}" in the quest reward profile.`);
  if (!Array.isArray(ids)) throw new Error(`Quest rewards for ${tier} must be a list of reward ids.`);
  if (ids.length > REWARD_RULES.length)
    throw new Error(`Quest rewards for ${tier} list ${ids.length} rewards; a difficulty grants at most ${REWARD_RULES.length}.`);
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== "string" || !REWARD_RULE_BY_ID.has(id))
      throw new Error(`Unknown quest reward "${String(id)}" in ${tier}; the supported rewards are ${REWARD_RULES.map(r => r.id).join(", ")}.`);
    if (seen.has(id)) throw new Error(`Quest reward "${id}" is claimed twice in ${tier}.`);
    seen.add(id);
  }
  return { tier, ids: [...seen] };
}

export type QuestRewardEarning = Partial<Record<QuestDifficulty, string[]>>;

/** Validate a claimed-reward map and resolve its effects. Amounts come from
 *  REWARD_RULES only: an entry names a reward, it never carries a total.
 *  An empty profile is legitimate and means "no reward credited". */
export function resolveRewards(earning: QuestRewardEarning): RewardCredit {
  for (const key of Object.keys(earning)) if (!isQuestDifficulty(key))
    throw new Error(`Unknown difficulty "${key}" in the quest reward profile.`);
  const credit = emptyCredit();
  const grants: RewardGrant[] = [];
  for (const tier of QUEST_DIFFICULTIES) {
    const ids = earning[tier];
    if (ids === undefined) continue;
    const { tier: name, ids: accepted } = validateTier(tier, ids);
    for (const id of accepted) {
      const rule = REWARD_RULE_BY_ID.get(id)!;
      if (rule.effect === "skill") credit.skillPoints += rule.amount;
      else if (rule.effect === "attribute") credit.attributePoints += rule.amount;
      else if (rule.effect === "life") credit.life += rule.amount;
      else credit.resistances += rule.amount;
      grants.push(Object.freeze({ tier: name, id, effect: rule.effect, amount: rule.amount }));
    }
  }
  return Object.freeze({ ...credit, grants: Object.freeze(grants) });
}

/** A stable, human-readable form of a profile for identities and messages.
 *  Difficulties and ids are both ordered, so equal profiles hash equal. */
export function describeRewards(earning: QuestRewardEarning): string {
  const parts = QUEST_DIFFICULTIES
    .filter(tier => Array.isArray(earning[tier]) && earning[tier]!.length)
    .map(tier => `${tier}:${[...new Set(earning[tier]!)].sort().join("+")}`);
  return parts.length ? parts.join(",") : "none";
}

/** Credit carried by an internal build: the explicit profile's resolved
 *  effects when present, otherwise the legacy tier count. */
export function questCreditOf(build: { rewards?: RewardCredit; questTiers: number }): RewardCredit {
  return build.rewards ?? legacyCredit(build.questTiers);
}

/** Skill-point budget: one point per level past the first, plus credited
 *  skill rewards. Both evaluation and search use this. */
export function skillPointBudget(level: number, credit: RewardCredit): number {
  return level - 1 + credit.skillPoints;
}

/** Attribute budget: `StatPerLevel` per level past the first, plus credited
 *  attribute rewards. The +5-per-tier legacy term lived here. */
export function attributePointBudget(level: number, statPerLevel: number, credit: RewardCredit): number {
  return (level - 1) * statPerLevel + credit.attributePoints;
}

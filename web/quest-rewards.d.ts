export const QUEST_DIFFICULTIES: string[];
export const REWARD_RULES: { id: string; label: string; effect: "skill" | "attribute" | "life" | "resistance"; amount: number; evidence: "model" }[];
export const REWARD_RULE_BY_ID: Map<string, { id: string; label: string; effect: string; amount: number; evidence: string }>;
export const LEGACY_TIER_QUANTA: { skill: number; attribute: number; life: number; resistance: number };
export function skillPointTotal(draft: { level: number; difficulty: string; questsDone: boolean; questRewards?: { mode: string; earned?: Record<string, string[]> } }): number;
export function questAssumptionLabel(draft: { difficulty: string; questsDone: boolean; questRewards?: { mode: string; earned?: Record<string, string[]> } }): string;

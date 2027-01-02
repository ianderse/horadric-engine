export const QUEST_MAGIC_OFFSET: number;
export const QUEST_MAGIC: string;
export const QUEST_PREAMBLE_BYTES: number;
export const QUEST_TIER_BYTES: number;
export const QUEST_SLOTS_PER_TIER: number;
export const QUEST_TIERS: string[];
export const QUEST_SECTION_BYTES: number;

export interface QuestSlot {
  slot: number;
  quest?: string;
  state: "incomplete" | "unknown";
  evidence: "corroborated" | "unverified";
}
export interface QuestTierStates {
  tier: "normal" | "nightmare" | "hell";
  slots: QuestSlot[];
  unknown: number;
  total: number;
}
export function questSectionRange(bytes: Uint8Array): { offset: number; length: number };
export function decodeQuestStates(bytes: Uint8Array): QuestTierStates[];

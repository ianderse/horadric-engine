/** Types for quest-reward accounting (kept separate so value modules can
 *  import them without a cycle). */

export type RewardEffect = "skill" | "attribute" | "life" | "resistance";

export interface RewardRule {
  id: string;
  label: string;
  effect: RewardEffect;
  amount: number;
  /** "model": planner's long-standing per-tier credit, not attested against
   *  Reimagined quest data. "attested": an owner-attested in-game value. */
  evidence: "model" | "attested";
  source: string;
}

export interface RewardGrant {
  tier: "normal" | "nightmare" | "hell";
  id: string;
  effect: RewardEffect;
  amount: number;
}

export interface RewardCredit {
  skillPoints: number;
  attributePoints: number;
  life: number;
  resistances: number;
  grants: readonly RewardGrant[];
}

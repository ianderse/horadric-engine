/** Possession identity across saves.
 *
 *  A .d2s item record carries no persistent unique id, so identity
 *  between two saves is inference, not lookup. The matcher is
 *  conservative by construction:
 *
 *  - The fingerprint (item id, base, exact rolls, socket contents)
 *    is a hard constraint: different fingerprints are never the same
 *    possession, so a moved item is a move and a replaced item is a
 *    removal plus an addition, never a silent rename.
 *  - The cell (panel, location, equipped slot, grid position) is
 *    soft evidence only: it breaks ties between identical copies and
 *    grades confidence, never identity.
 *  - Ties are reported as "ambiguous" with the candidate set, never
 *    resolved by coin flip. Downstream code must treat ambiguous as
 *    "one of these", not as one id.
 *  - A ledger of planner-authored moves (stashToInventory, charm
 *    apply, equip) is authoritative and always wins over inference.
 *    Where both exist for the same transition, tests assert the
 *    matcher reproduces the ledger, which is how its accuracy is
 *    measured rather than asserted.
 */
import type { NormalizedItem } from "./offline-import.ts";

export type MatchConfidence = "exact" | "strong" | "ambiguous";

export interface PossessionMatch {
  /** Index into the before pool. */
  before: number;
  /** Index into the after pool. */
  after: number;
  confidence: MatchConfidence;
  /** For ambiguous matches: every after index that ties at min cost. */
  candidates?: number[];
}

export interface MatchResult {
  matches: PossessionMatch[];
  removed: number[];
  added: number[];
}

/** Assignment costs. A move must always beat removal plus addition
 *  for a fingerprint-preserving change, so addRemove dominates any
 *  spatial distance a real move could produce. */
export const MATCH_COSTS = {
  differentPanel: 3,
  perGridStep: 1,
  perSlotStep: 1,
  perQuantity: 1,
  addRemove: 10,
} as const;

/** Hard identity: two entries can be the same possession only when
 *  these agree exactly. */
export function fingerprint(entry: NormalizedItem): string {
  const rolls = Object.keys(entry.rolls ?? {}).sort().map((key) => [key, entry.rolls![key]]);
  return JSON.stringify([entry.id ?? entry.code ?? "item", entry.base ?? "", rolls, entry.sockets ?? []]);
}

function sameCell(a: NormalizedItem, b: NormalizedItem): boolean {
  if (a.panelId !== undefined && b.panelId !== undefined) {
    return a.panelId === b.panelId
      && a.locationId === b.locationId
      && (a.locationId !== 1 || a.equippedSlot === b.equippedSlot)
      && (a.locationId === 1 || (a.positionX === b.positionX && a.positionY === b.positionY));
  }
  return a.location === b.location;
}

function moveCost(a: NormalizedItem, b: NormalizedItem): number {
  let cost = 0;
  if (a.panelId !== undefined && b.panelId !== undefined && a.panelId !== b.panelId) cost += MATCH_COSTS.differentPanel;
  if (a.locationId === 1 && b.locationId === 1 && a.equippedSlot !== undefined && b.equippedSlot !== undefined) {
    cost += Math.abs(a.equippedSlot - b.equippedSlot) * MATCH_COSTS.perSlotStep;
  } else if (a.positionX !== undefined && b.positionX !== undefined && a.positionY !== undefined && b.positionY !== undefined) {
    cost += (Math.abs(a.positionX - b.positionX) + Math.abs(a.positionY - b.positionY)) * MATCH_COSTS.perGridStep;
  }
  if (a.quantity !== undefined && b.quantity !== undefined) cost += Math.abs(a.quantity - b.quantity) * MATCH_COSTS.perQuantity;
  return cost;
}

/** All minimum-cost bijections between two equal-size groups, capped
 *  at two results (the caller only needs "unique" vs "tied"). */
function minCostAssignments(befores: number[], afters: number[], cost: (b: number, a: number) => number): number[][] {
  const best: number[][] = [];
  let bestCost = Infinity;
  const used = new Array(afters.length).fill(false);
  const current: number[] = [];
  const search = (position: number, total: number) => {
    if (total > bestCost) return;
    if (position === befores.length) {
      if (total < bestCost) { bestCost = total; best.length = 0; }
      if (total === bestCost && best.length < 2) best.push([...current]);
      return;
    }
    for (let j = 0; j < afters.length; j++) {
      if (used[j]) continue;
      used[j] = true;
      current.push(afters[j]);
      search(position + 1, total + cost(befores[position], afters[j]));
      current.pop();
      used[j] = false;
    }
  };
  search(0, 0);
  return best;
}

/** Match two possession pools. `ledger` maps a before-pool index to
 *  the after-pool index the planner itself moved it to; ledger entries
 *  always win and are reported as exact. */
export function matchPossessions(
  before: NormalizedItem[],
  after: NormalizedItem[],
  ledger: Map<number, number> = new Map(),
): MatchResult {
  const matches: PossessionMatch[] = [];
  const removed: number[] = [];
  const added: number[] = [];
  const claimedBefore = new Set<number>();
  const claimedAfter = new Set<number>();

  for (const [b, a] of ledger) {
    if (before[b] && after[a] && !claimedBefore.has(b) && !claimedAfter.has(a)) {
      matches.push({ before: b, after: a, confidence: "exact" });
      claimedBefore.add(b);
      claimedAfter.add(a);
    }
  }

  const byFingerprint = (pool: NormalizedItem[]) => {
    const groups = new Map<string, number[]>();
    for (const [index, entry] of pool.entries()) {
      const key = fingerprint(entry);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(index);
    }
    return groups;
  };
  const beforeGroups = byFingerprint(before);
  const afterGroups = byFingerprint(after);

  for (const [key, befores] of beforeGroups) {
    const freeBefore = befores.filter((b) => !claimedBefore.has(b));
    const freeAfter = (afterGroups.get(key) ?? []).filter((a) => !claimedAfter.has(a));
    if (!freeBefore.length || !freeAfter.length) {
      removed.push(...freeBefore);
      continue;
    }
    if (freeBefore.length === 1 && freeAfter.length === 1) {
      const [b, a] = [freeBefore[0], freeAfter[0]];
      matches.push({ before: b, after: a, confidence: sameCell(before[b], after[a]) ? "exact" : "strong" });
      claimedBefore.add(b);
      claimedAfter.add(a);
      continue;
    }
    if (freeBefore.length === freeAfter.length && freeBefore.length <= 6) {
      const assignments = minCostAssignments(freeBefore, freeAfter, (b, a) => moveCost(before[b], after[a]));
      if (assignments.length === 1) {
        assignments[0].forEach((a, k) => {
          matches.push({ before: freeBefore[k], after: a, confidence: sameCell(before[freeBefore[k]], after[a]) ? "exact" : "strong" });
          claimedBefore.add(freeBefore[k]);
          claimedAfter.add(a);
        });
      } else {
        // Tied: every before item is ambiguous among the after items
        // that achieve the minimum cost in some optimal assignment.
        const candidates = [...new Set(assignments.flat())];
        for (const b of freeBefore) {
          matches.push({ before: b, after: candidates[0], confidence: "ambiguous", candidates });
          claimedBefore.add(b);
        }
        for (const a of candidates) claimedAfter.add(a);
      }
      continue;
    }
    // Unequal counts or a group too large for exact search: pair the
    // closest remaining entries greedily and leave the surplus.
    const pairs: [number, number, number][] = [];
    for (const b of freeBefore) for (const a of freeAfter) pairs.push([b, a, moveCost(before[b], after[a])]);
    pairs.sort((x, y) => x[2] - y[2] || x[0] - y[0] || x[1] - y[1]);
    for (const [b, a] of pairs) {
      if (claimedBefore.has(b) || claimedAfter.has(a)) continue;
      matches.push({ before: b, after: a, confidence: sameCell(before[b], after[a]) ? "exact" : "strong" });
      claimedBefore.add(b);
      claimedAfter.add(a);
    }
    removed.push(...freeBefore.filter((b) => !claimedBefore.has(b)));
  }
  for (const afters of afterGroups.values()) {
    for (const a of afters) if (!claimedAfter.has(a)) added.push(a);
  }
  return { matches, removed: removed.sort((a, b) => a - b), added: added.sort((a, b) => a - b) };
}

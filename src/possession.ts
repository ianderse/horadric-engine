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
 *  - Every fingerprint group is assigned by one global optimum
 *    (Hungarian assignment). A possession is confident only when
 *    every optimal assignment agrees on its partner; otherwise it
 *    is reported as "ambiguous" with the full candidate set, never
 *    resolved by coin flip. Downstream code must treat ambiguous as
 *    "one of these", not as one id.
 *  - A ledger of planner-authored moves (stashToInventory, charm
 *    apply, equip) is authoritative and always wins over inference,
 *    but only when it links two entries with equal fingerprints;
 *    a ledger entry that contradicts the fingerprint is ignored.
 *    Where both exist for the same transition, tests assert the
 *    matcher reproduces the ledger, which is how its accuracy is
 *    measured rather than asserted.
 */
import type { NormalizedItem } from "./offline-import.ts";

export type MatchConfidence = "exact" | "strong" | "ambiguous";

export interface PossessionMatch {
  /** Index into the before pool. */
  before: number;
  /** Index into the after pool. The first candidate when ambiguous. */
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

const INF = 1e9;

/** Kuhn-Munkres assignment on a square cost matrix (0-indexed rows
 *  and columns). Returns the row->column assignment and total cost. */
function hungarian(cost: number[][]): { assignment: number[]; total: number } {
  const n = cost.length;
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0);
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(Infinity);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
        else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const assignment = new Array(n).fill(-1);
  let total = 0;
  for (let j = 1; j <= n; j++) {
    if (p[j] !== 0) {
      assignment[p[j] - 1] = j - 1;
      total += cost[p[j] - 1][j - 1];
    }
  }
  return { assignment, total };
}

/** Square assignment matrix for one fingerprint group: real befores
 *  in rows 0..m-1, dummy befores (for additions) after them; real
 *  afters in columns 0..n-1, dummy afters (for removals) after them.
 *  Real-real is the move cost; either dummy costs addRemove. */
function groupMatrix(befores: NormalizedItem[], afters: NormalizedItem[]): number[][] {
  const m = befores.length;
  const n = afters.length;
  const size = m + n;
  const matrix = Array.from({ length: size }, () => new Array(size).fill(0));
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) matrix[i][j] = moveCost(befores[i], afters[j]);
    for (let j = n; j < size; j++) matrix[i][j] = MATCH_COSTS.addRemove;
  }
  for (let i = m; i < size; i++) {
    for (let j = 0; j < n; j++) matrix[i][j] = MATCH_COSTS.addRemove;
  }
  return matrix;
}

/** Match one fingerprint group. A before item is confident only when
 *  every optimal assignment pairs it with the same after item and
 *  never leaves it unmatched; otherwise it is ambiguous with the
 *  candidate set, or removed when no optimal assignment pairs it. */
function matchGroup(
  befores: number[],
  afters: number[],
  before: NormalizedItem[],
  after: NormalizedItem[],
  matches: PossessionMatch[],
  removed: number[],
  coveredAfter: Set<number>,
): void {
  const matrix = groupMatrix(befores.map((b) => before[b]), afters.map((a) => after[a]));
  const optimum = hungarian(matrix).total;
  const n = afters.length;
  for (let i = 0; i < befores.length; i++) {
    const candidates: number[] = [];
    for (let j = 0; j < n; j++) {
      const forced = matrix.map((row, r) => row.map((value, c) => (r === i || c === j) && !(r === i && c === j) ? INF : value));
      if (hungarian(forced).total === optimum) candidates.push(afters[j]);
    }
    const removalMatrix = matrix.map((row, r) => (r === i ? row.map((value, c) => (c < n ? INF : value)) : row));
    const removalPossible = hungarian(removalMatrix).total === optimum;
    if (candidates.length === 1 && !removalPossible) {
      const a = candidates[0];
      matches.push({ before: befores[i], after: a, confidence: sameCell(before[befores[i]], after[a]) ? "exact" : "strong" });
      coveredAfter.add(a);
    } else if (candidates.length === 0) {
      removed.push(befores[i]);
    } else {
      matches.push({ before: befores[i], after: candidates[0], confidence: "ambiguous", candidates });
      for (const a of candidates) coveredAfter.add(a);
    }
  }
}

/** Match two possession pools. `ledger` maps a before-pool index to
 *  the after-pool index the planner itself moved it to; ledger entries
 *  with equal fingerprints always win and are reported as exact. */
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
    if (before[b] && after[a] && !claimedBefore.has(b) && !claimedAfter.has(a)
      && fingerprint(before[b]) === fingerprint(after[a])) {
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

  const coveredAfter = new Set<number>(claimedAfter);
  for (const [key, befores] of beforeGroups) {
    const freeBefore = befores.filter((b) => !claimedBefore.has(b));
    const freeAfter = (afterGroups.get(key) ?? []).filter((a) => !claimedAfter.has(a));
    if (!freeBefore.length) continue;
    if (!freeAfter.length) { removed.push(...freeBefore); continue; }
    matchGroup(freeBefore, freeAfter, before, after, matches, removed, coveredAfter);
  }
  for (const afters of afterGroups.values()) {
    for (const a of afters) if (!coveredAfter.has(a)) added.push(a);
  }
  matches.sort((x, y) => x.before - y.before);
  return { matches, removed: removed.sort((a, b) => a - b), added: added.sort((a, b) => a - b) };
}

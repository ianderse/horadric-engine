import type { Cand, SlotName } from "./optimize.ts";
import type { Result } from "./sim.ts";

export interface UpgradeOptions {
  slots?: SlotName[];
  prices?: Record<string, number>;
  budget?: number;
  limit?: number;
}

export function compareUpgrades(options: UpgradeOptions, baseline: Result,
  slots: readonly SlotName[], current: Cand[], candidates: Record<SlotName, Cand[]>,
  evaluate: (index: number, candidate: Cand) => { result: Result; sockets?: string; exact?: unknown } | undefined,
  metric: (r: Result) => number, fixedHands: boolean,
  /** Distinguish copies that share name and base (e.g. different rolls). */
  exactKey?: (c: Cand) => string) {
  const { prices = {}, budget, limit = 10 } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("limit must be 1 to 50");
  if (options.slots && (!Array.isArray(options.slots) || options.slots.some(k => !slots.includes(k))))
    throw new Error("Unknown upgrade slot.");
  const costs = new Map(Object.entries(prices).map(([k,v]) => [k.toLowerCase(), v]));
  if ([...costs.values(), budget ?? 0].some(v => !Number.isFinite(v) || v < 0))
    throw new Error("Prices and budget must be nonnegative numbers.");
  const before = metric(baseline);
  const round = (v: number) => Math.round(v * 100) / 100;
  interface Row {
    slot: SlotName; replace: string; item: string; base: string; sockets?: string;
    cost: number | null; after: number; gain: number; rawGain?: number;
    percent: number | null; exact?: unknown; sheetChanges: Record<string, number>;
  }
  const rows: Row[] = [];
  for (const [i, slot] of slots.entries()) {
    if (options.slots && !options.slots.includes(slot)) continue;
    if (fixedHands && (slot === "weapon" || slot === "offhand")) continue;
    for (const c of candidates[slot]) {
      if (!c.base) continue;
      if (c.name === current[i].name && c.base === current[i].base &&
          (!exactKey || exactKey(c) === exactKey(current[i]))) continue;
      const cost = costs.get(c.name.toLowerCase());
      if (budget !== undefined && (cost === undefined || cost > budget)) continue;
      const swap = evaluate(i, c);
      if (!swap) continue;
      const after = metric(swap.result), gain = after - before;
      if (round(gain) <= 0) continue;
      const changes = Object.entries(swap.result.sheet).map(([k, v]) => [k, round(v - baseline.sheet[k])] as const);
      rows.push({ slot, replace: current[i]?.name ?? "", item: c.name, base: c.base.code ?? "", sockets: swap.sockets,
        cost: cost ?? null, after: round(after), gain: round(gain), rawGain: gain,
        percent: before > 0 ? round(100 * gain / before) : null, exact: swap.exact,
        sheetChanges: Object.fromEntries(changes.filter(([,v]) => v !== 0)) });
    }
  }
  // Rank on unrounded gains; ties fall back to cost, then stable name/slot order.
  rows.sort((a,b) => (b.rawGain ?? 0) - (a.rawGain ?? 0) || (a.cost ?? Infinity) - (b.cost ?? Infinity)
    || a.item.localeCompare(b.item) || a.slot.localeCompare(b.slot));
  for (const r of rows) delete r.rawGain;
  return { before: round(before), recommendations: rows.slice(0, limit) };
}

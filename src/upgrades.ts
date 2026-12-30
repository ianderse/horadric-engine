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
  evaluate: (index: number, candidate: Cand) => { result: Result; sockets?: string } | undefined,
  metric: (r: Result) => number, fixedHands: boolean) {
  const { prices = {}, budget, limit = 10 } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("limit must be 1 to 50");
  if (options.slots && (!Array.isArray(options.slots) || options.slots.some(k => !slots.includes(k))))
    throw new Error("Unknown upgrade slot.");
  const costs = new Map(Object.entries(prices).map(([k,v]) => [k.toLowerCase(), v]));
  if ([...costs.values(), budget ?? 0].some(v => !Number.isFinite(v) || v < 0))
    throw new Error("Prices and budget must be nonnegative numbers.");
  const before = metric(baseline);
  const round = (v: number) => Math.round(v * 100) / 100;
  const rows = [];
  for (const [i, slot] of slots.entries()) {
    if (options.slots && !options.slots.includes(slot)) continue;
    if (fixedHands && (slot === "weapon" || slot === "offhand")) continue;
    for (const c of candidates[slot]) {
      if (!c.base || (c.name === current[i].name && c.base === current[i].base)) continue;
      const cost = costs.get(c.name.toLowerCase());
      if (budget !== undefined && (cost === undefined || cost > budget)) continue;
      const swap = evaluate(i, c);
      if (!swap) continue;
      const after = metric(swap.result), gain = after - before;
      if (round(gain) <= 0) continue;
      const changes = Object.entries(swap.result.sheet).map(([k, v]) => [k, round(v - baseline.sheet[k])] as const);
      rows.push({ slot, replace: current[i].name, item: c.name, base: c.base.code, sockets: swap.sockets,
        cost: cost ?? null, after: round(after), gain: round(gain), percent: round(100 * gain / before),
        sheetChanges: Object.fromEntries(changes.filter(([,v]) => v !== 0)) });
    }
  }
  rows.sort((a,b) => b.gain - a.gain || (a.cost ?? Infinity) - (b.cost ?? Infinity)
    || a.item.localeCompare(b.item) || a.slot.localeCompare(b.slot));
  return { before: round(before), recommendations: rows.slice(0, limit) };
}

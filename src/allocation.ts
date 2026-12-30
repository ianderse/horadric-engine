import type { Row } from "./data.ts";

type Plan = Map<string, number>;
export const spent = (plan: Plan) => [...plan.values()].reduce((a, b) => a + b, 0);

// Compare transfers on actual equipment. Dependencies come from the same graph
// that validates the final result. Each trial owns its map.
export function improveRanks(
  start: Plan,
  floors: Plan,
  budget: number,
  pool: Row[],
  cap: (r: Row) => number,
  prerequisites: (r: Row) => Row[],
  score: (p: Plan) => number,
) {
  const options = [...new Set(pool)]
    .filter((r) => cap(r) > 0)
    .map((row) => ({
      key: row.skill!,
      max: cap(row),
      needs: prerequisites(row).map((r) => r.skill!),
    }));
  let best = start,
    value = score(start);
  for (let pass = 0; pass < 32; pass++) {
    const from = best;
    const required = new Set(options.filter((o) => from.has(o.key)).flatMap((o) => o.needs));
    for (const { key, max, needs } of options) {
      const n = from.get(key) ?? 0;
      if (n >= max) continue;
      const trial = new Map(from);
      for (const k of needs) if (!trial.has(k)) trial.set(k, 1);
      trial.set(key, n + 1);
      const excess = spent(trial) - budget;
      const consider = (next: Plan) => {
        const v = score(next);
        if (v > value + 1e-10) {
          best = next;
          value = v;
        }
      };
      if (excess <= 0) consider(trial);
      else
        for (const [k, count] of from) {
          if (
            k === key ||
            count - excess < Math.max(floors.get(k) ?? 0, required.has(k) || needs.includes(k) ? 1 : 0)
          )
            continue;
          const next = new Map(trial);
          if (count === excess) next.delete(k);
          else next.set(k, count - excess);
          consider(next);
        }
    }
    if (best === from) break;
  }
  return best;
}

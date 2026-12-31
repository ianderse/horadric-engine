import { num, type Row } from "./data.ts";
import type { Mod } from "./items.ts";
import type { SlotName } from "./optimize.ts";

export interface ExactItem {
  id: string; base: string;
  /** Legacy single filler, expanded to every native socket. */
  filler?: string;
  /** Version 2: one entry per native socket, null = empty. */
  fillers?: (string | null)[];
  /** Per-copy roll overrides keyed by source property ("<index>:<code>"). */
  rolls?: Record<string, number>;
  /** Optional identity when a stash contains distinct copies of one item. */
  copyId?: string;
}
export type Equipment = Partial<Record<SlotName, ExactItem>>;

/** Validate and normalize an exact entry's socket fillers against the resolved
 *  socket count. Runeword recipes are fixed and reject independent fillers. */
export function resolveFillers(exact: ExactItem, sockets: number, level: number, gems: Map<string, Row>, bases: Map<string, Row>, isRuneword: boolean): (string | null)[] {
  if (exact.filler !== undefined && exact.fillers !== undefined)
    throw new Error("Exact equipment mixes legacy filler with fillers.");
  if (isRuneword && (exact.filler !== undefined || exact.fillers?.length))
    throw new Error("Runeword sockets are fixed by the recipe and cannot be replaced.");
  const list = exact.fillers ?? (exact.filler !== undefined ? Array(sockets).fill(exact.filler) : Array(sockets).fill(null));
  if (list.length !== sockets) throw new Error(`Expected ${sockets} socket fillers, got ${list.length}.`);
  for (const f of list) {
    if (f === null) continue;
    const g = gems.get(f);
    if (!g) throw new Error(`Unknown socket filler "${f}".`);
    if (num(bases.get(f)?.levelreq) > level) throw new Error(`Socket filler "${g.name}" needs level ${bases.get(f)?.levelreq}.`);
  }
  return list;
}

export function rollRestriction(group: Mod[]): string | undefined {
  if (!group.some(m => m.min < m.max)) return "Fixed value";
  if (group.some((m) => m.perLevel)) return "Scales with character level";
  if (group.some((m) => /^(.*)(min|max)dam$/.test(m.stat) || m.stat === "mindamage" || m.stat === "maxdamage")) return "Damage range endpoints";
  if (group.some((m) => m.stat.startsWith("item_skillon") || m.stat === "item_charged_skill")) return "Proc or charge level";
  if (group.some((m) => ["item_numsockets", "item_levelreq", "ethereal", "indestructible", "item_cannotbefrozen"].includes(m.stat))) return "Fixed item property";
  if (group.some(m => m.min !== group[0].min || m.max !== group[0].max)) return "Multiple ranges";
}

/** Apply per-copy roll overrides to a copy of the item's mods. Rejects unknown
 *  keys, out-of-range values and overrides spanning different ranges. */
export function applyRolls(mods: Mod[], rolls: Record<string, number> | undefined): Mod[] {
  if (!rolls) return mods;
  const out = mods.map((m) => ({ ...m }));
  for (const [key, value] of Object.entries(rolls)) {
    const group = out.filter((m) => m.src === key);
    if (!group.length) throw new Error(`Unknown roll override "${key}".`);
    if (!Number.isSafeInteger(value)) throw new Error(`Roll override "${key}" must be a whole number.`);
    const reason = rollRestriction(group);
    if (reason) throw new Error(`Roll override "${key}" is read-only (${reason}).`);
    const { min: lo, max: hi } = group[0];
    if (value < lo || value > hi) throw new Error(`Roll override "${key}" must be between ${lo} and ${hi}.`);
    for (const m of group) { m.min = value; m.max = value; }
  }
  return out;
}

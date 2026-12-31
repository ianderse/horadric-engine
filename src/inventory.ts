import type { Item, Items } from "./items.ts";
import type { Cand } from "./optimize.ts";
import { num, type Row } from "./data.ts";

export interface Inventory {
  items?: string[];
  runewords?: { name: string; base: string }[];
  bases?: { code: string; sockets: number }[];
  runes?: string[];
}

/** Stash copy shape accepted from the planner (validated client-side first). */
export interface StashCopy {
  id: string; kind: "item" | "runeword" | "charm"; name: string; base?: string;
  rolls?: Record<string, number>; fillers?: (string | null)[]; mods?: unknown[];
}
export interface StashDoc {
  copies: StashCopy[];
  runes?: Record<string, number>;
  bases?: { code: string; sockets: number; count: number }[];
}

/** Convert a shared-stash document into the engine Inventory shape, validating
 *  every copy against the tables. Charm copies are not Stock items and are
 *  skipped. Installed fillers never become loose stock. */
export function stashToInventory(stash: StashDoc, items: Items, runeNumber: (name: string) => number): Inventory {
  if (!stash || typeof stash !== "object" || Array.isArray(stash) || !Array.isArray(stash.copies))
    throw new Error("Stash must be an object with a copies array.");
  const find = (name: string, word: boolean) => {
    const matches = items.all.filter(i => i.name.toLowerCase() === name.trim().toLowerCase() && !!i.runes === word);
    if (matches.length !== 1) throw new Error(`Unknown or ambiguous stash ${word ? "runeword" : "item"}: ${name}`);
    return matches[0];
  };
  const maxSockets = (code: string) => {
    const b = items.d.bases.get(code);
    if (!b || b.spawnable !== "1") throw new Error(`Invalid socketed base: ${code}`);
    return Math.min(num(b.gemsockets), num(items.d.itemTypes.get(b.type!)?.MaxSockets3));
  };
  const out: Inventory = { items: [], runewords: [], bases: [], runes: [] };
  const seen = new Set<string>();
  for (const copy of stash.copies) {
    if (!copy || typeof copy !== "object" || typeof copy.id !== "string" || !copy.id) throw new Error("Stash copies need an id.");
    if (seen.has(copy.id)) throw new Error(`Duplicate stash copy id: ${copy.id}`);
    seen.add(copy.id);
    if (copy.kind === "charm") continue;
    if (copy.kind === "item") {
      find(copy.name, false);
      out.items!.push(find(copy.name, false).name);
    } else if (copy.kind === "runeword") {
      const it = find(copy.name, true);
      if (!copy.base) throw new Error(`${copy.name} copy needs a base.`);
      const b = items.d.bases.get(copy.base);
      if (!b) throw new Error(`Unknown base for ${copy.name}: ${copy.base}`);
      if (!items.fits(it, b)) throw new Error(`${copy.name} cannot use base ${copy.base}`);
      out.runewords!.push({ name: it.name, base: copy.base });
    } else throw new Error(`Unknown stash copy kind: ${copy.kind}`);
  }
  for (const [name, n] of Object.entries(stash.runes ?? {})) {
    if (!Number.isInteger(n) || n < 0) throw new Error(`Stash rune count for ${name} must be a nonnegative integer.`);
    const code = "r" + String(runeNumber(name)).padStart(2, "0");
    for (let i = 0; i < n; i++) out.runes!.push(name);
    void code;
  }
  for (const b of stash.bases ?? []) {
    if (!Number.isInteger(b.sockets) || b.sockets < 1 || b.sockets > maxSockets(b.code) || !Number.isInteger(b.count) || b.count < 0)
      throw new Error(`Invalid socketed base: ${b.code} with ${b.sockets} sockets`);
    for (let i = 0; i < b.count; i++) out.bases!.push({ code: b.code, sockets: b.sockets });
  }
  return out;
}

export interface Consumption {
  name: string; base: string; source: "owned" | "craft"; runes?: string[];
}

// One pool per request. Every trial gets its own counts, including both rings and both hands.
export class Stock {
  private counts = new Map<string, number>();
  readonly bases = new Set<Row>();
  constructor(input: Inventory, items: Items, runeNumber: (name: string) => number) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.entries(input).some(([k,v]) => !["items","runewords","bases","runes"].includes(k) || !Array.isArray(v)))
      throw new Error("Inventory expects arrays of items, runewords, bases and runes.");
    const add = (k: string) => this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    const item = (name: string, word: boolean) => {
      const matches = items.all.filter(i => i.name.toLowerCase() === name.trim().toLowerCase() && !!i.runes === word);
      if (matches.length !== 1) throw new Error(`Unknown or ambiguous inventory ${word ? "runeword" : "item"}: ${name}`);
      return matches[0];
    };
    const base = (code: string, sockets: number) => {
      const b = items.d.bases.get(code);
      if (!b || b.spawnable !== "1" || !Number.isInteger(sockets) || sockets < 1 ||
          sockets > Math.min(num(b.gemsockets), num(items.d.itemTypes.get(b.type!)?.MaxSockets3)))
        throw new Error(`Invalid socketed base: ${code} with ${sockets} sockets`);
      this.bases.add(b);
      return b;
    };
    for (const name of input.items ?? []) add("item:" + item(name, false).name);
    for (const {name, base: code} of input.runewords ?? []) {
      const it = item(name, true);
      if (!items.fits(it, base(code, it.runes!.length))) throw new Error(`${name} cannot use base ${code}`);
      add(`word:${it.name}:${code}`);
    }
    for (const {code, sockets} of input.bases ?? []) {
      base(code, sockets);
      add(`base:${code}:${sockets}`);
    }
    for (const name of input.runes ?? []) add("r" + String(runeNumber(name)).padStart(2, "0"));
  }

  allows(it: Item, base: Row) {
    return this.consume([{ item: it, base }]);
  }

  /** Permanently reserve gear from this stock (e.g. fixed companion gear).
   *  Returns false without changing counts when the gear cannot be reserved. */
  take(gear: Pick<Cand, "item" | "base">[], exactRunes?: Map<string, number>): boolean {
    const spent = new Map<string, number>();
    const take = (k: string) => {
      const n = (spent.get(k) ?? 0) + 1;
      if (n > (this.counts.get(k) ?? 0)) return false;
      spent.set(k, n);
      return true;
    };
    if (exactRunes) for (const [code, n] of exactRunes) {
      const owned = this.counts.get(code) ?? 0;
      if ((spent.get(code) ?? 0) + n > owned) return false;
      spent.set(code, (spent.get(code) ?? 0) + n);
    }
    for (const c of gear) {
      if (!c.item) continue;
      const { name, runes } = c.item, base = c.base!.code!;
      if (take(runes ? `word:${name}:${base}` : "item:" + name)) continue;
      if (!runes || !take(`base:${base}:${runes.length}`) || !runes.every(take)) return false;
    }
    for (const [k, n] of spent) this.counts.set(k, (this.counts.get(k) ?? 0) - n);
    return true;
  }

  consume(gear: Pick<Cand, "item" | "base">[], report?: Consumption[], exactRunes?: Map<string, number>): boolean {
    const spent = new Map<string, number>();
    const take = (k: string) => {
      const n = (spent.get(k) ?? 0) + 1;
      if (n > (this.counts.get(k) ?? 0)) return false;
      spent.set(k, n);
      return true;
    };
    // Exact socket fillers draw from the same rune pool as crafts.
    if (exactRunes) for (const [code, n] of exactRunes) {
      const owned = this.counts.get(code) ?? 0;
      if ((spent.get(code) ?? 0) + n > owned) return false;
      spent.set(code, (spent.get(code) ?? 0) + n);
    }
    for (const c of gear) {
      if (!c.item) continue;
      const { name, runes } = c.item, base = c.base!.code!;
      if (take(runes ? `word:${name}:${base}` : "item:" + name)) {
        report?.push({ name, base, source: "owned" });
      } else {
        if (!runes || !take(`base:${base}:${runes.length}`) || !runes.every(take)) return false;
        report?.push({ name, base, source: "craft", runes });
      }
    }
    return true;
  }
}

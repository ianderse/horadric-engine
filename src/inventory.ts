import type { Item, Items } from "./items.ts";
import type { Cand } from "./optimize.ts";
import { num, type Row } from "./data.ts";

export interface Inventory {
  items?: string[];
  runewords?: { name: string; base: string }[];
  bases?: { code: string; sockets: number }[];
  runes?: string[];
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

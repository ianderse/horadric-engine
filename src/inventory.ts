import type { Item, Items } from "./items.ts";
import type { Cand } from "./optimize.ts";
import { applyRolls, resolveFillers } from "./exact.ts";
import { num, type Row } from "./data.ts";

export interface Inventory {
  items?: string[];
  runewords?: { name: string; base: string }[];
  bases?: { code: string; sockets: number }[];
  runes?: string[];
  /** When present, these distinct copies are authoritative for finished gear. */
  copies?: InventoryCopy[];
}

export interface InventoryCopy {
  id: string; kind: "item" | "runeword"; name: string; base: string;
  rolls?: Record<string, number>; fillers?: (string | null)[];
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

function maxSockets(items: Items, code: string) {
  const b = items.d.bases.get(code);
  if (!b || b.spawnable !== "1") throw new Error(`Invalid socketed base: ${code}`);
  return Math.min(num(b.gemsockets), num(items.d.itemTypes.get(b.type!)?.MaxSockets3));
}

/** Resolve finished gear identically for private imports and shared stock. */
export function inventoryFromCopies(copies: StashCopy[], items: Items): Inventory {
  const find = (name: string, word: boolean) => {
    const matches = items.all.filter(i => i.name.toLowerCase() === name.trim().toLowerCase() && !!i.runes === word);
    if (matches.length !== 1) throw new Error(`Unknown or ambiguous stash ${word ? "runeword" : "item"}: ${name}`);
    return matches[0];
  };
  const out: Inventory = { items: [], runewords: [], bases: [], runes: [], copies: [] };
  const seen = new Set<string>();
  for (const copy of copies) {
    if (!copy || typeof copy !== "object" || typeof copy.id !== "string" || !copy.id) throw new Error("Stash copies need an id.");
    if (seen.has(copy.id)) throw new Error(`Duplicate stash copy id: ${copy.id}`);
    seen.add(copy.id);
    if (copy.kind === "charm") continue;
    if (copy.kind === "item") {
      const it = find(copy.name, false);
      const base = copy.base ?? it.base?.code ?? "";
      if (!base || base !== it.base?.code) throw new Error(`${it.name} must use its catalog base ${it.base?.code ?? "(none)"}.`);
      const mods = applyRolls(it.mods, copy.rolls);
      const sockets = Math.min(6, Math.floor(mods.filter(m => m.stat === "item_numsockets").reduce((n, m) => n + Math.max(m.min, m.max), 0)));
      const fillers = resolveFillers({ id: it.id, base, ...(copy.fillers ? { fillers: copy.fillers } : {}) }, sockets, 99, items.d.gems, items.d.bases, false);
      out.items!.push(it.name);
      out.copies!.push({ id: copy.id, kind: "item", name: it.name, base, ...(copy.rolls ? { rolls: copy.rolls } : {}), fillers });
    } else if (copy.kind === "runeword") {
      const it = find(copy.name, true);
      applyRolls(it.mods, copy.rolls);
      if (!copy.base) throw new Error(`${copy.name} copy needs a base.`);
      const b = items.d.bases.get(copy.base);
      if (!b) throw new Error(`Unknown base for ${copy.name}: ${copy.base}`);
      if (!items.fits(it, b)) throw new Error(`${copy.name} cannot use base ${copy.base}`);
      resolveFillers({ id: it.id, base: copy.base, ...(copy.fillers ? { fillers: copy.fillers } : {}) }, 0, 99, items.d.gems, items.d.bases, true);
      if (it.runes!.length > maxSockets(items, copy.base)) throw new Error(`Invalid socketed base for ${it.name}: ${copy.base}`);
      out.runewords!.push({ name: it.name, base: copy.base });
      out.copies!.push({ id: copy.id, kind: "runeword", name: it.name, base: copy.base, ...(copy.rolls ? { rolls: copy.rolls } : {}) });
    } else throw new Error(`Unknown stash copy kind: ${copy.kind}`);
  }
  return out;
}

/** Convert a shared-stash document into the engine Inventory shape, validating
 *  every copy against the tables. Charm copies are not Stock items and are
 *  skipped. Installed fillers never become loose stock. Counts are bounded
 *  before expanding to the legacy CLI-compatible arrays. */
export function stashToInventory(stash: StashDoc, items: Items, runeNumber: (name: string) => number): Inventory {
  if (!stash || typeof stash !== "object" || Array.isArray(stash) || !Array.isArray(stash.copies))
    throw new Error("Stash must be an object with a copies array.");
  const out = inventoryFromCopies(stash.copies, items);
  for (const [name, n] of Object.entries(stash.runes ?? {})) {
    if (!Number.isInteger(n) || n < 0) throw new Error(`Stash rune count for ${name} must be a nonnegative integer.`);
    if (n > 10000 || out.runes!.length + n > 10000) throw new Error(`Stash rune count for ${name} exceeds the 10000-entry inventory limit.`);
    runeNumber(name);
    for (let i = 0; i < n; i++) out.runes!.push(name);
  }
  for (const b of stash.bases ?? []) {
    if (!Number.isInteger(b.sockets) || b.sockets < 1 || b.sockets > maxSockets(items, b.code) || !Number.isInteger(b.count) || b.count < 0)
      throw new Error(`Invalid socketed base: ${b.code} with ${b.sockets} sockets`);
    if (b.count > 10000 || out.bases!.length + b.count > 10000) throw new Error(`Stash base count for ${b.code} exceeds the 10000-entry inventory limit.`);
    for (let i = 0; i < b.count; i++) out.bases!.push({ code: b.code, sockets: b.sockets });
  }
  return out;
}

export interface Consumption {
  name: string; base: string; source: "owned" | "craft"; runes?: string[]; copyId?: string;
}

// One pool per request. Every trial gets its own counts, including both rings and both hands.
export class Stock {
  private counts = new Map<string, number>();
  private owned = new Map<string, InventoryCopy>();
  private copiesByItem = new Map<string, InventoryCopy[]>();
  private hasExactCopies = false;
  get exactCopies() { return this.hasExactCopies; }
  readonly bases = new Set<Row>();
  constructor(input: Inventory, items: Items, runeNumber: (name: string) => number) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.entries(input).some(([k,v]) => !["items","runewords","bases","runes","copies"].includes(k) || !Array.isArray(v)))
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
    this.hasExactCopies = input.copies !== undefined;
    if (this.hasExactCopies) {
      if (input.copies!.length > 10000) throw new Error("Inventory exceeds the 10000-copy limit.");
      for (const copy of input.copies!) {
        if (!copy.id || this.owned.has(copy.id)) throw new Error(`Duplicate or empty inventory copy id: ${copy.id}`);
        if (copy.kind !== "item" && copy.kind !== "runeword") throw new Error(`Unknown inventory copy kind: ${copy.kind}`);
        const it = item(copy.name, copy.kind === "runeword");
        const b = items.d.bases.get(copy.base);
        if (!b || (copy.kind === "runeword" && b.spawnable !== "1")) throw new Error(`Invalid inventory copy base: ${copy.base}`);
        if (copy.kind === "runeword" && !items.fits(it, b)) throw new Error(`${it.name} cannot use base ${copy.base}`);
        if (copy.kind === "item" && it.base?.code !== copy.base) throw new Error(`${it.name} must use its catalog base ${it.base?.code ?? "(none)"}.`);
        if (copy.kind === "runeword") {
          base(copy.base, it.runes!.length);
          this.bases.add(b);
        }
        const normalized = { ...copy, name: it.name };
        this.owned.set(copy.id, normalized);
        const key = it.id + "|" + copy.base;
        if (!this.copiesByItem.has(key)) this.copiesByItem.set(key, []);
        this.copiesByItem.get(key)!.push(normalized);
        this.counts.set("copy:" + copy.id, 1);
      }
    } else for (const name of input.items ?? []) add("item:" + item(name, false).name);
    if (!this.hasExactCopies) for (const {name, base: code} of input.runewords ?? []) {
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
    if (this.copiesFor(it, base).length) return true;
    return this.consume([{ item: it, base }]);
  }

  copiesFor(it: Item, base: Row) {
    return this.copiesByItem.get(it.id + "|" + base.code)?.filter(c => this.counts.get("copy:" + c.id)) ?? [];
  }
  copy(id: string) { return this.owned.get(id); }

  /** Permanently reserve gear from this stock (e.g. fixed companion gear).
   *  Returns false without changing counts when the gear cannot be reserved. */
  take(gear: Pick<Cand, "item" | "base" | "copyId">[], exactRunes?: Map<string, number>): boolean {
    return this.consume(gear, undefined, exactRunes, true);
  }

  craftShortage(word: Item, items: Items) {
    const recipe = word.runes!;
    const available = [...this.owned.values()].find(c => c.name === word.name && this.counts.get("copy:" + c.id));
    const base = [...this.bases].find(b => items.fits(word, b) && this.counts.get(`base:${b.code}:${recipe.length}`));
    const need = new Map<string, number>();
    for (const rune of recipe) need.set(rune, (need.get(rune) ?? 0) + 1);
    const missing = [...need].map(([code, count]) => ({ code, count: count - (this.counts.get(code) ?? 0) })).filter(m => m.count > 0);
    return { owned: available?.id, base: base?.code, missing };
  }

  consume(gear: Pick<Cand, "item" | "base" | "copyId">[], report?: Consumption[], exactRunes?: Map<string, number>, reserve = false): boolean {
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
      if (this.hasExactCopies && c.copyId) {
        const copy = this.owned.get(c.copyId);
        if (!copy || copy.name !== c.item.name || copy.base !== c.base!.code || copy.kind !== (c.item.runes ? "runeword" : "item") || !take("copy:" + copy.id)) return false;
        report?.push({ name: copy.name, base: copy.base, source: "owned", copyId: copy.id });
        continue;
      }
      const { name, runes } = c.item, base = c.base!.code!;
      if (take(runes ? `word:${name}:${base}` : "item:" + name)) {
        report?.push({ name, base, source: "owned" });
      } else {
        if (!runes || !take(`base:${base}:${runes.length}`) || !runes.every(take)) return false;
        report?.push({ name, base, source: "craft", runes });
      }
    }
    if (reserve) for (const [k, n] of spent) this.counts.set(k, (this.counts.get(k) ?? 0) - n);
    return true;
  }
}

import { num, type Data } from "./data.ts";
import type { Mod } from "./items.ts";

export interface CharmFootprint { code: string; name: string; width: number; height: number; levelReq: number; type: string }
export interface CharmPlacement { copyId: string; code: string; x: number; y: number; locked?: boolean }
export interface CharmLayout {
  grid: { width: number; height: number };
  placements: CharmPlacement[];
  reserved?: [number, number][];
  verified?: boolean;
}
export interface CharmCopy { id: string; code: string; mods?: Mod[] }

/** Charm base footprints from the misc table (f47a440). Activation region
 *  is unverified in Reimagined; the hero grid is 10×8 for every class. */
export function charmCatalog(d: Data): Map<string, CharmFootprint> {
  const out = new Map<string, CharmFootprint>();
  for (const r of d.table("misc")) {
    const type = r.type ?? "";
    if (!["scha", "lcha", "mcha", "csch"].includes(type) || !r.code) continue;
    out.set(r.code, {
      code: r.code, name: r.name ?? r.code,
      width: num(r.invwidth, 1), height: num(r.invheight, 1),
      levelReq: num(r.levelreq), type,
    });
  }
  return out;
}

export function heroGrid(d: Data): { width: number; height: number } {
  const row = d.table("inventory").find((r) => r.class === "Sorceress") ?? d.table("inventory")[0];
  return { width: num(row?.gridX, 10), height: num(row?.gridY, 8) };
}

export function cellsFor(footprint: CharmFootprint, x: number, y: number): [number, number][] {
  const cells: [number, number][] = [];
  for (let dy = 0; dy < footprint.height; dy++) for (let dx = 0; dx < footprint.width; dx++) cells.push([x + dx, y + dy]);
  return cells;
}

export function validateLayout(layout: CharmLayout, catalog: Map<string, CharmFootprint>, ownedIds?: Set<string>) {
  const errors: string[] = [];
  const occupied = new Map<string, string>();
  const seen = new Set<string>();
  const reserved = new Set((layout.reserved ?? []).map(([x, y]) => `${x},${y}`));
  for (const p of layout.placements) {
    const fp = catalog.get(p.code);
    if (!fp) { errors.push(`Unknown charm base ${p.code}.`); continue; }
    if (seen.has(p.copyId)) errors.push(`Copy ${p.copyId} is placed more than once.`);
    seen.add(p.copyId);
    if (ownedIds && !ownedIds.has(p.copyId)) errors.push(`Copy ${p.copyId} is not in the owned stash.`);
    for (const [x, y] of cellsFor(fp, p.x, p.y)) {
      if (x < 0 || y < 0 || x >= layout.grid.width || y >= layout.grid.height) {
        errors.push(`Charm ${p.copyId} (${p.code}) extends outside the ${layout.grid.width}×${layout.grid.height} grid.`);
        break;
      }
      if (reserved.has(`${x},${y}`)) errors.push(`Charm ${p.copyId} overlaps a reserved cell.`);
      const prev = occupied.get(`${x},${y}`);
      if (prev) errors.push(`Charms ${prev} and ${p.copyId} overlap at ${x},${y}.`);
      occupied.set(`${x},${y}`, p.copyId);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Active charm mods for a layout: every placed copy's supported mods once.
 *  Unknown stats are reported, never invented. */
export function activeCharmMods(layout: CharmLayout, copies: CharmCopy[], supported: (stat: string) => boolean) {
  const byId = new Map(copies.map((c) => [c.id, c]));
  const mods: Mod[] = [];
  const unsupported: { copyId: string; stat: string }[] = [];
  for (const p of layout.placements) {
    const copy = byId.get(p.copyId);
    if (!copy) continue;
    for (const m of copy.mods ?? []) {
      if (supported(m.stat)) mods.push(m);
      else unsupported.push({ copyId: p.copyId, stat: m.stat });
    }
  }
  return { mods, unsupported };
}

export interface CharmSearchResult {
  layout: CharmLayout; score: number; work: number; truncated: boolean;
}

/** Deterministic bounded search over legal placements of owned copies.
 *  Locks and reserved cells are fixed; remaining copies are placed in a
 *  stable order. Returns the best feasible layout found (never worse than
 *  the starting layout). */
export function searchCharms(
  start: CharmLayout, copies: CharmCopy[], catalog: Map<string, CharmFootprint>,
  score: (layout: CharmLayout) => number, maxWork = 2000,
): CharmSearchResult {
  const fixed = start.placements.filter((p) => p.locked);
  const free = start.placements.filter((p) => !p.locked);
  const placedIds = new Set(start.placements.map((p) => p.copyId));
  const unplaced = copies.filter((c) => !placedIds.has(c.id) && catalog.has(c.code));
  const candidates = [
    ...free.map((p) => ({ id: p.copyId, code: p.code })),
    ...unplaced.map((c) => ({ id: c.id, code: c.code })),
  ];
  const base = validateLayout({ ...start, placements: fixed }, catalog);
  if (!base.ok) throw new Error("Locked charm layout is illegal: " + base.errors.join(" "));
  let best = start, bestScore = score(start), work = 0, truncated = false;
  const tryPlace = (idx: number, current: CharmLayout) => {
    if (work >= maxWork) { truncated = true; return; }
    if (idx === candidates.length) {
      work++;
      const v = validateLayout(current, catalog);
      if (!v.ok) return;
      const s = score(current);
      if (s > bestScore) { bestScore = s; best = current; }
      return;
    }
    const c = candidates[idx];
    const fp = catalog.get(c.code)!;
    // Keep the current position first (stable), then row-major empties.
    const positions: [number, number][] = [];
    const existing = current.placements.find((p) => p.copyId === c.id);
    if (existing) positions.push([existing.x, existing.y]);
    for (let y = 0; y + fp.height <= current.grid.height; y++)
      for (let x = 0; x + fp.width <= current.grid.width; x++) positions.push([x, y]);
    for (const [x, y] of positions) {
      if (work >= maxWork) { truncated = true; return; }
      const next = { ...current, placements: [...current.placements.filter((p) => p.copyId !== c.id), { copyId: c.id, code: c.code, x, y }] };
      tryPlace(idx + 1, next);
    }
    // Also try leaving this copy unplaced.
    tryPlace(idx + 1, { ...current, placements: current.placements.filter((p) => p.copyId !== c.id) });
  };
  tryPlace(0, { ...start, placements: fixed });
  return { layout: best, score: bestScore, work, truncated };
}

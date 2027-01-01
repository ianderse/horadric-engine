import { num, type Data } from "./data.ts";
import type { Mod } from "./items.ts";

export interface CharmFootprint { code: string; name: string; width: number; height: number; levelReq: number; type: string }
export interface CharmMod { stat: string; param?: string; min: number; max: number }
/** Exact values captured when a placement was accepted. A placement is only
 *  honoured while the owned copy still matches this snapshot. */
export interface CharmSnapshot { code: string; mods?: CharmMod[] }
export interface CharmPlacement { copyId: string; code: string; x: number; y: number; locked?: boolean; snapshot?: CharmSnapshot }
export interface CharmLayout {
  grid: { width: number; height: number };
  placements: CharmPlacement[];
  reserved?: [number, number][];
  /** Player or document claim. Never trusted: eligibility comes from evidence. */
  verified?: boolean;
}
export interface CharmCopy { id: string; code: string; name?: string; mods?: CharmMod[] }

export interface CharmActivation {
  /** Only a locally verified region can make a charm contribute. */
  verified: boolean;
  region: { x: number; y: number; width: number; height: number } | null;
  note: string;
}
/** Table geometry only: enough to validate a layout. */
export type CharmGeometry = { grid: { width: number; height: number }; footprints: Map<string, CharmFootprint> };
/** Versioned local evidence for one data revision. Geometry is table data;
 *  activation is a separate claim and is unproven in Reimagined so far. */
export interface CharmEvidence extends CharmGeometry {
  revision: string;
  activation: CharmActivation;
  sources: { revision: string; grid: string; footprints: string; activation: string };
}

/** Charm base footprints from the misc table. Activation region is unverified
 *  in Reimagined; the hero grid is 10×8 for every class (inventory table). */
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

/** Build the evidence profile for a data revision. `activation` is only ever
 *  supplied by local evidence (tests inject an isolated profile); a saved
 *  document can never widen it. Reimagined f47a440 has no charm activation
 *  region, charm weight or uniqueness rule in any table. */
export function charmEvidence(d: Data, revision: string, activation: CharmActivation = {
  verified: false, region: null,
  note: "No charm activation region, weight or uniqueness rule exists in the Reimagined tables, so no charm placement is scored.",
}): CharmEvidence {
  return {
    revision,
    grid: heroGrid(d),
    footprints: charmCatalog(d),
    activation,
    sources: {
      revision,
      grid: "inventory.txt gridX/gridY (10×8 for every class)",
      footprints: "misc.txt invwidth/invheight (Small 1×1, Large 1×2, Grand 1×3, Sunder 1×3)",
      activation: activation.verified ? "locally measured region" : "unverified — no table or measurement",
    },
  };
}

export function cellsFor(footprint: CharmFootprint, x: number, y: number): [number, number][] {
  const cells: [number, number][] = [];
  for (let dy = 0; dy < footprint.height; dy++) for (let dx = 0; dx < footprint.width; dx++) cells.push([x + dx, y + dy]);
  return cells;
}

/** Cells a verified activation region covers, or null when unverified. */
export function activationCells(evidence: CharmEvidence): Set<string> | null {
  const r = evidence.activation.region;
  if (!evidence.activation.verified || !r) return null;
  const cells = new Set<string>();
  for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) cells.add(`${x},${y}`);
  return cells;
}

export interface LayoutCheck {
  ok: boolean;
  errors: string[];
  /** Placements the player must repair or remove: they stay visible but contribute nothing. */
  unresolved: { copyId: string; reason: string }[];
}

/** Validate geometry and identity. Hard errors (illegal shape, unknown base,
 *  footprint mismatch, oversized grid, repeated ids) block use; a copy that
 *  left the stash or changed since the snapshot is reported as unresolved. */
export function validateLayout(layout: CharmLayout, geometry: CharmGeometry, owned?: Map<string, CharmCopy>): LayoutCheck {
  const footprints = geometry.footprints;
  const limit = geometry.grid;
  const errors: string[] = [];
  const unresolved: { copyId: string; reason: string }[] = [];
  if (layout.grid.width > limit.width || layout.grid.height > limit.height)
    errors.push(`Layout grid ${layout.grid.width}×${layout.grid.height} is larger than the ${limit.width}×${limit.height} hero grid in the tables.`);
  const occupied = new Map<string, string>();
  const seen = new Set<string>();
  const reserved = new Set((layout.reserved ?? []).map(([x, y]) => `${x},${y}`));
  for (const p of layout.placements) {
    const fp = footprints.get(p.code);
    if (!fp) { errors.push(`Unknown charm base ${p.code} (copy ${p.copyId}).`); continue; }
    if (seen.has(p.copyId)) { errors.push(`Copy ${p.copyId} is placed more than once.`); continue; }
    seen.add(p.copyId);
    const copy = owned?.get(p.copyId);
    if (copy && copy.code !== p.code) {
      errors.push(`Copy ${p.copyId} is a ${footprints.get(copy.code)?.name ?? copy.code} (${footprints.get(copy.code)?.width}×${footprints.get(copy.code)?.height}) but the placement claims ${p.code}.`);
      continue;
    }
    if (p.snapshot && p.snapshot.code !== p.code) {
      errors.push(`Placement of ${p.copyId} claims ${p.code} but its accepted snapshot is ${p.snapshot.code}.`);
      continue;
    }
    if (copy && p.snapshot && modKeys(p.snapshot.mods) !== modKeys(copy.mods)) {
      unresolved.push({ copyId: p.copyId, reason: "the owned copy changed after this placement was accepted" });
    } else if (owned && !copy) {
      unresolved.push({ copyId: p.copyId, reason: "the copy is no longer in the stash" });
    }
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
  return { ok: errors.length === 0, errors, unresolved };
}

function modKeys(mods: CharmMod[] | undefined): string {
  return JSON.stringify((mods ?? []).map((m) => [m.stat, m.param ?? "", m.min, m.max]).sort());
}

export interface ContributionReport {
  mods: Mod[];
  /** `source` says where the value came from: the tables or an owner declaration. */
  counted: { copyId: string; name?: string; stat: string; value: number; cells: string; source: "table" | "declared" }[];
  excluded: { copyId: string; reason: string; stat?: string }[];
  /** Stats also set by the player's manual bonus: disclosed, never merged. */
  overlap: string[];
  activation: CharmActivation;
  /** True only when local evidence proves an active region. */
  verified: boolean;
}

/** Resolve what each placement contributes. A copy contributes only when it
 *  is owned, unchanged since its snapshot, fully inside a locally verified
 *  activation region, and its stat is actually simulated. */
export function charmContributions(
  layout: CharmLayout, copies: CharmCopy[], supported: (stat: string) => boolean,
  evidence: CharmEvidence, options: {
    check?: LayoutCheck; manualStats?: Iterable<string>; names?: Map<string, string>;
    /** Copies whose properties the player declared rather than read from a table. */
    declared?: Set<string>;
  } = {},
): ContributionReport {
  const check = options.check ?? validateLayout(layout, evidence, new Map(copies.map((c) => [c.id, c])));
  const byId = new Map(copies.map((c) => [c.id, c]));
  const unresolved = new Map(check.unresolved.map((u) => [u.copyId, u.reason]));
  const active = activationCells(evidence);
  const mods: Mod[] = [];
  const counted: ContributionReport["counted"] = [];
  const excluded: ContributionReport["excluded"] = [];
  for (const p of check.unresolved) excluded.push({ copyId: p.copyId, reason: p.reason });
  for (const p of layout.placements) {
    if (unresolved.has(p.copyId)) continue;
    const copy = byId.get(p.copyId);
    if (!copy) { excluded.push({ copyId: p.copyId, reason: "the copy is not in the owned stash" }); continue; }
    const fp = evidence.footprints.get(p.code);
    if (!fp) { excluded.push({ copyId: p.copyId, reason: `charm base ${p.code} is missing from the current tables` }); continue; }
    const cells = cellsFor(fp, p.x, p.y);
    if (!active) {
      excluded.push({ copyId: p.copyId, reason: "no charm activation region is verified for this data revision, so nothing is scored" });
      continue;
    }
    const inside = cells.filter(([x, y]) => active.has(`${x},${y}`));
    if (inside.length !== cells.length) {
      excluded.push({ copyId: p.copyId, reason: `only ${inside.length} of ${cells.length} cells are inside the verified activation region` });
      continue;
    }
    if (!copy.mods?.length) {
      excluded.push({ copyId: p.copyId, reason: "the copy declares no properties" });
      continue;
    }
    const region = `${p.x},${p.y} ${fp.width}×${fp.height}`;
    for (const m of copy.mods) {
      if (!supported(m.stat)) { excluded.push({ copyId: p.copyId, stat: m.stat, reason: "this stat is not simulated by the engine, so it is disclosed only" }); continue; }
      const value = (m.min + m.max) / 2;
      mods.push({ stat: m.stat, param: m.param, min: m.min, max: m.max, code: "charm" });
      counted.push({
        copyId: p.copyId, ...(options.names?.get(p.copyId) ? { name: options.names.get(p.copyId) } : {}),
        stat: m.stat, value, cells: region, source: options.declared?.has(p.copyId) ? "declared" : "table",
      });
    }
  }
  const countedStats = new Set(counted.map((c) => c.stat));
  const overlap = [...new Set([...(options.manualStats ?? [])].filter((s) => countedStats.has(s)))].sort();
  return { mods, counted, excluded, overlap, activation: evidence.activation, verified: evidence.activation.verified };
}

export interface CharmSearchOptions {
  maxWork?: number;
  /** Stop cleanly at this Date.now() value, keeping the best layout so far. */
  deadline?: number;
  /** Layouts with fewer than `count` placed copies of `code` are infeasible. */
  minimums?: { code: string; count: number }[];
}
export interface CharmSearchResult {
  layout: CharmLayout; score: number;
  before: CharmLayout; beforeScore: number;
  work: number; visited: number; truncated: boolean;
  minimums: { code: string; count: number; placed: number; met: boolean }[];
  improved: boolean;
}

/** Deterministic bounded search over legal placements of owned copies.
 *  Locked placements and reserved cells are fixed, unused copies are included,
 *  collisions are pruned before scoring, and the starting layout is never
 *  beaten by an illegal or worse one. Positions are tried in row-major order
 *  with a copy's current cell first, so the result is reproducible. */
export function searchCharms(
  start: CharmLayout, copies: CharmCopy[], geometry: CharmGeometry,
  score: (layout: CharmLayout) => number, options: CharmSearchOptions = {},
): CharmSearchResult {
  const maxWork = options.maxWork ?? 2000;
  if (!Number.isInteger(maxWork) || maxWork < 1) throw new Error("maxWork must be a positive integer.");
  if (options.deadline !== undefined && !Number.isFinite(options.deadline)) throw new Error("Charm search deadline must be a finite time.");
  // The order of layouts is fixed, so a stopped search returns the same best
  // layout a longer one had at that point; only how far it got depends on time.
  const outOfBudget = () => work >= maxWork || (options.deadline !== undefined && Date.now() >= options.deadline!);
  const minimums = options.minimums ?? [];
  for (const m of minimums) if (!Number.isInteger(m.count) || m.count < 0) throw new Error("Charm minimum counts must be nonnegative integers.");
  const owned = new Map(copies.map((c) => [c.id, c]));
  const startCheck = validateLayout(start, geometry, owned);
  if (!startCheck.ok) throw new Error("Charm layout is illegal: " + startCheck.errors.join(" "));
  const fixed = start.placements.filter((p) => p.locked);
  const placedIds = new Set(start.placements.map((p) => p.copyId));
  const candidates = [
    ...start.placements.filter((p) => !p.locked).map((p) => ({ id: p.copyId, code: p.code })),
    ...copies.filter((c) => !placedIds.has(c.id) && geometry.footprints.has(c.code)).map((c) => ({ id: c.id, code: c.code })),
  ];
  const width = start.grid.width, height = start.grid.height;
  /** Cells unavailable to `moving`: reservations plus every other placed charm. */
  const blocked = (layout: CharmLayout, moving: string) => {
    const taken = new Set((layout.reserved ?? []).map(([x, y]) => `${x},${y}`));
    for (const p of layout.placements) {
      if (p.copyId === moving) continue;
      const fp = geometry.footprints.get(p.code);
      if (!fp) continue;
      for (const [x, y] of cellsFor(fp, p.x, p.y)) taken.add(`${x},${y}`);
    }
    return taken;
  };
  const freePositions = (taken: Set<string>, fp: CharmFootprint) => {
    const out: [number, number][] = [];
    for (let y = 0; y + fp.height <= height; y++)
      for (let x = 0; x + fp.width <= width; x++)
        if (cellsFor(fp, x, y).every(([cx, cy]) => !taken.has(`${cx},${cy}`))) out.push([x, y]);
    return out;
  };
  const meetsMinimums = (placements: CharmPlacement[]) =>
    minimums.every((m) => placements.filter((p) => p.code === m.code).length >= m.count);
  const beforeScore = score(start);
  const startFeasible = Number.isFinite(beforeScore) && meetsMinimums(start.placements);
  let best = start, bestScore = beforeScore, bestFeasible = startFeasible;
  let work = 0, visited = 0, truncated = false;
  const walk = (index: number, current: CharmLayout) => {
    if (outOfBudget()) { truncated = true; return; }
    if (index === candidates.length) {
      work++;
      // A layout below a minimum is infeasible and never wins: the starting
      // layout stays intact and the reported minimums explain why.
      if (!meetsMinimums(current.placements)) return;
      visited++;
      const s = score(current);
      if (Number.isFinite(s) && (!bestFeasible || s > bestScore)) { bestScore = s; best = current; bestFeasible = true; }
      return;
    }
    const c = candidates[index];
    const fp = geometry.footprints.get(c.code)!;
    const taken = blocked(current, c.id);
    const existing = current.placements.find((p) => p.copyId === c.id);
    // The copy's own cell is offered first so an unchanged layout stays the
    // first candidate examined, then remaining cells in row-major order.
    const positions: [number, number][] = existing ? [[existing.x, existing.y]] : [];
    for (const [x, y] of freePositions(taken, fp)) if (!positions.some(([px, py]) => px === x && py === y)) positions.push([x, y]);
    for (const [x, y] of positions) {
      if (outOfBudget()) { truncated = true; return; }
      walk(index + 1, { ...current, placements: [...current.placements.filter((p) => p.copyId !== c.id), { copyId: c.id, code: c.code, x, y }] });
    }
    if (outOfBudget()) { truncated = true; return; }
    walk(index + 1, { ...current, placements: current.placements.filter((p) => p.copyId !== c.id) });
  };
  walk(0, { ...start, placements: fixed });
  const placedByCode = new Map<string, number>();
  for (const p of best.placements) placedByCode.set(p.code, (placedByCode.get(p.code) ?? 0) + 1);
  return {
    layout: best, score: bestScore, before: start, beforeScore,
    work, visited, truncated,
    minimums: minimums.map((m) => ({ ...m, placed: placedByCode.get(m.code) ?? 0, met: (placedByCode.get(m.code) ?? 0) >= m.count })),
    improved: bestFeasible && (!startFeasible || bestScore > beforeScore),
  };
}

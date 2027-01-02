// Pure A/B comparison model: rows, deltas and comparability rules.
// Inputs are evaluation snapshots {draft, result, error} plus gear labels
// resolved by the caller. No DOM, no storage, no evaluation here.
import { skillPointTotal } from "./quest-rewards.js";
export const SLOTS = ["helm", "armor", "weapon", "offhand", "gloves", "belt", "boots", "amulet", "ring1", "ring2"];
const PCT_POINT_KEYS = new Set(["fireRes", "coldRes", "lightRes", "poisonRes", "fcr", "ias", "fhr", "frw", "mf"]);
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  return value ?? null;
}

/** Normalize current encounter objects and legacy target fields to the inputs
 *  the engine actually scores. Top-level difficulty is authoritative. */
export function comparisonTarget(draft) {
  const target = draft.target;
  const hasTarget = !!target;
  const kind = target?.kind ?? (draft.monsterId || draft.monster ? "monster" : "average");
  const id = kind === "monster" ? target?.id ?? (!hasTarget ? draft.monsterId ?? draft.monster : null) : null;
  return {
    kind,
    id: typeof id === "string" && !target?.id && !draft.monsterId ? id.trim().toLowerCase() : id,
    difficulty: draft.difficulty ?? target?.difficulty ?? "hell",
    enemyResist: stable(hasTarget ? target.enemyResist ?? null : draft.enemyResist ?? null),
    versus: hasTarget ? target.versus ?? null : draft.versus ?? null,
    sundered: hasTarget ? target.sundered ?? false : draft.sundered ?? false,
  };
}

export function assumptionsMatch(a, b) {
  return (
    a.class === b.class &&
    a.skill === b.skill &&
    a.objective === b.objective &&
    JSON.stringify(comparisonTarget(a)) === JSON.stringify(comparisonTarget(b)) &&
    JSON.stringify(questCreditKey(a)) === JSON.stringify(questCreditKey(b))
  );
}

// The modeled quest credit a comparison must not mix silently: legacy
// switch through a difficulty, an explicit profile, or unresolved.
function questCreditKey(d) {
  if (d.questRewards?.mode === "unresolved") return "unresolved";
  // stable() sorts object keys but not list order, and reward ids inside a
  // tier are an unordered set: sort them too, so equal credit in any
  // written order compares equal instead of suppressing a damage delta.
  if (d.questRewards?.mode === "explicit") {
    const earned = d.questRewards.earned ?? {};
    return {
      explicit: stable(Object.fromEntries(
        Object.entries(earned).map(([tier, ids]) => [tier, [...new Set(ids ?? [])].sort()])),
      ),
    };
  }
  return { legacy: d.questsDone ? d.difficulty : null };
}

export function damageComparable(a, b) {
  // Damage deltas need the same primary, objective, difficulty and target.
  return assumptionsMatch(a, b);
}

function num(v) { return typeof v === "number" && Number.isFinite(v) ? v : null; }
/** The measured tier a value sits in: the last threshold at or below it. Shared
 *  with the sheet so a comparison cannot disagree with what is displayed. */
export const tierAt = (bps, value) => {
  let i = 0;
  while (i + 1 < bps.length && value >= bps[i + 1].minimum) i++;
  const next = bps[i + 1];
  return { index: i, minimum: bps[i].minimum, frames: bps[i].frames, nextMinimum: next?.minimum ?? null, gap: next ? next.minimum - value : null, last: !next };
};
/** The tier a side's own profile puts its current rating in, if it has a profile. */
const tierFor = (side, stat) => {
  const breakpoints = stat === "fhr" ? side.draft?.recovery?.breakpoints : side.draft?.timing?.breakpoints;
  const value = side.result?.sheet?.[stat === "fhr" ? "fhr" : side.draft?.timing?.stat ?? "fcr"];
  return breakpoints?.length && value !== undefined && value !== null ? tierAt(breakpoints, value) : null;
};
function row(section, label, a, b, unit = "number") {
  const changed = JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  const delta = num(a) !== null && num(b) !== null ? b - a : null;
  return { section, label, a, b, delta, pct: null, unit, changed, comparable: true };
}
function pctRow(section, label, a, b) {
  const r = row(section, label, a, b, "number");
  if (num(a) !== null && num(b) !== null && a > 0) r.pct = ((b - a) / a) * 100;
  r.unit = "pct";
  return r;
}
function suppressed(section, label, a, b, reason) {
  return { section, label, a, b, delta: null, pct: null, unit: "number", changed: JSON.stringify(a ?? null) !== JSON.stringify(b ?? null), comparable: false, reason };
}

export function unroundedDps(side) {
  const r = side.result, t = r?.throughput;
  if (!r || !t) return null;
  const damage = num(r.damageExact) ?? num(r.averageDamagePerHit);
  if (damage === null) return null;
  return (damage * 25 * (t.hitsPerCycle ?? 1) * (t.hitChance ?? 1)) / t.frames;
}

function gearKey(eq) {
  if (!eq) return "empty";
  return [eq.id, eq.base, eq.copyId ?? "", eq.filler ?? "", JSON.stringify(eq.fillers ?? null), JSON.stringify(stable(eq.rolls))].join("|");
}

export function buildComparison(a, b, { gearLabels = {}, diffOnly = false } = {}) {
  const rows = [];
  const comparable = damageComparable(a.draft, b.draft);
  const label = (slot, eq) => gearLabels[slot]?.(eq) ?? (eq ? `${eq.id} · ${eq.base}` : "Empty");
  // Identity / assumptions
  for (const [k, name] of [["class", "Class"], ["level", "Level"], ["difficulty", "Difficulty"], ["skill", "Primary skill"], ["objective", "Objective"], ["roll", "Rolls"]])
    rows.push(row("Assumptions", name, a.draft[k], b.draft[k], "text"));
  rows.push(row("Assumptions", "Quest rewards", JSON.stringify(questCreditKey(a.draft)), JSON.stringify(questCreditKey(b.draft)), "text"));
  const targetA = comparisonTarget(a.draft), targetB = comparisonTarget(b.draft);
  rows.push(row("Assumptions", "Target", targetA.id ?? targetA.kind, targetB.id ?? targetB.kind, "text"));
  for (const k of ["enemyResist", "sundered", "versus"])
    rows.push(row("Assumptions", k, JSON.stringify(targetA[k]), JSON.stringify(targetB[k]), "text"));
  // Gear by stable slot identity (ring1 and ring2 stay distinct).
  for (const slot of SLOTS) {
    const ea = a.draft.equipment?.[slot], eb = b.draft.equipment?.[slot];
    const r = row("Equipment", slot, label(slot, ea), label(slot, eb), "text");
    r.changed = gearKey(ea) !== gearKey(eb);
    r.exact = true;
    rows.push(r);
  }
  // Hireling: three slots of its own, so a hireling change never hides inside the
  // hero's equipment rows, plus the decisions that change what it contributes.
  const mercA = a.draft.mercenary, mercB = b.draft.mercenary;
  if (mercA || mercB) {
    rows.push(row("Hireling", "Variant", mercA?.variant ?? null, mercB?.variant ?? null, "text"));
    rows.push(row("Hireling", "Level", num(mercA?.level), num(mercB?.level)));
    rows.push(row("Hireling", "Effects on", mercA ? mercA.effectsEnabled !== false : null, mercB ? mercB.effectsEnabled !== false : null, "text"));
    for (const slot of ["weapon", "helm", "armor"]) {
      const ea = mercA?.gear?.[slot], eb = mercB?.gear?.[slot];
      const r = row("Hireling", slot, label(`merc:${slot}`, ea), label(`merc:${slot}`, eb), "text");
      r.changed = gearKey(ea) !== gearKey(eb);
      r.exact = true;
      rows.push(r);
    }
  }
  // Skills: hard ranks and Keep minimums over the union of invested skills.
  const skillIds = new Set([...Object.keys(a.draft.ranks ?? {}), ...Object.keys(b.draft.ranks ?? {}), ...Object.keys(a.draft.keep ?? {}), ...Object.keys(b.draft.keep ?? {})]);
  for (const id of [...skillIds].sort()) {
    rows.push(row("Skills", id, num(a.draft.ranks?.[id]) ?? 0, num(b.draft.ranks?.[id]) ?? 0));
    if (a.draft.keep?.[id] !== undefined || b.draft.keep?.[id] !== undefined)
      rows.push(row("Skills", `Keep ≥ ${id}`, num(a.draft.keep?.[id]) ?? 0, num(b.draft.keep?.[id]) ?? 0));
  }
  // Points
  const spent = (d) => Object.values(d.ranks ?? {}).reduce((x, y) => x + y, 0);
  const unresolved = (d) => d.questRewards?.mode === "unresolved";
  const total = (d) => unresolved(d) ? null : skillPointTotal(d);
  rows.push(row("Points", "Spent", spent(a.draft), spent(b.draft)));
  if (unresolved(a.draft) || unresolved(b.draft)) {
    // An unresolved draft asserts no budget: publishing level - 1 here would
    // be the zero-credit default the rest of the planner refuses to make.
    rows.push(suppressed("Points", "Total available", null, null, "Quest rewards unresolved"));
    rows.push(suppressed("Points", "Free", null, null, "Quest rewards unresolved"));
  } else {
    rows.push(row("Points", "Total available", total(a.draft), total(b.draft)));
    rows.push(row("Points", "Free", total(a.draft) - spent(a.draft), total(b.draft) - spent(b.draft)));
  }
  // Sheet
  const sheetKeys = new Set([...Object.keys(a.result?.sheet ?? {}), ...Object.keys(b.result?.sheet ?? {})]);
  for (const k of [...sheetKeys].sort())
    rows.push(row("Sheet", k, num(a.result?.sheet?.[k]), num(b.result?.sheet?.[k]), PCT_POINT_KEYS.has(k) ? "pp" : "number"));
  // Damage. Suppressed when assumptions differ, a side failed, or either
  // side is infeasible (its damage is not a comparable optimum).
  const dmgA = num(a.result?.damageExact) ?? num(a.result?.averageDamagePerHit);
  const dmgB = num(b.result?.damageExact) ?? num(b.result?.averageDamagePerHit);
  if (comparable && a.result && b.result && a.result.feasible && b.result.feasible) {
    rows.push(pctRow("Damage", "Average damage per hit", dmgA, dmgB));
    const dpsA = unroundedDps(a), dpsB = unroundedDps(b);
    if (dpsA !== null && dpsB !== null) rows.push(pctRow("Damage", "Expected DPS", dpsA, dpsB));
    else if (dpsA === null || dpsB === null) rows.push(suppressed("Damage", "Expected DPS", dpsA, dpsB, "DPS unavailable on one side"));
    rows.push(row("Damage", "Frames", num(a.result.throughput?.frames), num(b.result.throughput?.frames)));
    rows.push(row("Damage", "Next breakpoint", num(a.result.throughput?.nextBreakpoint), num(b.result.throughput?.nextBreakpoint)));
    // Which measured tier each side is in: two builds can share a frame count
    // while sitting on different thresholds, and a recovery-only change has to
    // show up even when damage is identical.
    for (const [section, stat] of [["Timing", "cast"], ["Recovery", "fhr"]]) {
      const ta = tierFor(a, stat), tb = tierFor(b, stat);
      if (!ta && !tb) continue;
      rows.push(row(section, stat === "fhr" ? "FHR tier threshold (%)" : "Cast tier threshold (%)", ta?.minimum ?? null, tb?.minimum ?? null));
      rows.push(row(section, stat === "fhr" ? "Recovery frames" : "Cast tier frames", ta?.frames ?? null, tb?.frames ?? null));
    }
  } else {
    const reason = !a.result || !b.result
      ? "One side could not be evaluated"
      : !a.result.feasible || !b.result.feasible
        ? "One side does not meet its requirements"
        : "Assumptions differ: class, primary, objective, target or quest rewards";
    rows.push(suppressed("Damage", "Average damage per hit", dmgA, dmgB, reason));
    rows.push(suppressed("Damage", "Expected DPS", unroundedDps(a), unroundedDps(b), reason));
  }
  // Feasibility
  rows.push(row("Feasibility", "Feasible", a.result?.feasible ?? null, b.result?.feasible ?? null, "text"));
  if ((a.result?.unmet ?? []).length || (b.result?.unmet ?? []).length)
    rows.push(row("Feasibility", "Unmet", (a.result?.unmet ?? []).join("; ") || null, (b.result?.unmet ?? []).join("; ") || null, "text"));
  const filtered = diffOnly ? rows.filter((r) => r.changed) : rows;
  return { comparable, rows: filtered, errors: { a: a.error ?? null, b: b.error ?? null } };
}

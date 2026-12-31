import { parseClass, type Row } from "./data.ts";
import type { Request } from "./optimize.ts";
import type { Result } from "./sim.ts";

export interface Timing {
  stat: "ias" | "fcr";
  breakpoints: { minimum: number; frames: number }[];
  hitsPerCycle?: number;
  hitChance?: number;
  /** Measured class, skill and (for IAS) fixed hands. */
  context?: { class?: string; skill?: string; weapon?: string; offhand?: string };
}

export interface Breakpoint { minimum: number; frames: number }


/** Shared validation: first row at zero, strictly increasing integer
 *  minimums, strictly decreasing positive integer frames. */
export function validateBreakpoints(breakpoints: unknown): Breakpoint[] {
  if (!Array.isArray(breakpoints) || breakpoints[0]?.minimum !== 0 || breakpoints.some((b, i) =>
    !Number.isSafeInteger(b?.minimum) || !Number.isSafeInteger(b.frames) || b.frames < 1 ||
    (i > 0 && (b.minimum <= breakpoints[i - 1].minimum || b.frames >= breakpoints[i - 1].frames))))
    throw new Error("Breakpoints must start at zero with increasing integer minimums and decreasing positive integer frames.");
  return breakpoints as Breakpoint[];
}

/** The tier active at a stat value: greatest threshold at or below it.
 *  `gap` is the distance to the next threshold, or null at the last tier. */
export function tierAt(breakpoints: Breakpoint[], value: number) {
  let i = 0;
  while (i + 1 < breakpoints.length && value >= breakpoints[i + 1].minimum) i++;
  const next = breakpoints[i + 1];
  return {
    index: i, minimum: breakpoints[i].minimum, frames: breakpoints[i].frames,
    nextMinimum: next?.minimum ?? null, gap: next ? next.minimum - value : null,
    last: !next,
  };
}

// D2R reference only. https://d2algebra.com/breakpoints/sorceress/
function casting(skill: Row): Timing {
  const lightning = ["Lightning", "Chain Lightning"].includes(skill.skill!);
  if (skill.charclass !== "sor" || (!lightning && skill.skill !== "Fire Ball")) {
    throw new Error("No default DPS timing for this skill. Supply timing with measured breakpoints.");
  }
  const thresholds = lightning ? [0, 7, 15, 23, 35, 52, 78, 117, 194] : [0, 9, 20, 37, 63, 105, 200];
  return { stat: "fcr", breakpoints: thresholds.map((minimum, i) => ({ minimum, frames: (lightning ? 19 : 13) - i })) };
}

export function throughput(req: Request, skill: Row) {
  if ((req.objective ?? "hit") === "hit") {
    if (req.timing) throw new Error("Set objective to dps to use timing.");
    return;
  }
  if (req.objective !== "dps") throw new Error("objective must be hit or dps");
  if (skill.summon || skill.aura === "1" || skill.EType === "pois") throw new Error("DPS requires a direct hit skill.");
  const { stat, breakpoints, hitsPerCycle = 1, hitChance = 1 } = req.timing ?? casting(skill);
  if (stat !== "ias" && stat !== "fcr") throw new Error("Timing stat must be ias or fcr.");
  const context = req.timing?.context;
  if (context?.class && parseClass(context.class) !== parseClass(req.class))
    throw new Error("Measured timing belongs to a different class. Reconfirm the profile.");
  if (context?.skill && context.skill.toLowerCase() !== skill.skill!.toLowerCase())
    throw new Error("Measured timing belongs to a different skill. Reconfirm the profile.");
  if (stat === "ias" && (!req.locked?.weapon || !req.locked.offhand)) {
    throw new Error('IAS timing requires fixed weapon and offhand slots. Use "empty" for an unused hand.');
  }
  if (stat === "ias" && context) {
    const hand = (slot: "weapon" | "offhand") => {
      const exact = req.exactGear?.[slot];
      if (exact) return `${exact.id}|${exact.base}`;
      return req.locked?.[slot]?.toLowerCase() === "empty" ? "empty" : undefined;
    };
    for (const slot of ["weapon", "offhand"] as const) {
      const actual = hand(slot), recorded = context[slot];
      if (recorded && actual !== recorded)
        throw new Error(`Measured IAS timing uses different ${slot} hands. Reconfirm the profile for the current gear.`);
    }
  }
  if (!Number.isFinite(hitsPerCycle) || hitsPerCycle <= 0 || !Number.isFinite(hitChance) || hitChance <= 0 || hitChance > 1)
    throw new Error("Use positive hitsPerCycle and hitChance in (0, 1].");
  const rows = validateBreakpoints(breakpoints);
  const dps = (r: Result) => r.damage * 25 * hitsPerCycle * hitChance / tierAt(rows, r.sheet[stat]).frames;
  return {
    column: stat === "ias" ? "item_fasterattackrate" : "item_fastercastrate",
    dps,
    report(r: Result) {
      const tier = tierAt(rows, r.sheet[stat]);
      return { source: req.timing ? "User-supplied timing" : "D2R Sorceress estimate, unverified in Reimagined",
        stat, frames: tier.frames, cyclesPerSecond: 25 / tier.frames, hitsPerCycle, hitChance,
        nextBreakpoint: tier.nextMinimum, expectedDps: Math.round(dps(r) * 10) / 10,
        breakpoints: rows.map(({ minimum, frames }) => ({ minimum, frames })) };
    },
  };
}

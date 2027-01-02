import { compile, type Ctx } from "./calc.ts";
import { questCreditOf, type RewardCredit } from "./quest-rewards.ts";
import { CLASS_NAMES, CLASSES, num, type Cls, type Data, type Row } from "./data.ts";
import type { Mod } from "./items.ts";

export type Difficulty = "normal" | "nightmare" | "hell";
export type Elem = "phys" | "fire" | "cold" | "ltng" | "pois" | "mag";
export const ELEMS: Elem[] = ["phys", "fire", "cold", "ltng", "pois", "mag"];
export type Roll = "min" | "avg" | "max";
const LONG: Record<Elem, string> = { phys: "", fire: "fire", cold: "cold", ltng: "light", pois: "poison", mag: "magic" };
const PASSIVE: Record<Elem, string> = { phys: "dmg", fire: "fire", cold: "cold", ltng: "ltng", pois: "pois", mag: "mag" };
const each = (f: (e: Elem) => string) => Object.fromEntries(ELEMS.map((e) => [e, f(e)])) as Record<Elem, string>;
const MASTERY = each((e) => `passive_${PASSIVE[e]}_mastery`), PIERCE = each((e) => `passive_${PASSIVE[e]}_pierce`), EMIN = each((e) => LONG[e] + "mindam"), EMAX = each((e) => LONG[e] + "maxdam");
const ATTR_PCT: Record<string, string> = Object.fromEntries(["strength", "dexterity", "vitality", "energy"].map((k) => [k, `item_${k}_percent`]));

/** Stats `Sim.run` actually reads. A stat in itemstatcost alone proves nothing:
 *  charm and hireling contributions are only scored when this returns true, so
 *  an unmodeled stat is disclosed instead of silently contributing zero. */
const MODELED_STATS = new Set([
  "strength", "dexterity", "vitality", "energy", ...Object.values(ATTR_PCT),
  "maxhp", "maxmana", "maxdamage", "mindamage", "maxdamage_percent", "pl_maxdamage_percent", "pl_mindamage_percent",
  "damagepercent", "damage_percent", "damageresist", "item_normaldamage", "item_deadlystrike", "passive_critical_strike",
  "item_crushingblow", "item_openwounds", "lifedrainmindam", "manadrainmindam",
  "fireresist", "coldresist", "lightresist", "poisonresist",
  "item_fastercastrate", "item_fasterattackrate", "item_fastergethitrate", "item_fastermovevelocity",
  "item_maxhp_percent", "item_maxmana_percent", "item_armor_percent", "item_magicbonus", "item_goldbonus", "item_addexperience",
  "item_demondamage_percent", "item_undeaddamage_percent", "item_cannotbefrozen",
  "passive_mastery_melee_crit", "passive_mastery_melee_dmg", "passive_mastery_throw_crit", "passive_mastery_throw_dmg",
  "item_allskills",
]);
const SKILL_GRANT_STATS = ["item_singleskill", "item_addclassskills", "item_addskill_tab", "item_elemskill", "item_nonclassskill"];
export function isModeledStat(stat: string): boolean {
  if (MODELED_STATS.has(stat)) return true;
  const generated = [...Object.values(MASTERY), ...Object.values(PIERCE), ...Object.values(EMIN), ...Object.values(EMAX)];
  return generated.includes(stat) || SKILL_GRANT_STATS.includes(stat);
}

export interface Build {
  cls: Cls; level: number; difficulty: Difficulty;
  /** hard points, keyed by table skill name */
  points: Map<string, number>;
  questsDone: boolean;
  /** how many difficulties' worth of quest rewards: 1 normal, 2 nightmare, 3 hell */
  questTiers: number;
  /** Explicit reward profile, pre-resolved. When present it replaces the
   *  legacy tier credit entirely; absent, questTiers models it. */
  rewards?: RewardCredit; spare: "vitality" | "energy" | "strength" | "dexterity";
  enemyRes: Partial<Record<Elem, number>>; sundered: boolean; versus?: "demon" | "undead";
}
export interface Weapon { base: Row; types: Set<string>; twoHanded: boolean; ed: number; maxEd: number; ethereal: boolean }

/** Growable name -> column registry, so gear stats can be summed as plain arrays. */
export class Keys {
  ids = new Map<string, number>();
  id(stat: string, param?: string): number {
    const k = param === undefined ? stat : `${stat}:${param.toLowerCase()}`;
    let i = this.ids.get(k);
    if (i === undefined) { i = this.ids.size; this.ids.set(k, i); }
    return i;
  }
}
export type Vec = [number, number][];

export const rollOf = (m: Mod, r: Roll) => (r === "min" ? m.min : r === "max" ? m.max : (m.min + m.max) / 2);

/** Turns mods into columns, resolving "per character level" stats at this level. */
export function toVec(d: Data, keys: Keys, mods: Mod[], level: number, roll: Roll): Vec {
  const acc = new Map<number, number>();
  const add = (s: string, v: number, p?: string) => { const k = keys.id(s, p); acc.set(k, (acc.get(k) ?? 0) + v); };
  for (const m of mods) {
    if (m.stat.startsWith("item_skillon") || m.stat === "item_charged_skill") continue;
    const v = rollOf(m, roll);
    if (m.perLevel) {
      const c = d.statCost.get(m.stat)!;
      const val = Math.floor((v * level) / 2 ** num(c["op param"]));
      const target = c["op stat1"]!;
      add(c.op === "5" ? (target === "maxdamage" ? "maxdamage_percent" : "item_armor_percent") : target, val);
    } else add(m.stat, m.stat.includes("skill") ? Math.floor(v) : v, m.param);
  }
  return [...acc];
}

const lev = (r: Row, k: string, l: number): number => {
  if (l <= 0) return 0;
  const c = k.replace("Dam", "LevDam");
  const n = (i: number) => num(r[(k.startsWith("E") ? k + "Lev" : c) + i]);
  return num(r[k]) + Math.min(l - 1, 7) * n(1) + clamp(l - 8, 0, 8) * n(2) + clamp(l - 16, 0, 6) * n(3) + clamp(l - 22, 0, 6) * n(4) + Math.max(l - 28, 0) * n(5);
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Finds a calc column by the label the mod authors gave it. */
const labels = new Map<RegExp, WeakMap<Row, string>>();
export function labelled(s: Row, re: RegExp): string | undefined {
  let m = labels.get(re);
  if (!m) labels.set(re, (m = new WeakMap()));
  let v = m.get(s);
  if (v === undefined) m.set(s, (v = findLabel(s, re) ?? ""));
  return v || undefined;
}
function findLabel(s: Row, re: RegExp): string | undefined {
  for (let i = 1; i <= 7; i++) if (re.test((s[`*calc${i} desc`] ?? "").replace(/^"/, "").trim())) return s[`calc${i}`];
  return undefined;
}
const FLAT = /^Flat Damage$/i, CONV = /Damage Dealt as Elemental|dmg converted to elemental/i;
const DMG_PCT = /^(Damage %|Damage Scaling plus Synergy|% Damage Synergy|%Dmg Phys Increased)$/i;

export interface Result {
  damage: number; byElement: Partial<Record<Elem, [number, number]>>; skillLevel: number; flock?: { count: number; hits: number; pierce: number };
  crit: number; statPoints: { strength: number; dexterity: number; spare: number; short: number };
  sheet: Record<string, number>;
}
/** One modelled step of the per-element resistance chain, in engine order.
 *  `supported: false` marks a step the engine skips or cannot model; it is
 *  reported, never silently dropped. `from`/`to` are resistances, `amount`
 *  is the reduction applied (or the crit multiplier for `crit`). */
export type TraceStepKind = "base" | "override" | "sunder" | "curse" | "pierce" | "immunity" | "crit" | "expected" | "unsupported";
export interface TraceStep {
  kind: TraceStepKind; supported: boolean;
  reason?: string; source?: string;
  from?: number; to?: number; amount?: number;
}
/** Final-evaluation explanation only; never used by search scoring. */
export interface TraceElement {
  min: number; max: number; average: number;
  resBefore: number; resAfter: number; pierce: number; critFactor: number;
  expected: number; immune?: boolean;
  /** Engine-ordered explanation of the resistance/damage chain. */
  steps: TraceStep[];
  /** Curse (Conviction) reduction applied to this element; 0 unless fire/cold/ltng. */
  aura: number;
  /** Whether sunder was active when this element was evaluated. */
  sundered: boolean;
  /** The `supported: false` steps in `steps`, flattened for callers. */
  unsupported: { step: string; reason: string }[];
}
export interface DamageTrace {
  skillLevel: number; crit: number;
  synergyPhysical?: number; synergyElemental?: number; mastery: Partial<Record<Elem, number>>;
  weaponDamagePct?: number; flatDamage?: number;
  elements: Partial<Record<Elem, TraceElement>>;
  flock?: { count: number; hits: number; pierce: number };
  total: number;
}
const TOK = new Map<string, string>();
const classify = (t: string): string =>
  /^ln\d\d$/.test(t) ? "ln" : /^dm\d\d$/.test(t) ? "dm" : /^(par\d|pa\d\d)$/.test(t) ? "par" : /^(clc|ast|pst)\d$/.test(t) ? t.slice(0, 3)
  : /^(enma|exma|enms|exms|edmn|edmx|edns|edxs)$/.test(t) ? "elem" : t === "pnma" || t === "pxma" ? "phys" : t;
interface Passive { row: Row; stats: [string, string][]; type?: string }

export class Sim {
  readonly d: Data; readonly b: Build; readonly keys: Keys; readonly skill: Row;
  readonly isWeapon: boolean; private char: Row; private passives: Passive[]; private penalty: number;
  private K = new Map<string, number>(); private treeSkills: Row[];
  auraIds: { id: number; row: Row }[] = [];

  constructor(d: Data, b: Build, keys: Keys, skill: Row) {
    this.d = d; this.b = b; this.keys = keys; this.skill = skill;
    this.isWeapon = num(skill.SrcDam) > 0;
    this.char = d.table("charstats").find((r) => r.class === CLASS_NAMES[b.cls])!;
    this.treeSkills = [...d.skills.values()].filter((s) => s.charclass === b.cls);
    this.passives = this.treeSkills.filter((s) => s.passive === "1").map((row) => ({
      row, type: row.passiveitype,
      stats: Array.from({ length: 14 }, (_, i) => [row[`passivestat${i + 1}`], row[`passivecalc${i + 1}`]] as [string, string]).filter((x) => x[0]),
    }));
    this.penalty = num(d.table("difficultylevels").find((r) => r.Name?.toLowerCase() === b.difficulty)?.ResistPenalty);
  }
  /** Call once all gear is in the registry. */
  bindAuras() {
    this.auraIds = [];
    for (const [k, id] of this.keys.ids) if (k.startsWith("item_aura:")) { const row = this.d.skill(k.slice(10)); if (row) this.auraIds.push({ id, row }); }
  }
  private k(s: string) { let v = this.K.get(s); if (v === undefined) { v = this.keys.id(s); this.K.set(s, v); } return v; }

  /** Effective level with gear. Plus-skills only count once you have a point or an item grants the skill. */
  effLevel(s: Row, S: Float64Array): number {
    let c = this.skillCols.get(s);
    if (!c) {
      const n = s.skill!.toLowerCase();
      c = [`item_nonclassskill:${n}`, `item_singleskill:${n}`, "item_allskills", `item_addclassskills:${this.b.cls}`, `item_addskill_tab:${this.d.skillTab(s)}`, `item_elemskill:${s.EType ?? "none"}`].map((x) => this.keys.id(x));
      this.skillCols.set(s, c);
    }
    const hard = this.b.points.get(s.skill!) ?? 0, o = S[c[0]] ?? 0;
    if (s.charclass !== this.b.cls) return o;
    const single = (S[c[1]] ?? 0) + Math.min(3, o);
    if (!hard && !single) return 0;
    return Math.floor(hard + single + S[c[2]] + S[c[3]] + S[c[4]] + S[c[5]]);
  }
  private skillCols = new Map<Row, number[]>();
  ctx(s: Row, S: Float64Array, lvl = this.effLevel(s, S), blvl = this.b.points.get(s.skill!) ?? 0, depth = 0): Ctx {
    if (depth > 12) throw new Error(`Formula loop at ${s.skill}`);
    const par = (d: string) => num(s[`Param${d}`]);
    const pair = (t: string) => { const a = t[2]!, z = t[3]!; return [par(a), par(a === "9" && z === "1" ? "10" : z)] as const; };
    const run = (f?: string) => compile(f)(c);
    const key = (t: string) => { let v = TOK.get(t); if (!v) { v = classify(t); TOK.set(t, v); } return v; };
    const c: Ctx = {
      tok: (t) => {
        if (t === "lvl") return lvl;
        if (t === "blvl") return blvl;
        if (t === "ulvl") return this.b.level;
        switch (key(t)) {
          case "ln": { const [a, b] = pair(t); return a + (lvl - 1) * b; }
          case "dm": { const [a, b] = pair(t); return lvl > 0 ? a + Math.trunc(((b - a) * Math.trunc((110 * lvl) / (lvl + 6))) / 100) : 0; }
          case "par": return par(t.slice(t.startsWith("par") ? 3 : 2));
          case "clc": return run(s[`calc${t[3]}`]);
          case "ast": return run(s[`aurastatcalc${t[3]}`]);
          case "pst": return run(s[`passivecalc${t[3]}`]);
          case "toht": return num(s.ToHit) + (lvl - 1) * num(s.LevToHit);
          case "elem": {
            const k = /^(enma|enms|edmn|edns)$/.test(t) ? "EMin" : "EMax";
            const v = ((lev(s, k, lvl) * (100 + run(s.EDmgSymPerCalc))) / 100) * 2 ** num(s.HitShift);
            return Math.trunc(/s$/.test(t) ? v : v / 256); // tokens ending in s are in 256ths
          }
          case "phys": return Math.trunc(((lev(s, t === "pnma" ? "MinDam" : "MaxDam", lvl) * (100 + run(s.DmgSymPerCalc))) / 100) * 2 ** (num(s.HitShift) - 8));
          case "edln": return this.frames(s, lvl);
        }
        throw new Error(`Unknown token "${t}" in ${s.skill}`);
      },
      skill: (n, t) => {
        const o = this.d.skill(n);
        if (!o) return 0;
        const ob = this.b.points.get(o.skill!) ?? 0;
        return t === "blvl" ? ob : this.ctx(o, S, this.effLevel(o, S), ob, depth + 1).tok(t);
      },
      stat: (n) => (n === "energy" ? S[this.k("energy")] + num(this.char.int) + (this.b.spare === "energy" ? this.lastSpare : 0) : S[this.k(n)] ?? 0),
    };
    return c;
  }
  private lastSpare = 0;
  private frames(s: Row, l: number) { return num(s.ELen) + clamp(l - 1, 0, 7) * num(s.ELevLen1) + clamp(l - 8, 0, 8) * num(s.ELevLen2) + Math.max(l - 16, 0) * num(s.ELevLen3); }

  run(S0: Float64Array, w: Weapon | undefined, reqStr: number, reqDex: number, trace?: DamageTrace): Result {
    const S = S0, b = this.b, ch = this.char, g = (s: string) => S[this.k(s)] ?? 0;
    // Attributes first: spend just enough on requirements, the rest goes to the chosen stat.
    const q = questCreditOf(b);
    const pts = (b.level - 1) * num(ch.StatPerLevel) + q.attributePoints;
    const need = (req: number, base: string | undefined, gear: number, pct: number) => Math.max(0, Math.ceil(req / (1 + pct / 100) - num(base) - gear));
    const aStr = need(reqStr, ch.str, g("strength"), g("item_strength_percent"));
    const aDex = need(reqDex, ch.dex, g("dexterity"), g("item_dexterity_percent"));
    const spare = pts - aStr - aDex, sp = Math.max(0, spare);
    this.lastSpare = sp;
    const attr = (base: string | undefined, k: string, extra: number) => Math.floor((num(base) + g(k) + extra + (b.spare === k ? sp : 0)) * (1 + g(ATTR_PCT[k]!) / 100));
    const str = attr(ch.str, "strength", aStr), dex = attr(ch.dex, "dexterity", aDex), vit = attr(ch.vit, "vitality", 0), ene = attr(ch.int, "energy", 0);

    // Always-on passives such as elemental and weapon masteries.
    const extra = new Map<string, number>();
    const plus = (s: string, v: number) => extra.set(s, (extra.get(s) ?? 0) + v);
    const get = (s: string) => g(s) + (extra.get(s) ?? 0);
    for (const p of this.passives) {
      if (p.type && !(w && w.types.has(p.type))) continue;
      const l = this.effLevel(p.row, S);
      if (l <= 0) continue;
      const c = this.ctx(p.row, S, l);
      for (const [st, f] of p.stats) plus(st, compile(f)(c));
    }
    // Auras granted by gear.
    let curse = 0;
    for (const { id, row } of this.auraIds) {
      const l = Math.floor(S[id] ?? 0);
      if (l <= 0) continue;
      const c = this.ctx(row, S, l, this.b.points.get(row.skill!) ?? 0);
      const isConviction = row.skill === "Conviction";
      for (let i = 1; i <= 6; i++) {
        const st = row[`aurastat${i}`];
        if (!st) continue;
        const v = compile(row[`aurastatcalc${i}`])(c);
        if (isConviction) { if (st === "fireresist") curse = Math.max(curse, -v); }
        else if (["damagepercent", "fireresist", "coldresist", "lightresist"].includes(st)) plus(st, v);
      }
      if (/^Holy (Fire|Shock|Freeze)$/.test(row.skill!)) for (let i = 1; i <= 2; i++) plus(row[`passivestat${i}`]!, compile(row[`passivecalc${i}`])(c));
      if (row.skill === "Fanaticism") plus("damagepercent", compile(row.passivecalc1)(c));
    }

    // Damage.
    const s = this.skill, l = this.effLevel(s, S);
    const by: Partial<Record<Elem, [number, number]>> = {};
    const add = (e: Elem, a: number, z: number) => { if (z > 0) { const c = by[e] ?? [0, 0]; by[e] = [c[0] + a, c[1] + z]; } };
    const c = this.ctx(s, S, l);
    let crit = 0;
    if (l > 0) {
      const hs = 2 ** (num(s.HitShift) - 8), et = (s.EType && ELEMS.includes(s.EType as Elem) ? s.EType : undefined) as Elem | undefined;
      const mastery = (e: Elem) => 1 + get(MASTERY[e]) / 100;
      const pSym = 1 + compile(s.DmgSymPerCalc)(c) / 100;
      add("phys", lev(s, "MinDam", l) * pSym * hs, lev(s, "MaxDam", l) * pSym * hs);
      if (et) {
        const eSym = (1 + compile(s.EDmgSymPerCalc)(c) / 100) * hs * (et === "phys" ? 1 : mastery(et));
        const t = et === "pois" ? this.frames(s, l) * (1 + compile(s.ELenSymPerCalc)(c) / 100) : 1;
        add(et, lev(s, "EMin", l) * eSym * t, lev(s, "EMax", l) * eSym * t);
      }
      if (this.isWeapon && w) {
        const src = num(s.SrcDam) / 128, B = w.base;
        const thrown = B.minmisdam && [s.itypea1, s.itypea2].some((t) => t && ["thro", "jave", "ajav", "tkni", "taxe"].includes(t)) ;
        const k = thrown ? "misdam" : w.twoHanded ? "2handdam" : "dam";
        const raw = (m: "min" | "max") => num(k === "misdam" ? B[`${m}misdam`] : k === "2handdam" ? B[`2hand${m}dam`] : B[`${m}dam`]) * (w.ethereal ? 1.5 : 1);
        const vs = b.versus === "demon" ? get("item_demondamage_percent") : b.versus === "undead" ? get("item_undeaddamage_percent") : 0;
        const flat = compile(labelled(s, FLAT))(c);
        const pct = get("damage_percent") + get("damagepercent") + get("passive_mastery_melee_dmg") + (thrown ? get("passive_mastery_throw_dmg") : 0) + vs
          + (str * num(B.StrBonus) + dex * num(B.DexBonus)) / 100 + compile(labelled(s, DMG_PCT))(c);
        let mn = Math.floor(raw("min") * (1 + w.ed / 100)) + get("mindamage") + get("item_normaldamage") + flat;
        let mx = Math.floor(raw("max") * (1 + (w.ed + w.maxEd) / 100)) + get("maxdamage") + get("item_normaldamage") + flat;
        mx = Math.max(mx, mn + 1);
        mn *= Math.max(0, 1 + (pct + get("pl_mindamage_percent")) / 100) * src;
        mx *= Math.max(0, 1 + (pct + get("pl_maxdamage_percent")) / 100) * src;
        const conv = et ? clamp(compile(labelled(s, CONV))(c), 0, 100) / 100 : 0;
        if (conv && et) add(et, mn * conv, mx * conv);
        add("phys", mn * (1 - conv), mx * (1 - conv));
        for (const e of ["fire", "cold", "ltng", "mag"] as Elem[]) add(e, get(EMIN[e]) * src * mastery(e), get(EMAX[e]) * src * mastery(e));
        crit = 1 - (1 - clamp(get("item_deadlystrike") / 100, 0, 1)) * (1 - clamp((get("passive_critical_strike") + get("passive_mastery_melee_crit") + (thrown ? get("passive_mastery_throw_crit") : 0)) / 100, 0, 1));
      }
    }
    const flock = s.skill === "Raven" && l > 0 ? { count: compile(s.petmax)(c), hits: compile(s.calc3)(c), pierce: compile(s.passivecalc4)(c) } : undefined;
    if (trace) {
      trace.skillLevel = l; trace.crit = crit; trace.mastery = {};
      if (l > 0) {
        trace.synergyPhysical = 1 + compile(s.DmgSymPerCalc)(c) / 100;
        trace.synergyElemental = 1 + compile(s.EDmgSymPerCalc)(c) / 100;
        for (const e of ELEMS) if (by[e]) trace.mastery[e] = 1 + get(MASTERY[e]) / 100;
      }
      if (this.isWeapon && w) {
        const B = w.base;
        const thrown = B.minmisdam && [s.itypea1, s.itypea2].some((t) => t && ["thro", "jave", "ajav", "tkni", "taxe"].includes(t));
        const vs = b.versus === "demon" ? get("item_demondamage_percent") : b.versus === "undead" ? get("item_undeaddamage_percent") : 0;
        trace.weaponDamagePct = get("damage_percent") + get("damagepercent") + get("passive_mastery_melee_dmg") + (thrown ? get("passive_mastery_throw_dmg") : 0) + vs
          + (str * num(B.StrBonus) + dex * num(B.DexBonus)) / 100 + compile(labelled(s, DMG_PCT))(c);
        trace.flatDamage = compile(labelled(s, FLAT))(c);
      }
      trace.elements = {};
      if (flock) trace.flock = flock;
    }
    let damage = 0;
    for (const e of ELEMS) {
      const r = by[e];
      if (!r) continue;
      let res = b.enemyRes[e] ?? 0;
      const resBefore = res;
      const aura = e === "fire" || e === "cold" || e === "ltng" ? curse : 0;
      // Trace-only recording of the steps below; the arithmetic is unchanged.
      const steps: TraceStep[] = [];
      const push = (st: TraceStep) => { if (trace) steps.push(st); };
      push({ kind: "base", supported: true, to: resBefore });
      if (res >= 100) {
        if (!b.sundered) {
          if (aura > 0) { const after = Math.max(res - aura / 5, 0); push({ kind: "curse", supported: true, from: res, to: after, amount: aura / 5 }); res = after; }
        } else { push({ kind: "sunder", supported: true, from: res, to: 95 }); res = 95; }
        if (res >= 100) { // immune: gear pierce does nothing
          push({ kind: "immunity", supported: true, from: resBefore, to: res });
          push({ kind: "pierce", supported: false, reason: "Immunity blocks gear pierce" });
          push({ kind: "expected", supported: true, to: 0 });
          if (trace) trace.elements[e] = { min: r[0], max: r[1], average: (r[0] + r[1]) / 2, resBefore, resAfter: res, pierce: 0, critFactor: 1, expected: 0, immune: true, steps, aura, sundered: b.sundered, unsupported: steps.filter((st) => !st.supported).map((st) => ({ step: st.kind, reason: st.reason ?? "" })) };
          continue;
        }
      }
      // Ravens carry their own pierce from the skill row, not the druid's gear.
      const pierce = flock ? (e === "phys" ? flock.pierce : 0) : get(PIERCE[e]);
      const preReduction = res;
      res = Math.max(-100, res - aura - pierce);
      if (aura > 0) push({ kind: "curse", supported: true, from: preReduction, to: preReduction - aura, amount: aura });
      if (pierce !== 0) push({ kind: "pierce", supported: true, from: aura > 0 ? preReduction - aura : preReduction, to: res, amount: pierce });
      const critFactor = e === "phys" ? 1 + crit : 1;
      if (critFactor !== 1) push({ kind: "crit", supported: true, amount: critFactor });
      const expected = ((r[0] + r[1]) / 2) * (1 - res / 100) * critFactor;
      push({ kind: "expected", supported: true, to: expected });
      if (trace) trace.elements[e] = { min: r[0], max: r[1], average: (r[0] + r[1]) / 2, resBefore, resAfter: res, pierce, critFactor, expected, steps, aura, sundered: b.sundered, unsupported: steps.filter((st) => !st.supported).map((st) => ({ step: st.kind, reason: st.reason ?? "" })) };
      damage += expected;
    }

    if (flock) damage *= flock.count;
    if (trace) trace.total = damage;
    const life = (num(ch.hpadd) + num(ch.vit) + ((b.level - 1) * num(ch.LifePerLevel)) / 4 + ((vit - num(ch.vit)) * num(ch.LifePerVitality)) / 4 + get("maxhp") + q.life) * (1 + get("item_maxhp_percent") / 100);
    const mana = (num(ch.int) + ((b.level - 1) * num(ch.ManaPerLevel)) / 4 + ((ene - num(ch.int)) * num(ch.ManaPerMagic)) / 4 + get("maxmana")) * (1 + get("item_maxmana_percent") / 100);
    const res = (n: string) => Math.min(get(n) + this.penalty + q.resistances, Math.min(95, 75 + get("max" + n)));
    return {
      damage, byElement: by, skillLevel: l, crit, ...(flock ? { flock } : {}),
      statPoints: { strength: aStr, dexterity: aDex, spare: sp, short: Math.max(0, -spare) },
      sheet: {
        life: Math.floor(life), mana: Math.floor(mana), strength: str, dexterity: dex, vitality: vit, energy: ene,
        fireRes: res("fireresist"), coldRes: res("coldresist"), lightRes: res("lightresist"), poisonRes: res("poisonresist"),
        fcr: get("item_fastercastrate"), ias: get("item_fasterattackrate"), fhr: get("item_fastergethitrate"), frw: get("item_fastermovevelocity"),
        mf: get("item_magicbonus"), gf: get("item_goldbonus"), xp: get("item_addexperience"), lifeSteal: get("lifedrainmindam"), manaSteal: get("manadrainmindam"),
        damageReduction: get("damageresist"), cannotBeFrozen: get("item_cannotbefrozen") > 0 ? 1 : 0, allSkills: get("item_allskills"), crushingBlow: get("item_crushingblow"), openWounds: get("item_openwounds"),
      },
    };
  }
  /** Skills whose hard points feed this skill's damage, found by reading its formulas. */
  synergies(): string[] {
    const out = new Set<string>(), seen = new Set<string>();
    const walk = (f?: string, self = this.skill) => {
      if (!f || seen.has(self.skill + f)) return;
      seen.add(self.skill + f);
      for (const m of f.matchAll(/skill\('([^']+)'\.(\w+)\)/g)) {
        const o = this.d.skill(m[1]);
        if (!o) continue;
        const cl = /^clc(\d)$/.exec(m[2]);
        if (cl) walk(o[`calc${cl[1]}`], o); else if (m[2] === "blvl" || m[2] === "lvl") out.add(o.skill!);
      }
      for (const m of f.matchAll(/(?<!\.)\bclc(\d)\b/g)) walk(self[`calc${m[1]}`], self);
    };
    walk(this.skill.DmgSymPerCalc); walk(this.skill.EDmgSymPerCalc); walk(this.skill.ELenSymPerCalc); walk(labelled(this.skill, DMG_PCT));
    out.delete(this.skill.skill!);
    return [...out].filter((n) => this.d.skill(n)!.charclass === this.b.cls);
  }
  prereqs(s: Row): Row[] {
    return [s.reqskill1, s.reqskill2, s.reqskill3].filter(Boolean).map((n) => this.d.skill(n)!).filter(Boolean);
  }
  get tree() { return this.treeSkills; }
}
export const classIndex = (c: Cls) => CLASSES.indexOf(c);

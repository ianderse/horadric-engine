import { Data, num, CLASSES, CLASS_NAMES, type Cls, type Row } from "./data.ts";

export type Slot = "helm" | "armor" | "weapon" | "offhand" | "gloves" | "belt" | "boots" | "amulet" | "ring";
export const LOC: Record<string, Slot> = { head: "helm", tors: "armor", rarm: "weapon", larm: "offhand", glov: "gloves", belt: "belt", feet: "boots", neck: "amulet", rrin: "ring", lrin: "ring" };
/** A stat with its roll range. `param` is a skill, tab, class or element.
 *  `src` is the stable source property position ("<index>:<code>") on the item. */
export interface Mod { stat: string; param?: string; min: number; max: number; code: string; perLevel?: boolean; src?: string }
export interface SetBonus { need: number; mods: Mod[] }
export interface Item {
  id: string; name: string; kind: "unique" | "set" | "runeword"; slot?: Slot;
  base?: Row; baseTypesAllowed?: string[]; baseTypesExcluded?: string[]; runes?: string[];
  levelReq: number; mods: Mod[]; set?: string; setBonuses?: SetBonus[]; notes: string[];
}
const ELEM: Record<string, string> = { item_elemskillfire: "fire", item_elemskilllight: "ltng", item_elemskillmagic: "mag", item_elemskillcold: "cold", item_elemskillpoison: "pois" };
const VALUELESS = new Set(["corrupted", "charm_weight"]);

export class Items {
  all: Item[] = [];
  setFull = new Map<string, SetBonus[]>();
  unmodeled = new Map<string, number>();
  readonly d: Data;

  constructor(d: Data) {
    this.d = d;
    for (const r of d.table("uniqueitems")) {
      if (!r.code || r.disabled === "1" || r.spawnable !== "1") continue;
      const it = this.make("unique", r.index!, r, 12, r.code);
      if (it) this.all.push(it);
    }
    for (const r of d.table("setitems")) {
      if (!r.item || r.disabled === "1" || r.spawnable === "0") continue;
      const it = this.make("set", r.index!, r, 9, r.item);
      if (!it) continue;
      it.set = r.set;
      it.setBonuses = [];
      for (let i = 1; i <= 5; i++) {
        const mods = ["a", "b"].flatMap((s) => this.mods(r[`aprop${i}${s}`], r[`apar${i}${s}`], r[`amin${i}${s}`], r[`amax${i}${s}`], it.notes, i));
        // "add func" 2 unlocks bonus i once i+1 pieces are worn; without it the bonus is always on.
        if (mods.length) it.setBonuses.push({ need: r["add func"] === "2" ? i + 1 : 1, mods });
      }
      this.all.push(it);
    }
    for (const r of d.table("sets")) {
      if (!r.index) continue;
      const out: SetBonus[] = [], notes: string[] = [];
      for (let n = 2; n <= 5; n++) {
        const mods = ["a", "b"].flatMap((s) => this.mods(r[`PCode${n}${s}`], r[`PParam${n}${s}`], r[`PMin${n}${s}`], r[`PMax${n}${s}`], notes, n));
        if (mods.length) out.push({ need: n, mods });
      }
      const full = Array.from({ length: 8 }, (_, i) => i + 1).flatMap((i) => this.mods(r[`FCode${i}`], r[`FParam${i}`], r[`FMin${i}`], r[`FMax${i}`], notes, i));
      if (full.length) out.push({ need: this.all.filter((x) => x.set === r.index).length || 99, mods: full });
      this.setFull.set(r.index, out);
    }
    for (const r of d.table("runes")) {
      if (r.complete !== "1") continue;
      const notes: string[] = [];
      const runes = [1, 2, 3, 4, 5, 6].map((i) => r[`Rune${i}`]).filter(Boolean) as string[];
      const mods = [1, 2, 3, 4, 5, 6, 7].flatMap((i) => this.mods(r[`T1Code${i}`], r[`T1Param${i}`], r[`T1Min${i}`], r[`T1Max${i}`], notes, i));
      this.all.push({
        id: "runeword:" + r.Name, name: d.text(r.Name), kind: "runeword", runes, mods, notes,
        baseTypesAllowed: [1, 2, 3, 4, 5, 6].map((i) => r[`itype${i}`]).filter(Boolean) as string[],
        baseTypesExcluded: [1, 2, 3].map((i) => r[`etype${i}`]).filter(Boolean) as string[],
        levelReq: Math.max(...runes.map((c) => num(d.bases.get(c)?.levelreq))) + sumMod(mods, "item_levelreq"),
      });
    }
  }
  slotOf(b: Row): Slot | undefined {
    const t = this.d.itemTypes.get(b.type ?? "");
    const types = this.d.baseTypes(b);
    if (types.has("shld") || types.has("bowq") || types.has("xboq")) return "offhand";
    return t?.Body === "1" ? LOC[t.BodyLoc1 ?? ""] : undefined;
  }
  private make(kind: "unique" | "set", index: string, r: Row, n: number, code: string): Item | undefined {
    const base = this.d.bases.get(code);
    if (!base) return undefined;
    const notes: string[] = [];
    const mods = Array.from({ length: n }, (_, i) => i + 1).flatMap((i) => this.mods(r[`prop${i}`], r[`par${i}`], r[`min${i}`], r[`max${i}`], notes, i));
    return { id: `${kind}:${index}`, name: this.d.text(index), kind, slot: this.slotOf(base), base, mods, notes, levelReq: Math.max(num(r["lvl req"]), num(base.levelreq)) + sumMod(mods, "item_levelreq") };
  }
  /** Expands one property code into stats, following properties.json. */
  mods(code: string | undefined, par: string | undefined, min: string | undefined, max: string | undefined, notes: string[], srcIndex?: number): Mod[] {
    if (!code || code.startsWith("*")) return [];
    const p = this.d.props.get(code.toLowerCase());
    if (!p) { this.unmodeled.set(code, (this.unmodeled.get(code) ?? 0) + 1); notes.push(`Random or grouped property "${code}" is not modeled`); return []; }
    let lo = num(min, num(par)), hi = num(max, num(par));
    if (lo > hi) [lo, hi] = [hi, lo];
    const out: Mod[] = [];
    const add = (stat: string, a = lo, b = hi, param?: string) => { if (!VALUELESS.has(stat)) out.push({ stat, min: a, max: b, code, ...(param !== undefined ? { param } : {}) }); };
    for (let i = 1; i <= 7; i++) {
      const f = p[`func${i}`], s = p[`stat${i}`] ?? "";
      if (!f) continue;
      switch (f) {
        case "1": case "2": case "3": case "8": case "13": case "14":
          if (ELEM[s]) break; // paired with func 21, handled there
          add(s); break;
        case "5": add("mindamage"); break;
        case "6": add("maxdamage"); break;
        case "7": add("damage_percent"); break;
        case "10": add(s, lo, hi, par); break;
        case "11": case "19": { // chance to cast (min = %, max = level) and charges
          const sk = this.d.skill(par);
          out.push({ stat: s, param: sk?.skill ?? par, min: num(min), max: num(max), code }); break;
        }
        case "12": notes.push(`"${code}" rolls a random skill, not modeled`); break;
        case "15": add(s, num(min), num(min)); break;
        case "16": add(s, num(max), num(max)); break;
        case "17": {
          const isLvl = this.d.statCost.get(s)?.["op base"] === "level";
          const v = num(par, num(min));
          out.push({ stat: s, min: v, max: v, code, ...(isLvl ? { perLevel: true } : {}) }); break;
        }
        case "20": add("indestructible", 1, 1); break;
        case "21": {
          if (s === "item_elemskill") add(s, lo, hi, ELEM[p[`stat${i + 1}`] ?? ""]);
          else add(s, lo, hi, CLASSES[num(p[`val${i}`])]);
          break;
        }
        case "22": if (code === "oskill_hide") break; add(s === "item_nonclassskill_display" ? "item_nonclassskill" : s, lo, hi, this.d.skill(par)?.skill ?? par); break;
        case "23": add("ethereal", 1, 1); break;
        case "24": if (s !== "item_nonclassskill") add(s, lo, hi, par); break;
        default: notes.push(`Property "${code}" (function ${f}) is not modeled`);
      }
    }
    if (srcIndex !== undefined) for (const m of out) m.src = `${srcIndex}:${code}`;
    return out;
  }
  /** What a gem or rune grants in a weapon (0), helm/armor (1) or shield (2). */
  gemMods(code: string, apply: number): Mod[] {
    const g = this.d.gems.get(code);
    if (!g) return [];
    const k = ["weapon", "helm", "shield"][apply];
    return [1, 2, 3].flatMap((i) => this.mods(g[`${k}Mod${i}Code`], g[`${k}Mod${i}Param`], g[`${k}Mod${i}Min`], g[`${k}Mod${i}Max`], []));
  }
  find(name: string): Item[] {
    const q = name.trim().toLowerCase();
    const exact = this.all.filter((i) => i.name.toLowerCase() === q || i.id.toLowerCase() === q);
    return exact.length ? exact : this.all.filter((i) => i.name.toLowerCase().includes(q));
  }
  private index?: Map<string, Item>;
  /** Catalog lookup by id; `all` is a few thousand entries, so linear scans in
   *  hot paths (eligibility checks over every item) are not enough. */
  byId(id: string): Item | undefined {
    return (this.index ??= new Map(this.all.map((i) => [i.id, i]))).get(id);
  }
  fits(rw: Item, b: Row): boolean {
    const t = this.d.baseTypes(b);
    return rw.baseTypesAllowed!.some((x) => t.has(x)) && !rw.baseTypesExcluded!.some((x) => t.has(x));
  }
  /** Readable lines, one per property. Some of the mod's own tooltips name the wrong element, so those are corrected here. */
  lines(mods: Mod[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < mods.length; i++) {
      const m = mods[i]!, p = this.d.props.get(m.code.toLowerCase());
      if (m.stat === "charm_weight" || m.stat === "item_extrablood" || m.stat === "fade") continue;
      let n = 1;
      const count = m.code === "oskill" ? 1 : [1, 2, 3, 4, 5, 6, 7].filter((k) => p?.[`func${k}`]).length;
      while (n < count && mods[i + n]?.code === m.code && mods[i + n]!.stat !== m.stat) n++;
      out.push(this.line(mods.slice(i, i + n), p));
      i += n - 1;
    }
    return out;
  }
  /** Public render of one grouped property, used by item detail metadata. */
  propLine(g: Mod[]): string {
    return this.line(g, this.d.props.get(g[0].code.toLowerCase()));
  }
  private line(g: Mod[], p: Row | undefined): string {
    const m = g[0]!, range = m.min === m.max ? `${m.min}` : `${m.min}-${m.max}`;
    const sk = m.param ? this.d.skill(m.param) : undefined, skn = sk ? this.d.skillName(sk) : m.param;
    const cls = (c?: string) => CLASS_NAMES[c as Cls] ?? c;
    const el: Record<string, string> = { ltng: "Lightning", mag: "Magic", pois: "Poison", fire: "Fire", cold: "Cold" };
    if (m.perLevel) {
      const c = this.d.statCost.get(m.stat)!;
      const tip = (p?.["*Tooltip"] ?? m.stat).replace(" (Based on Character Level)", "");
      return tip.replace("#", `${m.min / 2 ** num(c["op param"])}`) + " per character level";
    }
    switch (m.stat) {
      case "item_singleskill": return `+${range} to ${skn} (${cls(sk?.charclass)} only)`;
      case "item_nonclassskill": return `+${range} to ${skn}`;
      case "item_addskill_tab": return `+${range} to ${this.d.tabName(num(m.param))}`;
      case "item_addclassskills": return `+${range} to ${cls(m.param)} skills`;
      case "item_elemskill": return `+${range} to ${el[m.param!]} skills`;
      case "item_aura": return `Level ${range} ${skn} aura when equipped`;
      case "item_charged_skill": return `Level ${m.max} ${skn} (${m.min} charges)`;
      case "passive_dmg_pierce": return `-${range}% to enemy physical resistance`;
      case "passive_mag_pierce": return `-${range}% to enemy magic resistance`;
      case "mindamage": if (g.length === 1) return `+${range} to minimum damage`; break;
    }
    if (m.stat.startsWith("item_skillon")) {
      const when: Record<string, string> = { onhit: "on striking", ongethit: "when struck", onattack: "on attack", onkill: "on kill", ondeath: "on death", onlevelup: "on level-up" };
      return `${m.min}% chance to cast level ${m.max} ${skn} ${when[m.stat.slice(10)] ?? ""}`.trim();
    }
    if (m.code === "extra-elem") return `+${range}% to all elemental skill damage`;
    if (m.code === "pierce-elem") return `-${range}% to all enemy elemental resistances`;
    if (/^dmg-(cold|pois|fire|ltng|mag|norm|elem)$/.test(m.code)) return `Adds ${m.min}-${g[1]?.max ?? m.max} ${({ cold: "cold", pois: "poison (raw units)", fire: "fire", ltng: "lightning", mag: "magic", norm: "", elem: "fire/lightning/cold" } as Record<string, string>)[m.code.slice(4)]} damage`.replace("  ", " ");
    const tip = p?.["*Tooltip"];
    if (!tip) return `${m.stat}: ${range}`;
    return tip.replace("#", range).replace(/\+-/, "-").replace("--", "+");
  }
}
export const sumMod = (m: Mod[], s: string) => m.filter((x) => x.stat === s).reduce((a, x) => a + x.max, 0);

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Row = Record<string, string | undefined>;
export const num = (v: string | undefined, d = 0) => (v === undefined || v === "" || Number.isNaN(+v) ? d : +v);

export const CLASSES = ["ama", "sor", "nec", "pal", "bar", "dru", "ass", "war"] as const;
export type Cls = (typeof CLASSES)[number];
export const CLASS_NAMES: Record<Cls, string> = {
  ama: "Amazon", sor: "Sorceress", nec: "Necromancer", pal: "Paladin",
  bar: "Barbarian", dru: "Druid", ass: "Assassin", war: "Warlock",
};
export function parseClass(s: string): Cls {
  const q = s.trim().toLowerCase();
  const c = CLASSES.find((k) => k === q || CLASS_NAMES[k].toLowerCase() === q);
  if (!c) throw new Error(`Unknown class "${s}". Use one of: ${Object.values(CLASS_NAMES).join(", ")}`);
  return c;
}

/** Revision of the local Reimagined table checkout this planner is verified
 *  against (upstream D2R-Reimagined/d2r-reimagined-mod). Evidence profiles are
 *  labelled with it so a claim can never outlive the data that justified it. */
export const DATA_REVISION = "f47a440";

export function findDataDir(explicit?: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const tries = [explicit, process.env.D2RR_DATA, join(here, "../data"), "data"].filter(Boolean) as string[];
  for (const t of tries) if (existsSync(join(t, "source/tables/skills.json"))) return resolve(t);
  throw new Error("Mod data not found. Run `npm run fetch-data`, or set D2RR_DATA to a clone of d2r-reimagined-mod.");
}

export class Data {
  strings = new Map<string, string>();
  skills = new Map<string, Row>();
  itemTypes = new Map<string, Row>();
  bases = new Map<string, Row & { _table?: string }>();
  props = new Map<string, Row>();
  statCost = new Map<string, Row>();
  gems = new Map<string, Row>();
  private byId = new Map<string, Row>();
  private cache = new Map<string, Row[]>();
  private anc = new Map<string, Set<string>>();
  private skillPage = new Map<string, number>();
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    for (const f of readdirSync(join(dir, "source/strings"))) {
      if (!f.endsWith(".json")) continue;
      const j = JSON.parse(readFileSync(join(dir, "source/strings", f), "utf8"));
      for (const r of j.records) if (r.translations?.enUS) this.strings.set(r.Key, r.translations.enUS);
    }
    for (const r of this.table("skills")) {
      if (!r.skill) continue;
      this.skills.set(r.skill.toLowerCase(), r);
      if (r["*Id"]) this.byId.set(r["*Id"], r);
    }
    for (const r of this.table("itemtypes")) if (r.Code) this.itemTypes.set(r.Code, r);
    for (const t of ["weapons", "armor", "misc"]) for (const r of this.table(t)) if (r.code) this.bases.set(r.code, { ...r, _table: t });
    for (const r of this.table("properties")) if (r.code) this.props.set(r.code.toLowerCase(), r);
    for (const r of this.table("itemstatcost")) if (r.Stat) this.statCost.set(r.Stat, r);
    for (const r of this.table("gems")) if (r.code) this.gems.set(r.code, r);
    for (const r of this.table("skilldesc")) if (r.skilldesc) this.skillPage.set(r.skilldesc.toLowerCase(), num(r.SkillPage));
  }
  table(name: string): Row[] {
    let t = this.cache.get(name);
    if (!t) {
      t = (JSON.parse(readFileSync(join(this.dir, "source/tables", name + ".json"), "utf8")).records as { fields: Row }[]).map((r) => r.fields);
      this.cache.set(name, t);
    }
    return t;
  }
  text(key: string | undefined): string {
    if (!key) return "";
    return (this.strings.get(key) ?? key).replace(/ÿc./g, "").split("\n").map((s) => s.trim()).filter(Boolean).reverse().join(" ");
  }
  skill(ref: string | undefined): Row | undefined {
    if (!ref) return undefined;
    return this.skills.get(ref.toLowerCase()) ?? this.byId.get(ref);
  }
  /** Display names (e.g. "Wake of Fire") differ from table names, so accept either. */
  findSkill(name: string, cls?: Cls): Row {
    const q = name.trim().toLowerCase();
    const all = [...this.skills.values()].filter((s) => s.charclass && (!cls || s.charclass === cls));
    const hit = all.find((s) => s.skill!.toLowerCase() === q) ?? all.find((s) => this.skillName(s).toLowerCase() === q)
      ?? all.find((s) => this.skillName(s).toLowerCase().includes(q) || s.skill!.toLowerCase().includes(q));
    if (!hit) throw new Error(`No${cls ? " " + CLASS_NAMES[cls] : ""} skill matches "${name}".`);
    return hit;
  }
  private descNames?: Map<string, string>;
  skillName(s: Row): string {
    if (!this.descNames) {
      this.descNames = new Map();
      for (const d of this.table("skilldesc")) if (d.skilldesc && d["str name"]) this.descNames.set(d.skilldesc.toLowerCase(), this.text(d["str name"]));
    }
    return this.descNames.get((s.skilldesc ?? "").toLowerCase()) || s.skill!;
  }
  /** Skill tab id as the `skilltab` property uses it: 3 per class, in class order. */
  skillTab(s: Row): number {
    const c = CLASSES.indexOf(s.charclass as Cls);
    const p = this.skillPage.get((s.skilldesc ?? "").toLowerCase()) ?? 0;
    return c < 0 || !p ? -1 : c * 3 + p - 1;
  }
  tabName(tab: number): string {
    const row = this.table("charstats").find((r) => r.class === CLASS_NAMES[CLASSES[Math.floor(tab / 3)]]);
    return this.text(row?.[`StrSkillTab${(tab % 3) + 1}`]).replace(/^\+?%\+?d to /, "") + ` (${row?.class})`;
  }
  /** A type plus everything it inherits from. */
  ancestors(type: string | undefined): Set<string> {
    if (!type) return new Set();
    let s = this.anc.get(type);
    if (!s) {
      s = new Set();
      const walk = (t?: string) => {
        if (!t || s!.has(t)) return;
        s!.add(t);
        const r = this.itemTypes.get(t);
        walk(r?.Equiv1); walk(r?.Equiv2);
      };
      walk(type);
      this.anc.set(type, s);
    }
    return s;
  }
  baseTypes(b: Row): Set<string> {
    return b.type2 ? new Set([...this.ancestors(b.type), ...this.ancestors(b.type2)]) : this.ancestors(b.type);
  }
  /** Class that alone can wear this base, if any. */
  baseClass(b: Row): string | undefined {
    for (const t of this.baseTypes(b)) { const c = this.itemTypes.get(t)?.Class; if (c) return c; }
    return undefined;
  }
  baseName(code: string | undefined): string {
    const b = code ? this.bases.get(code) : undefined;
    return b ? this.text(b.namestr || b.code) || b.name! : code ?? "";
  }
}

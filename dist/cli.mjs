// src/calc.ts
var cache = /* @__PURE__ */ new Map();
function compile(src) {
  const s2 = (src ?? "").replace(/^\s*"|"\s*$/g, "").trim();
  if (!s2) return () => 0;
  let f = cache.get(s2);
  if (!f) {
    f = parse(s2);
    cache.set(s2, f);
  }
  return f;
}
function parse(src) {
  const toks = src.match(/'[^']*'|\d+|[A-Za-z_]\w*|<=|>=|==|!=|&&|\|\||[-+*/%()?:<>,.]/g) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const eat = (t) => {
    if (toks[i] !== t) throw new Error(`Formula "${src}": expected ${t}, got ${toks[i]}`);
    i++;
  };
  const ternary = () => {
    const c = binary(0);
    if (peek() !== "?") return c;
    i++;
    const a2 = ternary();
    eat(":");
    const b = ternary();
    return (x) => c(x) ? a2(x) : b(x);
  };
  const LEVELS = [["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]];
  const OPS = {
    "||": (a2, b) => +(!!a2 || !!b),
    "&&": (a2, b) => +(!!a2 && !!b),
    "==": (a2, b) => +(a2 === b),
    "!=": (a2, b) => +(a2 !== b),
    "<": (a2, b) => +(a2 < b),
    ">": (a2, b) => +(a2 > b),
    "<=": (a2, b) => +(a2 <= b),
    ">=": (a2, b) => +(a2 >= b),
    "+": (a2, b) => a2 + b,
    "-": (a2, b) => a2 - b,
    "*": (a2, b) => a2 * b,
    "/": (a2, b) => b ? Math.trunc(a2 / b) : 0,
    "%": (a2, b) => b ? a2 % b : 0
  };
  const binary = (l) => {
    if (l === LEVELS.length) return unary();
    let a2 = binary(l + 1);
    while (LEVELS[l].includes(peek())) {
      const op = OPS[toks[i++]], x = a2, y = binary(l + 1);
      a2 = (c) => op(x(c), y(c));
    }
    return a2;
  };
  const unary = () => {
    if (peek() === "-") {
      i++;
      const u = unary();
      return (c) => -u(c);
    }
    if (peek() === "+") {
      i++;
      return unary();
    }
    return atom();
  };
  const atom = () => {
    const t = toks[i++];
    if (t === void 0) throw new Error(`Formula "${src}" ended early`);
    if (t === "(") {
      const e2 = ternary();
      eat(")");
      return e2;
    }
    if (/^\d/.test(t)) {
      const n = +t;
      return () => n;
    }
    if (t === "min" || t === "max") {
      eat("(");
      const a2 = ternary();
      eat(",");
      const b = ternary();
      eat(")");
      return t === "min" ? (c) => Math.min(a2(c), b(c)) : (c) => Math.max(a2(c), b(c));
    }
    if (t === "skill" || t === "stat") {
      eat("(");
      const n = toks[i++].replace(/'/g, "");
      eat(".");
      const k = toks[i++];
      eat(")");
      return t === "skill" ? (c) => c.skill(n, k) : (c) => c.stat(n);
    }
    if (/^[A-Za-z_]/.test(t) && peek() !== "(") return (c) => c.tok(t);
    throw new Error(`Formula "${src}": unsupported ${t}`);
  };
  const e = ternary();
  if (i !== toks.length) throw new Error(`Formula "${src}": trailing ${toks[i]}`);
  return e;
}

// src/data.ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
var num = (v, d = 0) => v === void 0 || v === "" || Number.isNaN(+v) ? d : +v;
var CLASSES = ["ama", "sor", "nec", "pal", "bar", "dru", "ass", "war"];
var CLASS_NAMES = {
  ama: "Amazon",
  sor: "Sorceress",
  nec: "Necromancer",
  pal: "Paladin",
  bar: "Barbarian",
  dru: "Druid",
  ass: "Assassin",
  war: "Warlock"
};
function parseClass(s2) {
  const q = s2.trim().toLowerCase();
  const c = CLASSES.find((k) => k === q || CLASS_NAMES[k].toLowerCase() === q);
  if (!c) throw new Error(`Unknown class "${s2}". Use one of: ${Object.values(CLASS_NAMES).join(", ")}`);
  return c;
}
function findDataDir(explicit) {
  const here = dirname(fileURLToPath(import.meta.url));
  const tries = [explicit, process.env.D2RR_DATA, join(here, "../data"), "data"].filter(Boolean);
  for (const t of tries) if (existsSync(join(t, "source/tables/skills.json"))) return resolve(t);
  throw new Error("Mod data not found. Run `npm run fetch-data`, or set D2RR_DATA to a clone of d2r-reimagined-mod.");
}
var Data = class {
  strings = /* @__PURE__ */ new Map();
  skills = /* @__PURE__ */ new Map();
  itemTypes = /* @__PURE__ */ new Map();
  bases = /* @__PURE__ */ new Map();
  props = /* @__PURE__ */ new Map();
  statCost = /* @__PURE__ */ new Map();
  gems = /* @__PURE__ */ new Map();
  byId = /* @__PURE__ */ new Map();
  cache = /* @__PURE__ */ new Map();
  anc = /* @__PURE__ */ new Map();
  skillPage = /* @__PURE__ */ new Map();
  dir;
  constructor(dir) {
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
  table(name) {
    let t = this.cache.get(name);
    if (!t) {
      t = JSON.parse(readFileSync(join(this.dir, "source/tables", name + ".json"), "utf8")).records.map((r) => r.fields);
      this.cache.set(name, t);
    }
    return t;
  }
  text(key) {
    if (!key) return "";
    return (this.strings.get(key) ?? key).replace(/ÿc./g, "").split("\n").map((s2) => s2.trim()).filter(Boolean).reverse().join(" ");
  }
  skill(ref) {
    if (!ref) return void 0;
    return this.skills.get(ref.toLowerCase()) ?? this.byId.get(ref);
  }
  /** Display names (e.g. "Wake of Fire") differ from table names, so accept either. */
  findSkill(name, cls) {
    const q = name.trim().toLowerCase();
    const all = [...this.skills.values()].filter((s2) => s2.charclass && (!cls || s2.charclass === cls));
    const hit = all.find((s2) => s2.skill.toLowerCase() === q) ?? all.find((s2) => this.skillName(s2).toLowerCase() === q) ?? all.find((s2) => this.skillName(s2).toLowerCase().includes(q) || s2.skill.toLowerCase().includes(q));
    if (!hit) throw new Error(`No${cls ? " " + CLASS_NAMES[cls] : ""} skill matches "${name}".`);
    return hit;
  }
  descNames;
  skillName(s2) {
    if (!this.descNames) {
      this.descNames = /* @__PURE__ */ new Map();
      for (const d of this.table("skilldesc")) if (d.skilldesc && d["str name"]) this.descNames.set(d.skilldesc.toLowerCase(), this.text(d["str name"]));
    }
    return this.descNames.get((s2.skilldesc ?? "").toLowerCase()) || s2.skill;
  }
  /** Skill tab id as the `skilltab` property uses it: 3 per class, in class order. */
  skillTab(s2) {
    const c = CLASSES.indexOf(s2.charclass);
    const p = this.skillPage.get((s2.skilldesc ?? "").toLowerCase()) ?? 0;
    return c < 0 || !p ? -1 : c * 3 + p - 1;
  }
  tabName(tab) {
    const row = this.table("charstats").find((r) => r.class === CLASS_NAMES[CLASSES[Math.floor(tab / 3)]]);
    return this.text(row?.[`StrSkillTab${tab % 3 + 1}`]).replace(/^\+?%\+?d to /, "") + ` (${row?.class})`;
  }
  /** A type plus everything it inherits from. */
  ancestors(type) {
    if (!type) return /* @__PURE__ */ new Set();
    let s2 = this.anc.get(type);
    if (!s2) {
      s2 = /* @__PURE__ */ new Set();
      const walk = (t) => {
        if (!t || s2.has(t)) return;
        s2.add(t);
        const r = this.itemTypes.get(t);
        walk(r?.Equiv1);
        walk(r?.Equiv2);
      };
      walk(type);
      this.anc.set(type, s2);
    }
    return s2;
  }
  baseTypes(b) {
    return b.type2 ? /* @__PURE__ */ new Set([...this.ancestors(b.type), ...this.ancestors(b.type2)]) : this.ancestors(b.type);
  }
  /** Class that alone can wear this base, if any. */
  baseClass(b) {
    for (const t of this.baseTypes(b)) {
      const c = this.itemTypes.get(t)?.Class;
      if (c) return c;
    }
    return void 0;
  }
  baseName(code) {
    const b = code ? this.bases.get(code) : void 0;
    return b ? this.text(b.namestr || b.code) || b.name : code ?? "";
  }
};

// src/items.ts
var LOC = { head: "helm", tors: "armor", rarm: "weapon", larm: "offhand", glov: "gloves", belt: "belt", feet: "boots", neck: "amulet", rrin: "ring", lrin: "ring" };
var ELEM = { item_elemskillfire: "fire", item_elemskilllight: "ltng", item_elemskillmagic: "mag", item_elemskillcold: "cold", item_elemskillpoison: "pois" };
var VALUELESS = /* @__PURE__ */ new Set(["corrupted", "charm_weight"]);
var Items = class {
  all = [];
  setFull = /* @__PURE__ */ new Map();
  unmodeled = /* @__PURE__ */ new Map();
  d;
  constructor(d) {
    this.d = d;
    for (const r of d.table("uniqueitems")) {
      if (!r.code || r.disabled === "1" || r.spawnable !== "1") continue;
      const it = this.make("unique", r.index, r, 12, r.code);
      if (it) this.all.push(it);
    }
    for (const r of d.table("setitems")) {
      if (!r.item || r.disabled === "1" || r.spawnable === "0") continue;
      const it = this.make("set", r.index, r, 9, r.item);
      if (!it) continue;
      it.set = r.set;
      it.setBonuses = [];
      for (let i = 1; i <= 5; i++) {
        const mods = ["a", "b"].flatMap((s2) => this.mods(r[`aprop${i}${s2}`], r[`apar${i}${s2}`], r[`amin${i}${s2}`], r[`amax${i}${s2}`], it.notes, i));
        if (mods.length) it.setBonuses.push({ need: r["add func"] === "2" ? i + 1 : 1, mods });
      }
      this.all.push(it);
    }
    for (const r of d.table("sets")) {
      if (!r.index) continue;
      const out = [], notes = [];
      for (let n = 2; n <= 5; n++) {
        const mods = ["a", "b"].flatMap((s2) => this.mods(r[`PCode${n}${s2}`], r[`PParam${n}${s2}`], r[`PMin${n}${s2}`], r[`PMax${n}${s2}`], notes, n));
        if (mods.length) out.push({ need: n, mods });
      }
      const full = Array.from({ length: 8 }, (_, i) => i + 1).flatMap((i) => this.mods(r[`FCode${i}`], r[`FParam${i}`], r[`FMin${i}`], r[`FMax${i}`], notes, i));
      if (full.length) out.push({ need: this.all.filter((x) => x.set === r.index).length || 99, mods: full });
      this.setFull.set(r.index, out);
    }
    for (const r of d.table("runes")) {
      if (r.complete !== "1") continue;
      const notes = [];
      const runes = [1, 2, 3, 4, 5, 6].map((i) => r[`Rune${i}`]).filter(Boolean);
      const mods = [1, 2, 3, 4, 5, 6, 7].flatMap((i) => this.mods(r[`T1Code${i}`], r[`T1Param${i}`], r[`T1Min${i}`], r[`T1Max${i}`], notes, i));
      this.all.push({
        id: "runeword:" + r.Name,
        name: d.text(r.Name),
        kind: "runeword",
        runes,
        mods,
        notes,
        baseTypesAllowed: [1, 2, 3, 4, 5, 6].map((i) => r[`itype${i}`]).filter(Boolean),
        baseTypesExcluded: [1, 2, 3].map((i) => r[`etype${i}`]).filter(Boolean),
        levelReq: Math.max(...runes.map((c) => num(d.bases.get(c)?.levelreq))) + sumMod(mods, "item_levelreq")
      });
    }
  }
  slotOf(b) {
    const t = this.d.itemTypes.get(b.type ?? "");
    const types = this.d.baseTypes(b);
    if (types.has("shld") || types.has("bowq") || types.has("xboq")) return "offhand";
    return t?.Body === "1" ? LOC[t.BodyLoc1 ?? ""] : void 0;
  }
  make(kind, index, r, n, code) {
    const base = this.d.bases.get(code);
    if (!base) return void 0;
    const notes = [];
    const mods = Array.from({ length: n }, (_, i) => i + 1).flatMap((i) => this.mods(r[`prop${i}`], r[`par${i}`], r[`min${i}`], r[`max${i}`], notes, i));
    return { id: `${kind}:${index}`, name: this.d.text(index), kind, slot: this.slotOf(base), base, mods, notes, levelReq: Math.max(num(r["lvl req"]), num(base.levelreq)) + sumMod(mods, "item_levelreq") };
  }
  /** Expands one property code into stats, following properties.json. */
  mods(code, par, min, max, notes, srcIndex) {
    if (!code || code.startsWith("*")) return [];
    const p = this.d.props.get(code.toLowerCase());
    if (!p) {
      this.unmodeled.set(code, (this.unmodeled.get(code) ?? 0) + 1);
      notes.push(`Random or grouped property "${code}" is not modeled`);
      return [];
    }
    let lo = num(min, num(par)), hi = num(max, num(par));
    if (lo > hi) [lo, hi] = [hi, lo];
    const out = [];
    const add = (stat, a2 = lo, b = hi, param) => {
      if (!VALUELESS.has(stat)) out.push({ stat, min: a2, max: b, code, ...param !== void 0 ? { param } : {} });
    };
    for (let i = 1; i <= 7; i++) {
      const f = p[`func${i}`], s2 = p[`stat${i}`] ?? "";
      if (!f) continue;
      switch (f) {
        case "1":
        case "2":
        case "3":
        case "8":
        case "13":
        case "14":
          if (ELEM[s2]) break;
          add(s2);
          break;
        case "5":
          add("mindamage");
          break;
        case "6":
          add("maxdamage");
          break;
        case "7":
          add("damage_percent");
          break;
        case "10":
          add(s2, lo, hi, par);
          break;
        case "11":
        case "19": {
          const sk = this.d.skill(par);
          out.push({ stat: s2, param: sk?.skill ?? par, min: num(min), max: num(max), code });
          break;
        }
        case "12":
          notes.push(`"${code}" rolls a random skill, not modeled`);
          break;
        case "15":
          add(s2, num(min), num(min));
          break;
        case "16":
          add(s2, num(max), num(max));
          break;
        case "17": {
          const isLvl = this.d.statCost.get(s2)?.["op base"] === "level";
          const v = num(par, num(min));
          out.push({ stat: s2, min: v, max: v, code, ...isLvl ? { perLevel: true } : {} });
          break;
        }
        case "20":
          add("indestructible", 1, 1);
          break;
        case "21": {
          if (s2 === "item_elemskill") add(s2, lo, hi, ELEM[p[`stat${i + 1}`] ?? ""]);
          else add(s2, lo, hi, CLASSES[num(p[`val${i}`])]);
          break;
        }
        case "22":
          if (code === "oskill_hide") break;
          add(s2 === "item_nonclassskill_display" ? "item_nonclassskill" : s2, lo, hi, this.d.skill(par)?.skill ?? par);
          break;
        case "23":
          add("ethereal", 1, 1);
          break;
        case "24":
          if (s2 !== "item_nonclassskill") add(s2, lo, hi, par);
          break;
        default:
          notes.push(`Property "${code}" (function ${f}) is not modeled`);
      }
    }
    if (srcIndex !== void 0) for (const m of out) m.src = `${srcIndex}:${code}`;
    return out;
  }
  /** What a gem or rune grants in a weapon (0), helm/armor (1) or shield (2). */
  gemMods(code, apply) {
    const g = this.d.gems.get(code);
    if (!g) return [];
    const k = ["weapon", "helm", "shield"][apply];
    return [1, 2, 3].flatMap((i) => this.mods(g[`${k}Mod${i}Code`], g[`${k}Mod${i}Param`], g[`${k}Mod${i}Min`], g[`${k}Mod${i}Max`], []));
  }
  find(name) {
    const q = name.trim().toLowerCase();
    const exact = this.all.filter((i) => i.name.toLowerCase() === q || i.id.toLowerCase() === q);
    return exact.length ? exact : this.all.filter((i) => i.name.toLowerCase().includes(q));
  }
  index;
  /** Catalog lookup by id; `all` is a few thousand entries, so linear scans in
   *  hot paths (eligibility checks over every item) are not enough. */
  byId(id) {
    return (this.index ??= new Map(this.all.map((i) => [i.id, i]))).get(id);
  }
  fits(rw, b) {
    const t = this.d.baseTypes(b);
    return rw.baseTypesAllowed.some((x) => t.has(x)) && !rw.baseTypesExcluded.some((x) => t.has(x));
  }
  /** Readable lines, one per property. Some of the mod's own tooltips name the wrong element, so those are corrected here. */
  lines(mods) {
    const out = [];
    for (let i = 0; i < mods.length; i++) {
      const m = mods[i], p = this.d.props.get(m.code.toLowerCase());
      if (m.stat === "charm_weight" || m.stat === "item_extrablood" || m.stat === "fade") continue;
      let n = 1;
      const count = m.code === "oskill" ? 1 : [1, 2, 3, 4, 5, 6, 7].filter((k) => p?.[`func${k}`]).length;
      while (n < count && mods[i + n]?.code === m.code && mods[i + n].stat !== m.stat) n++;
      out.push(this.line(mods.slice(i, i + n), p));
      i += n - 1;
    }
    return out;
  }
  /** Public render of one grouped property, used by item detail metadata. */
  propLine(g) {
    return this.line(g, this.d.props.get(g[0].code.toLowerCase()));
  }
  line(g, p) {
    const m = g[0], range = m.min === m.max ? `${m.min}` : `${m.min}-${m.max}`;
    const sk = m.param ? this.d.skill(m.param) : void 0, skn = sk ? this.d.skillName(sk) : m.param;
    const cls = (c) => CLASS_NAMES[c] ?? c;
    const el = { ltng: "Lightning", mag: "Magic", pois: "Poison", fire: "Fire", cold: "Cold" };
    if (m.perLevel) {
      const c = this.d.statCost.get(m.stat);
      const tip2 = (p?.["*Tooltip"] ?? m.stat).replace(" (Based on Character Level)", "");
      return tip2.replace("#", `${m.min / 2 ** num(c["op param"])}`) + " per character level";
    }
    switch (m.stat) {
      case "item_singleskill":
        return `+${range} to ${skn} (${cls(sk?.charclass)} only)`;
      case "item_nonclassskill":
        return `+${range} to ${skn}`;
      case "item_addskill_tab":
        return `+${range} to ${this.d.tabName(num(m.param))}`;
      case "item_addclassskills":
        return `+${range} to ${cls(m.param)} skills`;
      case "item_elemskill":
        return `+${range} to ${el[m.param]} skills`;
      case "item_aura":
        return `Level ${range} ${skn} aura when equipped`;
      case "item_charged_skill":
        return `Level ${m.max} ${skn} (${m.min} charges)`;
      case "passive_dmg_pierce":
        return `-${range}% to enemy physical resistance`;
      case "passive_mag_pierce":
        return `-${range}% to enemy magic resistance`;
      case "mindamage":
        if (g.length === 1) return `+${range} to minimum damage`;
        break;
    }
    if (m.stat.startsWith("item_skillon")) {
      const when = { onhit: "on striking", ongethit: "when struck", onattack: "on attack", onkill: "on kill", ondeath: "on death", onlevelup: "on level-up" };
      return `${m.min}% chance to cast level ${m.max} ${skn} ${when[m.stat.slice(10)] ?? ""}`.trim();
    }
    if (m.code === "extra-elem") return `+${range}% to all elemental skill damage`;
    if (m.code === "pierce-elem") return `-${range}% to all enemy elemental resistances`;
    if (/^dmg-(cold|pois|fire|ltng|mag|norm|elem)$/.test(m.code)) return `Adds ${m.min}-${g[1]?.max ?? m.max} ${{ cold: "cold", pois: "poison (raw units)", fire: "fire", ltng: "lightning", mag: "magic", norm: "", elem: "fire/lightning/cold" }[m.code.slice(4)]} damage`.replace("  ", " ");
    const tip = p?.["*Tooltip"];
    if (!tip) return `${m.stat}: ${range}`;
    return tip.replace("#", range).replace(/\+-/, "-").replace("--", "+");
  }
};
var sumMod = (m, s2) => m.filter((x) => x.stat === s2).reduce((a2, x) => a2 + x.max, 0);

// src/mercenary.ts
function mercenaryVariants(d) {
  const groups = /* @__PURE__ */ new Map();
  for (const r of d.table("hireling")) {
    const key = `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}`;
    groups.set(key, [...groups.get(key) ?? [], r]);
  }
  const out = [];
  for (const [id, all] of groups) {
    const version = Math.max(...all.map((r) => num(r.Version)));
    const rows = all.filter((r) => num(r.Version) === version).sort((a2, b) => num(a2.Level) - num(b.Level));
    const base = rows[0];
    out.push({
      id,
      hireling: base.Hireling,
      subtype: base["*SubType"],
      act: num(base.Act),
      difficulty: num(base.Difficulty),
      version,
      levels: [...new Set(rows.map((r) => num(r.Level)))].sort((a2, b) => a2 - b),
      maxLevelDifference: num(base.HiringMaxLevelDifference, 5),
      base: { level: num(base.Level), str: num(base.Str), dex: num(base.Dex) },
      skills: [1, 2, 3, 4].map((i) => base[`Skill${i}`])
    });
  }
  return out.sort((a2, b) => a2.id.localeCompare(b.id));
}
function hirelingRows(d, v) {
  return d.table("hireling").filter((r) => `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}` === v.id && num(r.Version) === v.version).sort((a2, b) => num(a2.Level) - num(b.Level));
}
function progression(d, v, level) {
  const rows = hirelingRows(d, v);
  const row = rows.findLast((r) => num(r.Level) <= level) ?? rows[0];
  return { row, gained: Math.max(0, level - num(row.Level)) };
}
function mercenaryAttributes(d, v, level) {
  const { row, gained } = progression(d, v, level);
  return {
    str: num(row.Str) + Math.floor(gained * num(row["Str/Lvl"]) / 8),
    dex: num(row.Dex) + Math.floor(gained * num(row["Dex/Lvl"]) / 8)
  };
}
function weaponFamily(v) {
  if (v.subtype.startsWith("2hs")) return "two-handed";
  if (v.subtype.startsWith("1hs")) return "one-handed";
  return "any";
}
function mercenaryEligibility(d, items, v, level, slot, entry) {
  const attrs = mercenaryAttributes(d, v, level);
  const out = { ok: true, reasons: [], requirements: { level: 0, str: 0, dex: 0 }, hireling: { level, ...attrs } };
  const item = entry.id ? items.byId(entry.id) : void 0;
  const base = d.bases.get(entry.base);
  if (!base || entry.id && !item) {
    out.ok = false;
    out.reasons.push(`${slot}: unknown item or base (${entry.id ?? "(no item)"} on ${entry.base}).`);
    return out;
  }
  const baseSlot = items.slotOf(base);
  if (baseSlot !== slot)
    out.reasons.push(`${slot}: ${entry.base} is ${baseSlot ?? "not equippable"} gear, not ${slot} gear.`);
  if (item) {
    if (item.slot && item.slot !== slot)
      out.reasons.push(`${slot}: ${item.name} is ${item.slot} gear, not ${slot} gear.`);
    if (item.runes?.length) {
      if (!items.fits(item, base))
        out.reasons.push(`${slot}: ${item.name} cannot be made on ${entry.base}; the runeword's item types do not allow it.`);
      if (num(base.gemsockets) < item.runes.length)
        out.reasons.push(`${slot}: ${item.name} needs ${item.runes.length} sockets, ${entry.base} has ${num(base.gemsockets)}.`);
    } else if (item.base?.code && item.base.code !== entry.base) {
      out.reasons.push(`${slot}: ${item.name} is fixed to the ${item.base.code} base (${d.baseName(item.base.code)}), not ${entry.base}.`);
    }
  }
  out.requirements = {
    level: Math.max(num(base.levelreq), item?.levelReq ?? 0),
    str: num(base.reqstr),
    dex: num(base.reqdex)
  };
  const restrictedType = [...d.baseTypes(base)].find((t) => d.itemTypes.get(t)?.Class && d.itemTypes.get(t)?.Class !== "0");
  const heroClass = restrictedType ? d.itemTypes.get(restrictedType).Class : void 0;
  if (heroClass) {
    const name = CLASS_NAMES[heroClass] ?? heroClass;
    out.restricted = { type: restrictedType, heroClass: name };
    out.reasons.push(`${slot}: ${restrictedType} items are reserved to ${name} in the itemtypes table, and hireling use of them is not verified in Reimagined, so they are not offered.`);
  }
  if (out.requirements.level > level)
    out.reasons.push(`${slot}: ${entry.base} requires level ${out.requirements.level}, hireling is ${level}.`);
  if (out.requirements.str > attrs.str)
    out.reasons.push(`${slot}: needs ${out.requirements.str} strength, hireling has ${attrs.str}.`);
  if (out.requirements.dex > attrs.dex)
    out.reasons.push(`${slot}: needs ${out.requirements.dex} dexterity, hireling has ${attrs.dex}.`);
  if (slot === "weapon") {
    const family = weaponFamily(v);
    const twoHanded = num(base["2handed"]) === 1;
    if (family === "two-handed" && !twoHanded) out.reasons.push(`weapon: ${v.subtype} variant requires a two-handed weapon.`);
    if (family === "one-handed" && twoHanded) out.reasons.push(`weapon: ${v.subtype} variant requires a one-handed weapon.`);
  }
  out.ok = out.reasons.length === 0;
  return out;
}

// src/allocation.ts
var spent = (plan) => [...plan.values()].reduce((a2, b) => a2 + b, 0);
function improveRanks(start, floors, budget, pool, cap, prerequisites, score) {
  const options = [...new Set(pool)].filter((r) => cap(r) > 0).map((row) => ({
    key: row.skill,
    max: cap(row),
    needs: prerequisites(row).map((r) => r.skill)
  }));
  let best = start, value = score(start);
  for (let pass = 0; pass < 32; pass++) {
    const from = best;
    const required = new Set(options.filter((o) => from.has(o.key)).flatMap((o) => o.needs));
    for (const { key, max, needs } of options) {
      const n = from.get(key) ?? 0;
      if (n >= max) continue;
      const trial = new Map(from);
      for (const k of needs) if (!trial.has(k)) trial.set(k, 1);
      trial.set(key, n + 1);
      const excess = spent(trial) - budget;
      const consider = (next) => {
        const v = score(next);
        if (v > value + 1e-10) {
          best = next;
          value = v;
        }
      };
      if (excess <= 0) consider(trial);
      else
        for (const [k, count] of from) {
          if (k === key || count - excess < Math.max(floors.get(k) ?? 0, required.has(k) || needs.includes(k) ? 1 : 0))
            continue;
          const next = new Map(trial);
          if (count === excess) next.delete(k);
          else next.set(k, count - excess);
          consider(next);
        }
    }
    if (best === from) break;
  }
  return best;
}

// src/upgrades.ts
function compareUpgrades(options, baseline, slots, current, candidates, evaluate, metric, fixedHands, exactKey) {
  const { prices = {}, budget, limit = 10 } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("limit must be 1 to 50");
  if (options.slots && (!Array.isArray(options.slots) || options.slots.some((k) => !slots.includes(k))))
    throw new Error("Unknown upgrade slot.");
  const costs = new Map(Object.entries(prices).map(([k, v]) => [k.toLowerCase(), v]));
  if ([...costs.values(), budget ?? 0].some((v) => !Number.isFinite(v) || v < 0))
    throw new Error("Prices and budget must be nonnegative numbers.");
  const before = metric(baseline);
  const round2 = (v) => Math.round(v * 100) / 100;
  const rows = [];
  for (const [i, slot] of slots.entries()) {
    if (options.slots && !options.slots.includes(slot)) continue;
    if (fixedHands && (slot === "weapon" || slot === "offhand")) continue;
    for (const c of candidates[slot]) {
      if (!c.base) continue;
      if (c.name === current[i].name && c.base === current[i].base && (!exactKey || exactKey(c) === exactKey(current[i]))) continue;
      const cost = costs.get(c.name.toLowerCase());
      if (budget !== void 0 && (cost === void 0 || cost > budget)) continue;
      const swap = evaluate(i, c);
      if (!swap) continue;
      const after = metric(swap.result), gain = after - before;
      if (round2(gain) <= 0) continue;
      const changes = Object.entries(swap.result.sheet).map(([k, v]) => [k, round2(v - baseline.sheet[k])]);
      rows.push({
        slot,
        replace: current[i]?.name ?? "",
        item: c.name,
        base: c.base.code ?? "",
        sockets: swap.sockets,
        cost: cost ?? null,
        after: round2(after),
        gain: round2(gain),
        rawGain: gain,
        percent: before > 0 ? round2(100 * gain / before) : null,
        exact: swap.exact,
        sheetChanges: Object.fromEntries(changes.filter(([, v]) => v !== 0))
      });
    }
  }
  rows.sort((a2, b) => (b.rawGain ?? 0) - (a2.rawGain ?? 0) || (a2.cost ?? Infinity) - (b.cost ?? Infinity) || a2.item.localeCompare(b.item) || a2.slot.localeCompare(b.slot));
  for (const r of rows) delete r.rawGain;
  return { before: round2(before), recommendations: rows.slice(0, limit) };
}

// src/exact.ts
function resolveFillers(exact, sockets, level, gems, bases, isRuneword) {
  if (exact.filler !== void 0 && exact.fillers !== void 0)
    throw new Error("Exact equipment mixes legacy filler with fillers.");
  if (isRuneword && (exact.filler !== void 0 || exact.fillers?.length))
    throw new Error("Runeword sockets are fixed by the recipe and cannot be replaced.");
  const list = exact.fillers ?? (exact.filler !== void 0 ? Array(sockets).fill(exact.filler) : Array(sockets).fill(null));
  if (list.length !== sockets) throw new Error(`Expected ${sockets} socket fillers, got ${list.length}.`);
  for (const f of list) {
    if (f === null) continue;
    const g = gems.get(f);
    if (!g) throw new Error(`Unknown socket filler "${f}".`);
    if (num(bases.get(f)?.levelreq) > level) throw new Error(`Socket filler "${g.name}" needs level ${bases.get(f)?.levelreq}.`);
  }
  return list;
}
function rollRestriction(group) {
  if (!group.some((m) => m.min < m.max)) return "Fixed value";
  if (group.some((m) => m.perLevel)) return "Scales with character level";
  if (group.some((m) => /^(.*)(min|max)dam$/.test(m.stat) || m.stat === "mindamage" || m.stat === "maxdamage")) return "Damage range endpoints";
  if (group.some((m) => m.stat.startsWith("item_skillon") || m.stat === "item_charged_skill")) return "Proc or charge level";
  if (group.some((m) => ["item_numsockets", "item_levelreq", "ethereal", "indestructible", "item_cannotbefrozen"].includes(m.stat))) return "Fixed item property";
  if (group.some((m) => m.min !== group[0].min || m.max !== group[0].max)) return "Multiple ranges";
}
function applyRolls(mods, rolls) {
  if (!rolls) return mods;
  const out = mods.map((m) => ({ ...m }));
  for (const [key, value] of Object.entries(rolls)) {
    const group = out.filter((m) => m.src === key);
    if (!group.length) throw new Error(`Unknown roll override "${key}".`);
    if (!Number.isSafeInteger(value)) throw new Error(`Roll override "${key}" must be a whole number.`);
    const reason = rollRestriction(group);
    if (reason) throw new Error(`Roll override "${key}" is read-only (${reason}).`);
    const { min: lo, max: hi } = group[0];
    if (value < lo || value > hi) throw new Error(`Roll override "${key}" must be between ${lo} and ${hi}.`);
    for (const m of group) {
      m.min = value;
      m.max = value;
    }
  }
  return out;
}

// src/inventory.ts
var Stock = class {
  counts = /* @__PURE__ */ new Map();
  owned = /* @__PURE__ */ new Map();
  copiesByItem = /* @__PURE__ */ new Map();
  hasExactCopies = false;
  get exactCopies() {
    return this.hasExactCopies;
  }
  bases = /* @__PURE__ */ new Set();
  constructor(input, items, runeNumber) {
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.entries(input).some(([k, v]) => !["items", "runewords", "bases", "runes", "copies"].includes(k) || !Array.isArray(v)))
      throw new Error("Inventory expects arrays of items, runewords, bases and runes.");
    const add = (k) => this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    const item = (name, word) => {
      const matches = items.all.filter((i) => i.name.toLowerCase() === name.trim().toLowerCase() && !!i.runes === word);
      if (matches.length !== 1) throw new Error(`Unknown or ambiguous inventory ${word ? "runeword" : "item"}: ${name}`);
      return matches[0];
    };
    const base = (code, sockets) => {
      const b = items.d.bases.get(code);
      if (!b || b.spawnable !== "1" || !Number.isInteger(sockets) || sockets < 1 || sockets > Math.min(num(b.gemsockets), num(items.d.itemTypes.get(b.type)?.MaxSockets3)))
        throw new Error(`Invalid socketed base: ${code} with ${sockets} sockets`);
      this.bases.add(b);
      return b;
    };
    this.hasExactCopies = input.copies !== void 0;
    if (this.hasExactCopies) {
      if (input.copies.length > 1e4) throw new Error("Inventory exceeds the 10000-copy limit.");
      for (const copy of input.copies) {
        if (!copy.id || this.owned.has(copy.id)) throw new Error(`Duplicate or empty inventory copy id: ${copy.id}`);
        if (copy.kind !== "item" && copy.kind !== "runeword") throw new Error(`Unknown inventory copy kind: ${copy.kind}`);
        const it = item(copy.name, copy.kind === "runeword");
        const b = items.d.bases.get(copy.base);
        if (!b || copy.kind === "runeword" && b.spawnable !== "1") throw new Error(`Invalid inventory copy base: ${copy.base}`);
        if (copy.kind === "runeword" && !items.fits(it, b)) throw new Error(`${it.name} cannot use base ${copy.base}`);
        if (copy.kind === "item" && it.base?.code !== copy.base) throw new Error(`${it.name} must use its catalog base ${it.base?.code ?? "(none)"}.`);
        if (copy.kind === "runeword") {
          base(copy.base, it.runes.length);
          this.bases.add(b);
        }
        const normalized = { ...copy, name: it.name };
        this.owned.set(copy.id, normalized);
        const key = it.id + "|" + copy.base;
        if (!this.copiesByItem.has(key)) this.copiesByItem.set(key, []);
        this.copiesByItem.get(key).push(normalized);
        this.counts.set("copy:" + copy.id, 1);
      }
    } else for (const name of input.items ?? []) add("item:" + item(name, false).name);
    if (!this.hasExactCopies) for (const { name, base: code } of input.runewords ?? []) {
      const it = item(name, true);
      if (!items.fits(it, base(code, it.runes.length))) throw new Error(`${name} cannot use base ${code}`);
      add(`word:${it.name}:${code}`);
    }
    for (const { code, sockets } of input.bases ?? []) {
      base(code, sockets);
      add(`base:${code}:${sockets}`);
    }
    for (const name of input.runes ?? []) add("r" + String(runeNumber(name)).padStart(2, "0"));
  }
  allows(it, base) {
    if (this.copiesFor(it, base).length) return true;
    return this.consume([{ item: it, base }]);
  }
  copiesFor(it, base) {
    return this.copiesByItem.get(it.id + "|" + base.code)?.filter((c) => this.counts.get("copy:" + c.id)) ?? [];
  }
  copy(id) {
    return this.owned.get(id);
  }
  /** Permanently reserve gear from this stock (e.g. fixed companion gear).
   *  Returns false without changing counts when the gear cannot be reserved. */
  take(gear, exactRunes) {
    return this.consume(gear, void 0, exactRunes, true);
  }
  craftShortage(word, items) {
    const recipe = word.runes;
    const available = [...this.owned.values()].find((c) => c.name === word.name && this.counts.get("copy:" + c.id));
    const base = [...this.bases].find((b) => items.fits(word, b) && this.counts.get(`base:${b.code}:${recipe.length}`));
    const need = /* @__PURE__ */ new Map();
    for (const rune of recipe) need.set(rune, (need.get(rune) ?? 0) + 1);
    const missing = [...need].map(([code, count]) => ({ code, count: count - (this.counts.get(code) ?? 0) })).filter((m) => m.count > 0);
    return { owned: available?.id, base: base?.code, missing };
  }
  consume(gear, report, exactRunes, reserve = false) {
    const spent2 = /* @__PURE__ */ new Map();
    const take = (k) => {
      const n = (spent2.get(k) ?? 0) + 1;
      if (n > (this.counts.get(k) ?? 0)) return false;
      spent2.set(k, n);
      return true;
    };
    if (exactRunes) for (const [code, n] of exactRunes) {
      const owned = this.counts.get(code) ?? 0;
      if ((spent2.get(code) ?? 0) + n > owned) return false;
      spent2.set(code, (spent2.get(code) ?? 0) + n);
    }
    for (const c of gear) {
      if (!c.item) continue;
      if (this.hasExactCopies && c.copyId) {
        const copy = this.owned.get(c.copyId);
        if (!copy || copy.name !== c.item.name || copy.base !== c.base.code || copy.kind !== (c.item.runes ? "runeword" : "item") || !take("copy:" + copy.id)) return false;
        report?.push({ name: copy.name, base: copy.base, source: "owned", copyId: copy.id });
        continue;
      }
      const { name, runes } = c.item, base = c.base.code;
      if (take(runes ? `word:${name}:${base}` : "item:" + name)) {
        report?.push({ name, base, source: "owned" });
      } else {
        if (!runes || !take(`base:${base}:${runes.length}`) || !runes.every(take)) return false;
        report?.push({ name, base, source: "craft", runes });
      }
    }
    if (reserve) for (const [k, n] of spent2) this.counts.set(k, (this.counts.get(k) ?? 0) - n);
    return true;
  }
};

// src/throughput.ts
function validateBreakpoints(breakpoints) {
  if (!Array.isArray(breakpoints) || breakpoints[0]?.minimum !== 0 || breakpoints.some((b, i) => !Number.isSafeInteger(b?.minimum) || !Number.isSafeInteger(b.frames) || b.frames < 1 || i > 0 && (b.minimum <= breakpoints[i - 1].minimum || b.frames >= breakpoints[i - 1].frames)))
    throw new Error("Breakpoints must start at zero with increasing integer minimums and decreasing positive integer frames.");
  return breakpoints;
}
function tierAt(breakpoints, value) {
  let i = 0;
  while (i + 1 < breakpoints.length && value >= breakpoints[i + 1].minimum) i++;
  const next = breakpoints[i + 1];
  return {
    index: i,
    minimum: breakpoints[i].minimum,
    frames: breakpoints[i].frames,
    nextMinimum: next?.minimum ?? null,
    gap: next ? next.minimum - value : null,
    last: !next
  };
}
function casting(skill) {
  const lightning = ["Lightning", "Chain Lightning"].includes(skill.skill);
  if (skill.charclass !== "sor" || !lightning && skill.skill !== "Fire Ball") {
    throw new Error("No default DPS timing for this skill. Supply timing with measured breakpoints.");
  }
  const thresholds = lightning ? [0, 7, 15, 23, 35, 52, 78, 117, 194] : [0, 9, 20, 37, 63, 105, 200];
  return { stat: "fcr", breakpoints: thresholds.map((minimum, i) => ({ minimum, frames: (lightning ? 19 : 13) - i })) };
}
function throughput(req, skill) {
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
  if (context?.skill && context.skill.toLowerCase() !== skill.skill.toLowerCase())
    throw new Error("Measured timing belongs to a different skill. Reconfirm the profile.");
  if (stat === "ias" && (!req.locked?.weapon || !req.locked.offhand)) {
    throw new Error('IAS timing requires fixed weapon and offhand slots. Use "empty" for an unused hand.');
  }
  if (stat === "ias" && context) {
    const hand = (slot) => {
      const exact = req.exactGear?.[slot];
      if (exact) return `${exact.id}|${exact.base}`;
      return req.locked?.[slot]?.toLowerCase() === "empty" ? "empty" : void 0;
    };
    for (const slot of ["weapon", "offhand"]) {
      const actual = hand(slot), recorded = context[slot];
      if (recorded && actual !== recorded)
        throw new Error(`Measured IAS timing uses different ${slot} hands. Reconfirm the profile for the current gear.`);
    }
  }
  if (!Number.isFinite(hitsPerCycle) || hitsPerCycle <= 0 || !Number.isFinite(hitChance) || hitChance <= 0 || hitChance > 1)
    throw new Error("Use positive hitsPerCycle and hitChance in (0, 1].");
  const rows = validateBreakpoints(breakpoints);
  const dps = (r) => r.damage * 25 * hitsPerCycle * hitChance / tierAt(rows, r.sheet[stat]).frames;
  return {
    column: stat === "ias" ? "item_fasterattackrate" : "item_fastercastrate",
    dps,
    report(r) {
      const tier = tierAt(rows, r.sheet[stat]);
      return {
        source: req.timing ? "User-supplied timing" : "D2R Sorceress estimate, unverified in Reimagined",
        stat,
        frames: tier.frames,
        cyclesPerSecond: 25 / tier.frames,
        hitsPerCycle,
        hitChance,
        nextBreakpoint: tier.nextMinimum,
        expectedDps: Math.round(dps(r) * 10) / 10,
        breakpoints: rows.map(({ minimum, frames }) => ({ minimum, frames }))
      };
    }
  };
}

// src/quest-rewards.ts
var QUEST_DIFFICULTIES = ["normal", "nightmare", "hell"];
var LEGACY_TIER_QUANTA = { skill: 4, attribute: 5, life: 20, resistance: 10 };
var rule = (id, label, effect, amount) => ({
  id,
  label,
  effect,
  amount,
  evidence: "model",
  source: "planner legacy per-tier credit; not attested against Reimagined quest data"
});
var REWARD_RULES = [
  rule("skill-1", "one earned skill point (first reward)", "skill", 1),
  rule("skill-2", "one earned skill point (second reward)", "skill", 1),
  rule("skill-3", "one earned skill point (third reward)", "skill", 1),
  rule("skill-4", "one earned skill point (fourth reward)", "skill", 1),
  rule("attribute-points", "the difficulty's attribute reward", "attribute", LEGACY_TIER_QUANTA.attribute),
  rule("max-life", "the difficulty's life reward", "life", LEGACY_TIER_QUANTA.life),
  rule("all-resistances", "the difficulty's resistance reward", "resistance", LEGACY_TIER_QUANTA.resistance)
];
var REWARD_RULE_BY_ID = new Map(REWARD_RULES.map((r) => [r.id, r]));
var FULL_TIER_IDS = REWARD_RULES.map((r) => r.id);
function isQuestDifficulty(value) {
  return typeof value === "string" && QUEST_DIFFICULTIES.includes(value);
}
function emptyCredit() {
  return { skillPoints: 0, attributePoints: 0, life: 0, resistances: 0, grants: [] };
}
var LEGACY_CREDIT = [0, 1, 2, 3].map((tiers) => Object.freeze({
  skillPoints: LEGACY_TIER_QUANTA.skill * tiers,
  attributePoints: LEGACY_TIER_QUANTA.attribute * tiers,
  life: LEGACY_TIER_QUANTA.life * tiers,
  resistances: LEGACY_TIER_QUANTA.resistance * tiers,
  grants: Object.freeze(tiers ? QUEST_DIFFICULTIES.slice(0, tiers).flatMap((tier) => FULL_TIER_IDS.map((id) => Object.freeze({
    tier,
    id,
    effect: REWARD_RULE_BY_ID.get(id).effect,
    amount: REWARD_RULE_BY_ID.get(id).amount
  }))) : [])
}));
function legacyCredit(tiers) {
  if (!Number.isInteger(tiers) || tiers < 0 || tiers > QUEST_DIFFICULTIES.length)
    throw new Error(`Quest tier credit must be an integer from 0 to ${QUEST_DIFFICULTIES.length}, got ${tiers}.`);
  return LEGACY_CREDIT[tiers];
}
function validateTier(tier, ids) {
  if (!isQuestDifficulty(tier)) throw new Error(`Unknown difficulty "${tier}" in the quest reward profile.`);
  if (!Array.isArray(ids)) throw new Error(`Quest rewards for ${tier} must be a list of reward ids.`);
  if (ids.length > REWARD_RULES.length)
    throw new Error(`Quest rewards for ${tier} list ${ids.length} rewards; a difficulty grants at most ${REWARD_RULES.length}.`);
  const seen = /* @__PURE__ */ new Set();
  for (const id of ids) {
    if (typeof id !== "string" || !REWARD_RULE_BY_ID.has(id))
      throw new Error(`Unknown quest reward "${String(id)}" in ${tier}; the supported rewards are ${REWARD_RULES.map((r) => r.id).join(", ")}.`);
    if (seen.has(id)) throw new Error(`Quest reward "${id}" is claimed twice in ${tier}.`);
    seen.add(id);
  }
  return { tier, ids: [...seen] };
}
function resolveRewards(earning) {
  for (const key of Object.keys(earning)) if (!isQuestDifficulty(key))
    throw new Error(`Unknown difficulty "${key}" in the quest reward profile.`);
  const credit = emptyCredit();
  const grants = [];
  for (const tier of QUEST_DIFFICULTIES) {
    const ids = earning[tier];
    if (ids === void 0) continue;
    const { tier: name, ids: accepted } = validateTier(tier, ids);
    for (const id of accepted) {
      const rule2 = REWARD_RULE_BY_ID.get(id);
      if (rule2.effect === "skill") credit.skillPoints += rule2.amount;
      else if (rule2.effect === "attribute") credit.attributePoints += rule2.amount;
      else if (rule2.effect === "life") credit.life += rule2.amount;
      else credit.resistances += rule2.amount;
      grants.push(Object.freeze({ tier: name, id, effect: rule2.effect, amount: rule2.amount }));
    }
  }
  return Object.freeze({ ...credit, grants: Object.freeze(grants) });
}
function questCreditOf(build) {
  return build.rewards ?? legacyCredit(build.questTiers);
}

// src/sim.ts
var ELEMS = ["phys", "fire", "cold", "ltng", "pois", "mag"];
var LONG = { phys: "", fire: "fire", cold: "cold", ltng: "light", pois: "poison", mag: "magic" };
var PASSIVE = { phys: "dmg", fire: "fire", cold: "cold", ltng: "ltng", pois: "pois", mag: "mag" };
var each = (f) => Object.fromEntries(ELEMS.map((e) => [e, f(e)]));
var MASTERY = each((e) => `passive_${PASSIVE[e]}_mastery`);
var PIERCE = each((e) => `passive_${PASSIVE[e]}_pierce`);
var EMIN = each((e) => LONG[e] + "mindam");
var EMAX = each((e) => LONG[e] + "maxdam");
var ATTR_PCT = Object.fromEntries(["strength", "dexterity", "vitality", "energy"].map((k) => [k, `item_${k}_percent`]));
var MODELED_STATS = /* @__PURE__ */ new Set([
  "strength",
  "dexterity",
  "vitality",
  "energy",
  ...Object.values(ATTR_PCT),
  "maxhp",
  "maxmana",
  "maxdamage",
  "mindamage",
  "maxdamage_percent",
  "pl_maxdamage_percent",
  "pl_mindamage_percent",
  "damagepercent",
  "damage_percent",
  "damageresist",
  "item_normaldamage",
  "item_deadlystrike",
  "passive_critical_strike",
  "item_crushingblow",
  "item_openwounds",
  "lifedrainmindam",
  "manadrainmindam",
  "fireresist",
  "coldresist",
  "lightresist",
  "poisonresist",
  "item_fastercastrate",
  "item_fasterattackrate",
  "item_fastergethitrate",
  "item_fastermovevelocity",
  "item_maxhp_percent",
  "item_maxmana_percent",
  "item_armor_percent",
  "item_magicbonus",
  "item_goldbonus",
  "item_addexperience",
  "item_demondamage_percent",
  "item_undeaddamage_percent",
  "item_cannotbefrozen",
  "passive_mastery_melee_crit",
  "passive_mastery_melee_dmg",
  "passive_mastery_throw_crit",
  "passive_mastery_throw_dmg",
  "item_allskills"
]);
var Keys = class {
  ids = /* @__PURE__ */ new Map();
  id(stat, param) {
    const k = param === void 0 ? stat : `${stat}:${param.toLowerCase()}`;
    let i = this.ids.get(k);
    if (i === void 0) {
      i = this.ids.size;
      this.ids.set(k, i);
    }
    return i;
  }
};
var rollOf = (m, r) => r === "min" ? m.min : r === "max" ? m.max : (m.min + m.max) / 2;
function toVec(d, keys, mods, level, roll) {
  const acc = /* @__PURE__ */ new Map();
  const add = (s2, v, p) => {
    const k = keys.id(s2, p);
    acc.set(k, (acc.get(k) ?? 0) + v);
  };
  for (const m of mods) {
    if (m.stat.startsWith("item_skillon") || m.stat === "item_charged_skill") continue;
    const v = rollOf(m, roll);
    if (m.perLevel) {
      const c = d.statCost.get(m.stat);
      const val = Math.floor(v * level / 2 ** num(c["op param"]));
      const target = c["op stat1"];
      add(c.op === "5" ? target === "maxdamage" ? "maxdamage_percent" : "item_armor_percent" : target, val);
    } else add(m.stat, m.stat.includes("skill") ? Math.floor(v) : v, m.param);
  }
  return [...acc];
}
var lev = (r, k, l) => {
  if (l <= 0) return 0;
  const c = k.replace("Dam", "LevDam");
  const n = (i) => num(r[(k.startsWith("E") ? k + "Lev" : c) + i]);
  return num(r[k]) + Math.min(l - 1, 7) * n(1) + clamp(l - 8, 0, 8) * n(2) + clamp(l - 16, 0, 6) * n(3) + clamp(l - 22, 0, 6) * n(4) + Math.max(l - 28, 0) * n(5);
};
var clamp = (v, a2, b) => Math.max(a2, Math.min(b, v));
var labels = /* @__PURE__ */ new Map();
function labelled(s2, re) {
  let m = labels.get(re);
  if (!m) labels.set(re, m = /* @__PURE__ */ new WeakMap());
  let v = m.get(s2);
  if (v === void 0) m.set(s2, v = findLabel(s2, re) ?? "");
  return v || void 0;
}
function findLabel(s2, re) {
  for (let i = 1; i <= 7; i++) if (re.test((s2[`*calc${i} desc`] ?? "").replace(/^"/, "").trim())) return s2[`calc${i}`];
  return void 0;
}
var FLAT = /^Flat Damage$/i;
var CONV = /Damage Dealt as Elemental|dmg converted to elemental/i;
var DMG_PCT = /^(Damage %|Damage Scaling plus Synergy|% Damage Synergy|%Dmg Phys Increased)$/i;
var TOK = /* @__PURE__ */ new Map();
var classify = (t) => /^ln\d\d$/.test(t) ? "ln" : /^dm\d\d$/.test(t) ? "dm" : /^(par\d|pa\d\d)$/.test(t) ? "par" : /^(clc|ast|pst)\d$/.test(t) ? t.slice(0, 3) : /^(enma|exma|enms|exms|edmn|edmx|edns|edxs)$/.test(t) ? "elem" : t === "pnma" || t === "pxma" ? "phys" : t;
var Sim = class {
  d;
  b;
  keys;
  skill;
  isWeapon;
  char;
  passives;
  penalty;
  K = /* @__PURE__ */ new Map();
  treeSkills;
  auraIds = [];
  constructor(d, b, keys, skill) {
    this.d = d;
    this.b = b;
    this.keys = keys;
    this.skill = skill;
    this.isWeapon = num(skill.SrcDam) > 0;
    this.char = d.table("charstats").find((r) => r.class === CLASS_NAMES[b.cls]);
    this.treeSkills = [...d.skills.values()].filter((s2) => s2.charclass === b.cls);
    this.passives = this.treeSkills.filter((s2) => s2.passive === "1").map((row) => ({
      row,
      type: row.passiveitype,
      stats: Array.from({ length: 14 }, (_, i) => [row[`passivestat${i + 1}`], row[`passivecalc${i + 1}`]]).filter((x) => x[0])
    }));
    this.penalty = num(d.table("difficultylevels").find((r) => r.Name?.toLowerCase() === b.difficulty)?.ResistPenalty);
  }
  /** Call once all gear is in the registry. */
  bindAuras() {
    this.auraIds = [];
    for (const [k, id] of this.keys.ids) if (k.startsWith("item_aura:")) {
      const row = this.d.skill(k.slice(10));
      if (row) this.auraIds.push({ id, row });
    }
  }
  k(s2) {
    let v = this.K.get(s2);
    if (v === void 0) {
      v = this.keys.id(s2);
      this.K.set(s2, v);
    }
    return v;
  }
  /** Effective level with gear. Plus-skills only count once you have a point or an item grants the skill. */
  effLevel(s2, S) {
    let c = this.skillCols.get(s2);
    if (!c) {
      const n = s2.skill.toLowerCase();
      c = [`item_nonclassskill:${n}`, `item_singleskill:${n}`, "item_allskills", `item_addclassskills:${this.b.cls}`, `item_addskill_tab:${this.d.skillTab(s2)}`, `item_elemskill:${s2.EType ?? "none"}`].map((x) => this.keys.id(x));
      this.skillCols.set(s2, c);
    }
    const hard = this.b.points.get(s2.skill) ?? 0, o = S[c[0]] ?? 0;
    if (s2.charclass !== this.b.cls) return o;
    const single = (S[c[1]] ?? 0) + Math.min(3, o);
    if (!hard && !single) return 0;
    return Math.floor(hard + single + S[c[2]] + S[c[3]] + S[c[4]] + S[c[5]]);
  }
  skillCols = /* @__PURE__ */ new Map();
  ctx(s2, S, lvl = this.effLevel(s2, S), blvl = this.b.points.get(s2.skill) ?? 0, depth = 0) {
    if (depth > 12) throw new Error(`Formula loop at ${s2.skill}`);
    const par = (d) => num(s2[`Param${d}`]);
    const pair = (t) => {
      const a2 = t[2], z = t[3];
      return [par(a2), par(a2 === "9" && z === "1" ? "10" : z)];
    };
    const run2 = (f) => compile(f)(c);
    const key = (t) => {
      let v = TOK.get(t);
      if (!v) {
        v = classify(t);
        TOK.set(t, v);
      }
      return v;
    };
    const c = {
      tok: (t) => {
        if (t === "lvl") return lvl;
        if (t === "blvl") return blvl;
        if (t === "ulvl") return this.b.level;
        switch (key(t)) {
          case "ln": {
            const [a2, b] = pair(t);
            return a2 + (lvl - 1) * b;
          }
          case "dm": {
            const [a2, b] = pair(t);
            return lvl > 0 ? a2 + Math.trunc((b - a2) * Math.trunc(110 * lvl / (lvl + 6)) / 100) : 0;
          }
          case "par":
            return par(t.slice(t.startsWith("par") ? 3 : 2));
          case "clc":
            return run2(s2[`calc${t[3]}`]);
          case "ast":
            return run2(s2[`aurastatcalc${t[3]}`]);
          case "pst":
            return run2(s2[`passivecalc${t[3]}`]);
          case "toht":
            return num(s2.ToHit) + (lvl - 1) * num(s2.LevToHit);
          case "elem": {
            const k = /^(enma|enms|edmn|edns)$/.test(t) ? "EMin" : "EMax";
            const v = lev(s2, k, lvl) * (100 + run2(s2.EDmgSymPerCalc)) / 100 * 2 ** num(s2.HitShift);
            return Math.trunc(/s$/.test(t) ? v : v / 256);
          }
          case "phys":
            return Math.trunc(lev(s2, t === "pnma" ? "MinDam" : "MaxDam", lvl) * (100 + run2(s2.DmgSymPerCalc)) / 100 * 2 ** (num(s2.HitShift) - 8));
          case "edln":
            return this.frames(s2, lvl);
        }
        throw new Error(`Unknown token "${t}" in ${s2.skill}`);
      },
      skill: (n, t) => {
        const o = this.d.skill(n);
        if (!o) return 0;
        const ob = this.b.points.get(o.skill) ?? 0;
        return t === "blvl" ? ob : this.ctx(o, S, this.effLevel(o, S), ob, depth + 1).tok(t);
      },
      stat: (n) => n === "energy" ? S[this.k("energy")] + num(this.char.int) + (this.b.spare === "energy" ? this.lastSpare : 0) : S[this.k(n)] ?? 0
    };
    return c;
  }
  lastSpare = 0;
  frames(s2, l) {
    return num(s2.ELen) + clamp(l - 1, 0, 7) * num(s2.ELevLen1) + clamp(l - 8, 0, 8) * num(s2.ELevLen2) + Math.max(l - 16, 0) * num(s2.ELevLen3);
  }
  run(S0, w, reqStr, reqDex, trace) {
    const S = S0, b = this.b, ch = this.char, g = (s3) => S[this.k(s3)] ?? 0;
    const q = questCreditOf(b);
    const pts = (b.level - 1) * num(ch.StatPerLevel) + q.attributePoints;
    const need = (req, base, gear, pct2) => Math.max(0, Math.ceil(req / (1 + pct2 / 100) - num(base) - gear));
    const aStr = need(reqStr, ch.str, g("strength"), g("item_strength_percent"));
    const aDex = need(reqDex, ch.dex, g("dexterity"), g("item_dexterity_percent"));
    const spare = pts - aStr - aDex, sp = Math.max(0, spare);
    this.lastSpare = sp;
    const attr = (base, k, extra2) => Math.floor((num(base) + g(k) + extra2 + (b.spare === k ? sp : 0)) * (1 + g(ATTR_PCT[k]) / 100));
    const str = attr(ch.str, "strength", aStr), dex = attr(ch.dex, "dexterity", aDex), vit = attr(ch.vit, "vitality", 0), ene = attr(ch.int, "energy", 0);
    const extra = /* @__PURE__ */ new Map();
    const plus = (s3, v) => extra.set(s3, (extra.get(s3) ?? 0) + v);
    const get = (s3) => g(s3) + (extra.get(s3) ?? 0);
    for (const p of this.passives) {
      if (p.type && !(w && w.types.has(p.type))) continue;
      const l2 = this.effLevel(p.row, S);
      if (l2 <= 0) continue;
      const c2 = this.ctx(p.row, S, l2);
      for (const [st, f] of p.stats) plus(st, compile(f)(c2));
    }
    let curse = 0;
    for (const { id, row } of this.auraIds) {
      const l2 = Math.floor(S[id] ?? 0);
      if (l2 <= 0) continue;
      const c2 = this.ctx(row, S, l2, this.b.points.get(row.skill) ?? 0);
      const isConviction = row.skill === "Conviction";
      for (let i = 1; i <= 6; i++) {
        const st = row[`aurastat${i}`];
        if (!st) continue;
        const v = compile(row[`aurastatcalc${i}`])(c2);
        if (isConviction) {
          if (st === "fireresist") curse = Math.max(curse, -v);
        } else if (["damagepercent", "fireresist", "coldresist", "lightresist"].includes(st)) plus(st, v);
      }
      if (/^Holy (Fire|Shock|Freeze)$/.test(row.skill)) for (let i = 1; i <= 2; i++) plus(row[`passivestat${i}`], compile(row[`passivecalc${i}`])(c2));
      if (row.skill === "Fanaticism") plus("damagepercent", compile(row.passivecalc1)(c2));
    }
    const s2 = this.skill, l = this.effLevel(s2, S);
    const by = {};
    const add = (e, a2, z) => {
      if (z > 0) {
        const c2 = by[e] ?? [0, 0];
        by[e] = [c2[0] + a2, c2[1] + z];
      }
    };
    const c = this.ctx(s2, S, l);
    let crit = 0;
    if (l > 0) {
      const hs = 2 ** (num(s2.HitShift) - 8), et = s2.EType && ELEMS.includes(s2.EType) ? s2.EType : void 0;
      const mastery = (e) => 1 + get(MASTERY[e]) / 100;
      const pSym = 1 + compile(s2.DmgSymPerCalc)(c) / 100;
      add("phys", lev(s2, "MinDam", l) * pSym * hs, lev(s2, "MaxDam", l) * pSym * hs);
      if (et) {
        const eSym = (1 + compile(s2.EDmgSymPerCalc)(c) / 100) * hs * (et === "phys" ? 1 : mastery(et));
        const t = et === "pois" ? this.frames(s2, l) * (1 + compile(s2.ELenSymPerCalc)(c) / 100) : 1;
        add(et, lev(s2, "EMin", l) * eSym * t, lev(s2, "EMax", l) * eSym * t);
      }
      if (this.isWeapon && w) {
        const src = num(s2.SrcDam) / 128, B = w.base;
        const thrown = B.minmisdam && [s2.itypea1, s2.itypea2].some((t) => t && ["thro", "jave", "ajav", "tkni", "taxe"].includes(t));
        const k = thrown ? "misdam" : w.twoHanded ? "2handdam" : "dam";
        const raw = (m) => num(k === "misdam" ? B[`${m}misdam`] : k === "2handdam" ? B[`2hand${m}dam`] : B[`${m}dam`]) * (w.ethereal ? 1.5 : 1);
        const vs = b.versus === "demon" ? get("item_demondamage_percent") : b.versus === "undead" ? get("item_undeaddamage_percent") : 0;
        const flat = compile(labelled(s2, FLAT))(c);
        const pct2 = get("damage_percent") + get("damagepercent") + get("passive_mastery_melee_dmg") + (thrown ? get("passive_mastery_throw_dmg") : 0) + vs + (str * num(B.StrBonus) + dex * num(B.DexBonus)) / 100 + compile(labelled(s2, DMG_PCT))(c);
        let mn = Math.floor(raw("min") * (1 + w.ed / 100)) + get("mindamage") + get("item_normaldamage") + flat;
        let mx = Math.floor(raw("max") * (1 + (w.ed + w.maxEd) / 100)) + get("maxdamage") + get("item_normaldamage") + flat;
        mx = Math.max(mx, mn + 1);
        mn *= Math.max(0, 1 + (pct2 + get("pl_mindamage_percent")) / 100) * src;
        mx *= Math.max(0, 1 + (pct2 + get("pl_maxdamage_percent")) / 100) * src;
        const conv = et ? clamp(compile(labelled(s2, CONV))(c), 0, 100) / 100 : 0;
        if (conv && et) add(et, mn * conv, mx * conv);
        add("phys", mn * (1 - conv), mx * (1 - conv));
        for (const e of ["fire", "cold", "ltng", "mag"]) add(e, get(EMIN[e]) * src * mastery(e), get(EMAX[e]) * src * mastery(e));
        crit = 1 - (1 - clamp(get("item_deadlystrike") / 100, 0, 1)) * (1 - clamp((get("passive_critical_strike") + get("passive_mastery_melee_crit") + (thrown ? get("passive_mastery_throw_crit") : 0)) / 100, 0, 1));
      }
    }
    const flock = s2.skill === "Raven" && l > 0 ? { count: compile(s2.petmax)(c), hits: compile(s2.calc3)(c), pierce: compile(s2.passivecalc4)(c) } : void 0;
    if (trace) {
      trace.skillLevel = l;
      trace.crit = crit;
      trace.mastery = {};
      if (l > 0) {
        trace.synergyPhysical = 1 + compile(s2.DmgSymPerCalc)(c) / 100;
        trace.synergyElemental = 1 + compile(s2.EDmgSymPerCalc)(c) / 100;
        for (const e of ELEMS) if (by[e]) trace.mastery[e] = 1 + get(MASTERY[e]) / 100;
      }
      if (this.isWeapon && w) {
        const B = w.base;
        const thrown = B.minmisdam && [s2.itypea1, s2.itypea2].some((t) => t && ["thro", "jave", "ajav", "tkni", "taxe"].includes(t));
        const vs = b.versus === "demon" ? get("item_demondamage_percent") : b.versus === "undead" ? get("item_undeaddamage_percent") : 0;
        trace.weaponDamagePct = get("damage_percent") + get("damagepercent") + get("passive_mastery_melee_dmg") + (thrown ? get("passive_mastery_throw_dmg") : 0) + vs + (str * num(B.StrBonus) + dex * num(B.DexBonus)) / 100 + compile(labelled(s2, DMG_PCT))(c);
        trace.flatDamage = compile(labelled(s2, FLAT))(c);
      }
      trace.elements = {};
      if (flock) trace.flock = flock;
    }
    let damage = 0;
    for (const e of ELEMS) {
      const r = by[e];
      if (!r) continue;
      let res2 = b.enemyRes[e] ?? 0;
      const resBefore = res2;
      const aura = e === "fire" || e === "cold" || e === "ltng" ? curse : 0;
      const steps = [];
      const push = (st) => {
        if (trace) steps.push(st);
      };
      push({ kind: "base", supported: true, to: resBefore });
      if (res2 >= 100) {
        if (!b.sundered) {
          if (aura > 0) {
            const after = Math.max(res2 - aura / 5, 0);
            push({ kind: "curse", supported: true, from: res2, to: after, amount: aura / 5 });
            res2 = after;
          }
        } else {
          push({ kind: "sunder", supported: true, from: res2, to: 95 });
          res2 = 95;
        }
        if (res2 >= 100) {
          push({ kind: "immunity", supported: true, from: resBefore, to: res2 });
          push({ kind: "pierce", supported: false, reason: "Immunity blocks gear pierce" });
          push({ kind: "expected", supported: true, to: 0 });
          if (trace) trace.elements[e] = { min: r[0], max: r[1], average: (r[0] + r[1]) / 2, resBefore, resAfter: res2, pierce: 0, critFactor: 1, expected: 0, immune: true, steps, aura, sundered: b.sundered, unsupported: steps.filter((st) => !st.supported).map((st) => ({ step: st.kind, reason: st.reason ?? "" })) };
          continue;
        }
      }
      const pierce = flock ? e === "phys" ? flock.pierce : 0 : get(PIERCE[e]);
      const preReduction = res2;
      res2 = Math.max(-100, res2 - aura - pierce);
      if (aura > 0) push({ kind: "curse", supported: true, from: preReduction, to: preReduction - aura, amount: aura });
      if (pierce !== 0) push({ kind: "pierce", supported: true, from: aura > 0 ? preReduction - aura : preReduction, to: res2, amount: pierce });
      const critFactor = e === "phys" ? 1 + crit : 1;
      if (critFactor !== 1) push({ kind: "crit", supported: true, amount: critFactor });
      const expected = (r[0] + r[1]) / 2 * (1 - res2 / 100) * critFactor;
      push({ kind: "expected", supported: true, to: expected });
      if (trace) trace.elements[e] = { min: r[0], max: r[1], average: (r[0] + r[1]) / 2, resBefore, resAfter: res2, pierce, critFactor, expected, steps, aura, sundered: b.sundered, unsupported: steps.filter((st) => !st.supported).map((st) => ({ step: st.kind, reason: st.reason ?? "" })) };
      damage += expected;
    }
    if (flock) damage *= flock.count;
    if (trace) trace.total = damage;
    const life = (num(ch.hpadd) + num(ch.vit) + (b.level - 1) * num(ch.LifePerLevel) / 4 + (vit - num(ch.vit)) * num(ch.LifePerVitality) / 4 + get("maxhp") + q.life) * (1 + get("item_maxhp_percent") / 100);
    const mana = (num(ch.int) + (b.level - 1) * num(ch.ManaPerLevel) / 4 + (ene - num(ch.int)) * num(ch.ManaPerMagic) / 4 + get("maxmana")) * (1 + get("item_maxmana_percent") / 100);
    const res = (n) => Math.min(get(n) + this.penalty + q.resistances, Math.min(95, 75 + get("max" + n)));
    return {
      damage,
      byElement: by,
      skillLevel: l,
      crit,
      ...flock ? { flock } : {},
      statPoints: { strength: aStr, dexterity: aDex, spare: sp, short: Math.max(0, -spare) },
      sheet: {
        life: Math.floor(life),
        mana: Math.floor(mana),
        strength: str,
        dexterity: dex,
        vitality: vit,
        energy: ene,
        fireRes: res("fireresist"),
        coldRes: res("coldresist"),
        lightRes: res("lightresist"),
        poisonRes: res("poisonresist"),
        fcr: get("item_fastercastrate"),
        ias: get("item_fasterattackrate"),
        fhr: get("item_fastergethitrate"),
        frw: get("item_fastermovevelocity"),
        mf: get("item_magicbonus"),
        gf: get("item_goldbonus"),
        xp: get("item_addexperience"),
        lifeSteal: get("lifedrainmindam"),
        manaSteal: get("manadrainmindam"),
        damageReduction: get("damageresist"),
        cannotBeFrozen: get("item_cannotbefrozen") > 0 ? 1 : 0,
        allSkills: get("item_allskills"),
        crushingBlow: get("item_crushingblow"),
        openWounds: get("item_openwounds")
      }
    };
  }
  /** Skills whose hard points feed this skill's damage, found by reading its formulas. */
  synergies() {
    const out = /* @__PURE__ */ new Set(), seen = /* @__PURE__ */ new Set();
    const walk = (f, self = this.skill) => {
      if (!f || seen.has(self.skill + f)) return;
      seen.add(self.skill + f);
      for (const m of f.matchAll(/skill\('([^']+)'\.(\w+)\)/g)) {
        const o = this.d.skill(m[1]);
        if (!o) continue;
        const cl = /^clc(\d)$/.exec(m[2]);
        if (cl) walk(o[`calc${cl[1]}`], o);
        else if (m[2] === "blvl" || m[2] === "lvl") out.add(o.skill);
      }
      for (const m of f.matchAll(/(?<!\.)\bclc(\d)\b/g)) walk(self[`calc${m[1]}`], self);
    };
    walk(this.skill.DmgSymPerCalc);
    walk(this.skill.EDmgSymPerCalc);
    walk(this.skill.ELenSymPerCalc);
    walk(labelled(this.skill, DMG_PCT));
    out.delete(this.skill.skill);
    return [...out].filter((n) => this.d.skill(n).charclass === this.b.cls);
  }
  prereqs(s2) {
    return [s2.reqskill1, s2.reqskill2, s2.reqskill3].filter(Boolean).map((n) => this.d.skill(n)).filter(Boolean);
  }
  get tree() {
    return this.treeSkills;
  }
};

// src/optimize.ts
var SLOTS = ["helm", "armor", "weapon", "offhand", "gloves", "belt", "boots", "amulet", "ring1", "ring2"];
function checkSlots(gear) {
  for (const [slot, item] of Object.entries(gear)) {
    if (!SLOTS.includes(slot)) throw new Error(`Unknown gear slot "${slot}".`);
    if (typeof item !== "string" || !item.trim()) throw new Error(`Specify an item or "empty" for ${slot}.`);
  }
}
var EMPTY = { name: "(empty)", vec: [], types: /* @__PURE__ */ new Set(), twoHanded: false, sockets: 0, apply: 1, reqStr: 0, reqDex: 0, ed: 0, maxEd: 0, eth: false, bonuses: [], levelReq: 0 };
function matchesRolls(exact, rolls = {}) {
  return !exact.rolls || Object.keys(rolls).length === Object.keys(exact.rolls).length && Object.entries(exact.rolls).every(([key, value]) => rolls[key] === value);
}
function socketRunes(gear) {
  const demand = /* @__PURE__ */ new Map();
  for (const c of gear) for (const code of c.looseFillers ?? (c.copyId ? [] : c.fixedFillers ?? [])) {
    if (code && /^r\d\d$/.test(code)) demand.set(code, (demand.get(code) ?? 0) + 1);
  }
  return demand;
}
var DIFF_SUFFIX = { normal: "", nightmare: "(N)", hell: "(H)" };
var RESIST_COLS = { phys: "ResDm", fire: "ResFi", cold: "ResCo", ltng: "ResLi", pois: "ResPo", mag: "ResMa" };
function resistsForRow(d, r, diff) {
  const x = DIFF_SUFFIX[diff];
  return Object.fromEntries(ELEMS.map((e) => [e, num(r[RESIST_COLS[e] + x])]));
}
function resolvedMonster(d, r) {
  return {
    id: r.Id,
    name: d.text(r.NameStr),
    resists: Object.fromEntries(Object.keys(DIFF_SUFFIX).map((diff) => [diff, resistsForRow(d, r, diff)]))
  };
}
function resolveMonster(d, ref) {
  if (typeof ref.monsterId === "string" && ref.monsterId.trim()) {
    const hits = d.table("monstats").filter((r) => r.Id === ref.monsterId);
    if (hits.length === 1) return { status: "resolved", monster: resolvedMonster(d, hits[0]) };
    if (hits.length > 1) {
      return { status: "ambiguous", query: ref.monsterId, matches: hits.map((r) => ({ id: r.Id, name: d.text(r.NameStr) })) };
    }
    return { status: "missing", monsterId: ref.monsterId, query: ref.monsterId };
  }
  if (typeof ref.monster !== "string" || !ref.monster.trim()) return { status: "missing" };
  const q = ref.monster.trim().toLowerCase();
  const byId = [], byIdFold = [], byName = [], bySubstring = [];
  for (const r of d.table("monstats")) {
    if (!r.Id) continue;
    if (r.Id === ref.monster.trim()) byId.push(r);
    else if (r.Id.toLowerCase() === q) byIdFold.push(r);
    else {
      const name = d.text(r.NameStr), folded = name.toLowerCase();
      if (folded === q) byName.push(r);
      else if (folded.includes(q)) bySubstring.push(r);
    }
  }
  for (const hits of [byId, byIdFold, byName, bySubstring]) {
    if (hits.length === 1) return { status: "resolved", monster: resolvedMonster(d, hits[0]) };
    if (hits.length > 1) {
      return { status: "ambiguous", query: ref.monster, matches: hits.map((r) => ({ id: r.Id, name: d.text(r.NameStr) })) };
    }
  }
  return { status: "missing", query: ref.monster };
}
var Optimizer = class {
  d;
  items;
  constructor(d, items) {
    this.d = d;
    this.items = items;
  }
  prepare(req) {
    const d = this.d, cls = parseClass(req.class);
    if (!Number.isInteger(req.level) || req.level < 1 || req.level > 99) throw new Error("level must be an integer from 1 to 99");
    const skill = d.findSkill(req.skill, cls);
    const t = req.target;
    const difficulty = t?.difficulty ?? req.difficulty ?? "hell", roll = req.roll ?? "avg";
    if (!["normal", "nightmare", "hell"].includes(difficulty)) throw new Error("Invalid difficulty");
    if (req.questsDone !== void 0 && typeof req.questsDone !== "boolean") throw new Error("questsDone must be boolean");
    let rewards;
    if (req.questRewards !== void 0) {
      if (req.questsDone === true) throw new Error("Quest reward modes conflict: an explicit quest reward profile cannot be combined with questsDone set to true. Set questsDone to false, or omit the profile for the legacy tier credit.");
      if (typeof req.questRewards !== "object" || req.questRewards === null || Array.isArray(req.questRewards)) throw new Error("questRewards must be an object naming earned reward ids per difficulty.");
      const earned = req.questRewards.earned ?? {};
      if (typeof earned !== "object" || earned === null || Array.isArray(earned)) throw new Error("questRewards.earned must name reward ids per difficulty.");
      rewards = resolveRewards(earned);
    }
    const enemyRes = { ...this.typicalResists(difficulty) };
    const monsterId = t ? t.kind === "monster" ? t.id : void 0 : req.monsterId;
    if (t?.kind === "monster" && !monsterId) throw new Error("Monster target requires an id.");
    if (monsterId) Object.assign(enemyRes, this.monsterResistsById(monsterId, difficulty).resists);
    else if (!t && req.monster) Object.assign(enemyRes, this.monsterResists(req.monster, difficulty).resists);
    const overrides = t ? t.enemyResist : req.enemyResist;
    for (const e of ELEMS) {
      const v = overrides?.[e] ?? overrides?.all;
      if (v !== void 0) enemyRes[e] = v;
    }
    const b = { cls, level: req.level, difficulty, points: /* @__PURE__ */ new Map(), questsDone: req.questsDone ?? true, questTiers: req.questRewards !== void 0 ? 0 : req.questsDone === false ? 0 : { normal: 1, nightmare: 2, hell: 3 }[difficulty], rewards, spare: req.spareStats ?? "vitality", enemyRes, sundered: t ? t.sundered ?? false : req.sundered ?? false, versus: t ? t.versus : req.versus };
    const keys = new Keys();
    const sim = new Sim(d, b, keys, skill);
    if (num(skill.reqlevel) > req.level) throw new Error(`${d.skillName(skill)} needs level ${skill.reqlevel}.`);
    const base = toVec(d, keys, [
      ...Object.entries(req.extraStats ?? {}).map(([k, v]) => {
        const [stat, param] = k.split(":");
        return { stat, param, min: v, max: v, code: "extra" };
      }),
      ...req.charmMods ?? [],
      ...req.mercenaryAuras ?? []
    ], req.level, roll);
    const runeCap = req.maxRune ? this.runeNumber(req.maxRune) : 99;
    const maxRune = (c) => !/^r\d\d$/.test(c) || +c.slice(1) <= runeCap;
    return { d, cls, skill, b, keys, sim, base, roll, maxRune };
  }
  runeNumber(n) {
    const g = [...this.d.gems.values()].find((x) => x.name.toLowerCase().replace(" rune", "") === n.trim().toLowerCase().replace(" rune", ""));
    if (!g || !/^r\d\d$/.test(g.code)) throw new Error(`Unknown rune "${n}"`);
    return +g.code.slice(1);
  }
  /** Resolve a monster by stable table Id. Missing IDs never fall back. */
  monsterResistsById(id, diff) {
    const r = resolveMonster(this.d, { monsterId: id });
    if (r.status === "resolved") return { id: r.monster.id, name: r.monster.name, resists: r.monster.resists[diff] };
    if (r.status === "ambiguous") {
      throw new Error(`Ambiguous monster id "${id}": matches multiple rows (${r.matches.map((m) => `${m.id} (${m.name})`).join(", ")}). Choose a specific monster id.`);
    }
    throw new Error(`No monster with id "${id}" in the current tables.`);
  }
  monsterResists(name, diff) {
    const r = resolveMonster(this.d, { monster: name });
    if (r.status === "resolved") return { id: r.monster.id, name: r.monster.name, resists: r.monster.resists[diff] };
    if (r.status === "ambiguous") {
      throw new Error(`Ambiguous monster "${name}": matches multiple rows (${r.matches.map((m) => `${m.id} (${m.name})`).join(", ")}). Choose a specific monster id.`);
    }
    throw new Error(`No monster matches "${name}".`);
  }
  /** Localized names shared by more than one picker-eligible row, in table order. */
  duplicateMonsterNames() {
    const counts = /* @__PURE__ */ new Map();
    for (const r of this.d.table("monstats")) {
      if (!r.Id || r.enabled !== "1" || r.killable !== "1" || r.npc === "1") continue;
      const name = this.d.text(r.NameStr);
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].filter(([, n]) => n > 1).map(([name]) => name);
  }
  /** Searchable monster projection for the planner picker. */
  monsterList(diff, query, limit = 50) {
    const x = { normal: "", nightmare: "(N)", hell: "(H)" }[diff];
    const c = { phys: "ResDm", fire: "ResFi", cold: "ResCo", ltng: "ResLi", pois: "ResPo", mag: "ResMa" };
    const q = query?.trim().toLowerCase();
    const out = [];
    for (const r of this.d.table("monstats")) {
      if (!r.Id || r.enabled !== "1" || r.killable !== "1" || r.npc === "1") continue;
      const name = this.d.text(r.NameStr);
      if (q && !name.toLowerCase().includes(q) && !r.Id.toLowerCase().includes(q)) continue;
      out.push({ id: r.Id, name, level: num(r["Level" + x]), resists: Object.fromEntries(ELEMS.map((e) => [e, num(r[c[e] + x])])) });
    }
    return out.slice(0, limit);
  }
  /** Average resistance of non-immune monsters at this difficulty, used when no target is given. */
  typicalResists(diff) {
    const x = { normal: "", nightmare: "(N)", hell: "(H)" }[diff];
    const rows = this.d.table("monstats").filter((r) => r.Id && r.enabled === "1" && r.killable === "1" && r.npc !== "1");
    const c = { phys: "ResDm", fire: "ResFi", cold: "ResCo", ltng: "ResLi", pois: "ResPo", mag: "ResMa" };
    return Object.fromEntries(ELEMS.map((e) => {
      const v = rows.map((r) => num(r[c[e] + x])).filter((n) => n < 100);
      return [e, Math.round(v.reduce((a2, n) => a2 + n, 0) / v.length)];
    }));
  }
  /** What the damage number leaves out for this particular skill. */
  caveats(s2) {
    const out = [];
    if (num(s2.SrcDam)) out.push("Per hit, before hit chance. Attack speed, crushing blow and open wounds are not in the damage number.");
    else out.push("Per hit or missile. Cast rate is not in the damage number, so set an fcr constraint for your breakpoint.");
    if (s2.summon) out.push("Summon or trap: this is the skill's own listed damage, not the minion's full attack.");
    if (s2.EType === "pois") out.push("Poison is total damage over the full duration.");
    if (s2.aura === "1") out.push("Aura: this is the damage per pulse.");
    if (/^(Smite|Shield Throw)$/.test(s2.skill)) out.push("Shield base damage is not included.");
    if (/kick|Dragon T/i.test(s2.skill)) out.push("Kick base damage is not included.");
    return out;
  }
  /** Detail view only: resolve one item/base without the search constraints. */
  candForDetail(p, it, base, rolls) {
    return this.cand(p, it, base, rolls);
  }
  skillAllows(skill, types) {
    const want = [skill.itypea1, skill.itypea2, skill.itypea3].filter(Boolean);
    const not = [skill.etypea1, skill.etypea2].filter(Boolean);
    return (!want.length || want.some((t) => types.has(t))) && !not.some((t) => types.has(t));
  }
  cand(p, it, base, rolls) {
    const { d, keys, roll, b } = p, isW = base._table === "weapons";
    const wearer = d.baseClass(base);
    if (wearer && wearer !== b.cls) return void 0;
    const twoHanded = base["2handed"] === "1" && !(base["1or2handed"] === "1" && b.cls === "bar");
    const apply = num(base.gemapplytype);
    let mods = applyRolls(it.mods, rolls);
    if (it.runes) mods = [...mods, ...it.runes.flatMap((r) => this.items.gemMods(r, apply))];
    const levelReq = Math.max(it.levelReq, num(base.levelreq));
    if (levelReq > b.level) return void 0;
    const sum = (s2) => mods.filter((m) => m.stat === s2).reduce((a2, m) => a2 + (roll === "min" ? m.min : roll === "max" ? m.max : (m.min + m.max) / 2), 0);
    const eth = sum("ethereal") > 0, ease = 1 + sum("item_req_percent") / 100;
    const all = toVec(d, keys, mods, b.level, roll);
    const kEd = keys.id("damage_percent"), kMax = keys.id("maxdamage_percent");
    const ed = isW ? all.find((x) => x[0] === kEd)?.[1] ?? 0 : 0, maxEd = isW ? all.find((x) => x[0] === kMax)?.[1] ?? 0 : 0;
    const vec = isW ? all.filter((x) => x[0] !== kEd && x[0] !== kMax) : all;
    const need = (r) => Math.max(0, Math.floor(num(r) * ease) - (eth ? 10 : 0));
    return {
      item: it,
      name: it.name,
      vec,
      base,
      types: d.baseTypes(base),
      twoHanded,
      apply,
      levelReq,
      eth,
      ed,
      maxEd,
      set: it.set,
      sockets: it.kind === "runeword" ? 0 : Math.min(6, Math.floor(sum("item_numsockets"))),
      reqStr: need(base.reqstr),
      reqDex: need(base.reqdex),
      bonuses: (it.setBonuses ?? []).map((x) => ({ need: x.need, vec: toVec(d, keys, x.mods, b.level, roll) }))
    };
  }
  candForCopy(p, it, base, copy) {
    const candidate = this.cand(p, it, base, copy.rolls);
    if (!candidate) return void 0;
    if (copy.fillers?.some((code) => code && num(this.d.bases.get(code)?.levelreq) > p.b.level)) return void 0;
    const fillers = resolveFillers({ id: it.id, base: base.code, ...copy.fillers ? { fillers: copy.fillers } : {} }, candidate.sockets, p.b.level, this.d.gems, this.d.bases, !!it.runes);
    return { ...candidate, copyId: copy.id, ownedRolls: copy.rolls, fixedSockets: candidate.sockets, fixedFillers: fillers, sockets: 0 };
  }
  exactSockets(match, row, exact, level, slot, stock) {
    const installed = row.fixedFillers ?? [];
    const fillers = row.copyId && exact.fillers === void 0 && exact.filler === void 0 ? installed : resolveFillers(exact, match.sockets, level, this.d.gems, this.d.bases, !!match.item?.runes);
    if (installed.some((f, i) => f !== null && fillers[i] !== f))
      throw new Error(`Installed sockets on owned copy ${row.copyId} cannot be changed in an equipment preview.`);
    const looseFillers = fillers.map((f, i) => installed[i] ? null : f);
    if (stock) {
      for (const f of looseFillers) if (f && !/^r\d\d$/.test(f))
        throw new Error(`Socket gem "${f}" in ${slot} is not tracked by inventory. Use runes or remove the inventory restriction.`);
    }
    return {
      ...match,
      copyId: row.copyId ?? exact.copyId,
      ownedRolls: row.ownedRolls ?? exact.rolls,
      fixedSockets: match.sockets,
      fixedFillers: fillers,
      looseFillers,
      sockets: 0
    };
  }
  mercenaryCandidates(p, req, stock) {
    const merc = req.mercenary;
    if (!merc?.gear) return [];
    const variant = mercenaryVariants(this.d).find((v) => v.id === merc.variant);
    if (!variant) throw new Error(`Unknown hireling variant "${merc.variant}".`);
    const wearer = { ...p, b: { ...p.b, level: merc.level } };
    const heroCopies = new Set(Object.values(req.exactGear ?? {}).map((e) => e.copyId));
    const mercCands = [];
    for (const [slot, entry] of Object.entries(merc.gear)) {
      if (!entry) continue;
      const verdict = mercenaryEligibility(this.d, this.items, variant, merc.level, slot, entry);
      if (!verdict.ok) throw new Error(`Invalid mercenary gear for ${verdict.reasons.join(" ")}`);
      const item = this.items.byId(entry.id);
      const base = this.d.bases.get(entry.base);
      const copies = stock?.copiesFor(item, base) ?? [];
      const copy = entry.copyId ? copies.find((c) => c.id === entry.copyId) : copies.find((c) => !heroCopies.has(c.id) && matchesRolls(entry, c.rolls) && (entry.fillers === void 0 && entry.filler === void 0 || !c.fillers?.some((f, i) => f && f !== (entry.fillers ? entry.fillers[i] : entry.filler))));
      if (stock?.exactCopies && entry.copyId && (!copy || !matchesRolls(entry, copy.rolls)))
        throw new Error(`Invalid mercenary copy or rolls for ${slot}.`);
      const match = this.cand(wearer, item, base, copy?.rolls ?? entry.rolls);
      const row = copy ? this.candForCopy(wearer, item, base, copy) : match;
      if (!match || !row) throw new Error(`Mercenary gear for ${slot} cannot be equipped at hireling level ${merc.level}.`);
      mercCands.push(this.exactSockets(match, row, entry, merc.level, slot, stock));
    }
    return mercCands;
  }
  /** Reserve fixed hireling gear from shared stock before hero candidates, so
   *  neither the hero nor a second slot can spend what the hireling is wearing. */
  reserveMercenary(p, req, stock) {
    const mercCands = this.mercenaryCandidates(p, req, stock);
    if (!stock || !mercCands.length) return;
    if (!stock.take(mercCands, socketRunes(mercCands)))
      throw new Error("Mercenary gear is not available in the shared stock; hero gear cannot reuse it.");
  }
  /** Planner upgrades: one-slot replacements against the exact current
   *  loadout, hard points and target. Other slots keep their exact copies;
   *  only the tested slot is released. Candidates are re-evaluated as exact
   *  gear so previews replay bit-for-bit. */
  upgradesExact(req) {
    const { exactGear, skillPoints, locks = [], upgradeOptions = {} } = req;
    const { slots: onlySlots, prices = {}, budget, limit = 10, source = "all" } = upgradeOptions;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("limit must be 1 to 50");
    if (onlySlots && onlySlots.some((s2) => !SLOTS.includes(s2))) throw new Error("Unknown upgrade slot.");
    const costs = new Map(Object.entries(prices).map(([k, v]) => [k.toLowerCase(), v]));
    if ([...costs.values(), budget ?? 0].some((v) => !Number.isFinite(v) || v < 0)) throw new Error("Prices and budget must be nonnegative numbers.");
    const p = this.prepare(req);
    const evalExact = (gear, inventory) => this.optimize({
      ...req,
      inventory,
      exactGear: gear,
      skillPoints,
      restarts: 0,
      kinds: [],
      locked: Object.fromEntries(SLOTS.map((s2) => [s2, gear[s2]?.id ?? "empty"]))
    });
    const metric = (r) => {
      const t = r.throughput;
      return t ? r.damageExact * 25 * t.hitsPerCycle * t.hitChance / t.frames : r.damageExact;
    };
    const baseline = evalExact(exactGear, req.inventory);
    const before = metric(baseline);
    const free = { ...req, exactGear: void 0, locked: void 0 };
    const stock = req.inventory && new Stock(req.inventory, this.items, (n) => this.runeNumber(n));
    const owned = stock && source !== "catalog" ? this.candidates(p, free, stock) : void 0;
    const catalog = source === "all" || source === "catalog" ? this.candidates(p, free, void 0, source === "catalog") : void 0;
    const fixedHands = req.timing?.stat === "ias";
    const sig = (eq) => eq ? `${eq.id}|${eq.base}|${eq.copyId ?? ""}|${(eq.fillers ?? (eq.filler ? [eq.filler] : [])).join(",")}|${JSON.stringify(eq.rolls ?? {})}` : "";
    const round2 = (v) => Math.round(v * 100) / 100;
    const recommendations = [];
    const rejected = [];
    for (const slot of SLOTS) {
      if (onlySlots && !onlySlots.includes(slot)) continue;
      if (locks.includes(slot)) continue;
      if (fixedHands && (slot === "weapon" || slot === "offhand")) continue;
      const seenCandidateKeys = /* @__PURE__ */ new Set();
      for (const c of [...owned?.[slot] ?? [], ...catalog?.[slot] ?? []]) {
        if (!c.item || !c.base) continue;
        const exact = {
          id: c.item.id,
          base: c.base.code ?? "",
          ...c.copyId ? { copyId: c.copyId } : {},
          ...c.ownedRolls ? { rolls: c.ownedRolls } : {},
          ...c.fixedFillers?.length ? { fillers: c.fixedFillers } : {}
        };
        const key = sig(exact);
        if (seenCandidateKeys.has(key)) continue;
        if (sig(exact) === sig(exactGear[slot])) continue;
        const cost = costs.get(c.name.toLowerCase());
        if (budget !== void 0 && (cost === void 0 || cost > budget)) continue;
        const fromStock = owned?.[slot].includes(c);
        let after;
        try {
          after = evalExact({ ...exactGear, [slot]: exact }, fromStock ? req.inventory : void 0);
        } catch {
          continue;
        }
        seenCandidateKeys.add(key);
        const used = after.inventoryUsed?.[after.gear.filter((g) => g.exact).findIndex((g) => g.slot === slot)];
        if ((source === "owned" || source === "craft") && used?.source !== source) continue;
        if (!after.feasible) {
          if (rejected.length < 5) rejected.push({ slot, item: c.name, reason: after.unmet?.join(" \xB7 ") || "infeasible" });
          continue;
        }
        const gain = metric(after) - before;
        if (round2(gain) <= 0) continue;
        const sheetChanges = Object.fromEntries(
          Object.entries(after.sheet).map(([k, v]) => [k, round2(v - baseline.sheet[k])]).filter(([, v]) => v !== 0)
        );
        recommendations.push({
          slot,
          replace: exactGear[slot]?.id ?? "(empty)",
          item: c.name,
          base: c.base.code,
          // Both sides of the swap, spelled out: what is worn now with its copy,
          // rolls and socket order, and what would replace it.
          replaceExact: exactGear[slot] ?? null,
          replaceName: exactGear[slot] ? this.items.all.find((i) => i.id === exactGear[slot].id)?.name ?? exactGear[slot].id : null,
          exact,
          after: round2(metric(after)),
          gain: round2(gain),
          rawGain: gain,
          percent: before > 0 ? round2(100 * gain / before) : null,
          // A bought word still shows its recipe: that is the socket order it arrives in.
          cost: cost ?? null,
          source: used?.source ?? "catalog",
          runes: (used?.runes ?? c.item.runes ?? []).map((code) => this.d.gems.get(code)?.name ?? code),
          fillers: exact.fillers ?? null,
          framesBefore: baseline.throughput?.frames,
          frames: after.throughput?.frames,
          sheetChanges
        });
      }
    }
    recommendations.sort((a2, b) => b.rawGain - a2.rawGain || (a2.cost ?? Infinity) - (b.cost ?? Infinity) || String(a2.item).localeCompare(String(b.item)) || String(a2.slot).localeCompare(String(b.slot)));
    for (const rec of recommendations) delete rec.rawGain;
    const shortages = [];
    if (stock && catalog && source !== "catalog") {
      for (const slot of SLOTS) {
        if (onlySlots && !onlySlots.includes(slot)) continue;
        let shown = 0;
        for (const c of catalog[slot] ?? []) {
          const word = c.item, runes = c.item?.runes;
          if (!word || !runes || !c.base) continue;
          if (owned?.[slot]?.some((o) => o.item?.id === word.id)) continue;
          const short = stock.craftShortage(word, this.items);
          if (short.base && short.missing.length === 0) continue;
          shortages.push({
            slot,
            item: c.name,
            missing: short.missing.map((m) => ({ rune: this.d.gems.get(m.code)?.name ?? m.code, count: m.count })),
            ...short.base ? {} : { base: `${c.base.code} with ${runes.length} sockets` }
          });
          if (++shown >= 2) break;
        }
        if (shortages.length >= 12) break;
      }
    }
    return { before: round2(before), baseline, recommendations: recommendations.slice(0, limit), rejected, shortages };
  }
  /** Sensible bases for a runeword: hardest-hitting for weapon skills, otherwise lightest and best defense. */
  bases(p, rw, all = false) {
    const n = rw.runes.length, ok = [...this.d.bases.values()].filter((b) => {
      if (num(b.gemsockets) < n || b.spawnable !== "1" || num(b.levelreq) > p.b.level || !this.items.fits(rw, b)) return false;
      const c = this.d.baseClass(b);
      if (c && c !== p.b.cls) return false;
      const t = this.d.itemTypes.get(b.type);
      return num(t?.MaxSockets3) >= n;
    });
    if (all) return ok;
    const groups = /* @__PURE__ */ new Map();
    for (const b of ok) {
      const s2 = this.items.slotOf(b);
      if (s2) {
        const g = s2 === "weapon" ? `${s2}:${b["2handed"] === "1"}:${this.skillAllows(p.skill, this.d.baseTypes(b))}` : s2;
        groups.set(g, [...groups.get(g) ?? [], b]);
      }
    }
    const out = /* @__PURE__ */ new Set();
    for (const g of groups.values()) {
      const by = (f, k) => [...g].sort((x, y) => f(y) - f(x)).slice(0, k).forEach((x) => out.add(x));
      by((b) => -(num(b.reqstr) + num(b.reqdex)), 1);
      if (g[0]._table === "weapons") {
        if (p.sim.isWeapon) by((b) => Math.max(num(b.mindam) + num(b.maxdam), num(b["2handmindam"]) + num(b["2handmaxdam"]), num(b.minmisdam) + num(b.maxmisdam)), 2);
      } else by((b) => num(b.maxac), 1);
    }
    return [...out];
  }
  candidates(p, req, stock, catalog = false) {
    const out = Object.fromEntries(SLOTS.map((s2) => [s2, []]));
    const ex = new Set((req.exclude ?? []).map((s2) => s2.toLowerCase()));
    const kinds = new Set(req.kinds ?? ["unique", "set", "runeword"]);
    if (req.locked) checkSlots(req.locked);
    const lockedNames = new Set(Object.values(req.locked ?? {}).map((s2) => s2.toLowerCase()));
    const exactIds = new Set(Object.values(req.exactGear ?? {}).map((item) => item.id));
    const dual = (t, two) => !two && (p.cls === "ass" ? t.has("h2h") : p.cls === "bar" ? t.has("weap") && !t.has("miss") : false);
    for (const it of this.items.all) {
      const isLocked = catalog || exactIds.has(it.id) || lockedNames.has(it.name.toLowerCase());
      if (!isLocked && (!kinds.has(it.kind) || ex.has(it.name.toLowerCase()) || it.runes && !it.runes.every(p.maxRune))) continue;
      if (it.kind !== "runeword" && !it.slot) continue;
      for (const base of it.kind === "runeword" ? stock ? stock.bases : this.bases(p, it, catalog || exactIds.has(it.id)) : [it.base]) {
        if (stock && (it.runes && !this.items.fits(it, base) || !stock.allows(it, base))) continue;
        const copies = stock?.copiesFor(it, base) ?? [];
        const variants = copies.map((copy) => this.candForCopy(p, it, base, copy));
        if (!copies.length || it.runes && stock?.consume([{ item: it, base }]))
          variants.push(this.cand(p, it, base));
        for (const c of variants) {
          if (stock && c && !c.copyId) {
            c.fixedSockets ??= c.sockets;
            c.sockets = 0;
          }
          if (!c || !isLocked && base._table === "weapons" && !this.skillAllows(p.skill, c.types) && !p.skill.itypea1?.includes("sh")) continue;
          const slot = it.slot ?? this.items.slotOf(base);
          if (slot === "ring") {
            out.ring1.push(c);
            out.ring2.push(c);
          } else {
            out[slot].push(c);
            if (slot === "weapon" && dual(c.types, c.twoHanded)) out.offhand.push(c);
          }
        }
      }
    }
    for (const s2 of SLOTS) {
      const exact = req.exactGear?.[s2];
      if (exact) {
        const matches = out[s2].filter((c) => c.item?.id === exact.id && c.base?.code === exact.base);
        const row = stock?.exactCopies ? matches.find((c) => (!exact.copyId || c.copyId === exact.copyId) && (!c.copyId || matchesRolls(exact, c.ownedRolls))) : matches[0];
        if (!row) throw new Error(`Invalid item or base for ${s2}. Check level, class, copy, rolls and inventory.`);
        const match = this.cand(p, row.item, row.base, exact.rolls ?? row.ownedRolls);
        out[s2] = [this.exactSockets(match, row, exact, p.b.level, s2, stock)];
        continue;
      }
      const want = req.locked?.[s2];
      if (want) {
        if (want.toLowerCase() === "empty") {
          out[s2] = [EMPTY];
          continue;
        }
        const q = want.toLowerCase(), hit = out[s2].filter((c) => c.name.toLowerCase() === q);
        if (!hit.length) throw new Error(`Locked item "${want}" can't go in ${s2} for this character (check the name, class, level and inventory).`);
        out[s2] = hit;
      } else out[s2].unshift(EMPTY);
    }
    return out;
  }
  // Manual gear edits are legal even before a primary or its prerequisites are chosen.
  validateEquipment(character, level, roll, exactGear, inventory, mercenary) {
    const cls = parseClass(character);
    const skill = [...this.d.skills.values()].find((s2) => s2.charclass === cls && num(s2.reqlevel, 1) <= level);
    const req = { class: character, level, roll, exactGear, skill: skill.skill, kinds: [], mercenary };
    const stock = inventory && new Stock(inventory, this.items, (n) => this.runeNumber(n));
    const prepared = this.prepare(req);
    this.reserveMercenary(prepared, req, stock);
    const choices = this.candidates(prepared, req, stock);
    if (!stock) return;
    const gear = SLOTS.map((slot) => choices[slot][0]);
    if (!stock.take(gear, socketRunes(gear)))
      throw new Error("Insufficient inventory. Check item copies and runes shared between sockets and recipes.");
    return stock;
  }
  budget(b) {
    return b.level - 1 + questCreditOf(b).skillPoints;
  }
  cap(b, skill) {
    return Math.max(0, Math.min(num(skill.maxlvl, 20), b.level - num(skill.reqlevel) + 1));
  }
  /** Collect the full prerequisite tree once per skill, in dependency order. */
  prerequisites(skill) {
    const active = /* @__PURE__ */ new Set(), done = /* @__PURE__ */ new Set();
    const visit = (s2) => {
      if (active.has(s2)) throw new Error(`Cyclic prerequisite in skill data for ${s2.skill}`);
      if (done.has(s2)) return;
      active.add(s2);
      for (const name of [s2.reqskill1, s2.reqskill2, s2.reqskill3]) {
        if (!name) continue;
        const r = this.d.skill(name);
        if (!r || r.charclass !== skill.charclass) throw new Error(`Invalid prerequisite ${name} in skill data for ${s2.skill}`);
        visit(r);
      }
      active.delete(s2);
      done.add(s2);
    };
    visit(skill);
    done.delete(skill);
    return [...done];
  }
  validatePoints(b, main) {
    let spent2 = 0;
    for (const [key, count] of b.points) {
      const skill = this.d.skill(key);
      if (!skill || skill.charclass !== b.cls) throw new Error(`Invalid skill for ${b.cls}: ${key}`);
      const name = this.d.skillName(skill), limit = this.cap(b, skill);
      if (!Number.isInteger(count) || count < 0) throw new Error(`${name} hard points must be a nonnegative integer.`);
      if (!count) continue;
      if (count > limit) throw new Error(`${name} hard point limit at level ${b.level} is ${limit}, got ${count}.`);
      for (const r of this.prerequisites(skill)) {
        if ((b.points.get(r.skill) ?? 0) <= 0) throw new Error(`${name} requires a hard point in ${this.d.skillName(r)}.`);
      }
      spent2 += count;
    }
    if (!b.points.get(main.skill)) throw new Error(`skillPoints must include a hard point in ${this.d.skillName(main)}.`);
    const budget = this.budget(b);
    if (spent2 > budget) throw new Error(`Spent ${spent2} skill points with only ${budget} available.`);
    return budget - spent2;
  }
  reservation(req) {
    const p = this.prepare(req), points = this.floors(p, req.minimumSkillPoints);
    return { total: this.budget(p.b), reserved: spent(points), points: Object.fromEntries(points) };
  }
  floors(p, minimum) {
    const plan = /* @__PURE__ */ new Map(), seen = /* @__PURE__ */ new Set();
    const include = (row, n) => {
      if (n > this.cap(p.b, row)) throw new Error(`${this.d.skillName(row)} needs level ${row.reqlevel ?? 1} and allows ${this.cap(p.b, row)} ranks at this level.`);
      plan.set(row.skill, Math.max(plan.get(row.skill) ?? 0, n));
      for (const r of this.prerequisites(row)) {
        if (this.cap(p.b, r) < 1) throw new Error(`${row.skill} requires ${r.skill} at level ${r.reqlevel}.`);
        if (!plan.has(r.skill)) plan.set(r.skill, 1);
      }
    };
    include(p.skill, 1);
    if (minimum !== void 0 && (!minimum || typeof minimum !== "object" || Array.isArray(minimum))) throw new Error("Invalid minimumSkillPoints.");
    for (const [name, n] of Object.entries(minimum ?? {})) {
      const row = this.d.findSkill(name, p.cls);
      if (![row.skill, this.d.skillName(row)].some((k) => k.toLowerCase() === name.trim().toLowerCase()) || seen.has(row.skill) || !Number.isInteger(n) || n < 0) throw new Error(`Invalid or duplicate minimum for ${name}.`);
      seen.add(row.skill);
      if (n) include(row, n);
    }
    if (spent(plan) > this.budget(p.b)) throw new Error(`Priorities need ${spent(plan)} skill points with ${this.budget(p.b)} available.`);
    return plan;
  }
  /** Puts skill points where they add the most damage, assuming +5 skills and a typical weapon. */
  autoPoints(p, cands, first) {
    const { sim, b, keys } = p, S = new Float64Array(2e3);
    S[keys.id("item_allskills")] = 5;
    let w;
    if (sim.isWeapon) {
      const c = cands.weapon.filter((x) => x.base && this.skillAllows(p.skill, x.types)).sort((x, y) => avgBase(y) - avgBase(x))[0];
      if (c) w = { base: c.base, types: c.types, twoHanded: c.twoHanded, ed: 200, maxEd: 0, ethereal: false };
    }
    let left = this.budget(b);
    const cap = (s2) => this.cap(b, s2);
    const cost = (s2, plan) => {
      for (const r of this.prerequisites(s2)) {
        if (cap(r) < 1) return false;
        if (!b.points.has(r.skill)) plan.set(r.skill, 1);
      }
      return true;
    };
    const pool = [p.skill, ...sim.synergies().map((n) => this.d.skill(n)), ...sim.tree.filter((s2) => s2.passive === "1")];
    const dmg = () => sim.run(S, w, 0, 0).damage;
    for (const [k, v] of first) {
      b.points.set(k, v);
      left -= v;
    }
    const primary = first.get(p.skill.skill);
    const more = Math.max(0, Math.min(left, cap(p.skill) - primary));
    b.points.set(p.skill.skill, primary + more);
    left -= more;
    for (let guard = 0; left > 0 && guard < 300; guard++) {
      const now = dmg();
      let best;
      for (const s2 of new Set(pool)) for (const step of [1, 5, 10]) {
        const have = b.points.get(s2.skill) ?? 0, plan = /* @__PURE__ */ new Map();
        if (have + step > cap(s2) || !cost(s2, plan)) continue;
        plan.set(s2.skill, have + step);
        const n = [...plan].reduce((a2, [k, v]) => a2 + v - (b.points.get(k) ?? 0), 0);
        if (n > left) continue;
        const old = new Map(b.points);
        for (const [k, v] of plan) b.points.set(k, v);
        const gain = (dmg() - now) / n;
        b.points.clear();
        for (const [k, v] of old) b.points.set(k, v);
        if (gain > 1e-9 && (!best || gain > best.gain)) best = { gain, plan, n };
      }
      if (!best) break;
      for (const [k, v] of best.plan) b.points.set(k, v);
      left -= best.n;
    }
  }
  optimize(req, upgrades) {
    if (req.exactGear) {
      const locked = { ...req.locked };
      for (const [slot, item] of Object.entries(req.exactGear)) {
        if (!SLOTS.includes(slot) || !item?.id || !item.base) throw new Error(`Invalid exact slot ${slot}`);
        locked[slot] = item.id;
      }
      req = { ...req, locked };
    }
    const t0 = Date.now(), p = this.prepare(req), { sim, b, keys } = p;
    const speed = throughput(req, p.skill);
    const metric = speed?.dps ?? ((r) => r.damage);
    const stock = req.inventory === void 0 ? void 0 : new Stock(req.inventory, this.items, (n) => this.runeNumber(n));
    this.reserveMercenary(p, req, stock);
    const cands = this.candidates(p, req, stock);
    const swaps = upgrades && this.candidates(p, { ...req, locked: void 0 }, stock);
    if (req.timing?.stat === "ias" && (cands.weapon.length !== 1 || cands.offhand.length !== 1))
      throw new Error("IAS timing requires unambiguous weapon and offhand bases.");
    if (req.minimumSkillPoints !== void 0 && req.skillPoints !== void 0)
      throw new Error("Use either skillPoints or minimumSkillPoints, never both.");
    const floors = req.skillPoints === void 0 ? this.floors(p, req.minimumSkillPoints) : void 0;
    if (floors) this.autoPoints(p, cands, floors);
    else {
      if (!req.skillPoints || typeof req.skillPoints !== "object" || Array.isArray(req.skillPoints)) {
        throw new Error("skillPoints must map skill names to hard point counts.");
      }
      for (const [name, count] of Object.entries(req.skillPoints)) {
        if (!name.trim()) throw new Error("Expected a skill name in skillPoints.");
        const key = this.d.findSkill(name, p.cls).skill;
        if (b.points.has(key)) throw new Error(`Duplicate skill allocation for ${key}.`);
        b.points.set(key, count);
      }
    }
    let unspent = this.validatePoints(b, p.skill);
    const fillers = [...this.d.gems.values()].filter((g) => g.code && p.maxRune(g.code) && num(this.d.bases.get(g.code)?.levelreq) <= b.level).map((g) => {
      const kEd = keys.id("damage_percent");
      const vs = [0, 1, 2].map((a2) => toVec(this.d, keys, this.items.gemMods(g.code, a2), b.level, p.roll));
      return { code: g.code, name: g.name, vecs: [vs[0].filter((x) => x[0] !== kEd), vs[1], vs[2]], eds: [vs[0].find((x) => x[0] === kEd)?.[1] ?? 0, 0, 0] };
    });
    const folded = /* @__PURE__ */ new Set();
    for (const slot of SLOTS) for (const c of cands[slot]) {
      if (folded.has(c)) continue;
      folded.add(c);
      if (!c?.fixedFillers?.length) continue;
      for (const code of c.fixedFillers) {
        if (!code) continue;
        const f = fillers.find((x) => x.code === code);
        if (!f || !f.vecs[c.apply]) throw new Error(`Invalid socket filler for ${slot}`);
        c.vec = [...c.vec, ...f.vecs[c.apply]];
        if (slot === "weapon") c.ed += f.eds[c.apply];
      }
    }
    const full = new Map([...this.items.setFull].map(([k, v]) => [k, v.map((x) => ({ need: x.need, vec: toVec(this.d, keys, x.mods, b.level, p.roll) }))]));
    sim.bindAuras();
    sim.run(new Float64Array(4e3), void 0, 0, 0);
    const N = 4e3, S = new Float64Array(N);
    const W = SLOTS.indexOf("weapon"), O = SLOTS.indexOf("offhand");
    const requiresShield = p.skill.itypea1 === "shld";
    const legal = (s2) => {
      if (stock && !stock.consume(s2.c, void 0, socketRunes(s2.c))) return false;
      const w = s2.c[W], o = s2.c[O];
      if (!this.skillAllows(p.skill, requiresShield ? o.types : w.types)) return false;
      if (o.base) {
        if (o.types.has("bowq")) return w.types.has("bow");
        if (o.types.has("xboq")) return w.types.has("xbow");
        if (w.twoHanded) return false;
        if (o.types.has("weap") && !w.base) return false;
        if (o.types.has("h2h") && !w.types.has("h2h")) return false;
      }
      return true;
    };
    const evalState = (s2, trace2) => {
      S.fill(0);
      for (const [k, v] of p.base) S[k] += v;
      let rs = 0, rd = 0, ed = 0;
      const sets = /* @__PURE__ */ new Map();
      for (let i = 0; i < s2.c.length; i++) {
        const c = s2.c[i];
        if (!c.base) continue;
        const off = i === O && c.types.has("weap");
        for (const [k, v] of c.vec) if (!(off && localDmg(k))) S[k] += v;
        if (c.sockets && s2.f[i] >= 0) {
          const fl = fillers[s2.f[i]];
          for (const [k, v] of fl.vecs[c.apply] ?? []) if (!(off && localDmg(k))) S[k] += v * c.sockets;
          if (i === W) ed += (fl.eds[c.apply] ?? 0) * c.sockets;
        }
        if (c.reqStr > rs) rs = c.reqStr;
        if (c.reqDex > rd) rd = c.reqDex;
        if (c.set) {
          let g = sets.get(c.set);
          if (!g) sets.set(c.set, g = /* @__PURE__ */ new Set());
          g.add(c.name);
        }
      }
      for (const [name, g] of sets) {
        for (const c of s2.c) if (c.set === name) {
          for (const x of c.bonuses) if (g.size >= x.need) for (const [k, v] of x.vec) S[k] += v;
        }
        for (const x of full.get(name) ?? []) if (g.size >= x.need) for (const [k, v] of x.vec) S[k] += v;
      }
      const w = s2.c[W];
      return sim.run(S, w.base ? { base: w.base, types: w.types, twoHanded: w.twoHanded, ed: w.ed + ed, maxEd: w.maxEd, ethereal: w.eth } : void 0, rs, rd, trace2);
    };
    const kMin = keys.id("mindamage"), kMaxd = keys.id("maxdamage"), kDmgP = keys.id("damage_percent");
    const localDmg = (k) => k === kMin || k === kMaxd || k === kDmgP;
    const cons = Object.entries(req.constraints ?? {}), wts = Object.entries(req.weights ?? {});
    const probe = evalState({ c: SLOTS.map(() => EMPTY), f: SLOTS.map(() => -1) });
    for (const [k] of [...cons, ...wts]) if (!(k in probe.sheet)) throw new Error(`Unknown stat "${k}". Use: ${Object.keys(probe.sheet).join(", ")}`);
    const shortfall = (r, mu) => {
      let a2 = r.statPoints.short / 20 * (mu ? mu[cons.length] : 1);
      for (let i = 0; i < cons.length; i++) {
        const m = cons[i][1] - r.sheet[cons[i][0]];
        if (m > 0) a2 += m / Math.max(10, Math.abs(cons[i][1])) * (mu ? mu[i] : 1);
      }
      return a2;
    };
    let evals = 0;
    const score = (s2, lambda = 25, mu) => {
      if (!legal(s2)) return -Infinity;
      evals++;
      const r = evalState(s2), sh = r.sheet;
      let v = Math.log(1 + metric(r)) + 2e-5 * sh.life + 1e-4 * (sh.fireRes + sh.coldRes + sh.lightRes + sh.poisonRes);
      for (const [k, w] of wts) v += w / 100 * sh[k];
      return v - lambda * shortfall(r, mu);
    };
    let seed = req.seed ?? 1;
    const rnd = () => {
      seed = seed + 1831565813 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    const pickOne = (a2) => a2[Math.floor(rnd() * a2.length)];
    const bestFill = (s2, i, cur, f0) => {
      if (!s2.c[i].sockets) {
        s2.f[i] = -1;
        return cur;
      }
      let b0 = cur, bf = s2.f[i];
      for (let f = 0; f < fillers.length; f++) {
        s2.f[i] = f;
        const v = f0(s2);
        if (v > b0) {
          b0 = v;
          bf = f;
        }
      }
      s2.f[i] = bf;
      return b0;
    };
    const ascend = (s2, lists = cands, f0 = (x) => score(x)) => {
      let cur = f0(s2);
      for (let pass = 0; pass < 8; pass++) {
        const before = cur;
        for (let i = 0; i < SLOTS.length; i++) {
          let bc = s2.c[i], bf = s2.f[i];
          const o0 = s2.c[O], fo = s2.f[O];
          let dropOff = false;
          for (const c of lists[SLOTS[i]]) {
            s2.c[i] = c;
            s2.f[i] = c.sockets ? bf >= 0 ? bf : 0 : -1;
            const drop = i === W && c.twoHanded && !!o0.base && !req.locked?.offhand;
            if (drop) {
              s2.c[O] = EMPTY;
              s2.f[O] = -1;
            }
            const v = f0(s2);
            if (v > cur + 1e-12) {
              cur = v;
              bc = c;
              bf = s2.f[i];
              dropOff = drop;
            }
            if (drop) {
              s2.c[O] = o0;
              s2.f[O] = fo;
            }
          }
          s2.c[i] = bc;
          s2.f[i] = bc.sockets ? bf : -1;
          if (dropOff) {
            s2.c[O] = EMPTY;
            s2.f[O] = -1;
          }
          cur = bestFill(s2, i, f0(s2), f0);
        }
        if (cur - before < 1e-9) break;
      }
      return cur;
    };
    const copy = (s2) => ({ c: [...s2.c], f: [...s2.f] });
    const start = () => ({ c: SLOTS.map((n) => cands[n][0]), f: SLOTS.map(() => -1) });
    const results = [];
    const keep = (s2, v) => {
      if (v > -Infinity) results.push({ s: copy(s2), v });
    };
    {
      const s2 = start();
      keep(s2, ascend(s2));
    }
    const setStarts = [...this.items.setFull.keys()].map((name) => {
      const s2 = results[0] ? copy(results[0].s) : start();
      const used = /* @__PURE__ */ new Set();
      let n = 0;
      SLOTS.forEach((sl, i) => {
        if (req.locked?.[sl]) return;
        const c = cands[sl].find((x) => x.set === name && !used.has(x.name));
        if (c) {
          used.add(c.name);
          s2.c[i] = c;
          s2.f[i] = c.sockets ? 0 : -1;
          n++;
        }
      });
      if (s2.c[W].twoHanded && !s2.c[O].types.has("bowq") && !s2.c[O].types.has("xboq")) {
        s2.c[O] = cands.offhand[0];
        s2.f[O] = -1;
      }
      return { s: s2, v: n > 1 ? score(s2) : -Infinity };
    }).filter((x) => x.v > -Infinity).sort((a2, z) => z.v - a2.v).slice(0, 6);
    for (const x of setStarts) keep(x.s, ascend(x.s));
    if (!results.length) throw new Error("No legal gear combination found. Check inventory, weapon, offhand and skill compatibility.");
    const pruned = stock ? cands : this.prune(cands, keys, (k) => {
      if (speed && k === keys.id(speed.column)) return true;
      for (const { s: s2 } of results.slice(0, 3)) {
        evalState(s2);
        const keepS = S.slice();
        const at = (d) => {
          S.set(keepS);
          S[k] += d;
          const w = s2.c[W];
          const r = sim.run(S, w.base ? { base: w.base, types: w.types, twoHanded: w.twoHanded, ed: w.ed, maxEd: w.maxEd, ethereal: w.eth } : void 0, 0, 0);
          return [r.damage, ...cons.map(([n]) => r.sheet[n]), ...wts.map(([n]) => r.sheet[n]), r.statPoints.short];
        };
        const x = at(0), y = at(20), z = at(-20);
        if (x.some((v, i) => Math.abs(v - y[i]) > 1e-9 || Math.abs(v - z[i]) > 1e-9)) return true;
      }
      return false;
    }, !!req.versus);
    const restarts = req.restarts ?? 16, steps = 2e4, SOFT = [2, 5, 1, 10, 3, 1.5];
    const rank = (from) => SLOTS.map((sl, i) => {
      const q = copy(from), f0 = q.f[i];
      return pruned[sl].map((c) => {
        q.c[i] = c;
        q.f[i] = c.sockets ? Math.max(0, f0) : -1;
        const o = q.c[O], fo = q.f[O];
        if (i === W && c.twoHanded) {
          q.c[O] = EMPTY;
          q.f[O] = -1;
        }
        const v = score(q, 1);
        q.c[O] = o;
        q.f[O] = fo;
        return { c, v };
      }).sort((a2, z) => z.v - a2.v).map((x) => x.c);
    });
    const auditions = [];
    if (restarts > 0 && !req.locked?.weapon) {
      const names = /* @__PURE__ */ new Set(), from = copy(results.reduce((a2, z) => z.v > a2.v ? z : a2).s);
      const one = (c) => {
        const s2 = copy(from), lists = { ...pruned, weapon: [c] };
        s2.c[W] = c;
        s2.f[W] = c.sockets ? 0 : -1;
        if (!legal(s2)) {
          s2.c[O] = cands.offhand[0];
          s2.f[O] = -1;
        }
        ascend(s2, lists, (x) => score(x, 2));
        const v = ascend(s2, lists);
        keep(s2, v);
        auditions.push({ c, s: copy(s2), v });
      };
      for (const twoHanded of [true, false]) {
        let n = 0;
        const base = copy(from);
        base.c[O] = EMPTY;
        base.f[O] = -1;
        const ranked = pruned.weapon.filter((c) => c.base && c.twoHanded === twoHanded).map((c) => {
          base.c[W] = c;
          base.f[W] = c.sockets ? 0 : -1;
          return { c, v: score(base, 1) };
        }).sort((a2, z) => z.v - a2.v);
        for (const { c, v } of ranked) {
          if (v === -Infinity || names.has(c.name)) continue;
          names.add(c.name);
          one(c);
          if (++n >= 24) break;
        }
      }
      auditions.sort((a2, z) => z.v - a2.v);
    }
    const leader = () => results.reduce((a2, z) => z.v > a2.v ? z : a2);
    for (let r = 0; r < restarts; r++) {
      const lead = leader(), aud = r % 2 ? auditions[(r - 1) / 2] : void 0, s2 = copy(aud ? aud.s : lead.s), lists = rank(s2), soft = SOFT[r % SOFT.length];
      if (aud) lists[W] = [aud.c];
      let cur = score(s2, soft), top = -Infinity, topS = copy(s2);
      for (let k = 0; k < steps; k++) {
        const x = k / steps, T = 0.3 * (1 - x) ** 2 + 2e-3, lam = soft * (1 + 6 * x * x);
        if (k % 3e3 === 2999) cur = score(s2, lam);
        const oc = [...s2.c], of = [...s2.f];
        for (let m = rnd() < 0.4 ? 2 : 1; m > 0; m--) {
          const i = Math.floor(rnd() * SLOTS.length);
          if (s2.c[i].sockets && rnd() < 0.4) {
            s2.f[i] = Math.floor(rnd() * fillers.length);
            continue;
          }
          s2.c[i] = lists[i][Math.floor(lists[i].length * rnd() ** 2.2)];
          s2.f[i] = s2.c[i].sockets ? Math.floor(rnd() * fillers.length) : -1;
        }
        if (s2.c[W].twoHanded && !req.locked?.offhand && s2.c[O].base && !s2.c[O].types.has("bowq") && !s2.c[O].types.has("xboq")) {
          s2.c[O] = EMPTY;
          s2.f[O] = -1;
        }
        const v = score(s2, lam);
        if (v >= cur || rnd() < Math.exp((v - cur) / T)) {
          cur = v;
          if (v > top - (cons.length ? 0.5 : 0)) {
            const h = cons.length ? score(s2) : v;
            if (h > top) {
              top = h;
              topS = copy(s2);
            }
          }
        } else {
          s2.c = oc;
          s2.f = of;
        }
      }
      keep(topS, ascend(topS, pruned));
      if (cons.length) keep(s2, ascend(s2, pruned));
    }
    if (restarts > 0) for (let round2 = 0; round2 < 4; round2++) {
      const top = results.reduce((a2, z) => z.v > a2.v ? z : a2), s2 = copy(top.s);
      let found = top.v, fs;
      const lists = SLOTS.map((sl, i) => pruned[sl].map((c) => {
        const c0 = s2.c[i], f0 = s2.f[i];
        s2.c[i] = c;
        s2.f[i] = c.sockets ? Math.max(0, f0) : -1;
        const v = score(s2, 1);
        s2.c[i] = c0;
        s2.f[i] = f0;
        return { c, v };
      }).sort((a2, z) => z.v - a2.v).slice(0, 40).map((x) => x.c));
      for (let i = 0; i < SLOTS.length; i++) for (let j = i + 1; j < SLOTS.length; j++) {
        const ci = s2.c[i], cj = s2.c[j], fi = s2.f[i], fj = s2.f[j];
        for (const x of lists[i]) for (const y of lists[j]) {
          s2.c[i] = x;
          s2.c[j] = y;
          s2.f[i] = x.sockets ? Math.max(0, fi) : -1;
          s2.f[j] = y.sockets ? Math.max(0, fj) : -1;
          const v = score(s2);
          if (v > found + 1e-9) {
            found = v;
            fs = copy(s2);
          }
        }
        s2.c[i] = ci;
        s2.c[j] = cj;
        s2.f[i] = fi;
        s2.f[j] = fj;
      }
      if (!fs) break;
      keep(fs, ascend(fs));
    }
    if (req.thorough && results.length) {
      let top = results.reduce((a2, z) => z.v > a2.v ? z : a2);
      for (let round2 = 0; round2 < 5; round2++) {
        const s2 = copy(top.s);
        let found = top.v, fs;
        for (let i = 0; i < SLOTS.length; i++) for (let j = i + 1; j < SLOTS.length; j++) {
          const ci = s2.c[i], cj = s2.c[j], fi = s2.f[i], fj = s2.f[j];
          for (const x of cands[SLOTS[i]]) for (const y of cands[SLOTS[j]]) {
            s2.c[i] = x;
            s2.c[j] = y;
            s2.f[i] = x.sockets ? Math.max(0, fi) : -1;
            s2.f[j] = y.sockets ? Math.max(0, fj) : -1;
            const v2 = score(s2);
            if (v2 > found + 1e-9) {
              found = v2;
              fs = copy(s2);
            }
          }
          s2.c[i] = ci;
          s2.c[j] = cj;
          s2.f[i] = fi;
          s2.f[j] = fj;
        }
        if (!fs) break;
        const v = ascend(fs);
        top = { s: copy(fs), v };
        results.push(top);
      }
    }
    results.sort((a2, z) => z.v - a2.v);
    let best = results[0].s;
    if (floors && req.minimumSkillPoints !== void 0) {
      const pool = [p.skill, ...sim.synergies().map((k) => this.d.skill(k)), ...sim.tree.filter((r) => r.passive === "1")];
      let ranks = new Map(b.points), highest = score(best);
      const weapons = cands.weapon.map((c) => {
        const trial = copy(best);
        trial.c[W] = c;
        trial.f[W] = -1;
        if (c.twoHanded && !req.locked?.offhand && !legal(trial)) trial.c[O] = EMPTY;
        return { trial, value: score(trial) };
      }).filter((x) => Number.isFinite(x.value)).sort((a2, b2) => b2.value - a2.value);
      const seeds = [best, ...weapons.slice(0, 6).map((x) => x.trial)];
      for (const seed2 of seeds) {
        const trial = copy(seed2);
        b.points = new Map(ranks);
        for (let round2 = 0; round2 < 2; round2++) {
          const plan = improveRanks(
            b.points,
            floors,
            this.budget(b),
            pool,
            (r) => this.cap(b, r),
            (r) => this.prerequisites(r),
            (points) => {
              b.points = points;
              return score(trial);
            }
          );
          b.points = plan;
          const fixed = score(trial);
          if (fixed > highest) {
            highest = fixed;
            ranks = plan;
            best = copy(trial);
          }
          const v = ascend(trial);
          if (v > highest) {
            highest = v;
            ranks = plan;
            best = copy(trial);
          }
          if (v <= fixed + 1e-10) break;
        }
      }
      b.points = ranks;
      unspent = this.validatePoints(b, p.skill);
    }
    if (!legal(best) || SLOTS.some((slot, i) => !cands[slot].includes(best.c[i]))) {
      throw new Error("No legal gear combination found for the requested slots.");
    }
    const res = evalState(best), miss = cons.filter(([k, v]) => res.sheet[k] < v).map(([k, v]) => `${k}: wanted ${v}, best found ${Math.round(res.sheet[k])}`);
    if (res.statPoints.short) miss.push(`${res.statPoints.short} stat points short of the gear's requirements`);
    if (!(res.damage > 0)) throw new Error(`${this.d.skillName(p.skill)} has no direct damage this engine can calculate against that target.`);
    const comparison = upgrades && swaps && compareUpgrades(upgrades, res, SLOTS, best.c, swaps, (i, c) => {
      const trial = copy(best);
      trial.c[i] = c;
      trial.f[i] = -1;
      if (!legal(trial)) return;
      if (c.sockets) bestFill(trial, i, -Infinity, (state) => {
        const r = evalState(state);
        return shortfall(r) ? -Infinity : metric(r);
      });
      const result = evalState(trial);
      if (shortfall(result)) return;
      const sockets = trial.f[i] < 0 ? void 0 : `${c.sockets}x ${fillers[trial.f[i]].name}`;
      return { result, sockets };
    }, metric, req.timing?.stat === "ias");
    const without = SLOTS.map((_, i) => {
      const s2 = copy(best);
      s2.c[i] = EMPTY;
      s2.f[i] = -1;
      return legal(s2) ? 1 - evalState(s2).damage / Math.max(1e-9, res.damage) : 1;
    });
    const baseV = score(best);
    const alternatives = Object.fromEntries(SLOTS.map((sl, i) => {
      const seen = /* @__PURE__ */ new Set([best.c[i].name]);
      const list = cands[sl].filter((c) => c.base).map((c) => {
        const s2 = copy(best);
        s2.c[i] = c;
        s2.f[i] = c.sockets ? Math.max(0, best.f[i]) : -1;
        const v = score(s2);
        return { c, v, dmg: v > -Infinity ? metric(evalState(s2)) : 0 };
      }).filter((x) => x.v > baseV - 3).sort((a2, z) => z.v - a2.v);
      const out = [];
      for (const x of list) {
        if (seen.has(x.c.name)) continue;
        seen.add(x.c.name);
        out.push(`${x.c.name} (${pct(x.dmg / metric(res) - 1)} ${speed ? "DPS" : "damage"})`);
        if (out.length === 3) break;
      }
      return [sl, out];
    }));
    evalState(best);
    const trace = req.trace ? {} : void 0;
    if (trace) evalState(best, trace);
    const hits = this.hitInfo(p, S);
    const consumption = [];
    stock?.consume(best.c, consumption, socketRunes(best.c));
    return {
      character: `Level ${b.level} ${p.cls} / ${this.d.skillName(p.skill)}`,
      ...comparison ? { comparison } : {},
      ...stock ? { inventoryUsed: consumption } : {},
      feasible: miss.length === 0,
      unmet: miss,
      averageDamagePerHit: round(res.damage),
      damageExact: res.damage,
      ...trace ? { trace } : {},
      ...speed ? { throughput: speed.report(res) } : {},
      caveats: speed ? ["Continuous cycles at 25 frames/s. Check timing, target hits and hit chance.", ...this.caveats(p.skill).slice(1)] : this.caveats(p.skill),
      enemyResists: b.enemyRes,
      damageBeforeResists: Object.fromEntries(Object.entries(res.byElement).map(([k, v]) => [k, `${Math.round(v[0])}-${Math.round(v[1])}`])),
      critChance: sim.isWeapon ? `${(res.crit * 100).toFixed(1)}%` : void 0,
      skillLevel: res.skillLevel,
      ...res.flock ? { ravens: res.flock.count, hitsPerRavenBeforeItLeaves: res.flock.hits, note: "averageDamagePerHit is one hit from every raven together" } : {},
      ...hits,
      effectiveSkills: Object.fromEntries(sim.tree.map((r) => [r.skill, sim.effLevel(r, S)])),
      skillPoints: Object.fromEntries([...b.points].map(([k, v]) => [this.d.skillName(this.d.skill(k)), v])),
      unspentSkillPoints: unspent,
      attributePoints: res.statPoints,
      sheet: Object.fromEntries(Object.entries(res.sheet).map(([k, v]) => [k, round(v)])),
      gear: SLOTS.map((sl, i) => {
        const c = best.c[i];
        if (!c.base) return { slot: sl, name: "(empty)", kind: "", base: "", levelReq: 0, stats: [] };
        const exactIn = req.exactGear?.[sl];
        return {
          exact: {
            id: c.item.id,
            base: c.base.code,
            ...c.copyId ? { copyId: c.copyId } : exactIn?.copyId ? { copyId: exactIn.copyId } : {},
            ...exactIn?.fillers !== void 0 ? { fillers: exactIn.fillers } : exactIn?.filler !== void 0 ? { filler: exactIn.filler } : c.copyId && c.fixedFillers?.length ? { fillers: c.fixedFillers } : c.sockets && best.f[i] >= 0 ? { filler: fillers[best.f[i]].code } : {},
            ...c.ownedRolls ? { rolls: c.ownedRolls } : exactIn?.rolls ? { rolls: exactIn.rolls } : {}
          },
          ...c.fixedFillers?.length ? { sockets: c.fixedFillers.map((f) => f ? this.d.gems.get(f).name : "empty").join(", ") } : {},
          slot: sl,
          name: c.name,
          kind: c.item.kind + (c.item.runes ? `: ${c.item.runes.map((r) => this.d.gems.get(r).name.replace(" Rune", "")).join(" ")}` : c.set ? ` (${this.d.text(c.set)})` : ""),
          base: this.d.baseName(c.base.code),
          levelReq: c.levelReq,
          ...c.sockets && best.f[i] >= 0 ? { sockets: `${c.sockets}x ${fillers[best.f[i]].name}` } : {},
          stats: this.items.lines(c.item.mods),
          ...c.item.notes.length ? { notes: [...new Set(c.item.notes)] } : {},
          damageLossWithout: Math.round(without[i] * 100)
        };
      }),
      alternatives,
      search: { shortlist: Object.fromEntries(SLOTS.map((x) => [x, pruned[x].length])), evaluations: evals, milliseconds: Date.now() - t0 }
    };
  }
  prune(cands, keys, matters, versus) {
    const memo = /* @__PURE__ */ new Map(), attrs = new Set(["strength", "dexterity"].map((s2) => keys.id(s2)));
    const rel = (k) => {
      let v = memo.get(k);
      if (v === void 0) {
        v = attrs.has(k) || matters(k);
        memo.set(k, v);
      }
      return v;
    };
    for (const [n, id] of keys.ids) if (n.startsWith("item_aura:") || versus && /demondamage|undeaddamage/.test(n)) memo.set(id, true);
    return Object.fromEntries(SLOTS.map((sl) => {
      const list = cands[sl], vecs = list.map((c) => new Map(c.vec.filter(([k]) => rel(k))));
      const kind = (c) => c.base?._table === "weapons" ? `${c.base.code}` : c.types.has("bowq") ? "bow" : c.types.has("xboq") ? "xbow" : "any";
      const beats = (a2, b) => {
        const A = list[a2], B = list[b];
        if (!A.base || B.set && A.set !== B.set || B.base && kind(A) !== kind(B) || A.sockets < B.sockets || A.apply !== B.apply || A.reqStr > B.reqStr || A.reqDex > B.reqDex || A.ed < B.ed || A.maxEd < B.maxEd || B.eth && !A.eth) return false;
        for (const [k, v] of vecs[b]) if ((vecs[a2].get(k) ?? 0) < v) return false;
        for (const [k, v] of vecs[a2]) if (v < 0 && (vecs[b].get(k) ?? 0) > v) return false;
        return true;
      };
      return [sl, list.filter((c, j) => !c.base || c.set || !list.some((_, i) => i !== j && beats(i, j) && (!beats(j, i) || i < j)))];
    }));
  }
  hitInfo(p, S) {
    const out = [];
    for (let i = 1; i <= 5; i++) {
      const lab = p.skill[`*calc${i} desc`] ?? "";
      if (/^# ?(of)? ?(hits|missiles|bolt missiles|blade missiles|target jump|holy bolt|furylightning)/i.test(lab) && !/trigger/i.test(lab)) {
        try {
          const v = evalCalc(p.sim, p.skill, S, p.skill[`calc${i}`]);
          out.push(`${lab.replace(/"/g, "")}: ${v}`);
        } catch {
        }
      }
    }
    return out.length ? { hitCounts: out } : {};
  }
};
var evalCalc = (sim, s2, S, f) => compile(f)(sim.ctx(s2, S));
var avgBase = (c) => Math.max(num(c.base?.mindam) + num(c.base?.maxdam), num(c.base?.["2handmindam"]) + num(c.base?.["2handmaxdam"]));
var round = (n) => Math.round(n * 10) / 10;
var pct = (n) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;

// src/recipes.ts
var QUAL = { low: "low quality", nor: "normal", hiq: "superior", mag: "magic", set: "set", rar: "rare", uni: "unique", crf: "crafted", tmp: "tempered", eth: "ethereal", noe: "non-ethereal", nos: "no sockets", sock: "socketed", bas: "basic", exc: "exceptional", eli: "elite", usetype: "same item type", useitem: "the input item", upg: "upgradeable", nru: "not a runeword" };
var isNoise = (r) => /^(RUNE|ORB|GEM|KEY)?\s*(UN)?STACK|^GEMBAG|^KEYCHAIN|^CORRUPT ITEM (DUMMY|BRICK)/i.test(r.description ?? "");
var Recipes = class {
  d;
  all;
  constructor(d, readonlyItems) {
    this.d = d;
    this.items = readonlyItems;
    this.all = d.table("cubemain").filter((r) => r.enabled === "1");
  }
  items;
  part(v) {
    if (!v) return "";
    const [head, ...rest] = v.replace(/"/g, "").split(",").map((s2) => s2.trim());
    const t = this.d.itemTypes.get(head);
    const name = QUAL[head] ?? (this.d.bases.has(head) ? this.d.baseName(head) : t ? `any ${t.ItemType}` : head);
    const q = rest.filter((x) => QUAL[x]).map((x) => QUAL[x]);
    const kv = rest.filter((x) => x.includes("="));
    const qty = kv.find((x) => x.startsWith("qty="))?.slice(4), other = [...kv.filter((x) => !x.startsWith("qty=")), ...rest.filter((x) => !QUAL[x] && !x.includes("="))];
    return [qty && `${qty}x`, ...q, name, other.length && `(${other.join(", ")})`].filter(Boolean).join(" ");
  }
  show(r) {
    const mods = [1, 2, 3, 4, 5].flatMap((i) => this.items.lines(this.items.mods(r[`mod ${i}`], r[`mod ${i} param`], r[`mod ${i} min`], r[`mod ${i} max`], [])));
    return {
      recipe: r.description,
      inputs: [1, 2, 3, 4, 5, 6, 7].map((i) => this.part(r[`input ${i}`])).filter(Boolean),
      outputs: [r.output, r["output b"], r["output c"]].map((x) => this.part(x)).filter(Boolean),
      ...mods.length ? { adds: mods } : {},
      ...num(r["min diff"]) ? { minDifficulty: ["", "nightmare", "hell"][num(r["min diff"])] } : {}
    };
  }
  search(query, limit, includeBulk = false) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = this.all.filter((r) => {
      if (!includeBulk && isNoise(r)) return false;
      const s2 = [r.description, ...[1, 2, 3, 4, 5, 6, 7].map((i) => this.part(r[`input ${i}`])), this.part(r.output), this.part(r["output b"])].join(" ").toLowerCase();
      return words.every((w) => s2.includes(w));
    });
    return { total: hits.length, recipes: hits.slice(0, limit).map((r) => this.show(r)) };
  }
};

// src/service.ts
var Service = class {
  data;
  items;
  optimizer;
  recipes;
  constructor(dir) {
    this.data = new Data(findDataDir(dir));
    this.items = new Items(this.data);
    this.optimizer = new Optimizer(this.data, this.items);
    this.recipes = new Recipes(this.data, this.items);
  }
  runeName = (c) => this.data.gems.get(c).name.replace(" Rune", "");
  typeName = (t) => this.data.itemTypes.get(t)?.ItemType ?? t;
  item(it) {
    const own = it.set ? this.items.all.filter((x) => x.set === it.set).map((x) => x.name) : void 0;
    return {
      name: it.name,
      kind: it.kind,
      levelReq: it.levelReq,
      ...it.base ? { base: this.data.baseName(it.base.code), slot: it.slot ?? "not equippable" } : {},
      ...it.runes ? { runes: it.runes.map(this.runeName).join(" "), goesIn: it.baseTypesAllowed.map(this.typeName), ...it.baseTypesExcluded.length ? { notIn: it.baseTypesExcluded.map(this.typeName) } : {} } : {},
      stats: this.items.lines(it.mods),
      ...it.set ? { set: this.data.text(it.set), setItems: own, itemSetBonuses: it.setBonuses.map((b) => ({ piecesWorn: b.need, stats: this.items.lines(b.mods) })), fullSetBonuses: (this.items.setFull.get(it.set) ?? []).map((b) => ({ piecesWorn: b.need, stats: this.items.lines(b.mods) })) } : {},
      ...it.notes.length ? { notes: [...new Set(it.notes)] } : {}
    };
  }
  searchItems(q) {
    const cls = q.class ? parseClass(q.class) : void 0;
    const have = q.runes?.map((r) => this.optimizer.runeNumber(r));
    let hits = this.items.all.filter((it) => {
      if (q.kind && it.kind !== q.kind) return false;
      if (q.maxLevel && it.levelReq > q.maxLevel) return false;
      if (q.text && !it.name.toLowerCase().includes(q.text.toLowerCase())) return false;
      if (q.slot && !(it.slot === q.slot || it.baseTypesAllowed?.some((t) => [...this.data.bases.values()].some((b) => this.items.slotOf(b) === q.slot && this.data.baseTypes(b).has(t))))) return false;
      if (cls && it.base) {
        const c = this.data.baseClass(it.base);
        if (c && c !== cls) return false;
      }
      if (have) {
        if (!it.runes) return false;
        const pool = [...have];
        for (const r of it.runes) {
          const i = pool.indexOf(+r.slice(1));
          if (i < 0) return false;
          pool.splice(i, 1);
        }
      }
      return true;
    });
    if (q.stat) {
      const words = q.stat.toLowerCase().split(/\s+/);
      const scored = hits.map((it) => {
        const line = this.items.lines(it.mods).find((l) => words.every((w) => l.toLowerCase().includes(w)));
        return { it, v: line ? Math.max(...(line.match(/\d+(\.\d+)?/g) ?? ["0"]).map(Number)) : -1 };
      }).filter((x) => x.v >= 0).sort((a2, b) => b.v - a2.v);
      hits = scored.map((x) => x.it);
    }
    return { total: hits.length, items: hits.slice(0, q.limit ?? 10).map((i) => this.item(i)) };
  }
  setChanges(before, after) {
    const active = (ids) => {
      const worn = this.items.all.filter((it) => it.set && ids.includes(it.id));
      const bonuses = /* @__PURE__ */ new Set();
      for (const set of new Set(worn.map((it) => it.set))) {
        const pieces = worn.filter((it) => it.set === set);
        const count = new Set(pieces.map((it) => it.name)).size;
        const add = (bonus, source) => {
          if (bonus.need <= count)
            bonuses.add(`${this.data.text(set)} (${bonus.need} pieces) \xB7 ${source}${this.items.lines(bonus.mods).join(", ")}`);
        };
        for (const bonus of this.items.setFull.get(set) ?? []) add(bonus, "");
        for (const it of pieces) for (const bonus of it.setBonuses ?? []) add(bonus, it.name + " \xB7 ");
      }
      return bonuses;
    };
    const old = active(before), next = active(after);
    return [
      ...[...old].filter((b) => !next.has(b)).map((b) => "Lost " + b),
      ...[...next].filter((b) => !old.has(b)).map((b) => "Gained " + b)
    ];
  }
  itemDetail(q) {
    const it = this.items.all.find((x) => x.id === q.id);
    if (!it) throw new Error(`Unknown item "${q.id}".`);
    const base = this.data.bases.get(q.base);
    if (!base) throw new Error(`Unknown base "${q.base}".`);
    const cls = parseClass(q.class);
    const first = [...this.data.skills.values()].find((s2) => s2.charclass === cls);
    const p = this.optimizer.prepare({ class: q.class, skill: first.skill, level: q.level, roll: q.roll });
    const cand = this.optimizer.candForDetail(p, it, base, q.rolls);
    if (!cand) throw new Error(`${it.name} cannot be used by a level ${q.level} ${CLASS_NAMES[cls]} on base ${q.base}.`);
    const props = [];
    for (let i = 0; i < it.mods.length; ) {
      const group = [it.mods[i]];
      let j = i + 1;
      while (j < it.mods.length && it.mods[i].src && it.mods[j].src === it.mods[i].src) group.push(it.mods[j++]);
      const key = group[0].src ?? `${group[0].code}#${i}`;
      const min = Math.min(...group.map((m) => m.min)), max = Math.max(...group.map((m) => m.max));
      const reason = rollRestriction(group);
      const editable = !reason;
      props.push({
        key,
        label: this.items.propLine(group),
        stat: group[0].stat,
        min,
        max,
        editable,
        ...reason ? { reason } : {},
        value: q.rolls?.[key] ?? void 0
      });
      i = j;
    }
    const worn = new Set(Object.values(q.equipped ?? {}).map((e) => e?.id).filter(Boolean));
    const setMembers = it.set ? this.items.all.filter((x) => x.set === it.set) : [];
    const piecesWorn = setMembers.filter((x) => worn.has(x.id)).length;
    const set = it.set ? {
      name: this.data.text(it.set),
      piecesWorn,
      totalPieces: setMembers.length,
      bonuses: [...it.setBonuses ?? [], ...this.items.setFull.get(it.set) ?? []].sort((a2, b) => a2.need - b.need).map((b) => ({ need: b.need, stats: this.items.lines(b.mods), active: piecesWorn >= b.need }))
    } : void 0;
    return {
      id: it.id,
      name: it.name,
      kind: it.kind,
      levelReq: cand.levelReq,
      base: this.data.baseName(q.base),
      slot: q.slot ?? it.slot ?? this.items.slotOf(base) ?? "not equippable",
      requirements: { strength: cand.reqStr, dexterity: cand.reqDex, ethereal: cand.eth },
      sockets: cand.sockets,
      apply: cand.apply,
      ...it.runes ? { runes: it.runes.map(this.runeName), recipeFixed: true } : {},
      stats: this.items.lines(it.mods),
      props,
      ...set ? { set } : {},
      ...it.notes.length ? { notes: [...new Set(it.notes)] } : {}
    };
  }
  skill(clsName, name, level, points) {
    const cls = parseClass(clsName), s2 = this.data.findSkill(name, cls);
    const pts = /* @__PURE__ */ new Map([[s2.skill, Math.min(level, num(s2.maxlvl, 20))]]);
    for (const [k, v] of Object.entries(points ?? {})) pts.set(this.data.findSkill(k, cls).skill, v);
    const b = { cls, level: 99, difficulty: "normal", points: pts, questsDone: true, questTiers: 1, spare: "vitality", enemyRes: {}, sundered: false };
    const sim = new Sim(this.data, b, new Keys(), s2), S = new Float64Array(4e3);
    sim.run(S, void 0, 0, 0);
    if (level > pts.get(s2.skill)) S[sim.keys.id(`item_singleskill:${s2.skill.toLowerCase()}`)] = level - pts.get(s2.skill);
    const r = sim.run(S, void 0, 0, 0), c = sim.ctx(s2, S);
    const calcs = [1, 2, 3, 4, 5].flatMap((i) => {
      const l = s2[`*calc${i} desc`]?.replace(/"/g, "");
      try {
        return l && s2[`calc${i}`] ? [`${l} = ${compile(s2[`calc${i}`])(c)}`] : [];
      } catch {
        return [];
      }
    });
    return {
      skill: this.data.skillName(s2),
      internalName: s2.skill,
      class: CLASS_NAMES[cls],
      tree: this.data.tabName(this.data.skillTab(s2)),
      requiredLevel: num(s2.reqlevel),
      maxPoints: num(s2.maxlvl, 20),
      prerequisites: sim.prereqs(s2).map((x) => this.data.skillName(x)),
      effectiveLevel: r.skillLevel,
      element: s2.EType ?? "physical",
      weaponDamageShare: num(s2.SrcDam) ? `${Math.round(num(s2.SrcDam) / 128 * 100)}%` : void 0,
      flatDamage: Object.fromEntries(Object.entries(r.byElement).map(([k, v]) => [k, `${Math.round(v[0])}-${Math.round(v[1])}`])),
      synergies: sim.synergies().map((n) => this.data.skillName(this.data.skill(n))),
      formulas: { elementalSynergy: s2.EDmgSymPerCalc, physicalSynergy: s2.DmgSymPerCalc },
      values: calcs,
      caveats: this.optimizer.caveats(s2)
    };
  }
  skillDetail(clsName, id) {
    const cls = parseClass(clsName);
    const s2 = this.data.findSkill(id, cls);
    const desc = this.data.table("skilldesc").find((r) => r.skilldesc === s2.skilldesc);
    const clean = (raw) => (raw ?? "").split("\n").map((l) => l.replace(/ÿc./g, "").trimEnd()).filter(Boolean).join("\n");
    const long = clean(this.data.strings.get(desc?.["str long"] ?? ""));
    const short = clean(this.data.strings.get(desc?.["str short"] ?? ""));
    const description = long || short || null;
    const b = { cls, level: 99, difficulty: "normal", points: /* @__PURE__ */ new Map(), questsDone: true, questTiers: 1, spare: "vitality", enemyRes: {}, sundered: false };
    const sim = new Sim(this.data, b, new Keys(), s2);
    const unmodeled = /* @__PURE__ */ new Set();
    for (const f of [s2.DmgSymPerCalc, s2.EDmgSymPerCalc, s2.ELenSymPerCalc]) {
      for (const m of (f ?? "").matchAll(/skill\('([^']+)'\.(\w+)\)/g)) {
        if (m[2] !== "blvl" && m[2] !== "lvl" && !/^clc\d$/.test(m[2])) unmodeled.add(m[1]);
      }
    }
    const incoming = [];
    for (const other of this.data.skills.values()) {
      if (other.charclass !== cls || other.skill === s2.skill) continue;
      const otherSim = new Sim(this.data, b, new Keys(), other);
      if (otherSim.synergies().includes(s2.skill)) incoming.push(other.skill);
    }
    return {
      id: s2.skill,
      name: this.data.skillName(s2),
      class: CLASS_NAMES[cls],
      tree: this.data.tabName(this.data.skillTab(s2)),
      description,
      descriptionAvailable: !!description,
      unlock: num(s2.reqlevel, 1),
      max: num(s2.maxlvl, 20),
      prerequisites: [s2.reqskill1, s2.reqskill2, s2.reqskill3].filter(Boolean).map((n) => this.data.skill(n).skill),
      element: s2.EType ?? "physical",
      passive: s2.passive === "1",
      synergies: sim.synergies(),
      incoming,
      unmodeled: [...unmodeled],
      caveats: this.optimizer.caveats(s2)
    };
  }
  skills(clsName) {
    const cls = parseClass(clsName), by = {};
    for (const s2 of this.data.skills.values()) if (s2.charclass === cls) (by[this.data.tabName(this.data.skillTab(s2))] ??= []).push(`${this.data.skillName(s2)} (level ${s2.reqlevel ?? 1})`);
    return by;
  }
  optimize(req) {
    return this.optimizer.optimize(req);
  }
  upgradesExact(req) {
    return this.optimizer.upgradesExact(req);
  }
  upgrades(req) {
    if (!req.gear) throw new Error("Supply current gear by slot, or {} for an empty build.");
    const { comparison, ...baseline } = this.evaluate(req, req);
    return { objective: req.objective ?? "hit", baseline, ...comparison };
  }
  evaluate(req, upgrades) {
    const { gear = {}, ...rest } = req;
    checkSlots(gear ?? {});
    const locked = Object.fromEntries(SLOTS.map((s2) => [s2, gear[s2] ?? "empty"]));
    const { alternatives: _a, search: _s, ...out } = this.optimizer.optimize({ ...rest, locked, restarts: 0 }, upgrades);
    return out;
  }
  monster(name, difficulty) {
    return this.optimizer.monsterResists(name, difficulty);
  }
  /** Verdict for a legacy reference — `resolved`, `ambiguous` or `missing` — so
   *  the editor can name the choices instead of scoring an arbitrary row. */
  resolveMonster(ref) {
    return resolveMonster(this.data, ref);
  }
  monsterList(difficulty, query, limit = 50) {
    return this.optimizer.monsterList(difficulty, query, limit);
  }
  /** Resolve an encounter model to starting resistances plus an explanation
   *  of the precedence: monster/average base, then `all`, then per-element. */
  targetPreview(target, difficulty) {
    const diff = target.difficulty ?? difficulty;
    if (target.kind === "monster" && !target.id) throw new Error("Monster target requires an id.");
    const base = target.kind === "monster" && target.id ? this.optimizer.monsterResistsById(target.id, diff) : { id: void 0, name: "Average enemy", resists: this.optimizer.typicalResists(diff) };
    const steps = [];
    const resists = { ...base.resists };
    const apply = (element, value, source) => {
      steps.push({ element, from: resists[element] ?? 0, to: value, source });
      resists[element] = value;
    };
    if (target.enemyResist?.all !== void 0) for (const e of ["phys", "fire", "cold", "ltng", "pois", "mag"]) apply(e, target.enemyResist.all, "all override");
    for (const e of ["phys", "fire", "cold", "ltng", "pois", "mag"]) {
      const v = target.enemyResist?.[e];
      if (v !== void 0) apply(e, v, "element override");
    }
    return { difficulty: diff, id: base.id, name: base.name, resists, steps, versus: target.versus ?? null, sundered: target.sundered ?? false };
  }
  /** Single merged diagnosis for one evaluation: difficulty base + override
   *  steps from `targetPreview`, then the simulation's engine-order steps.
   *  The evaluation runs against the same resolved target, so the two halves
   *  cannot disagree. Elements without a damage component get an explicit
   *  unsupported step instead of a fabricated number. */
  resistanceBreakdown(req, target) {
    const difficulty = req.difficulty ?? "hell";
    const effective = target ?? req.target ?? (req.monsterId || req.monster ? { kind: "monster", id: req.monsterId ?? this.optimizer.monsterResists(req.monster, difficulty).id, enemyResist: req.enemyResist, versus: req.versus, sundered: req.sundered } : { kind: "average", enemyResist: req.enemyResist, versus: req.versus, sundered: req.sundered });
    const preview = this.targetPreview(effective, difficulty);
    let trace;
    try {
      trace = this.evaluate({ ...req, target: effective, trace: true }).trace;
    } catch (e) {
      if (!/has no direct damage/.test(e.message)) throw e;
      const p = this.optimizer.prepare({ ...req, target: effective });
      if (req.skillPoints) for (const [name, count] of Object.entries(req.skillPoints)) p.b.points.set(this.data.findSkill(name, p.b.cls).skill, count);
      p.sim.bindAuras();
      const S = new Float64Array(4e3);
      for (const [k, v] of p.base) S[k] += v;
      trace = {};
      p.sim.run(S, void 0, 0, 0, trace);
    }
    const baseOf = (e) => preview.steps.find((s2) => s2.element === e)?.from ?? preview.resists[e];
    const elements = {};
    for (const e of ELEMS) {
      const steps = [{ kind: "base", supported: true, to: baseOf(e), source: preview.id ? `monster ${preview.id}` : "average enemy" }];
      for (const s2 of preview.steps.filter((x) => x.element === e)) steps.push({ kind: "override", supported: true, from: s2.from, to: s2.to, source: s2.source });
      const te = trace?.elements[e];
      if (!te) {
        steps.push({ kind: "unsupported", supported: false, reason: `No ${e} damage component in this evaluation` });
        elements[e] = { element: e, base: baseOf(e), resBefore: preview.resists[e], resAfter: void 0, immune: false, expected: void 0, steps, unsupported: [{ step: "unsupported", reason: `No ${e} damage component in this evaluation` }] };
        continue;
      }
      for (const st of te.steps) if (st.kind !== "base") steps.push(st);
      elements[e] = { element: e, base: baseOf(e), resBefore: te.resBefore, resAfter: te.resAfter, immune: te.immune ?? false, expected: te.expected, steps, unsupported: te.unsupported };
    }
    return { difficulty: preview.difficulty, id: preview.id, name: preview.name, sundered: preview.sundered, versus: preview.versus, total: trace?.total, elements };
  }
};

// src/cli.ts
var [cmd, json] = process.argv.slice(2);
var s = new Service();
var a = JSON.parse(json ?? "{}");
var run = {
  upgrades: () => s.upgrades(a),
  optimize: () => s.optimize(a),
  evaluate: () => s.evaluate(a),
  items: () => s.searchItems(a),
  skill: () => a.skill ? s.skill(a.class, a.skill, a.level ?? 20, a.skillPoints) : s.skills(a.class),
  recipes: () => s.recipes.search(a.query, a.limit ?? 15, a.includeBulk),
  monster: () => s.monster(a.name, a.difficulty ?? "hell")
};
if (!run[cmd ?? ""]) {
  console.error(`Commands: ${Object.keys(run).join(", ")}. The second argument is JSON.`);
  process.exit(1);
}
console.log(JSON.stringify(run[cmd](), null, 1));

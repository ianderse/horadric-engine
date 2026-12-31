import type { UpgradeOptions } from "./upgrades.ts";
import { compile } from "./calc.ts";
import { CLASS_NAMES, Data, findDataDir, num, parseClass, type Cls } from "./data.ts";
import { Items, type Item, type Slot } from "./items.ts";
import { checkSlots, Optimizer, rollRestriction, SLOTS, type Equipment, type Request, type SlotName } from "./optimize.ts";
import { Recipes } from "./recipes.ts";
import { Keys, Sim, type Build, type Difficulty } from "./sim.ts";

export class Service {
  readonly data: Data; readonly items: Items; readonly optimizer: Optimizer; readonly recipes: Recipes;
  constructor(dir?: string) {
    this.data = new Data(findDataDir(dir)); this.items = new Items(this.data);
    this.optimizer = new Optimizer(this.data, this.items); this.recipes = new Recipes(this.data, this.items);
  }
  runeName = (c: string) => this.data.gems.get(c)!.name!.replace(" Rune", "");
  typeName = (t: string) => this.data.itemTypes.get(t)?.ItemType ?? t;
  item(it: Item) {
    const own = it.set ? this.items.all.filter((x) => x.set === it.set).map((x) => x.name) : undefined;
    return {
      name: it.name, kind: it.kind, levelReq: it.levelReq,
      ...(it.base ? { base: this.data.baseName(it.base.code), slot: it.slot ?? "not equippable" } : {}),
      ...(it.runes ? { runes: it.runes.map(this.runeName).join(" "), goesIn: it.baseTypesAllowed!.map(this.typeName), ...(it.baseTypesExcluded!.length ? { notIn: it.baseTypesExcluded!.map(this.typeName) } : {}) } : {}),
      stats: this.items.lines(it.mods),
      ...(it.set ? { set: this.data.text(it.set), setItems: own, itemSetBonuses: it.setBonuses!.map((b) => ({ piecesWorn: b.need, stats: this.items.lines(b.mods) })), fullSetBonuses: (this.items.setFull.get(it.set) ?? []).map((b) => ({ piecesWorn: b.need, stats: this.items.lines(b.mods) })) } : {}),
      ...(it.notes.length ? { notes: [...new Set(it.notes)] } : {}),
    };
  }
  searchItems(q: { text?: string; stat?: string; slot?: Slot; kind?: Item["kind"]; class?: string; maxLevel?: number; runes?: string[]; limit?: number }) {
    const cls = q.class ? parseClass(q.class) : undefined;
    const have = q.runes?.map((r) => this.optimizer.runeNumber(r));
    let hits = this.items.all.filter((it) => {
      if (q.kind && it.kind !== q.kind) return false;
      if (q.maxLevel && it.levelReq > q.maxLevel) return false;
      if (q.text && !it.name.toLowerCase().includes(q.text.toLowerCase())) return false;
      if (q.slot && !(it.slot === q.slot || it.baseTypesAllowed?.some((t) => [...this.data.bases.values()].some((b) => this.items.slotOf(b) === q.slot && this.data.baseTypes(b).has(t))))) return false;
      if (cls && it.base) { const c = this.data.baseClass(it.base); if (c && c !== cls) return false; }
      if (have) { if (!it.runes) return false; const pool = [...have]; for (const r of it.runes) { const i = pool.indexOf(+r.slice(1)); if (i < 0) return false; pool.splice(i, 1); } }
      return true;
    });
    if (q.stat) {
      const words = q.stat.toLowerCase().split(/\s+/);
      const scored = hits.map((it) => {
        const line = this.items.lines(it.mods).find((l) => words.every((w) => l.toLowerCase().includes(w)));
        return { it, v: line ? Math.max(...(line.match(/\d+(\.\d+)?/g) ?? ["0"]).map(Number)) : -1 };
      }).filter((x) => x.v >= 0).sort((a, b) => b.v - a.v);
      hits = scored.map((x) => x.it);
    }
    return { total: hits.length, items: hits.slice(0, q.limit ?? 10).map((i) => this.item(i)) };
  }
  setChanges(before: string[], after: string[]) {
    const active = (ids: string[]) => {
      const worn = this.items.all.filter(it => it.set && ids.includes(it.id));
      const bonuses = new Set<string>();
      for (const set of new Set(worn.map(it => it.set!))) {
        const pieces = worn.filter(it => it.set === set);
        const count = new Set(pieces.map(it => it.name)).size;
        const add = (bonus: NonNullable<Item["setBonuses"]>[number], source: string) => {
          if (bonus.need <= count)
            bonuses.add(`${this.data.text(set)} (${bonus.need} pieces) · ${source}${this.items.lines(bonus.mods).join(", ")}`);
        };
        for (const bonus of this.items.setFull.get(set) ?? []) add(bonus, "");
        for (const it of pieces) for (const bonus of it.setBonuses ?? []) add(bonus, it.name + " · ");
      }
      return bonuses;
    };
    const old = active(before), next = active(after);
    return [
      ...[...old].filter(b => !next.has(b)).map(b => "Lost " + b),
      ...[...next].filter(b => !old.has(b)).map(b => "Gained " + b),
    ];
  }

  itemDetail(q: { id: string; base: string; slot?: string; class: string; level: number; roll: Request["roll"]; rolls?: Record<string, number>; equipped?: Partial<Record<string, { id: string; base: string }>> }) {
    const it = this.items.all.find((x) => x.id === q.id);
    if (!it) throw new Error(`Unknown item "${q.id}".`);
    const base = this.data.bases.get(q.base);
    if (!base) throw new Error(`Unknown base "${q.base}".`);
    const cls = parseClass(q.class);
    const first = [...this.data.skills.values()].find((s) => s.charclass === cls)!;
    const p = this.optimizer.prepare({ class: q.class, skill: first.skill!, level: q.level, roll: q.roll });
    const cand = this.optimizer.candForDetail(p, it, base, q.rolls);
    if (!cand) throw new Error(`${it.name} cannot be used by a level ${q.level} ${CLASS_NAMES[cls]} on base ${q.base}.`);
    const props = [];
    for (let i = 0; i < it.mods.length;) {
      const group = [it.mods[i]!];
      let j = i + 1;
      while (j < it.mods.length && it.mods[i]!.src && it.mods[j]!.src === it.mods[i]!.src) group.push(it.mods[j++]!);
      const key = group[0].src ?? `${group[0].code}#${i}`;
      const min = Math.min(...group.map((m) => m.min)), max = Math.max(...group.map((m) => m.max));
      const reason = rollRestriction(group);
      const editable = !reason;
      props.push({
        key, label: this.items.propLine(group),
        stat: group[0].stat, min, max, editable, ...(reason ? { reason } : {}),
        value: q.rolls?.[key] ?? undefined,
      });
      i = j;
    }
    const worn = new Set(Object.values(q.equipped ?? {}).map((e) => e?.id).filter(Boolean) as string[]);
    const setMembers = it.set ? this.items.all.filter((x) => x.set === it.set) : [];
    const piecesWorn = setMembers.filter((x) => worn.has(x.id)).length;
    const set = it.set ? {
      name: this.data.text(it.set),
      piecesWorn,
      totalPieces: setMembers.length,
      bonuses: [...(it.setBonuses ?? []), ...(this.items.setFull.get(it.set) ?? [])]
        .sort((a, b) => a.need - b.need)
        .map((b) => ({ need: b.need, stats: this.items.lines(b.mods), active: piecesWorn >= b.need })),
    } : undefined;
    return {
      id: it.id, name: it.name, kind: it.kind, levelReq: cand.levelReq,
      base: this.data.baseName(q.base), slot: q.slot ?? it.slot ?? this.items.slotOf(base) ?? "not equippable",
      requirements: { strength: cand.reqStr, dexterity: cand.reqDex, ethereal: cand.eth },
      sockets: cand.sockets, apply: cand.apply,
      ...(it.runes ? { runes: it.runes.map(this.runeName), recipeFixed: true } : {}),
      stats: this.items.lines(it.mods), props,
      ...(set ? { set } : {}),
      ...(it.notes.length ? { notes: [...new Set(it.notes)] } : {}),
    };
  }
  skill(clsName: string, name: string, level: number, points?: Record<string, number>) {
    const cls: Cls = parseClass(clsName), s = this.data.findSkill(name, cls);
    const pts = new Map<string, number>([[s.skill!, Math.min(level, num(s.maxlvl, 20))]]);
    for (const [k, v] of Object.entries(points ?? {})) pts.set(this.data.findSkill(k, cls).skill!, v);
    const b: Build = { cls, level: 99, difficulty: "normal", points: pts, questsDone: true, questTiers: 1, spare: "vitality", enemyRes: {}, sundered: false };
    const sim = new Sim(this.data, b, new Keys(), s), S = new Float64Array(4000);
    sim.run(S, undefined, 0, 0);
    if (level > pts.get(s.skill!)!) S[sim.keys.id(`item_singleskill:${s.skill!.toLowerCase()}`)] = level - pts.get(s.skill!)!;
    const r = sim.run(S, undefined, 0, 0), c = sim.ctx(s, S);
    const calcs = [1, 2, 3, 4, 5].flatMap((i) => { const l = s[`*calc${i} desc`]?.replace(/"/g, ""); try { return l && s[`calc${i}`] ? [`${l} = ${compile(s[`calc${i}`])(c)}`] : []; } catch { return []; } });
    return {
      skill: this.data.skillName(s), internalName: s.skill, class: CLASS_NAMES[cls], tree: this.data.tabName(this.data.skillTab(s)),
      requiredLevel: num(s.reqlevel), maxPoints: num(s.maxlvl, 20), prerequisites: sim.prereqs(s).map((x) => this.data.skillName(x)),
      effectiveLevel: r.skillLevel, element: s.EType ?? "physical", weaponDamageShare: num(s.SrcDam) ? `${Math.round((num(s.SrcDam) / 128) * 100)}%` : undefined,
      flatDamage: Object.fromEntries(Object.entries(r.byElement).map(([k, v]) => [k, `${Math.round(v![0])}-${Math.round(v![1])}`])),
      synergies: sim.synergies().map((n) => this.data.skillName(this.data.skill(n)!)),
      formulas: { elementalSynergy: s.EDmgSymPerCalc, physicalSynergy: s.DmgSymPerCalc }, values: calcs, caveats: this.optimizer.caveats(s),
    };
  }
  skillDetail(clsName: string, id: string) {
    const cls: Cls = parseClass(clsName);
    const s = this.data.findSkill(id, cls);
    const desc = this.data.table("skilldesc").find((r) => r.skilldesc === s.skilldesc);
    const clean = (raw: string | undefined) => (raw ?? "").split("\n").map((l) => l.replace(/ÿc./g, "").trimEnd()).filter(Boolean).join("\n");
    const long = clean(this.data.strings.get(desc?.["str long"] ?? ""));
    const short = clean(this.data.strings.get(desc?.["str short"] ?? ""));
    const description = long || short || null;
    const b: Build = { cls, level: 99, difficulty: "normal", points: new Map(), questsDone: true, questTiers: 1, spare: "vitality", enemyRes: {}, sundered: false };
    const sim = new Sim(this.data, b, new Keys(), s);
    const unmodeled = new Set<string>();
    for (const f of [s.DmgSymPerCalc, s.EDmgSymPerCalc, s.ELenSymPerCalc]) {
      for (const m of (f ?? "").matchAll(/skill\('([^']+)'\.(\w+)\)/g)) {
        if (m[2] !== "blvl" && m[2] !== "lvl" && !/^clc\d$/.test(m[2])) unmodeled.add(m[1]);
      }
    }
    const incoming: string[] = [];
    for (const other of this.data.skills.values()) {
      if (other.charclass !== cls || other.skill === s.skill) continue;
      const otherSim = new Sim(this.data, b, new Keys(), other);
      if (otherSim.synergies().includes(s.skill!)) incoming.push(other.skill!);
    }
    return {
      id: s.skill!, name: this.data.skillName(s), class: CLASS_NAMES[cls],
      tree: this.data.tabName(this.data.skillTab(s)),
      description, descriptionAvailable: !!description,
      unlock: num(s.reqlevel, 1), max: num(s.maxlvl, 20),
      prerequisites: [s.reqskill1, s.reqskill2, s.reqskill3].filter(Boolean).map((n) => this.data.skill(n)!.skill!),
      element: s.EType ?? "physical", passive: s.passive === "1",
      synergies: sim.synergies(), incoming,
      unmodeled: [...unmodeled], caveats: this.optimizer.caveats(s),
    };
  }
  skills(clsName: string) {
    const cls = parseClass(clsName), by: Record<string, string[]> = {};
    for (const s of this.data.skills.values()) if (s.charclass === cls) (by[this.data.tabName(this.data.skillTab(s))] ??= []).push(`${this.data.skillName(s)} (level ${s.reqlevel ?? 1})`);
    return by;
  }
  optimize(req: Request) { return this.optimizer.optimize(req); }
  upgradesExact(req: Request & { exactGear: Equipment; skillPoints: Record<string, number>; locks?: SlotName[]; upgradeOptions?: UpgradeOptions & { source?: "owned" | "craft" | "catalog" | "all" } }) {
    return this.optimizer.upgradesExact(req);
  }
  upgrades(req: Request & UpgradeOptions & { gear: Partial<Record<SlotName, string>> }) {
    if (!req.gear) throw new Error("Supply current gear by slot, or {} for an empty build.");
    const { comparison, ...baseline } = this.evaluate(req, req);
    return { objective: req.objective ?? "hit", baseline, ...comparison! };
  }
  evaluate(req: Request & { gear?: Partial<Record<SlotName, string>> }, upgrades?: UpgradeOptions) {
    const { gear = {}, ...rest } = req;
    checkSlots(gear ?? {});
    const locked = Object.fromEntries(SLOTS.map((s) => [s, gear[s] ?? "empty"])) as Record<SlotName, string>;
    const { alternatives: _a, search: _s, ...out } = this.optimizer.optimize({ ...rest, locked, restarts: 0 }, upgrades);
    return out;
  }
  monster(name: string, difficulty: Difficulty) { return this.optimizer.monsterResists(name, difficulty); }
  monsterList(difficulty: Difficulty, query?: string, limit = 50) {
    return this.optimizer.monsterList(difficulty, query, limit);
  }
  /** Resolve an encounter model to starting resistances plus an explanation
   *  of the precedence: monster/average base, then `all`, then per-element. */
  targetPreview(target: { kind: "average" | "monster"; id?: string; difficulty?: Difficulty; enemyResist?: Partial<Record<string, number>>; versus?: "demon" | "undead"; sundered?: boolean }, difficulty: Difficulty) {
    const diff = target.difficulty ?? difficulty;
    if (target.kind === "monster" && !target.id) throw new Error("Monster target requires an id.");
    const base = target.kind === "monster" && target.id
      ? this.optimizer.monsterResistsById(target.id, diff)
      : { id: undefined, name: "Average enemy", resists: this.optimizer.typicalResists(diff) };
    const steps: { element: string; from: number; to: number; source: string }[] = [];
    const resists: Record<string, number> = { ...base.resists };
    const apply = (element: string, value: number, source: string) => {
      steps.push({ element, from: resists[element] ?? 0, to: value, source });
      resists[element] = value;
    };
    if (target.enemyResist?.all !== undefined) for (const e of ["phys", "fire", "cold", "ltng", "pois", "mag"]) apply(e, target.enemyResist.all, "all override");
    for (const e of ["phys", "fire", "cold", "ltng", "pois", "mag"]) {
      const v = target.enemyResist?.[e];
      if (v !== undefined) apply(e, v, "element override");
    }
    return { difficulty: diff, id: base.id, name: base.name, resists, steps, versus: target.versus ?? null, sundered: target.sundered ?? false };
  }
}

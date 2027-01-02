import { mercenaryEligibility, mercenaryVariants, type MercenaryGear } from "./mercenary.ts";
import { improveRanks, spent } from "./allocation.ts";
import { compareUpgrades, type UpgradeOptions } from "./upgrades.ts";
import { Stock, type Inventory, type Consumption } from "./inventory.ts";
import { throughput, type Timing } from "./throughput.ts";
import { compile } from "./calc.ts";
import { num, parseClass, type Cls, type Data, type Row } from "./data.ts";
import { Items, type Item, type Slot, type Mod } from "./items.ts";
import { questCreditOf, resolveRewards, type RewardCredit } from "./quest-rewards.ts";
import { ELEMS, Keys, Sim, toVec, type Build, type DamageTrace, type Difficulty, type Elem, type Result, type Roll, type Vec, type Weapon } from "./sim.ts";

export const SLOTS = ["helm", "armor", "weapon", "offhand", "gloves", "belt", "boots", "amulet", "ring1", "ring2"] as const;
export type SlotName = (typeof SLOTS)[number];

export function checkSlots(gear: Partial<Record<SlotName, string>>) {
  for (const [slot, item] of Object.entries(gear)) {
    if (!SLOTS.includes(slot as SlotName)) throw new Error(`Unknown gear slot "${slot}".`);
    if (typeof item !== "string" || !item.trim()) throw new Error(`Specify an item or "empty" for ${slot}.`);
  }
}

export { applyRolls, resolveFillers, rollRestriction, type ExactItem, type Equipment } from "./exact.ts";
import { applyRolls, resolveFillers, type ExactItem, type Equipment } from "./exact.ts";

export interface Request {
  exactGear?: Equipment;
  minimumSkillPoints?: Record<string, number>;
  inventory?: Inventory;
  objective?: "hit" | "dps"; timing?: Timing;
  class: string; level: number; skill: string;
  difficulty?: Difficulty;
  /** hard points by skill name; omitted = chosen automatically */
  skillPoints?: Record<string, number>;
  constraints?: Record<string, number>;
  /** percent of extra damage each point of a sheet stat is worth */
  weights?: Record<string, number>;
  locked?: Partial<Record<SlotName, string>>;
  exclude?: string[];
  kinds?: ("unique" | "set" | "runeword")[];
  maxRune?: string;
  roll?: Roll;
  enemyResist?: Partial<Record<Elem | "all", number>>; monster?: string; monsterId?: string; sundered?: boolean; versus?: "demon" | "undead";
  /** One validated encounter model; takes precedence over the flat fields. */
  target?: { kind: "average" | "monster"; id?: string; difficulty?: Difficulty; enemyResist?: Partial<Record<Elem | "all", number>>; versus?: "demon" | "undead"; sundered?: boolean };
  spareStats?: Build["spare"]; questsDone?: boolean;
  /** Explicit reward profile: claimed reward ids per difficulty. Mutually
   *  exclusive with the legacy `questsDone` switch set to true. */
  questRewards?: { earned?: Partial<Record<Difficulty, string[]>> };
  /** flat extra stats from charms, jewels or buffs, by itemstatcost name */
  extraStats?: Record<string, number>;
  /** Supported mods from active charm placements, applied once. */
  charmMods?: Mod[];
  /** Hireling snapshot; its gear is reserved from shared stock first. */
  mercenary?: { variant: string; level: number; difficulty?: Difficulty; gear?: Partial<Record<"weapon" | "helm" | "armor", ExactItem>>; effectsEnabled?: boolean };
  /** Hero-affecting aura mods from the hireling, computed by the planner. */
  mercenaryAuras?: Mod[];
  seed?: number;   restarts?: number;
  /** also try every pair of swaps on the winner; slow (tens of seconds) but catches what the quick search misses */
  thorough?: boolean;
  /** final evaluation only: attach the damage explanation trace */
  trace?: boolean;
}
export interface Cand {
  fixedSockets?: number; fixedFillers?: (string | null)[]; looseFillers?: (string | null)[]; copyId?: string; ownedRolls?: Record<string, number>; item?: Item; name: string; vec: Vec; base?: Row; types: Set<string>; twoHanded: boolean; sockets: number; apply: number;
  reqStr: number; reqDex: number; ed: number; maxEd: number; eth: boolean; set?: string; bonuses: { need: number; vec: Vec }[]; levelReq: number;
}
interface Filler { code: string; name: string; vecs: Vec[]; eds: number[] }
export interface Pick { exact?: ExactItem; slot: SlotName; name: string; kind: string; base: string; levelReq: number; sockets?: string; stats: string[]; notes?: string[]; damageLossWithout?: number }

const EMPTY: Cand = { name: "(empty)", vec: [], types: new Set(), twoHanded: false, sockets: 0, apply: 1, reqStr: 0, reqDex: 0, ed: 0, maxEd: 0, eth: false, bonuses: [], levelReq: 0 };

function matchesRolls(exact: ExactItem, rolls: Record<string, number> = {}) {
  return !exact.rolls || (Object.keys(rolls).length === Object.keys(exact.rolls).length &&
    Object.entries(exact.rolls).every(([key, value]) => rolls[key] === value));
}

function socketRunes(gear: Cand[]) {
  const demand = new Map<string, number>();
  // Fillers installed in an owned exact copy are already part of that item.
  // Only manually specified fillers on loose/crafted gear consume stock.
  for (const c of gear) for (const code of c.looseFillers ?? (c.copyId ? [] : c.fixedFillers ?? [])) {
    if (code && /^r\d\d$/.test(code)) demand.set(code, (demand.get(code) ?? 0) + 1);
  }
  return demand;
}

export interface MonsterRef {
  /** Stable table Id from a picker/draft; takes precedence over `monster`. */
  monsterId?: string;
  /** Legacy free-text name; matched case-insensitively, exact before substring. */
  monster?: string;
}

export interface ResolvedMonster {
  id: string;
  name: string;
  /** Resists for every difficulty, keyed by difficulty. */
  resists: Record<Difficulty, Record<Elem, number>>;
}

export type MonsterResolution =
  | { status: "resolved"; monster: ResolvedMonster }
  | { status: "ambiguous"; query: string; matches: { id: string; name: string }[] }
  | { status: "missing"; monsterId?: string; query?: string };

const DIFF_SUFFIX: Record<Difficulty, string> = { normal: "", nightmare: "(N)", hell: "(H)" };
const RESIST_COLS: Record<Elem, string> = { phys: "ResDm", fire: "ResFi", cold: "ResCo", ltng: "ResLi", pois: "ResPo", mag: "ResMa" };

function resistsForRow(d: Data, r: Row, diff: Difficulty): Record<Elem, number> {
  const x = DIFF_SUFFIX[diff];
  return Object.fromEntries(ELEMS.map((e) => [e, num(r[RESIST_COLS[e] + x])])) as Record<Elem, number>;
}

function resolvedMonster(d: Data, r: Row): ResolvedMonster {
  return {
    id: r.Id!,
    name: d.text(r.NameStr),
    resists: Object.fromEntries((Object.keys(DIFF_SUFFIX) as Difficulty[]).map((diff) => [diff, resistsForRow(d, r, diff)])) as Record<Difficulty, Record<Elem, number>>,
  };
}

/**
 * Resolve a legacy monster reference without guessing. `monsterId` is matched
 * exactly (as the picker stores it); `monster` keeps the historic loose
 * matching — id, then exact localized name, then substring, all
 * case-insensitive. A stage matching more than one row is `ambiguous` even
 * when an earlier silent pick would have chosen the first row; an unmatched
 * id or name is `missing`. The raw query text is retained in the verdict.
 */
export function resolveMonster(d: Data, ref: MonsterRef): MonsterResolution {
  if (typeof ref.monsterId === "string" && ref.monsterId.trim()) {
    const hits = d.table("monstats").filter((r) => r.Id === ref.monsterId);
    if (hits.length === 1) return { status: "resolved", monster: resolvedMonster(d, hits[0]!) };
    if (hits.length > 1) {
      return { status: "ambiguous", query: ref.monsterId, matches: hits.map((r) => ({ id: r.Id!, name: d.text(r.NameStr) })) };
    }
    return { status: "missing", monsterId: ref.monsterId, query: ref.monsterId };
  }
  if (typeof ref.monster !== "string" || !ref.monster.trim()) return { status: "missing" };
  const q = ref.monster.trim().toLowerCase();
  const byId: Row[] = [], byIdFold: Row[] = [], byName: Row[] = [], bySubstring: Row[] = [];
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
    if (hits.length === 1) return { status: "resolved", monster: resolvedMonster(d, hits[0]!) };
    if (hits.length > 1) {
      return { status: "ambiguous", query: ref.monster, matches: hits.map((r) => ({ id: r.Id!, name: d.text(r.NameStr) })) };
    }
  }
  return { status: "missing", query: ref.monster };
}
export class Optimizer {
  readonly d: Data; readonly items: Items;
  constructor(d: Data, items: Items) { this.d = d; this.items = items; }

  prepare(req: Request) {
    const d = this.d, cls = parseClass(req.class);
    if (!Number.isInteger(req.level) || req.level < 1 || req.level > 99) throw new Error("level must be an integer from 1 to 99");
    const skill = d.findSkill(req.skill, cls);
    const t = req.target;
    const difficulty = t?.difficulty ?? req.difficulty ?? "hell", roll = req.roll ?? "avg";
    if (!["normal", "nightmare", "hell"].includes(difficulty)) throw new Error("Invalid difficulty");
    if (req.questsDone !== undefined && typeof req.questsDone !== "boolean") throw new Error("questsDone must be boolean");
    let rewards: RewardCredit | undefined;
    if (req.questRewards !== undefined) {
      if (req.questsDone === true) throw new Error("Quest reward modes conflict: an explicit quest reward profile cannot be combined with questsDone set to true. Set questsDone to false, or omit the profile for the legacy tier credit.");
      if (typeof req.questRewards !== "object" || req.questRewards === null || Array.isArray(req.questRewards)) throw new Error("questRewards must be an object naming earned reward ids per difficulty.");
      const earned = req.questRewards.earned ?? {};
      if (typeof earned !== "object" || earned === null || Array.isArray(earned)) throw new Error("questRewards.earned must name reward ids per difficulty.");
      rewards = resolveRewards(earned);
    }
    const enemyRes: Partial<Record<Elem, number>> = { ...this.typicalResists(difficulty) };
    const monsterId = t ? (t.kind === "monster" ? t.id : undefined) : req.monsterId;
    if (t?.kind === "monster" && !monsterId) throw new Error("Monster target requires an id.");
    if (monsterId) Object.assign(enemyRes, this.monsterResistsById(monsterId, difficulty).resists);
    else if (!t && req.monster) Object.assign(enemyRes, this.monsterResists(req.monster, difficulty).resists);
    const overrides = t ? t.enemyResist : req.enemyResist;
    for (const e of ELEMS) { const v = overrides?.[e] ?? overrides?.all; if (v !== undefined) enemyRes[e] = v; }
    const b: Build = { cls, level: req.level, difficulty, points: new Map(), questsDone: req.questsDone ?? true, questTiers: req.questRewards !== undefined ? 0 : req.questsDone === false ? 0 : { normal: 1, nightmare: 2, hell: 3 }[difficulty], rewards, spare: req.spareStats ?? "vitality", enemyRes, sundered: t ? t.sundered ?? false : req.sundered ?? false, versus: t ? t.versus : req.versus };
    const keys = new Keys();
    const sim = new Sim(d, b, keys, skill);
    if (num(skill.reqlevel) > req.level) throw new Error(`${d.skillName(skill)} needs level ${skill.reqlevel}.`);
    const base = toVec(d, keys, [
      ...Object.entries(req.extraStats ?? {}).map(([k, v]) => { const [stat, param] = k.split(":"); return { stat: stat!, param, min: v, max: v, code: "extra" } as Mod; }),
      ...(req.charmMods ?? []),
      ...(req.mercenaryAuras ?? []),
    ], req.level, roll);
    const runeCap = req.maxRune ? this.runeNumber(req.maxRune) : 99;
    const maxRune = (c: string) => !/^r\d\d$/.test(c) || +c.slice(1) <= runeCap;
    return { d, cls, skill, b, keys, sim, base, roll, maxRune };
  }
  runeNumber(n: string): number {
    const g = [...this.d.gems.values()].find((x) => x.name!.toLowerCase().replace(" rune", "") === n.trim().toLowerCase().replace(" rune", ""));
    if (!g || !/^r\d\d$/.test(g.code!)) throw new Error(`Unknown rune "${n}"`);
    return +g.code!.slice(1);
  }
  /** Resolve a monster by stable table Id. Missing IDs never fall back. */
  monsterResistsById(id: string, diff: Difficulty) {
    const r = resolveMonster(this.d, { monsterId: id });
    if (r.status === "resolved") return { id: r.monster.id, name: r.monster.name, resists: r.monster.resists[diff] };
    if (r.status === "ambiguous") {
      throw new Error(`Ambiguous monster id "${id}": matches multiple rows (${r.matches.map((m) => `${m.id} (${m.name})`).join(", ")}). Choose a specific monster id.`);
    }
    throw new Error(`No monster with id "${id}" in the current tables.`);
  }
  monsterResists(name: string, diff: Difficulty) {
    const r = resolveMonster(this.d, { monster: name });
    if (r.status === "resolved") return { id: r.monster.id, name: r.monster.name, resists: r.monster.resists[diff] };
    if (r.status === "ambiguous") {
      throw new Error(`Ambiguous monster "${name}": matches multiple rows (${r.matches.map((m) => `${m.id} (${m.name})`).join(", ")}). Choose a specific monster id.`);
    }
    throw new Error(`No monster matches "${name}".`);
  }
  /** Localized names shared by more than one picker-eligible row, in table order. */
  duplicateMonsterNames(): string[] {
    const counts = new Map<string, number>();
    for (const r of this.d.table("monstats")) {
      if (!r.Id || r.enabled !== "1" || r.killable !== "1" || r.npc === "1") continue;
      const name = this.d.text(r.NameStr);
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].filter(([, n]) => n > 1).map(([name]) => name);
  }
  /** Searchable monster projection for the planner picker. */
  monsterList(diff: Difficulty, query?: string, limit = 50) {
    const x = { normal: "", nightmare: "(N)", hell: "(H)" }[diff];
    const c: Record<Elem, string> = { phys: "ResDm", fire: "ResFi", cold: "ResCo", ltng: "ResLi", pois: "ResPo", mag: "ResMa" };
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
  typicalResists(diff: Difficulty): Record<Elem, number> {
    const x = { normal: "", nightmare: "(N)", hell: "(H)" }[diff];
    const rows = this.d.table("monstats").filter((r) => r.Id && r.enabled === "1" && r.killable === "1" && r.npc !== "1");
    const c: Record<Elem, string> = { phys: "ResDm", fire: "ResFi", cold: "ResCo", ltng: "ResLi", pois: "ResPo", mag: "ResMa" };
    return Object.fromEntries(ELEMS.map((e) => { const v = rows.map((r) => num(r[c[e] + x])).filter((n) => n < 100); return [e, Math.round(v.reduce((a, n) => a + n, 0) / v.length)]; })) as Record<Elem, number>;
  }
  /** What the damage number leaves out for this particular skill. */
  caveats(s: Row): string[] {
    const out: string[] = [];
    if (num(s.SrcDam)) out.push("Per hit, before hit chance. Attack speed, crushing blow and open wounds are not in the damage number.");
    else out.push("Per hit or missile. Cast rate is not in the damage number, so set an fcr constraint for your breakpoint.");
    if (s.summon) out.push("Summon or trap: this is the skill's own listed damage, not the minion's full attack.");
    if (s.EType === "pois") out.push("Poison is total damage over the full duration.");
    if (s.aura === "1") out.push("Aura: this is the damage per pulse.");
    if (/^(Smite|Shield Throw)$/.test(s.skill!)) out.push("Shield base damage is not included.");
    if (/kick|Dragon T/i.test(s.skill!)) out.push("Kick base damage is not included.");
    return out;
  }

  /** Detail view only: resolve one item/base without the search constraints. */
  candForDetail(p: ReturnType<Optimizer["prepare"]>, it: Item, base: Row, rolls?: Record<string, number>) {
    return this.cand(p, it, base, rolls);
  }
  private skillAllows(skill: Row, types: Set<string>): boolean {
    const want = [skill.itypea1, skill.itypea2, skill.itypea3].filter(Boolean) as string[];
    const not = [skill.etypea1, skill.etypea2].filter(Boolean) as string[];
    return (!want.length || want.some((t) => types.has(t))) && !not.some((t) => types.has(t));
  }
  private cand(p: ReturnType<Optimizer["prepare"]>, it: Item, base: Row, rolls?: Record<string, number>): Cand | undefined {
    const { d, keys, roll, b } = p, isW = base._table === "weapons";
    const wearer = d.baseClass(base);
    if (wearer && wearer !== b.cls) return undefined;
    const twoHanded = base["2handed"] === "1" && !(base["1or2handed"] === "1" && b.cls === "bar");
    const apply = num(base.gemapplytype);
    let mods = applyRolls(it.mods, rolls);
    if (it.runes) mods = [...mods, ...it.runes.flatMap((r) => this.items.gemMods(r, apply))];
    const levelReq = Math.max(it.levelReq, num(base.levelreq));
    if (levelReq > b.level) return undefined;
    const sum = (s: string) => mods.filter((m) => m.stat === s).reduce((a, m) => a + (roll === "min" ? m.min : roll === "max" ? m.max : (m.min + m.max) / 2), 0);
    const eth = sum("ethereal") > 0, ease = 1 + sum("item_req_percent") / 100;
    const all = toVec(d, keys, mods, b.level, roll);
    const kEd = keys.id("damage_percent"), kMax = keys.id("maxdamage_percent");
    const ed = isW ? all.find((x) => x[0] === kEd)?.[1] ?? 0 : 0, maxEd = isW ? all.find((x) => x[0] === kMax)?.[1] ?? 0 : 0;
    const vec = isW ? all.filter((x) => x[0] !== kEd && x[0] !== kMax) : all;
    const need = (r: string | undefined) => Math.max(0, Math.floor(num(r) * ease) - (eth ? 10 : 0));
    return {
      item: it, name: it.name, vec, base, types: d.baseTypes(base), twoHanded, apply, levelReq, eth, ed, maxEd, set: it.set,
      sockets: it.kind === "runeword" ? 0 : Math.min(6, Math.floor(sum("item_numsockets"))),
      reqStr: need(base.reqstr), reqDex: need(base.reqdex),
      bonuses: (it.setBonuses ?? []).map((x) => ({ need: x.need, vec: toVec(d, keys, x.mods, b.level, roll) })),
    };
  }
  private candForCopy(p: ReturnType<Optimizer["prepare"]>, it: Item, base: Row, copy: import("./inventory.ts").InventoryCopy): Cand | undefined {
    const candidate = this.cand(p, it, base, copy.rolls);
    if (!candidate) return undefined;
    if (copy.fillers?.some(code => code && num(this.d.bases.get(code)?.levelreq) > p.b.level)) return undefined;
    const fillers = resolveFillers({ id: it.id, base: base.code!, ...(copy.fillers ? { fillers: copy.fillers } : {}) }, candidate.sockets, p.b.level, this.d.gems, this.d.bases, !!it.runes);
    return { ...candidate, copyId: copy.id, ownedRolls: copy.rolls, fixedSockets: candidate.sockets, fixedFillers: fillers, sockets: 0 };
  }
  private exactSockets(match: Cand, row: Cand, exact: ExactItem, level: number, slot: string, stock?: Stock): Cand {
    const installed = row.fixedFillers ?? [];
    const fillers = row.copyId && exact.fillers === undefined && exact.filler === undefined
      ? installed : resolveFillers(exact, match.sockets, level, this.d.gems, this.d.bases, !!match.item?.runes);
    if (installed.some((f, i) => f !== null && fillers[i] !== f))
      throw new Error(`Installed sockets on owned copy ${row.copyId} cannot be changed in an equipment preview.`);
    const looseFillers = fillers.map((f, i) => installed[i] ? null : f);
    if (stock) for (const f of looseFillers) if (f && !/^r\d\d$/.test(f))
      throw new Error(`Socket gem "${f}" in ${slot} is not tracked by inventory. Use runes or remove the inventory restriction.`);
    return { ...match, copyId: row.copyId ?? exact.copyId, ownedRolls: row.ownedRolls ?? exact.rolls,
      fixedSockets: match.sockets, fixedFillers: fillers, looseFillers, sockets: 0 };
  }

  private mercenaryCandidates(p: ReturnType<Optimizer["prepare"]>, req: Request, stock: Stock | undefined) {
    const merc = req.mercenary;
    if (!merc?.gear) return [];
    const variant = mercenaryVariants(this.d).find(v => v.id === merc.variant);
    if (!variant) throw new Error(`Unknown hireling variant "${merc.variant}".`);
    const wearer = { ...p, b: { ...p.b, level: merc.level } };
    const heroCopies = new Set(Object.values(req.exactGear ?? {}).map(e => e.copyId));
    const mercCands: Cand[] = [];
    for (const [slot, entry] of Object.entries(merc.gear)) {
      if (!entry) continue;
      const verdict = mercenaryEligibility(this.d, this.items, variant, merc.level, slot as keyof MercenaryGear, entry);
      if (!verdict.ok) throw new Error(`Invalid mercenary gear for ${verdict.reasons.join(" ")}`);
      const item = this.items.byId(entry.id)!;
      const base = this.d.bases.get(entry.base)!;
      const copies = stock?.copiesFor(item, base) ?? [];
      // A bound copy must match exactly. For unbound gear leave the hero's
      // named copies alone and select compatible installed sockets.
      const copy = entry.copyId ? copies.find(c => c.id === entry.copyId) : copies.find(c =>
        !heroCopies.has(c.id) && matchesRolls(entry, c.rolls) &&
        (entry.fillers === undefined && entry.filler === undefined ||
          !c.fillers?.some((f, i) => f && f !== (entry.fillers ? entry.fillers[i] : entry.filler))));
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
  private reserveMercenary(p: ReturnType<Optimizer["prepare"]>, req: Request, stock: Stock | undefined) {
    const mercCands = this.mercenaryCandidates(p, req, stock);
    if (!stock || !mercCands.length) return;
    if (!stock.take(mercCands, socketRunes(mercCands)))
      throw new Error("Mercenary gear is not available in the shared stock; hero gear cannot reuse it.");
  }

  /** Planner upgrades: one-slot replacements against the exact current
   *  loadout, hard points and target. Other slots keep their exact copies;
   *  only the tested slot is released. Candidates are re-evaluated as exact
   *  gear so previews replay bit-for-bit. */
  upgradesExact(req: Request & { exactGear: Equipment; skillPoints: Record<string, number>; locks?: SlotName[]; upgradeOptions?: UpgradeOptions & { source?: "owned" | "craft" | "catalog" | "all" } }) {
    const { exactGear, skillPoints, locks = [], upgradeOptions = {} } = req;
    const { slots: onlySlots, prices = {}, budget, limit = 10, source = "all" } = upgradeOptions;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("limit must be 1 to 50");
    if (onlySlots && onlySlots.some((s) => !SLOTS.includes(s))) throw new Error("Unknown upgrade slot.");
    const costs = new Map(Object.entries(prices).map(([k, v]) => [k.toLowerCase(), v]));
    if ([...costs.values(), budget ?? 0].some((v) => !Number.isFinite(v) || v < 0)) throw new Error("Prices and budget must be nonnegative numbers.");
    const p = this.prepare(req);
    // Evaluate the entire replacement in one stock transaction. This reserves
    // other slots, installed sockets, recipes and companion gear together.
    const evalExact = (gear: Equipment, inventory: Inventory | undefined) => this.optimize({
      ...req, inventory, exactGear: gear, skillPoints, restarts: 0, kinds: [],
      locked: Object.fromEntries(SLOTS.map(s => [s, gear[s]?.id ?? "empty"])),
    });
    const metric = (r: ReturnType<typeof evalExact>) => {
      const t = r.throughput;
      return t ? r.damageExact * 25 * t.hitsPerCycle * t.hitChance / t.frames : r.damageExact;
    };
    const baseline = evalExact(exactGear, req.inventory);
    const before = metric(baseline);
    const free = { ...req, exactGear: undefined, locked: undefined };
    const stock = req.inventory && new Stock(req.inventory, this.items, n => this.runeNumber(n));
    const owned = stock && source !== "catalog" ? this.candidates(p, free, stock) : undefined;
    const catalog = source === "all" || source === "catalog" ? this.candidates(p, free, undefined, source === "catalog") : undefined;
    const fixedHands = req.timing?.stat === "ias";
    const sig = (eq: ExactItem | undefined) => eq ? `${eq.id}|${eq.base}|${eq.copyId ?? ""}|${(eq.fillers ?? (eq.filler ? [eq.filler] : [])).join(",")}|${JSON.stringify(eq.rolls ?? {})}` : "";
    const round = (v: number) => Math.round(v * 100) / 100;
    const recommendations: Record<string, unknown>[] = [];
    const rejected: { slot: SlotName; item: string; reason: string }[] = [];
    for (const slot of SLOTS) {
      if (onlySlots && !onlySlots.includes(slot)) continue;
      if (locks.includes(slot)) continue;
      if (fixedHands && (slot === "weapon" || slot === "offhand")) continue;
      const seenCandidateKeys = new Set<string>();
      for (const c of [...(owned?.[slot] ?? []), ...(catalog?.[slot] ?? [])]) {
        if (!c.item || !c.base) continue;
        const exact: ExactItem = {
          id: c.item.id, base: c.base.code ?? "",
          ...(c.copyId ? { copyId: c.copyId } : {}),
          ...(c.ownedRolls ? { rolls: c.ownedRolls } : {}),
          ...(c.fixedFillers?.length ? { fillers: c.fixedFillers } : {}),
        };
        const key = sig(exact);
        if (seenCandidateKeys.has(key)) continue;
        if (sig(exact) === sig(exactGear[slot])) continue;
        const cost = costs.get(c.name.toLowerCase());
        if (budget !== undefined && (cost === undefined || cost > budget)) continue;
        const fromStock = owned?.[slot].includes(c);
        let after;
        try {
          after = evalExact({ ...exactGear, [slot]: exact }, fromStock ? req.inventory : undefined);
        } catch {
          // An owned candidate may already be reserved in another slot.
          // Leave the catalog equivalent eligible for an unrestricted replay.
          continue;
        }
        seenCandidateKeys.add(key);
        const used = after.inventoryUsed?.[after.gear.filter(g => g.exact).findIndex(g => g.slot === slot)];
        if ((source === "owned" || source === "craft") && used?.source !== source) continue;
        if (!after.feasible) {
          if (rejected.length < 5) rejected.push({ slot, item: c.name, reason: after.unmet?.join(" · ") || "infeasible" });
          continue;
        }
        const gain = metric(after) - before;
        if (round(gain) <= 0) continue;
        const sheetChanges = Object.fromEntries(
          Object.entries(after.sheet).map(([k, v]) => [k, round(v - baseline.sheet[k])]).filter(([, v]) => v !== 0),
        );
        recommendations.push({
          slot, replace: exactGear[slot]?.id ?? "(empty)", item: c.name, base: c.base.code,
          // Both sides of the swap, spelled out: what is worn now with its copy,
          // rolls and socket order, and what would replace it.
          replaceExact: exactGear[slot] ?? null,
          replaceName: exactGear[slot] ? this.items.all.find(i => i.id === exactGear[slot]!.id)?.name ?? exactGear[slot]!.id : null,
          exact, after: round(metric(after)), gain: round(gain), rawGain: gain,
          percent: before > 0 ? round(100 * gain / before) : null,
          // A bought word still shows its recipe: that is the socket order it arrives in.
          cost: cost ?? null, source: used?.source ?? "catalog",
          runes: (used?.runes ?? c.item.runes ?? []).map(code => this.d.gems.get(code)?.name ?? code),
          fillers: exact.fillers ?? null,
          framesBefore: baseline.throughput?.frames, frames: after.throughput?.frames,
          sheetChanges,
        });
      }
    }
    recommendations.sort((a, b) =>
      (b.rawGain as number) - (a.rawGain as number) || (a.cost as number ?? Infinity) - (b.cost as number ?? Infinity)
      || String(a.item).localeCompare(String(b.item)) || String(a.slot).localeCompare(String(b.slot)));
    for (const rec of recommendations) delete rec.rawGain;
    // What a craft that this search could not run would still need, measured
    // against the stock left after the other slots and the hireling took their
    // share: a rune that exists but is contested shows its true shortfall here.
    const shortages: { slot: SlotName; item: string; missing: { rune: string; count: number }[]; base?: string }[] = [];
    if (stock && catalog && source !== "catalog") {
      for (const slot of SLOTS) {
        if (onlySlots && !onlySlots.includes(slot)) continue;
        let shown = 0;
        for (const c of catalog[slot] ?? []) {
          const word = c.item, runes = c.item?.runes;
          if (!word || !runes || !c.base) continue;
          if (owned?.[slot]?.some(o => o.item?.id === word.id)) continue;
          const short = stock.craftShortage(word, this.items);
          if (short.base && short.missing.length === 0) continue; // craftable, just not better
          shortages.push({
            slot, item: c.name,
            missing: short.missing.map(m => ({ rune: this.d.gems.get(m.code)?.name ?? m.code, count: m.count })),
            ...(short.base ? {} : { base: `${c.base.code} with ${runes.length} sockets` }),
          });
          if (++shown >= 2) break;
        }
        if (shortages.length >= 12) break;
      }
    }
    return { before: round(before), baseline, recommendations: recommendations.slice(0, limit), rejected, shortages };
  }

  /** Sensible bases for a runeword: hardest-hitting for weapon skills, otherwise lightest and best defense. */
  private bases(p: ReturnType<Optimizer["prepare"]>, rw: Item, all = false): Row[] {
    const n = rw.runes!.length, ok = [...this.d.bases.values()].filter((b) => {
      if (num(b.gemsockets) < n || b.spawnable !== "1" || num(b.levelreq) > p.b.level || !this.items.fits(rw, b)) return false;
      const c = this.d.baseClass(b);
      if (c && c !== p.b.cls) return false;
      const t = this.d.itemTypes.get(b.type!);
      return num(t?.MaxSockets3) >= n;
    });
    if (all) return ok;
    const groups = new Map<string, Row[]>();
    for (const b of ok) { const s = this.items.slotOf(b); if (s) { const g = s === "weapon" ? `${s}:${b["2handed"] === "1"}:${this.skillAllows(p.skill, this.d.baseTypes(b))}` : s; groups.set(g, [...(groups.get(g) ?? []), b]); } }
    const out = new Set<Row>();
    for (const g of groups.values()) {
      const by = (f: (b: Row) => number, k: number) => [...g].sort((x, y) => f(y) - f(x)).slice(0, k).forEach((x) => out.add(x));
      by((b) => -(num(b.reqstr) + num(b.reqdex)), 1);
      if (g[0]._table === "weapons") { if (p.sim.isWeapon) by((b) => Math.max(num(b.mindam) + num(b.maxdam), num(b["2handmindam"]) + num(b["2handmaxdam"]), num(b.minmisdam) + num(b.maxmisdam)), 2); }
      else by((b) => num(b.maxac), 1);
    }
    return [...out];
  }

  candidates(p: ReturnType<Optimizer["prepare"]>, req: Request, stock?: Stock, catalog = false): Record<SlotName, Cand[]> {
    const out = Object.fromEntries(SLOTS.map((s) => [s, [] as Cand[]])) as Record<SlotName, Cand[]>;
    const ex = new Set((req.exclude ?? []).map((s) => s.toLowerCase()));
    const kinds = new Set(req.kinds ?? ["unique", "set", "runeword"]);
    if (req.locked) checkSlots(req.locked);
    const lockedNames = new Set(Object.values(req.locked ?? {}).map((s) => s!.toLowerCase()));
    const exactIds = new Set(Object.values(req.exactGear ?? {}).map(item => item.id));
    const dual = (t: Set<string>, two: boolean) => !two && (p.cls === "ass" ? t.has("h2h") : p.cls === "bar" ? t.has("weap") && !t.has("miss") : false);
    for (const it of this.items.all) {
      const isLocked = catalog || exactIds.has(it.id) || lockedNames.has(it.name.toLowerCase());
      if (!isLocked && (!kinds.has(it.kind) || ex.has(it.name.toLowerCase()) || (it.runes && !it.runes.every(p.maxRune)))) continue;
      if (it.kind !== "runeword" && !it.slot) continue;
      for (const base of it.kind === "runeword" ? (stock ? stock.bases : this.bases(p, it, catalog || exactIds.has(it.id))) : [it.base!]) {
        if (stock && ((it.runes && !this.items.fits(it, base)) || !stock.allows(it, base))) continue;
        const copies = stock?.copiesFor(it, base) ?? [];
        const variants = copies.map(copy => this.candForCopy(p, it, base, copy));
        if (!copies.length || (it.runes && stock?.consume([{ item: it, base }])))
          variants.push(this.cand(p, it, base));
        for (const c of variants) {
          if (stock && c && !c.copyId) {
            // Aggregate legacy inventory has no known installed fillers, but
            // exact equipment edits still need the item's native socket count.
            c.fixedSockets ??= c.sockets;
            c.sockets = 0;
          }
          if (!c || (!isLocked && base._table === "weapons" && !this.skillAllows(p.skill, c.types) && !p.skill.itypea1?.includes("sh"))) continue;
          const slot = (it.slot ?? this.items.slotOf(base)) as Slot;
          if (slot === "ring") { out.ring1.push(c); out.ring2.push(c); }
          else {
            out[slot].push(c);
            if (slot === "weapon" && dual(c.types, c.twoHanded)) out.offhand.push(c);
          }
        }
      }
    }
    for (const s of SLOTS) {
      const exact = req.exactGear?.[s];
      if (exact) {
        // A catalog candidate can appear in both rings or hands. Resolve overrides only for this copy.
        const matches = out[s].filter(c => c.item?.id === exact.id && c.base?.code === exact.base);
        const row = stock?.exactCopies
          ? matches.find(c => (!exact.copyId || c.copyId === exact.copyId) && (!c.copyId || matchesRolls(exact, c.ownedRolls)))
          : matches[0];
        if (!row) throw new Error(`Invalid item or base for ${s}. Check level, class, copy, rolls and inventory.`);
        const match = this.cand(p, row.item!, row.base!, exact.rolls ?? row.ownedRolls)!;
        out[s] = [this.exactSockets(match, row, exact, p.b.level, s, stock)];
        continue;
      }
      const want = req.locked?.[s];
      if (want) {
        if (want.toLowerCase() === "empty") { out[s] = [EMPTY]; continue; }
        const q = want.toLowerCase(), hit = out[s].filter((c) => c.name.toLowerCase() === q);
        if (!hit.length) throw new Error(`Locked item "${want}" can't go in ${s} for this character (check the name, class, level and inventory).`);
        out[s] = hit;
      } else out[s].unshift(EMPTY);
    }
    return out;
  }

  // Manual gear edits are legal even before a primary or its prerequisites are chosen.
  validateEquipment(character: string, level: number, roll: Request["roll"], exactGear: Equipment, inventory?: Inventory, mercenary?: Request["mercenary"]) {
    const cls = parseClass(character);
    const skill = [...this.d.skills.values()].find(s => s.charclass === cls && num(s.reqlevel, 1) <= level)!;
    const req: Request = { class: character, level, roll, exactGear, skill: skill.skill!, kinds: [], mercenary };
    const stock = inventory && new Stock(inventory, this.items, n => this.runeNumber(n));
    const prepared = this.prepare(req);
    this.reserveMercenary(prepared, req, stock);
    const choices = this.candidates(prepared, req, stock);
    if (!stock) return;
    const gear = SLOTS.map(slot => choices[slot][0]);
    if (!stock.take(gear, socketRunes(gear)))
      throw new Error("Insufficient inventory. Check item copies and runes shared between sockets and recipes.");
    return stock;
  }

  private budget(b: Build) { return b.level - 1 + questCreditOf(b).skillPoints; }

  private cap(b: Build, skill: Row) {
    return Math.max(0, Math.min(num(skill.maxlvl, 20), b.level - num(skill.reqlevel) + 1));
  }

  /** Collect the full prerequisite tree once per skill, in dependency order. */
  private prerequisites(skill: Row): Row[] {
    const active = new Set<Row>(), done = new Set<Row>();
    const visit = (s: Row) => {
      if (active.has(s)) throw new Error(`Cyclic prerequisite in skill data for ${s.skill}`);
      if (done.has(s)) return;
      active.add(s);
      for (const name of [s.reqskill1, s.reqskill2, s.reqskill3]) {
        if (!name) continue;
        const r = this.d.skill(name);
        if (!r || r.charclass !== skill.charclass) throw new Error(`Invalid prerequisite ${name} in skill data for ${s.skill}`);
        visit(r);
      }
      active.delete(s);
      done.add(s);
    };
    visit(skill);
    done.delete(skill);
    return [...done];
  }

  private validatePoints(b: Build, main: Row) {
    let spent = 0;
    for (const [key, count] of b.points) {
      const skill = this.d.skill(key);
      if (!skill || skill.charclass !== b.cls) throw new Error(`Invalid skill for ${b.cls}: ${key}`);
      const name = this.d.skillName(skill), limit = this.cap(b, skill);
      if (!Number.isInteger(count) || count < 0) throw new Error(`${name} hard points must be a nonnegative integer.`);
      if (!count) continue;
      if (count > limit) throw new Error(`${name} hard point limit at level ${b.level} is ${limit}, got ${count}.`);
      for (const r of this.prerequisites(skill)) {
        if ((b.points.get(r.skill!) ?? 0) <= 0) throw new Error(`${name} requires a hard point in ${this.d.skillName(r)}.`);
      }
      spent += count;
    }
    if (!b.points.get(main.skill!)) throw new Error(`skillPoints must include a hard point in ${this.d.skillName(main)}.`);
    const budget = this.budget(b);
    if (spent > budget) throw new Error(`Spent ${spent} skill points with only ${budget} available.`);
    return budget - spent;
  }

  reservation(req: Request) {
    const p = this.prepare(req), points = this.floors(p, req.minimumSkillPoints);
    return { total: this.budget(p.b), reserved: spent(points), points: Object.fromEntries(points) };
  }

  private floors(p: ReturnType<Optimizer["prepare"]>, minimum: Request["minimumSkillPoints"]) {
    const plan = new Map<string, number>(), seen = new Set<string>();
    const include = (row: Row, n: number) => {
      if (n > this.cap(p.b, row)) throw new Error(`${this.d.skillName(row)} needs level ${row.reqlevel ?? 1} and allows ${this.cap(p.b, row)} ranks at this level.`);
      plan.set(row.skill!, Math.max(plan.get(row.skill!) ?? 0, n));
      for (const r of this.prerequisites(row)) {
        if (this.cap(p.b, r) < 1) throw new Error(`${row.skill} requires ${r.skill} at level ${r.reqlevel}.`);
        if (!plan.has(r.skill!)) plan.set(r.skill!, 1);
      }
    };
    include(p.skill, 1);
    if (minimum !== undefined && (!minimum || typeof minimum !== "object" || Array.isArray(minimum))) throw new Error("Invalid minimumSkillPoints.");
    for (const [name,n] of Object.entries(minimum ?? {})) {
      const row = this.d.findSkill(name,p.cls);
      if (![row.skill!, this.d.skillName(row)].some(k => k.toLowerCase() === name.trim().toLowerCase()) ||
          seen.has(row.skill!) || !Number.isInteger(n) || n < 0) throw new Error(`Invalid or duplicate minimum for ${name}.`);
      seen.add(row.skill!);
      if (n) include(row,n);
    }
    if (spent(plan) > this.budget(p.b)) throw new Error(`Priorities need ${spent(plan)} skill points with ${this.budget(p.b)} available.`);
    return plan;
  }

  /** Puts skill points where they add the most damage, assuming +5 skills and a typical weapon. */
  autoPoints(p: ReturnType<Optimizer["prepare"]>, cands: Record<SlotName, Cand[]>, first: Map<string, number>) {
    const { sim, b, keys } = p, S = new Float64Array(2000);
    S[keys.id("item_allskills")] = 5;
    let w: Weapon | undefined;
    if (sim.isWeapon) {
      const c = cands.weapon.filter((x) => x.base && this.skillAllows(p.skill, x.types)).sort((x, y) => avgBase(y) - avgBase(x))[0];
      if (c) w = { base: c.base!, types: c.types, twoHanded: c.twoHanded, ed: 200, maxEd: 0, ethereal: false };
    }
    let left = this.budget(b);
    const cap = (s: Row) => this.cap(b, s);
    const cost = (s: Row, plan: Map<string, number>): boolean => {
      for (const r of this.prerequisites(s)) {
        if (cap(r) < 1) return false;
        if (!b.points.has(r.skill!)) plan.set(r.skill!, 1);
      }
      return true;
    };
    const pool = [p.skill, ...sim.synergies().map((n) => this.d.skill(n)!), ...sim.tree.filter((s) => s.passive === "1")];
    const dmg = () => sim.run(S, w, 0, 0).damage;
    for (const [k,v] of first) { b.points.set(k, v); left -= v; }
    const primary = first.get(p.skill.skill!)!;
    const more = Math.max(0, Math.min(left, cap(p.skill) - primary));
    b.points.set(p.skill.skill!, primary + more); left -= more;
    for (let guard = 0; left > 0 && guard < 300; guard++) {
      const now = dmg();
      let best: { gain: number; plan: Map<string, number>; n: number } | undefined;
      for (const s of new Set(pool)) for (const step of [1, 5, 10]) {
        const have = b.points.get(s.skill!) ?? 0, plan = new Map<string, number>();
        if (have + step > cap(s) || !cost(s, plan)) continue;
        plan.set(s.skill!, have + step);
        const n = [...plan].reduce((a, [k, v]) => a + v - (b.points.get(k) ?? 0), 0);
        if (n > left) continue;
        const old = new Map(b.points);
        for (const [k, v] of plan) b.points.set(k, v);
        const gain = (dmg() - now) / n;
        b.points.clear(); for (const [k, v] of old) b.points.set(k, v);
        if (gain > 1e-9 && (!best || gain > best.gain)) best = { gain, plan, n };
      }
      if (!best) break;
      for (const [k, v] of best.plan) b.points.set(k, v);
      left -= best.n;
    }
  }

  optimize(req: Request, upgrades?: UpgradeOptions) {
    if (req.exactGear) {
      const locked = { ...req.locked };
      for (const [slot, item] of Object.entries(req.exactGear)) {
        if (!SLOTS.includes(slot as SlotName) || !item?.id || !item.base) throw new Error(`Invalid exact slot ${slot}`);
        locked[slot as SlotName] = item.id;
      }
      req = { ...req, locked };
    }
    const t0 = Date.now(), p = this.prepare(req), { sim, b, keys } = p;
    const speed = throughput(req, p.skill);
    const metric = speed?.dps ?? ((r: Result) => r.damage);
    const stock = req.inventory === undefined ? undefined : new Stock(req.inventory, this.items, n => this.runeNumber(n));
    this.reserveMercenary(p, req, stock);
    const cands = this.candidates(p, req, stock);
    // Register all comparison stats and auras before binding the simulation.
    const swaps = upgrades && this.candidates(p, { ...req, locked: undefined }, stock);
    if (req.timing?.stat === "ias" && (cands.weapon.length !== 1 || cands.offhand.length !== 1))
      throw new Error("IAS timing requires unambiguous weapon and offhand bases.");
    if (req.minimumSkillPoints !== undefined && req.skillPoints !== undefined)
      throw new Error("Use either skillPoints or minimumSkillPoints, never both.");
    const floors = req.skillPoints === undefined ? this.floors(p, req.minimumSkillPoints) : undefined;
    if (floors) this.autoPoints(p, cands, floors);
    else {
      if (!req.skillPoints || typeof req.skillPoints !== "object" || Array.isArray(req.skillPoints)) {
        throw new Error("skillPoints must map skill names to hard point counts.");
      }
      for (const [name, count] of Object.entries(req.skillPoints)) {
        if (!name.trim()) throw new Error("Expected a skill name in skillPoints.");
        const key = this.d.findSkill(name, p.cls).skill!;
        if (b.points.has(key)) throw new Error(`Duplicate skill allocation for ${key}.`);
        b.points.set(key, count);
      }
    }
    let unspent = this.validatePoints(b, p.skill);

    const fillers: Filler[] = [...this.d.gems.values()].filter((g) => g.code && p.maxRune(g.code) && num(this.d.bases.get(g.code)?.levelreq) <= b.level).map((g) => {
      const kEd = keys.id("damage_percent");
      const vs = [0, 1, 2].map((a) => toVec(this.d, keys, this.items.gemMods(g.code!, a), b.level, p.roll));
      return { code: g.code!, name: g.name!, vecs: [vs[0].filter((x) => x[0] !== kEd), vs[1], vs[2]], eds: [vs[0].find((x) => x[0] === kEd)?.[1] ?? 0, 0, 0] };
    });
    // Fold fixed socket effects into this slot only, outside the filler search.
    const folded = new Set<Cand>();
    for (const slot of SLOTS) for (const c of cands[slot]) {
      if (folded.has(c)) continue;
      folded.add(c);
      if (!c?.fixedFillers?.length) continue;
      for (const code of c.fixedFillers) {
        if (!code) continue;
        const f = fillers.find(x => x.code === code);
        if (!f || !f.vecs[c.apply]) throw new Error(`Invalid socket filler for ${slot}`);
        c.vec = [...c.vec, ...f.vecs[c.apply]];
        if (slot === "weapon") c.ed += f.eds[c.apply];
      }
    }
    const full = new Map([...this.items.setFull].map(([k, v]) => [k, v.map((x) => ({ need: x.need, vec: toVec(this.d, keys, x.mods, b.level, p.roll) }))]));
    sim.bindAuras();
    // Touch every lazily created column before sizing the array.
    sim.run(new Float64Array(4000), undefined, 0, 0);
    const N = 4000, S = new Float64Array(N);

    interface State { c: Cand[]; f: number[] }
    const W = SLOTS.indexOf("weapon"), O = SLOTS.indexOf("offhand");
    const requiresShield = p.skill.itypea1 === "shld";
    const legal = (s: State): boolean => {
      if (stock && !stock.consume(s.c, undefined, socketRunes(s.c))) return false;
      const w = s.c[W], o = s.c[O];
      // The simulator uses main-hand weapon damage. Shield skills require the offhand instead.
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
    const evalState = (s: State, trace?: DamageTrace): Result => {
      S.fill(0);
      for (const [k, v] of p.base) S[k] += v;
      let rs = 0, rd = 0, ed = 0;
      const sets = new Map<string, Set<string>>();
      for (let i = 0; i < s.c.length; i++) {
        const c = s.c[i];
        if (!c.base) continue;
        // The off-hand weapon's own damage doesn't add to main-hand hits.
        const off = i === O && c.types.has("weap");
        for (const [k, v] of c.vec) if (!(off && localDmg(k))) S[k] += v;
        if (c.sockets && s.f[i] >= 0) {
          const fl = fillers[s.f[i]];
          for (const [k, v] of fl.vecs[c.apply] ?? []) if (!(off && localDmg(k))) S[k] += v * c.sockets;
          if (i === W) ed += (fl.eds[c.apply] ?? 0) * c.sockets;
        }
        if (c.reqStr > rs) rs = c.reqStr;
        if (c.reqDex > rd) rd = c.reqDex;
        if (c.set) { let g = sets.get(c.set); if (!g) sets.set(c.set, (g = new Set())); g.add(c.name); }
      }
      for (const [name, g] of sets) {
        for (const c of s.c) if (c.set === name) for (const x of c.bonuses) if (g.size >= x.need) for (const [k, v] of x.vec) S[k] += v;
        for (const x of full.get(name) ?? []) if (g.size >= x.need) for (const [k, v] of x.vec) S[k] += v;
      }
      const w = s.c[W];
      return sim.run(S, w.base ? { base: w.base, types: w.types, twoHanded: w.twoHanded, ed: w.ed + ed, maxEd: w.maxEd, ethereal: w.eth } : undefined, rs, rd, trace);
    };
    const kMin = keys.id("mindamage"), kMaxd = keys.id("maxdamage"), kDmgP = keys.id("damage_percent");
    const localDmg = (k: number) => k === kMin || k === kMaxd || k === kDmgP;

    const cons = Object.entries(req.constraints ?? {}), wts = Object.entries(req.weights ?? {});
    const probe = evalState({ c: SLOTS.map(() => EMPTY), f: SLOTS.map(() => -1) });
    for (const [k] of [...cons, ...wts]) if (!(k in probe.sheet)) throw new Error(`Unknown stat "${k}". Use: ${Object.keys(probe.sheet).join(", ")}`);
    const shortfall = (r: Result, mu?: number[]) => {
      let a = (r.statPoints.short / 20) * (mu ? mu[cons.length] : 1);
      for (let i = 0; i < cons.length; i++) { const m = cons[i][1] - r.sheet[cons[i][0]]; if (m > 0) a += (m / Math.max(10, Math.abs(cons[i][1]))) * (mu ? mu[i] : 1); }
      return a;
    };
    let evals = 0;
    /** Higher is better. Damage on a log scale, small tiebreaks for survivability, strong push toward the constraints. */
    const score = (s: State, lambda = 25, mu?: number[]): number => {
      if (!legal(s)) return -Infinity;
      evals++;
      const r = evalState(s), sh = r.sheet;
      let v = Math.log(1 + metric(r)) + 0.00002 * sh.life + 0.0001 * (sh.fireRes + sh.coldRes + sh.lightRes + sh.poisonRes);
      for (const [k, w] of wts) v += (w / 100) * sh[k];
      return v - lambda * shortfall(r, mu);
    };
    let seed = req.seed ?? 1;
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pickOne = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const bestFill = (s: State, i: number, cur: number, f0: (s: State) => number): number => {
      if (!s.c[i].sockets) { s.f[i] = -1; return cur; }
      let b0 = cur, bf = s.f[i];
      for (let f = 0; f < fillers.length; f++) { s.f[i] = f; const v = f0(s); if (v > b0) { b0 = v; bf = f; } }
      s.f[i] = bf;
      return b0;
    };
    const ascend = (s: State, lists = cands, f0: (s: State) => number = (x) => score(x)): number => {
      let cur = f0(s);
      for (let pass = 0; pass < 8; pass++) {
        const before = cur;
        for (let i = 0; i < SLOTS.length; i++) {
          let bc = s.c[i], bf = s.f[i];
          const o0 = s.c[O], fo = s.f[O];
          let dropOff = false;
          for (const c of lists[SLOTS[i]]) {
            s.c[i] = c; s.f[i] = c.sockets ? (bf >= 0 ? bf : 0) : -1;
            const drop = i === W && c.twoHanded && !!o0.base && !req.locked?.offhand;
            if (drop) { s.c[O] = EMPTY; s.f[O] = -1; }
            const v = f0(s);
            if (v > cur + 1e-12) { cur = v; bc = c; bf = s.f[i]; dropOff = drop; }
            if (drop) { s.c[O] = o0; s.f[O] = fo; }
          }
          s.c[i] = bc; s.f[i] = bc.sockets ? bf : -1;
          if (dropOff) { s.c[O] = EMPTY; s.f[O] = -1; }
          cur = bestFill(s, i, f0(s), f0);
        }
        if (cur - before < 1e-9) break;
      }
      return cur;
    };
    const copy = (s: State): State => ({ c: [...s.c], f: [...s.f] });
    const start = (): State => ({ c: SLOTS.map((n) => cands[n][0]), f: SLOTS.map(() => -1) });
    const results: { s: State; v: number }[] = [];
    const keep = (s: State, v: number) => { if (v > -Infinity) results.push({ s: copy(s), v }); };

    { const s = start(); keep(s, ascend(s)); }
    // Whole sets are hard to reach one swap at a time, so try the promising ones as starting points.
    const setStarts = [...this.items.setFull.keys()].map((name) => {
      const s = results[0] ? copy(results[0].s) : start();
      const used = new Set<string>();
      let n = 0;
      SLOTS.forEach((sl, i) => { if (req.locked?.[sl]) return; const c = cands[sl].find((x) => x.set === name && !used.has(x.name)); if (c) { used.add(c.name); s.c[i] = c; s.f[i] = c.sockets ? 0 : -1; n++; } });
      if (s.c[W].twoHanded && !s.c[O].types.has("bowq") && !s.c[O].types.has("xboq")) { s.c[O] = cands.offhand[0]; s.f[O] = -1; }
      return { s, v: n > 1 ? score(s) : -Infinity };
    }).filter((x) => x.v > -Infinity).sort((a, z) => z.v - a.v).slice(0, 6);
    for (const x of setStarts) keep(x.s, ascend(x.s));
    if (!results.length) throw new Error("No legal gear combination found. Check inventory, weapon, offhand and skill compatibility.");
    // Drop items that another item in the slot beats or ties on everything that matters for this request.
    const pruned = stock ? cands : this.prune(cands, keys, (k) => {
      if (speed && k === keys.id(speed.column)) return true;
      for (const { s } of results.slice(0, 3)) {
        evalState(s); const keepS = S.slice();
        const at = (d: number) => { S.set(keepS); S[k] += d; const w = s.c[W]; const r = sim.run(S, w.base ? { base: w.base, types: w.types, twoHanded: w.twoHanded, ed: w.ed, maxEd: w.maxEd, ethereal: w.eth } : undefined, 0, 0); return [r.damage, ...cons.map(([n]) => r.sheet[n]), ...wts.map(([n]) => r.sheet[n]), r.statPoints.short]; };
        const x = at(0), y = at(20), z = at(-20);
        if (x.some((v, i) => Math.abs(v - y[i]) > 1e-9 || Math.abs(v - z[i]) > 1e-9)) return true;
      }
      return false;
    }, !!req.versus);
    // Annealing with a soft penalty lets the search overspend on a constraint in one slot and make it up in another.
    // Items are drawn with a bias toward ones that score well next to the current best gear.
    const restarts = req.restarts ?? 16, steps = 20000, SOFT = [2, 5, 1, 10, 3, 1.5];
    const rank = (from: State) => SLOTS.map((sl, i) => {
      const q = copy(from), f0 = q.f[i];
      return pruned[sl].map((c) => {
        q.c[i] = c; q.f[i] = c.sockets ? Math.max(0, f0) : -1;
        const o = q.c[O], fo = q.f[O];
        if (i === W && c.twoHanded) { q.c[O] = EMPTY; q.f[O] = -1; }
        const v = score(q, 1); q.c[O] = o; q.f[O] = fo; return { c, v };
      }).sort((a, z) => z.v - a.v).map((x) => x.c);
    });
    // The weapon decides what the rest of the gear should be, so audition many weapons, each with gear built around it.
    const auditions: { c: Cand; s: State; v: number }[] = [];
    if (restarts > 0 && !req.locked?.weapon) {
      const names = new Set<string>(), from = copy(results.reduce((a, z) => (z.v > a.v ? z : a)).s);
      const one = (c: Cand) => {
        const s = copy(from), lists = { ...pruned, weapon: [c] };
        s.c[W] = c; s.f[W] = c.sockets ? 0 : -1;
        if (!legal(s)) { s.c[O] = cands.offhand[0]; s.f[O] = -1; }
        ascend(s, lists, (x) => score(x, 2));
        const v = ascend(s, lists);
        keep(s, v); auditions.push({ c, s: copy(s), v });
      };
      for (const twoHanded of [true, false]) {
        let n = 0;
        const base = copy(from); base.c[O] = EMPTY; base.f[O] = -1;
        const ranked = pruned.weapon.filter((c) => c.base && c.twoHanded === twoHanded).map((c) => { base.c[W] = c; base.f[W] = c.sockets ? 0 : -1; return { c, v: score(base, 1) }; }).sort((a, z) => z.v - a.v);
        for (const { c, v } of ranked) { if (v === -Infinity || names.has(c.name)) continue; names.add(c.name); one(c); if (++n >= 24) break; }
      }
      auditions.sort((a, z) => z.v - a.v);
    }
    const leader = () => results.reduce((a, z) => (z.v > a.v ? z : a));
    for (let r = 0; r < restarts; r++) {
      const lead = leader(), aud = r % 2 ? auditions[(r - 1) / 2] : undefined, s = copy(aud ? aud.s : lead.s), lists = rank(s), soft = SOFT[r % SOFT.length];
      if (aud) lists[W] = [aud.c];
      let cur = score(s, soft), top = -Infinity, topS = copy(s);
      for (let k = 0; k < steps; k++) {
        const x = k / steps, T = 0.3 * (1 - x) ** 2 + 0.002, lam = soft * (1 + 6 * x * x);
        if (k % 3000 === 2999) cur = score(s, lam);
        const oc = [...s.c], of = [...s.f];
        for (let m = rnd() < 0.4 ? 2 : 1; m > 0; m--) {
          const i = Math.floor(rnd() * SLOTS.length);
          if (s.c[i].sockets && rnd() < 0.4) { s.f[i] = Math.floor(rnd() * fillers.length); continue; }
          s.c[i] = lists[i][Math.floor(lists[i].length * rnd() ** 2.2)];
          s.f[i] = s.c[i].sockets ? Math.floor(rnd() * fillers.length) : -1;
        }
        if (s.c[W].twoHanded && !req.locked?.offhand && s.c[O].base && !s.c[O].types.has("bowq") && !s.c[O].types.has("xboq")) { s.c[O] = EMPTY; s.f[O] = -1; }
        const v = score(s, lam);
        if (v >= cur || rnd() < Math.exp((v - cur) / T)) {
          cur = v;
          if (v > top - (cons.length ? 0.5 : 0)) { const h = cons.length ? score(s) : v; if (h > top) { top = h; topS = copy(s); } }
        } else { s.c = oc; s.f = of; }
      }
      keep(topS, ascend(topS, pruned));
      if (cons.length) keep(s, ascend(s, pruned));
    }
    // Two-slot swaps over the shortlisted items catch trades that one swap at a time can't make.
    if (restarts > 0) for (let round = 0; round < 4; round++) {
      const top = results.reduce((a, z) => (z.v > a.v ? z : a)), s = copy(top.s);
      let found = top.v, fs: State | undefined;
      const lists = SLOTS.map((sl, i) => pruned[sl].map((c) => {
        const c0 = s.c[i], f0 = s.f[i]; s.c[i] = c; s.f[i] = c.sockets ? Math.max(0, f0) : -1;
        const v = score(s, 1); s.c[i] = c0; s.f[i] = f0; return { c, v };
      }).sort((a, z) => z.v - a.v).slice(0, 40).map((x) => x.c));
      for (let i = 0; i < SLOTS.length; i++) for (let j = i + 1; j < SLOTS.length; j++) {
        const ci = s.c[i], cj = s.c[j], fi = s.f[i], fj = s.f[j];
        for (const x of lists[i]) for (const y of lists[j]) {
          s.c[i] = x; s.c[j] = y; s.f[i] = x.sockets ? Math.max(0, fi) : -1; s.f[j] = y.sockets ? Math.max(0, fj) : -1;
          const v = score(s);
          if (v > found + 1e-9) { found = v; fs = copy(s); }
        }
        s.c[i] = ci; s.c[j] = cj; s.f[i] = fi; s.f[j] = fj;
      }
      if (!fs) break;
      keep(fs, ascend(fs));
    }
    if (req.thorough && results.length) {
      let top = results.reduce((a, z) => (z.v > a.v ? z : a));
      for (let round = 0; round < 5; round++) {
        const s = copy(top.s); let found = top.v, fs: State | undefined;
        for (let i = 0; i < SLOTS.length; i++) for (let j = i + 1; j < SLOTS.length; j++) {
          const ci = s.c[i], cj = s.c[j], fi = s.f[i], fj = s.f[j];
          for (const x of cands[SLOTS[i]]) for (const y of cands[SLOTS[j]]) {
            s.c[i] = x; s.c[j] = y; s.f[i] = x.sockets ? Math.max(0, fi) : -1; s.f[j] = y.sockets ? Math.max(0, fj) : -1;
            const v = score(s);
            if (v > found + 1e-9) { found = v; fs = copy(s); }
          }
          s.c[i] = ci; s.c[j] = cj; s.f[i] = fi; s.f[j] = fj;
        }
        if (!fs) break;
        const v = ascend(fs); top = { s: copy(fs), v }; results.push(top);
      }
    }
    results.sort((a, z) => z.v - a.v);
    let best = results[0].s;
    if (floors && req.minimumSkillPoints !== undefined) {
      const pool = [p.skill, ...sim.synergies().map(k => this.d.skill(k)!), ...sim.tree.filter(r => r.passive === "1")];
      let ranks = new Map(b.points), highest = score(best);
      // Compare the leading loadout and distinct weapon choices. Revisit the full
      // gear list after changing points, since previous dominance may no longer hold.
      const weapons = cands.weapon.map(c => {
        const trial = copy(best);
        trial.c[W] = c; trial.f[W] = -1;
        if (c.twoHanded && !req.locked?.offhand && !legal(trial)) trial.c[O] = EMPTY;
        return { trial, value: score(trial) };
      }).filter(x => Number.isFinite(x.value)).sort((a,b) => b.value-a.value);
      const seeds = [best, ...weapons.slice(0, 6).map(x => x.trial)];
      for (const seed of seeds) {
        const trial = copy(seed);
        b.points = new Map(ranks);
        for (let round = 0; round < 2; round++) {
          const plan = improveRanks(b.points, floors, this.budget(b), pool, r => this.cap(b,r),
            r => this.prerequisites(r), points => { b.points = points; return score(trial); });
          b.points = plan;
          const fixed = score(trial);
          if (fixed > highest) { highest = fixed; ranks = plan; best = copy(trial); }
          const v = ascend(trial);
          if (v > highest) { highest = v; ranks = plan; best = copy(trial); }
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
      if (c.sockets) bestFill(trial, i, -Infinity, state => {
        const r = evalState(state);
        return shortfall(r) ? -Infinity : metric(r);
      });
      const result = evalState(trial);
      if (shortfall(result)) return;
      const sockets = trial.f[i] < 0 ? undefined : `${c.sockets}x ${fillers[trial.f[i]].name}`;
      return { result, sockets };
    }, metric, req.timing?.stat === "ias");
    const without = SLOTS.map((_, i) => { const s = copy(best); s.c[i] = EMPTY; s.f[i] = -1; return legal(s) ? 1 - evalState(s).damage / Math.max(1e-9, res.damage) : 1; });
    // Next best choice in each slot, everything else unchanged.
    const baseV = score(best);
    const alternatives = Object.fromEntries(SLOTS.map((sl, i) => {
      const seen = new Set([best.c[i].name]);
      const list = cands[sl].filter((c) => c.base).map((c) => {
        const s = copy(best); s.c[i] = c; s.f[i] = c.sockets ? Math.max(0, best.f[i]) : -1;
        const v = score(s); return { c, v, dmg: v > -Infinity ? metric(evalState(s)) : 0 };
      }).filter((x) => x.v > baseV - 3).sort((a, z) => z.v - a.v);
      const out: string[] = [];
      for (const x of list) { if (seen.has(x.c.name)) continue; seen.add(x.c.name); out.push(`${x.c.name} (${pct(x.dmg / metric(res) - 1)} ${speed ? "DPS" : "damage"})`); if (out.length === 3) break; }
      return [sl, out];
    }));
    evalState(best);
    const trace: DamageTrace | undefined = req.trace ? ({} as DamageTrace) : undefined;
    if (trace) evalState(best, trace);
    const hits = this.hitInfo(p, S);
    const consumption: Consumption[] = [];
    stock?.consume(best.c, consumption, socketRunes(best.c));
    return {
      character: `Level ${b.level} ${p.cls} / ${this.d.skillName(p.skill)}`,
      ...(comparison ? { comparison } : {}),
      ...(stock ? { inventoryUsed: consumption } : {}),
      feasible: miss.length === 0, unmet: miss,
      averageDamagePerHit: round(res.damage), damageExact: res.damage, ...(trace ? { trace } : {}), ...(speed ? { throughput: speed.report(res) } : {}),
      caveats: speed ? ["Continuous cycles at 25 frames/s. Check timing, target hits and hit chance.", ...this.caveats(p.skill).slice(1)] : this.caveats(p.skill),
      enemyResists: b.enemyRes,
      damageBeforeResists: Object.fromEntries(Object.entries(res.byElement).map(([k, v]) => [k, `${Math.round(v![0])}-${Math.round(v![1])}`])),
      critChance: sim.isWeapon ? `${(res.crit * 100).toFixed(1)}%` : undefined,
      skillLevel: res.skillLevel, ...(res.flock ? { ravens: res.flock.count, hitsPerRavenBeforeItLeaves: res.flock.hits, note: "averageDamagePerHit is one hit from every raven together" } : {}), ...hits,
      effectiveSkills: Object.fromEntries(sim.tree.map(r => [r.skill!, sim.effLevel(r, S)])),
      skillPoints: Object.fromEntries([...b.points].map(([k, v]) => [this.d.skillName(this.d.skill(k)!), v])), unspentSkillPoints: unspent,
      attributePoints: res.statPoints, sheet: Object.fromEntries(Object.entries(res.sheet).map(([k, v]) => [k, round(v)])),
      gear: SLOTS.map((sl, i): Pick => {
        const c = best.c[i];
        if (!c.base) return { slot: sl, name: "(empty)", kind: "", base: "", levelReq: 0, stats: [] };
        const exactIn = req.exactGear?.[sl];
        return {
          exact: {
            id: c.item!.id, base: c.base.code!,
            ...(c.copyId ? { copyId: c.copyId } : exactIn?.copyId ? { copyId: exactIn.copyId } : {}),
            ...(exactIn?.fillers !== undefined ? { fillers: exactIn.fillers } : exactIn?.filler !== undefined ? { filler: exactIn.filler } : c.copyId && c.fixedFillers?.length ? { fillers: c.fixedFillers } : c.sockets && best.f[i] >= 0 ? { filler: fillers[best.f[i]].code } : {}),
            ...(c.ownedRolls ? { rolls: c.ownedRolls } : exactIn?.rolls ? { rolls: exactIn.rolls } : {}),
          },
          ...(c.fixedFillers?.length ? { sockets: c.fixedFillers.map((f) => f ? this.d.gems.get(f)!.name : "empty").join(", ") } : {}),
          slot: sl, name: c.name, kind: c.item!.kind + (c.item!.runes ? `: ${c.item!.runes.map((r) => this.d.gems.get(r)!.name!.replace(" Rune", "")).join(" ")}` : c.set ? ` (${this.d.text(c.set)})` : ""),
          base: this.d.baseName(c.base.code), levelReq: c.levelReq,
          ...(c.sockets && best.f[i] >= 0 ? { sockets: `${c.sockets}x ${fillers[best.f[i]].name}` } : {}),
          stats: this.items.lines(c.item!.mods), ...(c.item!.notes.length ? { notes: [...new Set(c.item!.notes)] } : {}),
          damageLossWithout: Math.round(without[i] * 100),
        };
      }),
      alternatives, search: { shortlist: Object.fromEntries(SLOTS.map((x) => [x, pruned[x].length])), evaluations: evals, milliseconds: Date.now() - t0 },
    };
  }
  private prune(cands: Record<SlotName, Cand[]>, keys: Keys, matters: (k: number) => boolean, versus: boolean): Record<SlotName, Cand[]> {
    const memo = new Map<number, boolean>(), attrs = new Set(["strength", "dexterity"].map((s) => keys.id(s)));
    const rel = (k: number) => { let v = memo.get(k); if (v === undefined) { v = attrs.has(k) || matters(k); memo.set(k, v); } return v; };
    // Conviction and other auras only show up at whole levels, so always keep them in view.
    for (const [n, id] of keys.ids) if (n.startsWith("item_aura:") || (versus && /demondamage|undeaddamage/.test(n))) memo.set(id, true);
    return Object.fromEntries(SLOTS.map((sl) => {
      const list = cands[sl], vecs = list.map((c) => new Map(c.vec.filter(([k]) => rel(k))));
      const kind = (c: Cand) => c.base?._table === "weapons" ? `${c.base.code}` : c.types.has("bowq") ? "bow" : c.types.has("xboq") ? "xbow" : "any";
      const beats = (a: number, b: number) => {
        const A = list[a], B = list[b];
        if (!A.base || (B.set && A.set !== B.set) || (B.base && kind(A) !== kind(B)) || A.sockets < B.sockets || A.apply !== B.apply || A.reqStr > B.reqStr || A.reqDex > B.reqDex || A.ed < B.ed || A.maxEd < B.maxEd || (B.eth && !A.eth)) return false;
        for (const [k, v] of vecs[b]) if ((vecs[a].get(k) ?? 0) < v) return false;
        for (const [k, v] of vecs[a]) if (v < 0 && (vecs[b].get(k) ?? 0) > v) return false;
        return true;
      };
      return [sl, list.filter((c, j) => !c.base || c.set || !list.some((_, i) => i !== j && beats(i, j) && (!beats(j, i) || i < j)))];
    })) as Record<SlotName, Cand[]>;
  }
  private hitInfo(p: ReturnType<Optimizer["prepare"]>, S: Float64Array) {
    const out: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const lab = p.skill[`*calc${i} desc`] ?? "";
      if (/^# ?(of)? ?(hits|missiles|bolt missiles|blade missiles|target jump|holy bolt|furylightning)/i.test(lab) && !/trigger/i.test(lab)) {
        try { const v = evalCalc(p.sim, p.skill, S, p.skill[`calc${i}`]); out.push(`${lab.replace(/"/g, "")}: ${v}`); } catch { /* informational only */ }
      }
    }
    return out.length ? { hitCounts: out } : {};
  }
}
const evalCalc = (sim: Sim, s: Row, S: Float64Array, f?: string) => compile(f)(sim.ctx(s, S));
const avgBase = (c: Cand) => Math.max(num(c.base?.mindam) + num(c.base?.maxdam), num(c.base?.["2handmindam"]) + num(c.base?.["2handmaxdam"]));
const round = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
export type { Cls };

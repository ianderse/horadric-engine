/** Map a normalized offline character (the shape a verified save decoder
 *  would produce) into a planner draft and a review report.
 *
 *  Deliberately separate from mapCharacter (the public URL importer): the
 *  offline path must never inherit its level clamping or automatic rank
 *  trimming. The original level and hard ranks are always preserved in the
 *  report; a draft is produced only when every rank fits the planner's
 *  limits, or when the player explicitly asks for a level-99 projection of
 *  a higher-level character (overspending stays visible, never trimmed). */
import { parseClass } from "./data.ts";
import { applyRolls } from "./exact.ts";
import type { Item, Items } from "./items.ts";

export type Difficulty = "normal" | "nightmare" | "hell";
export const DIFFICULTIES: Difficulty[] = ["normal", "nightmare", "hell"];
/** Cumulative quest skill points the planner grants for questsDone. */
export const QUEST_POINT_TOTALS: Record<Difficulty, number> = { normal: 4, nightmare: 8, hell: 12 };

export interface NormalizedItem {
  /** Unique key for this possession (for example an inventory cell), when the
   *  decoder knows it. Two identical items in different cells have different
   *  keys; without one, identity falls back to location, item id and
   *  occurrence order. */
  key?: string;
  /** Planner slot name (weapon, helm, ring1, ...) or "inventory". */
  location: string;
  /** Planner identity: "unique:...", "set:..." or "runeword:...". */
  id?: string;
  /** Item base code, when the decoder knows it. */
  base?: string;
  /** Display name, for items without a planner identity. */
  name?: string;
  /** Exact per-copy rolls, keyed as the draft expects. */
  rolls?: Record<string, number>;
  /** Ordered socket contents (item codes), parent first. */
  sockets?: (string | null)[];
  /** Rune stacks carry a code and a quantity, not an identity. */
  isRune?: boolean;
  code?: string;
  quantity?: number;
}

export interface NormalizedCharacter {
  /** Stable digest of the source save, supplied by the decoder. */
  digest: string;
  name: string;
  class: string;
  level: number;
  difficulty: Difficulty;
  hardRanks: Record<string, number>;
  attributes: { strength: number; dexterity: number; vitality: number; energy: number };
  unallocatedAttributes: number;
  unspentSkillPoints: number;
  /** Earned quest rewards, per difficulty, each with the skill points the
   *  reward actually grants. Identifiers alone do not determine the budget. */
  questRewards: Record<Difficulty, { id: string; points: number }[]>;
  activeWeaponSet: 0 | 1;
  weaponSets: Record<0 | 1, NormalizedItem[]>;
  inventory: NormalizedItem[];
}

export interface OfflineReport {
  name: string;
  class: string;
  level: number;
  level99Projection: boolean;
  /** Hard points spent beyond the planner budget; never trimmed away. */
  overspend: { spent: number; budget: number } | null;
  questDiscrepancy: string | null;
  attributes: NormalizedCharacter["attributes"];
  unallocatedAttributes: number;
  unspentSkillPoints: number;
  imported: string[];
  omissions: string[];
  /** Proposed defaults the player must confirm; not decoded facts. */
  defaults: string[];
  /** Why no draft was produced, when the import is unresolved. */
  unresolved: string | null;
  /** The weapon set not selected, for the review screen. */
  alternateWeaponSet: 0 | 1 | null;
}

export interface MapOptions {
  /** The player's primary skill choice; unset stays unset. */
  primarySkill?: string;
  /** Which weapon set to equip (defaults to the character's active set). */
  selectedWeaponSet?: 0 | 1;
  /** Explicitly project a level above 99 onto the level-99 planner. */
  level99Projection?: boolean;
}

const EQUIP_SLOTS: Record<string, true> = {
  weapon: true, offhand: true, helm: true, amulet: true, armor: true,
  ring1: true, ring2: true, belt: true, gloves: true, boots: true,
};

export function mapNormalizedCharacter(
  items: Items,
  record: NormalizedCharacter,
  options: MapOptions = {},
): { draft: Record<string, unknown> | null; report: OfflineReport } {
  const report: OfflineReport = {
    name: record.name || "Imported character",
    class: record.class,
    level: record.level,
    level99Projection: false,
    overspend: null,
    questDiscrepancy: null,
    attributes: { ...record.attributes },
    unallocatedAttributes: record.unallocatedAttributes,
    unspentSkillPoints: record.unspentSkillPoints,
    imported: [], omissions: [], defaults: [],
    unresolved: null,
    alternateWeaponSet: null,
  };
  try {
    parseClass(record.class);
  } catch {
    report.unresolved = `Class "${record.class}" is not a planner class.`;
    return { draft: null, report };
  }
  if (record.level > 99 && !options.level99Projection) {
    report.unresolved = `Level ${record.level} exceeds the level-99 planner limit; choose the explicit level-99 projection or cancel.`;
    return { draft: null, report };
  }
  const level = record.level > 99 ? 99 : record.level;
  if (record.level > 99) report.level99Projection = true;

  // Hard ranks are preserved verbatim. Overspending is reported, never
  // trimmed: the player repairs it by hand in the editable draft.
  const ranks: Record<string, number> = {};
  for (const [skill, points] of Object.entries(record.hardRanks)) {
    if (Number.isInteger(points) && points > 0) ranks[skill] = points;
  }
  // The planner's questsDone is all-or-none per difficulty and the engine
  // grants quest points only when it is true (budget = level - 1 + 4 per
  // completed difficulty tier). The overspend budget must use the same
  // rule, or a partially-rewarded character would look legal here and be
  // refused by the engine.
  // Quest points are cumulative across difficulties: a Hell character who
  // finished every difficulty has earned the Normal, Nightmare and Hell
  // rewards together. The engine grants 4 points per completed tier, so
  // the cumulative total is what questsDone must be judged against.
  const tiers = DIFFICULTIES.slice(0, DIFFICULTIES.indexOf(record.difficulty) + 1);
  const earnedPoints = tiers.reduce(
    (a, tier) => a + (record.questRewards[tier] ?? []).reduce((x, r) => x + (Number.isFinite(r.points) ? r.points : 0), 0), 0);
  const questsDone = earnedPoints >= QUEST_POINT_TOTALS[record.difficulty];
  if (!questsDone) {
    report.questDiscrepancy = `${earnedPoints} of ${QUEST_POINT_TOTALS[record.difficulty]} cumulative quest skill points earned through ${record.difficulty}; the planner models quests as all-or-none, so questsDone is false and the earned points are not scored.`;
  }
  const spent = Object.values(ranks).reduce((a, b) => a + b, 0);
  const budget = level - 1 + (questsDone ? QUEST_POINT_TOTALS[record.difficulty] : 0);
  if (spent > budget) report.overspend = { spent, budget };

  const selectedSet = options.selectedWeaponSet ?? record.activeWeaponSet;
  report.alternateWeaponSet = selectedSet === 0 ? 1 : 0;
  const equipment: Record<string, Record<string, unknown>> = {};
  // The draft's inventory restricts evaluation to owned items, so equipped
  // gear must be listed there too (the planner UI says the same). Socket
  // fillers are owned runes as well and are counted as loose runes.
  const equippedItems: string[] = [];
  const equippedRunewords: { name: string; base: string }[] = [];
  const equippedRunes: string[] = [];
  const nativeSockets = (item: Item | undefined) =>
    item?.mods.filter((m) => m.stat === "item_numsockets").reduce((a, m) => a + m.max, 0) ?? 0;
  // Keep only rolls the engine would accept: keyed by mod source, whole
  // numbers inside the roll range and not read-only. Dropping a roll is
  // reported; inventing one never happens.
  const checkedRolls = (item: Item, rolls: Record<string, number> | undefined) => {
    const kept: Record<string, number> = {};
    for (const [key, value] of Object.entries(rolls ?? {})) {
      try { applyRolls(item.mods, { [key]: value }); kept[key] = value; }
      catch { report.omissions.push(`${item.id}: roll override "${key}" is not an engine-accepted roll for this item.`); }
    }
    return Object.keys(kept).length ? kept : undefined;
  };
  const checkedFillers = (item: Item, sockets: (string | null)[] | undefined) => {
    if (!sockets?.length) return undefined;
    if (item.kind === "runeword") {
      report.omissions.push(`${item.id}: runeword sockets are fixed by the recipe, so socket contents were not carried over.`);
      return undefined;
    }
    if (sockets.length !== nativeSockets(item)) {
      report.omissions.push(`${item.id}: ${sockets.length} socket contents do not match the item's native sockets.`);
      return undefined;
    }
    const unknown = sockets.filter((f) => f !== null && !items.d.gems.has(f));
    if (unknown.length) {
      report.omissions.push(`${item.id}: unknown socket filler(s) ${[...new Set(unknown)].join(", ")}; sockets left empty.`);
      return undefined;
    }
    return [...sockets];
  };
  for (const entry of record.weaponSets[selectedSet] ?? []) {
    if (!EQUIP_SLOTS[entry.location]) { report.omissions.push(`${entry.name ?? entry.id ?? "item"}: location "${entry.location}" is not a hero slot.`); continue; }
    const item = entry.id ? items.byId(entry.id) : undefined;
    if (!item) { report.omissions.push(`${entry.name ?? entry.id ?? "item"} in ${entry.location}: no planner identity; nothing was substituted.`); continue; }
    if (!entry.base) { report.omissions.push(`${item.id} in ${entry.location}: no base recorded, so the exact entry cannot be replayed.`); continue; }
    if (item.kind !== "runeword" && entry.base !== item.base?.code) {
      report.omissions.push(`${item.id} in ${entry.location}: recorded base ${entry.base} is not the item's catalog base ${item.base?.code}.`);
      continue;
    }
    const baseRow = items.d.bases.get(entry.base);
    if (item.kind === "runeword" && (!baseRow || !items.fits(item, baseRow))) {
      report.omissions.push(`${item.id} in ${entry.location}: base ${entry.base} does not fit the runeword.`);
      continue;
    }
    const mapped: Record<string, unknown> = { id: item.id, base: entry.base };
    const rolls = checkedRolls(item, entry.rolls);
    if (rolls) mapped.rolls = rolls;
    const fillers = checkedFillers(item, entry.sockets);
    if (fillers) mapped.fillers = fillers;
    equipment[entry.location] = mapped;
    if (item.kind === "runeword") equippedRunewords.push({ name: item.name, base: entry.base });
    else equippedItems.push(item.name);
    for (const f of fillers ?? []) {
      const gem = f ? items.d.gems.get(f) : undefined;
      if (gem?.name) equippedRunes.push(gem.name);
    }
    report.imported.push(`${entry.location}: ${item.id}`);
  }
  if (report.alternateWeaponSet !== null) {
    report.omissions.push(`Weapon set ${report.alternateWeaponSet} was not selected; its ${record.weaponSets[report.alternateWeaponSet]?.length ?? 0} item(s) are not equipped.`);
  }

  const inventoryItems = [...equippedItems];
  const inventoryRunes = [...equippedRunes];
  const inventoryRunewords = [...equippedRunewords];
  for (const entry of record.inventory) {
    if (entry.isRune && entry.code) {
      // The engine resolves inventory runes by name, not code. Translate
      // through the gems table; an unknown code is omitted, never guessed.
      const gem = items.d.gems.get(entry.code);
      if (!gem?.name) { report.omissions.push(`inventory rune ${entry.code}: not a known rune.`); continue; }
      for (let i = 0; i < Math.max(1, entry.quantity ?? 1); i++) inventoryRunes.push(gem.name);
      report.imported.push(`inventory rune: ${entry.code}`);
      continue;
    }
    const item = entry.id ? items.byId(entry.id) : undefined;
    if (!item) { report.omissions.push(`${entry.name ?? entry.id ?? "item"} in inventory: no planner identity.`); continue; }
    if (item.kind === "runeword") {
      if (!entry.base) { report.omissions.push(`${item.id} in inventory: no base recorded, so the runeword cannot be owned.`); continue; }
      inventoryRunewords.push({ name: item.name, base: entry.base });
    } else {
      inventoryItems.push(item.name);
    }
    report.imported.push(`inventory: ${item.id}`);
  }

  report.defaults.push("spareStats is the planner default (vitality); the character's allocated attributes are reported as facts and the engine allocates the rest.");
  report.defaults.push("roll mode is avg; per-copy rolls are preserved only where the decoder supplied them.");

  const draft: Record<string, unknown> = {
    class: record.class, level, difficulty: record.difficulty, questsDone,
    spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
    equipment, locks: [], ranks, keep: {},
    skill: options.primarySkill ?? "",
  };
  if (inventoryItems.length || inventoryRunes.length || inventoryRunewords.length) {
    draft.inventory = {
      ...(inventoryItems.length ? { items: inventoryItems } : {}),
      ...(inventoryRunes.length ? { runes: inventoryRunes } : {}),
      ...(inventoryRunewords.length ? { runewords: inventoryRunewords } : {}),
    };
  }
  return { draft, report };
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** A selection names one possession by its unique key, never by location
 *  and item id alone: identical copies occupy different cells. */
export interface StashSelection { key: string }
export interface ImportPlan {
  /** Stable per (digest, selection): repeated confirmation reuses it. */
  operationId: string;
  draft: Record<string, unknown> | null;
  report: OfflineReport;
  /** Stash copies the player selected for transfer, one per possession. */
  stashAdditions: { id: string; kind: string; name: string; base?: string; rolls?: Record<string, number>; fillers?: (string | null)[] }[];
}

/** Unique possession key for a pool entry. A decoder-supplied cell key alone
 *  does not identify a possession: the same cell holds different items in
 *  different saves. Identity therefore binds the cell to the item it holds
 *  (id, base, rolls, sockets); identical copies in different cells stay
 *  distinct, and a changed save holding a different item in the same cell
 *  is a different possession, never a silent overwrite. */
export function possessionKey(pool: NormalizedItem[], index: number): string {
  const entry = pool[index]!;
  const content = JSON.stringify([entry.id ?? entry.code ?? "item", entry.base ?? "", entry.rolls ?? {}, entry.sockets ?? []]);
  if (entry.key) return `${entry.key}:${content}`;
  const occurrence = pool.slice(0, index).filter((e) => e.location === entry.location && e.id === entry.id).length;
  return `${entry.location}:${entry.id ?? entry.code ?? "item"}#${occurrence}:${content}`;
}

export function planImport(
  items: Items,
  record: NormalizedCharacter,
  options: MapOptions & { stashSelection?: StashSelection[] } = {},
): ImportPlan {
  const { draft, report } = mapNormalizedCharacter(items, record, options);
  const pool = [...(record.weaponSets[0] ?? []), ...(record.weaponSets[1] ?? []), ...record.inventory];
  const byKey = new Map(pool.map((entry, i) => [possessionKey(pool, i), entry]));
  const stashAdditions: ImportPlan["stashAdditions"] = [];
  const seen = new Set<string>();
  for (const s of options.stashSelection ?? []) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    const entry = byKey.get(s.key);
    if (!entry) { report.omissions.push(`Selected transfer ${s.key} does not exist in the decoded character.`); continue; }
    const item = entry.id ? items.byId(entry.id) : undefined;
    if (!item) { report.omissions.push(`Selected transfer ${s.key}: no planner identity; nothing was transferred.`); continue; }
    const nativeSockets = item.mods.filter((m) => m.stat === "item_numsockets").reduce((a, m) => a + m.max, 0);
    const fillers = entry.sockets?.length && item.kind !== "runeword" && entry.sockets.length === nativeSockets &&
      entry.sockets.every((f) => f === null || items.d.gems.has(f)) ? [...entry.sockets] : undefined;
    if (entry.sockets?.length && !fillers) report.omissions.push(`${item.id}: socket contents were not transferred (count or filler mismatch).`);
    // Rolls get the same engine validation as equipped gear: an invalid
    // roll must not enter the shared stash just because it was valid
    // enough to be recorded by the decoder.
    const keptRolls: Record<string, number> = {};
    for (const [key, value] of Object.entries(entry.rolls ?? {})) {
      try { applyRolls(item.mods, { [key]: value }); keptRolls[key] = value; }
      catch { report.omissions.push(`${item.id}: roll override "${key}" was not transferred (not an engine-accepted roll).`); }
    }
    // The stash id follows the possession (cell + content), not the save
    // digest, so the same possession imported from a changed save is
    // recognized, not duplicated — and a different item in the same cell
    // is a new possession, not an overwrite.
    stashAdditions.push({
      id: `import-${fnv1a(s.key)}`,
      kind: item.kind === "runeword" ? "runeword" : "item",
      name: item.name,
      ...(entry.base ? { base: entry.base } : {}),
      ...(Object.keys(keptRolls).length ? { rolls: keptRolls } : {}),
      ...(fillers ? { fillers } : {}),
    });
  }
  const operationId = fnv1a(`${record.digest}|${[...seen].sort().join(",")}|${options.selectedWeaponSet ?? record.activeWeaponSet}`);
  return { operationId, draft, report, stashAdditions };
}

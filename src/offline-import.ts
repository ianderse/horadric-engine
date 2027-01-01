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
import type { Items } from "./items.ts";

export type Difficulty = "normal" | "nightmare" | "hell";
export const DIFFICULTIES: Difficulty[] = ["normal", "nightmare", "hell"];
/** Cumulative quest skill points the planner grants for questsDone. */
export const QUEST_POINT_TOTALS: Record<Difficulty, number> = { normal: 4, nightmare: 8, hell: 12 };

export interface NormalizedItem {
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
  /** Earned quest reward identifiers, per difficulty. */
  questRewards: Record<Difficulty, string[]>;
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
  const spent = Object.values(ranks).reduce((a, b) => a + b, 0);
  const budget = level - 1 + QUEST_POINT_TOTALS[record.difficulty];
  if (spent > budget) report.overspend = { spent, budget };

  // The planner's questsDone is all-or-none per difficulty. Partial rewards
  // map to false with the discrepancy named, never to a claimed exact match.
  const earned = record.questRewards[record.difficulty] ?? [];
  const questsDone = earned.length >= QUEST_POINT_TOTALS[record.difficulty];
  if (!questsDone) {
    report.questDiscrepancy = `${earned.length} of ${QUEST_POINT_TOTALS[record.difficulty]} quest rewards earned on ${record.difficulty}; the planner models quests as all-or-none, so questsDone is false and the difference is not scored.`;
  }

  const selectedSet = options.selectedWeaponSet ?? record.activeWeaponSet;
  report.alternateWeaponSet = selectedSet === 0 ? 1 : 0;
  const equipment: Record<string, Record<string, unknown>> = {};
  const nativeSockets = (id: string) =>
    items.byId(id)?.mods.filter((m) => m.stat === "item_numsockets").reduce((a, m) => a + m.max, 0) ?? 0;
  for (const entry of record.weaponSets[selectedSet] ?? []) {
    if (!EQUIP_SLOTS[entry.location]) { report.omissions.push(`${entry.name ?? entry.id ?? "item"}: location "${entry.location}" is not a hero slot.`); continue; }
    if (!entry.id || !items.byId(entry.id)) { report.omissions.push(`${entry.name ?? entry.id ?? "item"} in ${entry.location}: no planner identity; nothing was substituted.`); continue; }
    const mapped: Record<string, unknown> = { id: entry.id, ...(entry.base ? { base: entry.base } : {}) };
    if (entry.rolls && Object.keys(entry.rolls).length) mapped.rolls = { ...entry.rolls };
    if (entry.sockets?.length && entry.sockets.length === nativeSockets(entry.id)) {
      mapped.fillers = [...entry.sockets];
    } else if (entry.sockets?.length) {
      report.omissions.push(`${entry.id} in ${entry.location}: ${entry.sockets.length} socket contents do not match the item's native sockets.`);
    }
    equipment[entry.location] = mapped;
    report.imported.push(`${entry.location}: ${entry.id}`);
  }
  if (report.alternateWeaponSet !== null) {
    report.omissions.push(`Weapon set ${report.alternateWeaponSet} was not selected; its ${record.weaponSets[report.alternateWeaponSet]?.length ?? 0} item(s) are not equipped.`);
  }

  const inventoryItems: string[] = [];
  const inventoryRunes: string[] = [];
  for (const entry of record.inventory) {
    if (entry.isRune && entry.code) {
      // One entry per stack unit, duplicates preserved, as the draft schema
      // and the public importer expect.
      for (let i = 0; i < Math.max(1, entry.quantity ?? 1); i++) inventoryRunes.push(entry.code);
      report.imported.push(`inventory rune: ${entry.code}`);
      continue;
    }
    if (entry.id && items.byId(entry.id)) {
      inventoryItems.push(items.byId(entry.id)!.name);
      report.imported.push(`inventory: ${entry.id}`);
      continue;
    }
    report.omissions.push(`${entry.name ?? entry.id ?? "item"} in inventory: no planner identity.`);
  }

  report.defaults.push("spareStats is the planner default (vitality); the character's allocated attributes are reported as facts and the engine allocates the rest.");
  report.defaults.push("roll mode is avg; per-copy rolls are preserved only where the decoder supplied them.");

  const draft: Record<string, unknown> = {
    class: record.class, level, difficulty: record.difficulty, questsDone,
    spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
    equipment, locks: [], ranks, keep: {},
    skill: options.primarySkill ?? "",
  };
  if (inventoryItems.length || inventoryRunes.length) {
    draft.inventory = {
      ...(inventoryItems.length ? { items: inventoryItems } : {}),
      ...(inventoryRunes.length ? { runes: inventoryRunes } : {}),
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

export interface StashSelection { location: string; id: string }
export interface ImportPlan {
  /** Stable per (digest, selection): repeated confirmation reuses it. */
  operationId: string;
  draft: Record<string, unknown> | null;
  report: OfflineReport;
  /** Stash copies the player selected for transfer, deduped. */
  stashAdditions: { id: string; kind: string; name: string; base?: string; rolls?: Record<string, number> }[];
}

export function planImport(
  items: Items,
  record: NormalizedCharacter,
  options: MapOptions & { stashSelection?: StashSelection[] } = {},
): ImportPlan {
  const { draft, report } = mapNormalizedCharacter(items, record, options);
  const selected = new Map<string, StashSelection>();
  for (const s of options.stashSelection ?? []) selected.set(`${s.location}:${s.id}`, s);
  const pool = [...(record.weaponSets[0] ?? []), ...(record.weaponSets[1] ?? []), ...record.inventory];
  const seen = new Set<string>();
  const stashAdditions: ImportPlan["stashAdditions"] = [];
  for (const s of selected.values()) {
    const entry = pool.find((e) => e.location === s.location && e.id === s.id);
    if (!entry) { report.omissions.push(`Selected transfer ${s.location}:${s.id} does not exist in the decoded character.`); continue; }
    const key = `${s.location}:${s.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const item = items.byId(s.id);
    stashAdditions.push({
      id: `import-${fnv1a(`${record.digest}:${key}`)}`,
      kind: "item",
      name: item?.name ?? s.id,
      ...(entry.base ? { base: entry.base } : {}),
      ...(entry.rolls ? { rolls: { ...entry.rolls } } : {}),
    });
  }
  const operationId = fnv1a(`${record.digest}|${[...selected.keys()].sort().join(",")}|${options.selectedWeaponSet ?? record.activeWeaponSet}`);
  return { operationId, draft, report, stashAdditions };
}

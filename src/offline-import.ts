/** Map a normalized offline character (the shape a verified save decoder
 *  would produce) into a planner draft and a review report.
 *
 *  Deliberately separate from mapCharacter (the public URL importer): the
 *  offline path must never inherit its level clamping or automatic rank
 *  trimming. The original level and hard ranks are always preserved in the
 *  report; a draft is produced only when every rank fits the planner's
 *  limits, or when the player explicitly asks for a level-99 projection of
 *  a higher-level character (overspending stays visible, never trimmed). */
import { CLASS_NAMES, parseClass } from "./data.ts";
import {
  attributePointBudget, describeRewards, FULL_TIER_IDS, isQuestDifficulty, legacyCredit,
  resolveRewards, REWARD_RULE_BY_ID, skillPointBudget, type QuestRewardEarning, type RewardCredit,
} from "./quest-rewards.ts";
import { applyRolls } from "./exact.ts";
import { inventoryFromCopies, type InventoryCopy } from "./inventory.ts";
import { matchPossessions } from "./possession.ts";
import type { Items } from "./items.ts";

export type Difficulty = "normal" | "nightmare" | "hell";
export const DIFFICULTIES: Difficulty[] = ["normal", "nightmare", "hell"];

/** One quest record as the decoder classified it. Never a raw save value:
 *  only a slot index for provenance, a state and the reward identities the
 *  profile attests for that state. */
export type QuestState = "incomplete" | "unclaimed" | "claimed" | "unknown";
export interface QuestObservation {
  /** Decoder slot inside the difficulty's quest block; provenance only. */
  slot: number;
  /** Stable quest identity when the profile maps this slot. */
  quest?: string;
  state: QuestState;
  /** Reward identities credited when the state is `claimed`; the amounts
   *  come from the engine's rule table, never from the save. */
  rewards: string[];
  /** How the state mapping was established. Only `attested` states credit. */
  evidence: "attested" | "corroborated" | "unverified";
}

export interface NormalizedItem {
  /** Unique key for this possession (for example an inventory cell), when the
   *  decoder knows it. Two identical items in different cells have different
   *  keys; without one, identity falls back to location, item id and
   *  occurrence order. */
  key?: string;
  /** Save-file location (spec Appendix A), when the decoder knows it.
   *  A cell is only unique inside its container: inventory (3,1) and
   *  stash (3,1) are different possessions. */
  panelId?: number; // 1 inventory, 4 Horadric Cube, 5 stash
  locationId?: number; // 0 stored, 1 equipped, 2 belt, 4 cursor, 6 socketed
  equippedSlot?: number; // 1..12 for equipped items
  positionX?: number;
  positionY?: number;
  /** For socketed children (locationId 6): the parent's cell key. */
  socketParentKey?: string;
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
  /** Whether the decoder could read spent skill ranks at all. A Warlock's
   *  skill offset is unverified upstream, so its ranks stay empty: that is
   *  unknown, never zero, and no skill budget may be reconciled from it. */
  skillsDecodable: boolean;
  attributes: { strength: number; dexterity: number; vitality: number; energy: number };
  unallocatedAttributes: number;
  unspentSkillPoints: number;
  /** Quest states as classified from the save, per difficulty. Reward
   *  identities and amounts are resolved centrally, never carried by the
   *  decoder. */
  questStates: Record<Difficulty, QuestObservation[]>;
  activeWeaponSet: 0 | 1;
  weaponSets: Record<0 | 1, NormalizedItem[]>;
  inventory: NormalizedItem[];
}

interface PoolBudget {
  sourceSpent: number; sourceUnspent: number; sourceTotal: number; projectedTotal: number; difference: number;
}

export interface OfflineReport {
  name: string;
  class: string;
  level: number;
  difficulty: Difficulty;
  level99Projection: boolean;
  /** Hard points spent beyond the planner budget; never trimmed away. */
  overspend: { spent: number; budget: number } | null;
  questDiscrepancy: string | null;
  /** Per-difficulty state counts for the review screen, plus the recorded
   *  (save-stored) unspent balances the calculated budget is checked
   *  against. Recorded balances are facts; calculated ones are models. */
  questReview: {
    tiers: { difficulty: Difficulty; incomplete: number; unclaimed: number; claimed: number; unknown: number }[];
    recordedUnspentSkillPoints: number;
    recordedUnallocatedAttributes: number;
  };
  /** Complete source-versus-projected point budgets for both pools, so the
   *  review reconciles them instead of only showing one side. `source` is
   *  what the save accounts for (decoded ranks plus recorded unspent
   *  balances, both attested); `projected` is what the planner's model
   *  grants under the chosen quest assumption. A difference is explained,
   *  never smoothed over. */
  budgets: {
    /** `null` when the save cannot account for the pool at all (a class
     *  whose skill ranks are not decoded): no number is invented for it. */
    skill: PoolBudget | null;
    attribute: PoolBudget;
    explanation: string;
  } | null;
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
  /** The quest-credit assumption the player chose in the review
   *  (for example "legacy-all" or "unresolved"). Names part of the
   *  receipt identity: the same save under a different assumption is
   *  a different import. */
  questAssumption?: string;
}

const EQUIP_SLOTS: Record<string, true> = {
  weapon: true, offhand: true, helm: true, amulet: true, armor: true,
  ring1: true, ring2: true, belt: true, gloves: true, boots: true,
};

/** Both transfer paths validate the same rolls, bases and installed fillers
 * against the stock rules before offering an item for use. */
function checkedCopy(items: Items, entry: NormalizedItem, id: string, report: OfflineReport): InventoryCopy | undefined {
  const item = entry.id ? items.byId(entry.id) : undefined;
  if (!item) {
    report.omissions.push(`${entry.name ?? entry.id ?? "item"} in ${entry.location}: no planner identity.`);
    return;
  }
  const base = entry.base ?? item.base?.code;
  if (!base) {
    report.omissions.push(`${item.id} in ${entry.location}: no base recorded.`);
    return;
  }
  const rolls: Record<string, number> = {};
  for (const [key, value] of Object.entries(entry.rolls ?? {})) {
    try { applyRolls(item.mods, { [key]: value }); rolls[key] = value; }
    catch { report.omissions.push(`${item.id}: roll override "${key}" was not transferred.`); }
  }
  const copy: InventoryCopy = {
    id, name: item.name, base, kind: item.kind === "runeword" ? "runeword" : "item",
    ...(Object.keys(rolls).length ? { rolls } : {}),
  };
  try {
    const checked = inventoryFromCopies([copy], items).copies![0];
    // Runeword sockets hold the recipe itself, not fillers: the
    // mapper already verified the ordered runes against the recipe,
    // so there is nothing to warn about here.
    if (entry.sockets?.length && copy.kind !== "runeword") {
      if (entry.sockets.length !== checked.fillers?.length) {
        report.omissions.push(`${item.id}: socket contents do not match the item's native sockets.`);
      } else if (entry.sockets.some(f => f !== null && !items.d.gems.has(f))) {
        report.omissions.push(`${item.id}: unknown socket filler. Sockets left empty.`);
      } else {
        copy.fillers = [...entry.sockets];
      }
    }
    return copy;
  } catch (err) {
    report.omissions.push(`${item.id} in ${entry.location}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function mapNormalizedCharacter(
  items: Items,
  record: NormalizedCharacter,
  options: MapOptions = {},
): { draft: Record<string, unknown> | null; report: OfflineReport } {
  const report: OfflineReport = {
    name: record.name || "Imported character",
    class: record.class,
    level: record.level,
    difficulty: record.difficulty,
    level99Projection: false,
    overspend: null,
    questDiscrepancy: null,
    attributes: { ...record.attributes },
    unallocatedAttributes: record.unallocatedAttributes,
    unspentSkillPoints: record.unspentSkillPoints,
    imported: [], omissions: [], defaults: [],
    unresolved: null,
    alternateWeaponSet: null,
    questReview: { tiers: [], recordedUnspentSkillPoints: record.unspentSkillPoints, recordedUnallocatedAttributes: record.unallocatedAttributes },
    budgets: null,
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
  // Only attested `claimed` states credit, and only through the engine's
  // rule table: amounts are never taken from the save. A difficulty is
  // fully credited when its claimed rewards equal the legacy quanta, which
  // preserves the legacy all-or-none switch for exactly that case; partial
  // credit becomes an explicit profile, and no evidence stays a disclosed
  // assumption (questsDone false).
  const tiers = DIFFICULTIES.slice(0, DIFFICULTIES.indexOf(record.difficulty) + 1);
  const earnedByTier = new Map<Difficulty, string[]>();
  for (const tier of tiers) {
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const observation of record.questStates?.[tier] ?? []) {
      if (observation.state !== "claimed" || observation.evidence !== "attested") continue;
      for (const id of observation.rewards) {
        if (!REWARD_RULE_BY_ID.has(id)) {
          report.omissions.push(`Ignored unrecognized ${tier} reward "${id}" on slot ${observation.slot}.`);
          continue;
        }
        if (seen.has(id)) {
          report.omissions.push(`Ignored duplicate ${tier} reward ${id} on slot ${observation.slot}.`);
          continue;
        }
        seen.add(id);
        ids.push(id);
      }
    }
    earnedByTier.set(tier, ids);
  }
  const fullTier = (ids: string[]) => FULL_TIER_IDS.every(id => ids.includes(id));
  const allFull = tiers.length > 0 && tiers.every(tier => fullTier(earnedByTier.get(tier) ?? []));
  const anyEarned = [...earnedByTier.values()].some(ids => ids.length > 0);
  const questsDone = allFull;
  const earning: Partial<Record<Difficulty, string[]>> = {};
  for (const tier of tiers) {
    const ids = earnedByTier.get(tier) ?? [];
    if (ids.length) earning[tier] = ids;
  }
  const questRewards = !questsDone && anyEarned ? { mode: "explicit" as const, earned: earning } : undefined;
  // A save never proves a claimed reward, so the assumption the player chose
  // in the review decides the credit. It is applied here — before the budget
  // below and before the receipt identity — so the numbers the player
  // reviews are the numbers the committed build gets. A profile that cannot
  // be read is refused outright: silently zeroing it would import a build
  // whose numbers the player never chose.
  const assumption = readQuestAssumption(options.questAssumption);
  if (assumption.error) {
    report.unresolved = `${assumption.error} No build was created.`;
    return { draft: null, report };
  }
  let creditSwitch = questsDone;
  let creditProfile: { mode: "explicit"; earned: QuestRewardEarning } | { mode: "unresolved" } | undefined = questRewards;
  // "none" is a choice, not an absence: it credits nothing even when the
  // record attests rewards it would otherwise carry into the draft.
  if (assumption.none === true) {
    creditSwitch = false;
    creditProfile = undefined;
  } else if (assumption.legacy === true) {
    creditSwitch = true;
    creditProfile = undefined;
  } else if (assumption.unresolved === true) {
    creditSwitch = false;
    creditProfile = { mode: "unresolved" };
  } else if (assumption.earned) {
    creditSwitch = false;
    creditProfile = { mode: "explicit", earned: assumption.earned };
  }
  const unresolvedCredit = creditProfile?.mode === "unresolved";
  const credit = unresolvedCredit ? legacyCredit(0)
    : creditSwitch ? legacyCredit(tiers.length)
    : creditProfile?.mode === "explicit" ? resolveRewards(creditProfile.earned)
    : legacyCredit(0);
  const earnedPoints = credit.skillPoints;
  if (unresolvedCredit) {
    report.questDiscrepancy = `Quest rewards were left unresolved by choice: nothing is credited and the planner will not score this build until an assumption is chosen. The save records ${record.unspentSkillPoints} unspent skill points and ${record.unallocatedAttributes} unallocated attribute points.`;
  } else if (assumption.token === "legacy-all") {
    report.questDiscrepancy = `Full legacy credit through ${record.difficulty} (${earnedPoints} quest skill points) is the disclosed assumption you chose, not a fact of the save.`;
  } else if (assumption.token.startsWith("explicit:")) {
    report.questDiscrepancy = `The reward profile you chose (${describeRewards(assumption.earned!)}) credits ${earnedPoints} quest skill point(s); amounts come from the planner's reward model, not from the save.`;
  } else if (assumption.none === true && anyEarned) {
    report.questDiscrepancy = `The save attests ${resolveRewards(earning as QuestRewardEarning).skillPoints} quest skill point(s), but you chose no quest credit; the draft credits none of them.`;
  } else if (!creditSwitch && !anyEarned) {
    report.questDiscrepancy = `No quest reward is attested in this save, so the planner uses the no-quest budget. The save records ${record.unspentSkillPoints} unspent skill points and ${record.unallocatedAttributes} unallocated attribute points; those recorded balances are facts, but the save does not prove which rewards were claimed.`;
  } else if (!creditSwitch) {
    report.questDiscrepancy = `${earnedPoints} quest skill points are earned through ${record.difficulty}; the draft credits only the attested rewards and nothing else.`;
  }
  const spent = Object.values(ranks).reduce((a, b) => a + b, 0);
  const budget = level - 1 + credit.skillPoints;
  // An unresolved choice asserts no budget at all: reporting one would
  // present a number the player never chose as an overspend.
  if (!unresolvedCredit && spent > budget) report.overspend = { spent, budget };
  report.budgets = reconcileBudgets(items, record, level, credit, spent, unresolvedCredit);
  report.questReview = {
    tiers: DIFFICULTIES.map(difficulty => {
      const observations = record.questStates?.[difficulty] ?? [];
      const count = (state: QuestState) => observations.filter(o => o.state === state).length;
      return { difficulty, incomplete: count("incomplete"), unclaimed: count("unclaimed"), claimed: count("claimed"), unknown: count("unknown") };
    }),
    recordedUnspentSkillPoints: record.unspentSkillPoints,
    recordedUnallocatedAttributes: record.unallocatedAttributes,
  };

  const selectedSet = options.selectedWeaponSet ?? record.activeWeaponSet;
  report.alternateWeaponSet = selectedSet === 0 ? 1 : 0;
  const equipment: Record<string, Record<string, unknown>> = {};
  // Keep private identifiers local to the draft. A socketed rune stays
  // installed even when the player swaps the item or starts an optimization.
  const copies: InventoryCopy[] = [];
  for (const entry of record.weaponSets[selectedSet] ?? []) {
    if (!Object.hasOwn(EQUIP_SLOTS, entry.location) || equipment[entry.location]) {
      report.omissions.push(`${entry.name ?? entry.id ?? "item"}: unavailable hero slot "${entry.location}".`);
      continue;
    }
    const copy = checkedCopy(items, entry, `equipped-${entry.location}`, report);
    if (!copy) continue;
    copies.push(copy);
    equipment[entry.location] = {
      id: entry.id, base: copy.base, copyId: copy.id,
      ...(copy.rolls ? { rolls: copy.rolls } : {}),
      ...(copy.fillers ? { fillers: copy.fillers } : {}),
    };
    report.imported.push(`${entry.location}: ${entry.id}`);
  }
  if (report.alternateWeaponSet !== null) {
    report.omissions.push(`Weapon set ${report.alternateWeaponSet} was not selected; its ${record.weaponSets[report.alternateWeaponSet]?.length ?? 0} item(s) are not equipped.`);
  }

  const inventoryRunes: string[] = [];
  for (const [index, entry] of record.inventory.entries()) {
    if (entry.isRune && entry.code) {
      const gem = items.d.gems.get(entry.code);
      if (!gem?.name || !/^r\d\d$/.test(entry.code)) {
        report.omissions.push(`inventory rune ${entry.code}: not a known rune.`);
        continue;
      }
      const count = entry.quantity ?? 1;
      if (!Number.isSafeInteger(count) || count < 1 || inventoryRunes.length + count > 10000) {
        report.omissions.push(`inventory rune ${entry.code}: invalid or excessive quantity.`);
        continue;
      }
      for (let i = 0; i < count; i++) inventoryRunes.push(gem.name);
      report.imported.push(`inventory rune: ${entry.code}`);
      continue;
    }
    const copy = checkedCopy(items, entry, `stored-${index}`, report);
    if (!copy) continue;
    copies.push(copy);
    report.imported.push(`inventory: ${entry.id}`);
  }

  report.defaults.push("spareStats is the planner default (vitality); the character's allocated attributes are reported as facts and the engine allocates the rest.");
  report.defaults.push("roll mode is avg; per-copy rolls are preserved only where the decoder supplied them.");

  const draft: Record<string, unknown> = {
    class: record.class, level, difficulty: record.difficulty, questsDone: creditSwitch,
    ...(creditProfile ? { questRewards: creditProfile } : {}),
    spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
    equipment, locks: [], ranks, keep: {},
    skill: options.primarySkill ?? "",
  };
  if (copies.length || inventoryRunes.length) {
    draft.inventory = { ...inventoryFromCopies(copies, items), runes: inventoryRunes };
  }
  return { draft, report };
}

/** The review's quest-credit choice in canonical form.
 *  - `"none"`/empty: keep whatever the save itself attests (today: nothing).
 *  - `"legacy-all"`: the disclosed full-tier assumption.
 *  - `"unresolved"`: leave it uncredited and unscored.
 *  - a JSON object of difficulty to reward ids: an explicit profile,
 *    validated by the same engine rules as any other reward input.
 *  `token` is the canonical identity text: equal credit in any written
 *  order produces the same token, so it can name a receipt. Anything
 *  unreadable or invalid reports an error instead of degrading to zero —
 *  a silently zeroed profile would import a build the player did not ask
 *  for and label the receipt as if they had. */
function readQuestAssumption(raw: string | undefined): {
  token: string; legacy?: true; unresolved?: true; none?: true; earned?: QuestRewardEarning; error?: string;
} {
  // An absent assumption keeps the mapper's own defaults; a literal "none"
  // is the player's choice to credit nothing.
  if (raw === undefined) return { token: "" };
  const text = raw.trim();
  if (text === "" || text === "none") return { token: "", none: true };
  if (text === "legacy-all") return { token: text, legacy: true };
  if (text === "unresolved") return { token: text, unresolved: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { token: "", error: "The chosen quest reward profile is not readable JSON." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { token: "", error: "The chosen quest reward profile must map difficulties to reward ids." };
  }
  const earned: QuestRewardEarning = {};
  for (const [tier, ids] of Object.entries(parsed as Record<string, unknown>)) {
    if (!isQuestDifficulty(tier)) return { token: "", error: `The chosen reward profile names an unknown difficulty "${tier}".` };
    if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === "string")) {
      return { token: "", error: `The chosen ${tier} reward list must be a list of reward ids.` };
    }
    earned[tier] = ids;
  }
  try {
    resolveRewards(earned); // vocabulary, duplicates and tier size stay the engine's rules
  } catch (e) {
    return { token: "", error: `The chosen reward profile is invalid: ${(e as Error).message}` };
  }
  return { token: `explicit:${describeRewards(earned)}`, earned };
}

/** Reconcile the complete point budgets of both pools: what the save
 *  accounts for (decoded hard ranks and recorded unspent balances, both
 *  attested facts) against what the planner's model grants under the chosen
 *  credit. The class's base attributes and `StatPerLevel` come from the
 *  loaded tables, not from the save. */
function reconcileBudgets(
  items: Items,
  record: NormalizedCharacter,
  level: number,
  credit: RewardCredit,
  hardRanksSpent: number,
  unscored: boolean,
): OfflineReport["budgets"] {
  if (unscored) return null;
  const char = items.d.table("charstats").find((r) => r.class === CLASS_NAMES[parseClass(record.class)]);
  const perLevel = Number(char?.StatPerLevel ?? 5);
  const base = ["str", "dex", "vit", "int"].reduce((sum, key) => sum + Number(char?.[key] ?? 0), 0);
  const allocated = record.attributes.strength + record.attributes.dexterity + record.attributes.vitality + record.attributes.energy;
  const sourceAttributeSpent = Math.max(0, allocated - base);
  const skill = {
    sourceSpent: hardRanksSpent,
    sourceUnspent: record.unspentSkillPoints,
    sourceTotal: hardRanksSpent + record.unspentSkillPoints,
    projectedTotal: skillPointBudget(level, credit),
    difference: hardRanksSpent + record.unspentSkillPoints - skillPointBudget(level, credit),
  };
  const attribute = {
    sourceSpent: sourceAttributeSpent,
    sourceUnspent: record.unallocatedAttributes,
    sourceTotal: sourceAttributeSpent + record.unallocatedAttributes,
    projectedTotal: attributePointBudget(level, perLevel, credit),
    difference: sourceAttributeSpent + record.unallocatedAttributes - attributePointBudget(level, perLevel, credit),
  };
  const notes: string[] = [];
  if (record.level !== level) {
    notes.push(`the save is level ${record.level} and the draft is projected onto level ${level}, so one level of points is expected to differ`);
  }
  if (!record.skillsDecodable) {
    notes.push("this class's spent skill ranks are not decoded (the skill offset is unverified upstream), so the skill pool is not reconciled: the recorded unspent balance says what is left, not what was spent");
  } else {
    if (skill.difference > 0) notes.push(`the save accounts for ${skill.difference} more skill point(s) than this credit grants — spent rewards or rewards the model does not credit`);
    if (skill.difference < 0) notes.push(`this credit grants ${-skill.difference} more skill point(s) than the save accounts for — assumed rewards the save does not show`);
  }
  if (attribute.difference > 0) notes.push(`the save accounts for ${attribute.difference} more attribute point(s) than this credit grants`);
  if (attribute.difference < 0) notes.push(`this credit grants ${-attribute.difference} more attribute point(s) than the save accounts for`);
  return {
    // An undecodable pool is reported as such rather than as zero spent:
    // a difference of 0 against unknown input is a false reconciliation.
    skill: record.skillsDecodable ? skill : null,
    attribute,
    explanation: notes.length
      ? `Difference explained: ${notes.join("; ")}. Hard ranks exclude gear bonuses, and unverified quest rewards are never credited automatically.`
      : "The save's own points match the projected budget exactly under this assumption.",
  };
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
export interface StashCandidate {
  /** Possession key the player selects by, never by location alone. */
  key: string;
  /** Display name for the review screen. */
  name: string;
  id?: string;
}
export interface ImportPlan {
  /** Stable per (digest, selection): repeated confirmation reuses it. */
  operationId: string;
  draft: Record<string, unknown> | null;
  report: OfflineReport;
  /** Stash copies the player selected for transfer, one per possession. */
  stashAdditions: { id: string; kind: string; name: string; base?: string; rolls?: Record<string, number>; fillers?: (string | null)[] }[];
  /** The pool entries behind `stashAdditions`, for previous-pool
   *  persistence: only these may be remembered as already imported. */
  transferred: NormalizedItem[];
  /** Stash possessions the player may select for transfer. */
  stashCandidates: StashCandidate[];
}

/** Unique possession key for a pool entry. A decoder-supplied cell key alone
 *  does not identify a possession: the same cell holds different items in
 *  different saves. Identity therefore binds the cell to the item it holds
 *  (id, base, rolls, sockets); identical copies in different cells stay
 *  distinct, and a changed save holding a different item in the same cell
 *  is a different possession, never a silent overwrite.
 *
 *  When the decoder reports the save-file location, the cell is the
 *  Appendix A namespace (panel, location, equipped slot or grid
 *  position, parent for socketed children), never a bare coordinate:
 *  inventory (3,1) and stash (3,1) are different possessions. */
export function possessionKey(pool: NormalizedItem[], index: number): string {
  const entry = pool[index]!;
  const rolls = Object.keys(entry.rolls ?? {}).sort().map(key => [key, entry.rolls![key]]);
  const content = JSON.stringify([entry.id ?? entry.code ?? "item", entry.base ?? "", rolls, entry.sockets ?? []]);
  if (entry.panelId !== undefined && entry.locationId !== undefined) {
    const cell = entry.locationId === 1
      ? `p${entry.panelId}:l1:s${entry.equippedSlot ?? 0}`
      : entry.locationId === 6
        ? `p${entry.panelId}:l6:parent:${entry.socketParentKey ?? "?"}`
        : `p${entry.panelId}:l${entry.locationId}:${entry.positionX ?? 0},${entry.positionY ?? 0}`;
    return `${cell}:${content}`;
  }
  if (entry.key) return `${entry.key}:${content}`;
  const occurrence = pool.slice(0, index).filter((e) => e.location === entry.location && e.id === entry.id).length;
  return `${entry.location}:${entry.id ?? entry.code ?? "item"}#${occurrence}:${content}`;
}

export function planImport(
  items: Items,
  record: NormalizedCharacter,
  options: MapOptions & { stashSelection?: StashSelection[]; previousPool?: NormalizedItem[] } = {},
): ImportPlan {
  const { draft, report } = mapNormalizedCharacter(items, record, options);
  const pool = [...(record.weaponSets[0] ?? []), ...(record.weaponSets[1] ?? []), ...record.inventory];
  const byKey = new Map<string, number>();
  pool.forEach((entry, i) => byKey.set(possessionKey(pool, i), i));
  // Stash copy ids derive from the possession key (container, cell and
  // content), never from pool order: identical copies in different
  // cells get distinct ids, and a re-import of the same save reuses
  // the same ids so commitImport's held check dedupes it. A moved
  // item gets a new id, but the matcher below skips it via
  // previousPool before it can reach commitImport.
  const stashIds = pool.map((_, i) => `import-${fnv1a(possessionKey(pool, i))}`);
  const stashCandidates: StashCandidate[] = pool
    .map((entry, i) => ({ entry, i }))
    .filter(({ entry }) => entry.panelId === 5 && entry.locationId === 0)
    .map(({ entry, i }) => ({ key: possessionKey(pool, i), name: entry.id ?? entry.base ?? entry.code ?? "item", id: entry.id }));
  // When re-importing a revised save, possessions already present in
  // the previous import are not transferred again. The matcher
  // decides by fingerprint, so a move between cells still counts as
  // the same possession; ambiguous matches are skipped too, since
  // adding a possible duplicate is worse than omitting one.
  const alreadyOwned = new Set<number>();
  if (options.previousPool?.length) {
    for (const match of matchPossessions(options.previousPool, pool).matches) {
      const prior = options.previousPool[match.before];
      if (prior?.panelId === 5 && prior?.locationId === 0) alreadyOwned.add(match.after);
    }
  }
  const stashAdditions: ImportPlan["stashAdditions"] = [];
  const transferred: NormalizedItem[] = [];
  const seen = new Set<string>();
  for (const s of options.stashSelection ?? []) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    const index = byKey.get(s.key);
    if (index === undefined) { report.omissions.push(`Selected transfer ${s.key} does not exist in the decoded character.`); continue; }
    if (alreadyOwned.has(index)) {
      report.omissions.push(`Selected transfer ${pool[index].id ?? pool[index].base ?? "item"} was already imported from the previous save.`);
      continue;
    }
    const copy = checkedCopy(items, pool[index], stashIds[index], report);
    if (copy) { stashAdditions.push(copy); transferred.push(pool[index]); }
  }
  // The operation id names the exact draft the player reviewed:
  // primary skill, weapon set, projection, quest assumption and
  // selection all change the result, so all of them are part of the
  // receipt identity. A reward-only revision (new digest or new
  // assumption) is a new import, never a duplicate of the previous one.
  // The canonical token, not the submitted text, names the receipt: the
  // same credit written in a different order is the same import. "none" is
  // the assumption every import had before reward profiles existed, so it
  // hashes as the empty token and older receipts keep deduplicating.
  const assumptionToken = readQuestAssumption(options.questAssumption).token;
  const operationId = fnv1a(`${record.digest}|${options.primarySkill ?? ""}|${options.selectedWeaponSet ?? record.activeWeaponSet}|${options.level99Projection ? 1 : 0}|${assumptionToken}|${[...seen].sort().join(",")}`);
  return { operationId, draft, report, stashAdditions, transferred, stashCandidates };
}

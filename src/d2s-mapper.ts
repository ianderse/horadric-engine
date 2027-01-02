/** Map a decoded v105 save (web/d2s-items.js output) into the
 *  NormalizedCharacter that mapNormalizedCharacter consumes.
 *
 *  Evidence-gated by design. What the save does not prove is reported,
 *  never guessed:
 *  - Quest rewards are not decoded (the quest bitfields in the header
 *    are not mapped to reward ids), so questRewards is empty and the
 *    report flags the quest-budget discrepancy.
 *  - The active weapon set is not stored in the header; set 0 is the
 *    assumption and the review screen offers the choice.
 *  - Magic, rare and crafted items have no planner identity in the
 *    catalog; they are omitted and counted, not silently dropped.
 *  - Per-copy rolls are not translated (ISC stat names do not map
 *    one-to-one onto catalog mod stats); imports use avg rolls and
 *    the report says so.
 *  - Mercenary gear is reported, not imported: the draft has no
 *    mercenary paperdoll.
 *  - Warlock skills cannot be decoded (the skill offset is unverified
 *    upstream); hardRanks stays empty and the review screen flags it.
 */
import { CLASSES, CLASS_NAMES, type Data } from "./data.ts";
import type { NormalizedCharacter, NormalizedItem, QuestObservation } from "./offline-import.ts";

export interface DecodedFlags {
  identified: boolean; socketed: boolean; simple: boolean; ethereal: boolean;
  personalized: boolean; runeword: boolean; trackingTrailer: boolean;
  locationId: number; equippedSlot: number; positionX: number; positionY: number; panelId: number;
}
export interface DecodedItemRecord {
  code: string;
  flags: DecodedFlags;
  extended?: { filledSockets: number; itemId: number; itemLevel: number; quality: number };
  qualitySpecific?: Record<string, unknown>;
  uniqueTypeId?: number; setItemId?: number;
  runewordId?: number;
  socketChildren: DecodedItemRecord[];
  quantity?: number; throwQuantity?: number;
  [key: string]: unknown;
}
/** Normalized quest state from web/quests.js. Never a raw word value. */
export interface DecodedQuestTier {
  tier: "normal" | "nightmare" | "hell";
  slots: { slot: number; quest?: string; state: "incomplete" | "unknown"; evidence: "corroborated" | "unverified" }[];
  unknown: number;
  total: number;
}
export interface DecodedCharacterRecord {
  header: { version: number; name: string; classId: number; level: number; progression: number; statusByte: number };
  stats: Record<number, number>;
  skills: Record<number, number> | null;
  skillsDecodable: boolean;
  items: DecodedItemRecord[];
  mercItems: DecodedItemRecord[];
  quests?: DecodedQuestTier[];
  [key: string]: unknown;
}

const SLOT_NAMES: Record<number, string> = {
  1: "helm", 2: "amulet", 3: "armor", 4: "weapon", 5: "offhand",
  6: "ring1", 7: "ring2", 8: "belt", 9: "boots", 10: "gloves",
};

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Resolve a runeword from its ordered rune recipe. The decoded
 *  runewordId is the game build's internal index, whose order differs
 *  from the local runes table, so it is never trusted as an index:
 *  the socketed runes themselves identify the word. Exactly one
 *  recipe must match; otherwise the item is omitted with a reason. */
function resolveRuneword(data: Data, item: DecodedItemRecord): { id?: string; reason?: string } {
  const recipe = item.socketChildren.map((child) => child.code);
  if (!recipe.length) return { reason: `runeword id ${item.runewordId} has no socketed runes to verify against` };
  const matches = data.table("runes").filter((row) => {
    const rowRecipe = ["Rune1", "Rune2", "Rune3", "Rune4", "Rune5", "Rune6"]
      .map((key) => row[key]).filter((value) => typeof value === "string" && value);
    return rowRecipe.length === recipe.length && rowRecipe.every((code, i) => code === recipe[i]);
  });
  if (matches.length === 1 && matches[0].Name) return { id: `runeword:${matches[0].Name}` };
  return { reason: `rune recipe ${recipe.join(" ")} matches ${matches.length} runeword rows` };
}

/** Resolve a decoded item to a planner identity, or undefined with a
 *  reason when the catalog cannot model it. */
function resolveIdentity(
  data: Data,
  item: DecodedItemRecord,
): { id?: string; reason?: string } {
  if (item.flags.runeword) return resolveRuneword(data, item);
  const quality = item.extended?.quality;
  if (quality === 7 && item.uniqueTypeId !== undefined) {
    const row = data.table("uniqueitems").find((r) => Number(r["*ID"]) === item.uniqueTypeId);
    if (row?.index) return { id: `unique:${row.index}` };
    return { reason: `unique id ${item.uniqueTypeId} is not in the uniqueitems table` };
  }
  if (quality === 5 && item.setItemId !== undefined) {
    const row = data.table("setitems").find((r) => Number(r["*ID"]) === item.setItemId);
    if (row?.index) return { id: `set:${row.index}` };
    return { reason: `set id ${item.setItemId} is not in the setitems table` };
  }
  if (quality === 4) return { reason: "magic items are not modeled" };
  if (quality === 6 || quality === 8) return { reason: "rare and crafted items are not modeled" };
  return { reason: `quality ${quality ?? "simple"} items are not modeled` };
}

function toNormalizedItem(data: Data, item: DecodedItemRecord): NormalizedItem | { omit: string } {
  const flags = item.flags;
  const base: NormalizedItem = {
    location: "inventory",
    base: item.code,
    panelId: flags.panelId,
    locationId: flags.locationId,
    equippedSlot: flags.equippedSlot,
    positionX: flags.positionX,
    positionY: flags.positionY,
  };
  if (flags.simple) {
    if (/^r\d\d$/.test(item.code)) {
      return { ...base, isRune: true, code: item.code, quantity: item.quantity !== undefined ? item.quantity >> 1 : 1 };
    }
    return { omit: `consumable ${item.code} is not a planner item` };
  }
  const identity = resolveIdentity(data, item);
  if (!identity.id) return { omit: `${item.code} (quality ${item.extended?.quality}): ${identity.reason}` };
  const sockets = item.socketChildren.map((child) => child.code);
  return {
    ...base,
    id: identity.id,
    ...(sockets.length ? { sockets } : {}),
  };
}

/** Normalized quest states from the decoder's bounded quest-section read.
 *  Only the profile's attested mappings credit rewards; the decoder ships
 *  no claimed states until one is attested, so every observation here is
 *  `incomplete` or `unknown` with no rewards. */
function questStatesFromDecoded(quests: DecodedQuestTier[] | undefined): Record<"normal" | "nightmare" | "hell", QuestObservation[]> {
  const states: Record<"normal" | "nightmare" | "hell", QuestObservation[]> = { normal: [], nightmare: [], hell: [] };
  for (const tier of quests ?? []) {
    if (!(tier.tier in states)) continue;
    states[tier.tier] = tier.slots.map(s => ({
      slot: s.slot,
      ...(s.quest ? { quest: s.quest } : {}),
      state: s.state,
      rewards: [],
      evidence: s.evidence,
    }));
  }
  return states;
}

/** Map a decoded save into a NormalizedCharacter. Throws on a record
 *  whose shape is not a decoded v105 save. Item omissions are returned
 *  separately so the caller can attach them to the import report. */
export function decodedCharacterToNormalized(
  data: Data,
  decoded: DecodedCharacterRecord,
): { record: NormalizedCharacter; omissions: string[] } {
  if (decoded.header?.version !== 105 || !Array.isArray(decoded.items)) {
    throw new Error("The posted record is not a decoded version 105 save.");
  }
  const classId = decoded.header.classId;
  if (classId < 0 || classId >= CLASSES.length) throw new Error(`Unknown class id ${classId} in the save header.`);
  const cls = CLASSES[classId];
  const progression = decoded.header.progression ?? 0;
  const difficulty = progression >= 15 ? "hell" : progression >= 10 ? "nightmare" : "normal";

  const hardRanks: Record<string, number> = {};
  if (decoded.skillsDecodable && decoded.skills) {
    for (const [skillId, points] of Object.entries(decoded.skills)) {
      const row = data.skill(skillId);
      if (row?.skill && points > 0) hardRanks[row.skill] = points;
    }
  }

  const equipped: NormalizedItem[] = [];
  const alternate: NormalizedItem[] = [];
  const inventory: NormalizedItem[] = [];
  const omitted: string[] = [];
  for (const item of decoded.items) {
    const flags = item.flags;
    if (flags.locationId === 6) continue; // socket children ride with their parent
    if (flags.locationId === 2) {
      const mapped = toNormalizedItem(data, item);
      if ("omit" in mapped) omitted.push(mapped.omit);
      else inventory.push({ ...mapped, location: "inventory" });
      continue;
    }
    if (flags.locationId === 1) {
      const mapped = toNormalizedItem(data, item);
      if ("omit" in mapped) { omitted.push(mapped.omit); continue; }
      // Slots 11/12 are the alternate weapon set's weapon and
      // offhand. They belong only to set 1; the primary set keeps
      // its own weapon/offhand (slots 4/5). Non-weapon equipment is
      // shared by both sets, as in the game.
      if (flags.equippedSlot === 11 || flags.equippedSlot === 12) {
        alternate.push({ ...mapped, location: flags.equippedSlot === 11 ? "weapon" : "offhand" });
        continue;
      }
      const slot = SLOT_NAMES[flags.equippedSlot];
      if (!slot) { omitted.push(`${item.code}: unknown equipped slot ${flags.equippedSlot}`); continue; }
      const entry = { ...mapped, location: slot };
      equipped.push(entry);
      if (slot !== "weapon" && slot !== "offhand") alternate.push(entry);
      continue;
    }
    const mapped = toNormalizedItem(data, item);
    if ("omit" in mapped) omitted.push(mapped.omit);
    else inventory.push(mapped);
  }
  const recordWithoutDigest: Omit<NormalizedCharacter, "digest"> = {
    name: decoded.header.name || "Imported character",
    class: CLASS_NAMES[cls],
    level: decoded.header.level,
    difficulty,
    hardRanks,
    // Absent means "the decoder never said": treat it as undecodable rather
    // than as zero spent ranks.
    skillsDecodable: decoded.skillsDecodable === true,
    attributes: {
      strength: decoded.stats[0] ?? 0,
      dexterity: decoded.stats[2] ?? 0,
      vitality: decoded.stats[3] ?? 0,
      energy: decoded.stats[1] ?? 0,
    },
    unallocatedAttributes: decoded.stats[4] ?? 0,
    unspentSkillPoints: decoded.stats[5] ?? 0,
    questStates: questStatesFromDecoded(decoded.quests),
    activeWeaponSet: 0,
    weaponSets: { 0: equipped, 1: alternate } as Record<0 | 1, NormalizedItem[]>,
    inventory,
  };
  // The digest names the whole normalized character, not just its
  // name and item codes: a revised save (new skill rank, attribute
  // point, roll or moved item) must be a new import, never a
  // duplicate of the previous one.
  const digest = fnv1a(JSON.stringify(recordWithoutDigest));
  const record: NormalizedCharacter = {
    digest,
    ...recordWithoutDigest,
  };
  return { record, omissions: omitted };
}

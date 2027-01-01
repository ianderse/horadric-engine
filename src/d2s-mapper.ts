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
import type { NormalizedCharacter, NormalizedItem } from "./offline-import.ts";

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
export interface DecodedCharacterRecord {
  header: { version: number; name: string; classId: number; level: number; progression: number; statusByte: number };
  stats: Record<number, number>;
  skills: Record<number, number> | null;
  skillsDecodable: boolean;
  items: DecodedItemRecord[];
  mercItems: DecodedItemRecord[];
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

/** Resolve a decoded item to a planner identity, or undefined with a
 *  reason when the catalog cannot model it. */
function resolveIdentity(
  data: Data,
  item: DecodedItemRecord,
): { id?: string; reason?: string } {
  if (item.flags.runeword && item.runewordId !== undefined) {
    const row = data.table("runes")[item.runewordId];
    if (row?.Name) return { id: `runeword:${row.Name}` };
    return { reason: `runeword row ${item.runewordId} is not in the runes table` };
  }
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
      const slot = SLOT_NAMES[flags.equippedSlot];
      if (!slot) { omitted.push(`${item.code}: unknown equipped slot ${flags.equippedSlot}`); continue; }
      const entry = { ...mapped, location: slot };
      if (flags.equippedSlot === 11 || flags.equippedSlot === 12) {
        alternate.push({ ...entry, location: flags.equippedSlot === 11 ? "weapon" : "offhand" });
        // The primary set keeps the item too, so both weapon sets
        // carry the full paperdoll and differ only in weapon/offhand.
        equipped.push(entry);
      } else {
        equipped.push(entry);
        alternate.push(entry);
      }
      continue;
    }
    const mapped = toNormalizedItem(data, item);
    if ("omit" in mapped) omitted.push(mapped.omit);
    else inventory.push(mapped);
  }
  const digest = fnv1a(JSON.stringify({
    name: decoded.header.name, classId, level: decoded.header.level,
    items: decoded.items.map((i) => i.code).join(","),
  }));
  const record: NormalizedCharacter = {
    digest,
    name: decoded.header.name || "Imported character",
    class: CLASS_NAMES[cls],
    level: decoded.header.level,
    difficulty,
    hardRanks,
    attributes: {
      strength: decoded.stats[0] ?? 0,
      dexterity: decoded.stats[2] ?? 0,
      vitality: decoded.stats[3] ?? 0,
      energy: decoded.stats[1] ?? 0,
    },
    unallocatedAttributes: decoded.stats[4] ?? 0,
    unspentSkillPoints: decoded.stats[5] ?? 0,
    questRewards: { normal: [], nightmare: [], hell: [] },
    activeWeaponSet: 0,
    weaponSets: { 0: equipped, 1: alternate },
    inventory,
  };
  return { record, omissions: omitted };
}

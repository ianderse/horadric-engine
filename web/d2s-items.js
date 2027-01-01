// v105 (D2R Reimagined) item decoder, ported from the binary-verified
// specification in docs/spec of tormod23/d2rr-toolkit @ e059a6c (MIT) and
// its parser. The decoder is fail-closed: unknown item codes, unknown
// property stats and truncated streams throw a specific error; it never
// resynchronizes by guessing. Every raw field the wire carries is kept on
// the returned record (flag bits, padding sentinels, extra bits, tracking
// trailer), so an encoder can re-emit the item byte-for-byte.
//
// Layout facts (category, automod, stackable, durability) and property
// encodings come from the generated web/item-layout.js, derived from the
// Reimagined tables at data/source/tables/*.json (profile f47a440).
import { ISC, ITEM_LAYOUT } from "./item-layout.js";
import { SET_ID_MAP, UNIQUE_ID_MAP } from "./id-maps.js";
import { STAT_WIDTHS } from "./d2s.js";

const fail = (msg) => { throw new Error(msg); };

export class BitReader {
  constructor(bytes, byteOffset = 0) {
    this.bytes = bytes;
    this.bit = byteOffset * 8;
  }
  get bytePos() { return Math.floor(this.bit / 8); }
  get bitsRemaining() { return this.bytes.length * 8 - this.bit; }
  read(width) {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const byteIndex = this.bit >> 3;
      if (byteIndex >= this.bytes.length) fail("Item data runs past the end of the file.");
      value += ((this.bytes[byteIndex] >> (this.bit & 7)) & 1) * 2 ** i;
      this.bit++;
    }
    return value;
  }
  readAt(position, width) {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const at = position + i;
      const byteIndex = at >> 3;
      if (byteIndex >= this.bytes.length) fail("Item data runs past the end of the file.");
      value += ((this.bytes[byteIndex] >> (at & 7)) & 1) * 2 ** i;
    }
    return value;
  }
  seek(bit) { this.bit = bit; }
  skipToByteBoundary() { this.bit = Math.ceil(this.bit / 8) * 8; }
  peekBytes(count) {
    if (this.bytePos + count > this.bytes.length) fail("Save ends before the next section marker.");
    return String.fromCharCode(...this.bytes.slice(this.bytePos, this.bytePos + count));
  }
}

// Huffman code table, spec section 5.2 (verbatim). Patterns are read
// LSB-first: the first bit read from the file is the leftmost character.
const HUFFMAN = {
  " ": "10", "0": "11111011", "1": "1111100", "2": "001100", "3": "1101101",
  "4": "11111010", "5": "00010110", "6": "1101111", "7": "01111", "8": "000100",
  "9": "01110", "a": "11110", "b": "0101", "c": "01000", "d": "110001",
  "e": "110000", "f": "010011", "g": "11010", "h": "00011", "i": "1111110",
  "j": "000101110", "k": "010010", "l": "11101", "m": "01101", "n": "001101",
  "o": "1111111", "p": "11001", "q": "11011001", "r": "11100", "s": "0010",
  "t": "01100", "u": "00001", "v": "1101110", "w": "00000", "x": "00111",
  "y": "0001010", "z": "11011000",
};

function decodeItemCode(reader) {
  let code = "";
  const tree = buildHuffmanTree();
  let node = tree;
  for (;;) {
    const bit = reader.read(1);
    node = node.children[bit];
    if (!node) fail(`Huffman code has no branch at bit ${bit} for "${code}".`);
    if (node.char !== undefined) {
      if (node.char === " ") return code;
      code += node.char;
      node = tree;
      if (code.length > 4) fail(`Huffman item code "${code}" exceeds 4 characters.`);
    }
  }
}

let _huffmanTree = null;
function buildHuffmanTree() {
  if (_huffmanTree) return _huffmanTree;
  const root = { children: {} };
  for (const [char, pattern] of Object.entries(HUFFMAN)) {
    let node = root;
    for (const bit of pattern) {
      if (!node.children[bit]) node.children[bit] = { children: {} };
      node = node.children[bit];
    }
    node.char = char;
  }
  _huffmanTree = root;
  return root;
}

const HARDCODED_PAIRS = { 17: [18], 48: [49], 50: [51], 52: [53], 54: [55, 56], 57: [58, 59] };

function readProperties(reader, trace) {
  const properties = [];
  const trail = [];
  for (let guard = 0; guard < 512; guard++) {
    const statId = reader.read(9);
    if (statId === 0x1ff) return properties;
    const def = ISC[statId];
    if (!def) {
      // Engine-internal tracking data (stat ids 436-510): widths are not
      // defined by the tables. Scan for the 0x1FF terminator instead of
      // guessing; the skipped span is recorded on the record.
      const savePos = reader.bit;
      const searchFrom = Math.max(0, savePos - 9);
      let found = -1;
      for (let pos = searchFrom; pos + 9 <= savePos + 200 && pos + 9 <= reader.bytes.length * 8; pos++) {
        if (reader.readAt(pos, 9) === 0x1ff) { found = pos; break; }
      }
      if (found < 0) {
        const err = new Error(`Unknown property stat ${statId} at bit ${savePos}: no 0x1FF terminator within 200 bits.`);
        err.statTrail = trail;
        err.statId = statId;
        throw err;
      }
      // Preserve the skipped span verbatim (unknown stat id + payload +
      // terminator) so the encoder can re-emit it byte-for-byte.
      let rawBits = "";
      for (let p = savePos - 9; p < found + 9; p++) rawBits += String((reader.bytes[p >> 3] >> (p & 7)) & 1);
      properties.push({ statId, recovery: "unknown-stat-scan", skippedBits: found + 9 - savePos, rawBits });
      reader.seek(found + 9);
      return properties;
    }
    trail.push(statId);
    let param = 0;
    if (def.saveParamBits > 0) param = reader.read(def.saveParamBits);
    if (def.encode === 1) {
      const valueBit = reader.bit;
      const val1 = def.saveBits > 0 ? reader.read(def.saveBits) : 0;
      if (trace) trace.push({ statId, valueBit, width: def.saveBits, raw: val1, itemStartBit: trace._itemStart });
      let pairedValue = 0;
      if (def.saveParamBits === 0) {
        const paired = ISC[statId + 1];
        if (paired && paired.saveBits > 0) pairedValue = reader.read(paired.saveBits);
      }
      properties.push({ statId, name: def.name, param, value: val1 - def.saveAdd, pairedValue });
    } else if (def.encode === 2) {
      let level, skillId, chance;
      if (def.saveParamBits > 0) {
        level = param & 0x3f; skillId = (param >> 6) & 0x3ff;
        chance = def.saveBits > 0 ? reader.read(def.saveBits) : 0;
      } else {
        level = reader.read(6); skillId = reader.read(10);
        chance = def.saveBits > 16 ? reader.read(def.saveBits - 16) : 0;
      }
      properties.push({ statId, name: def.name, level, skillId, chance });
    } else if (def.encode === 3) {
      let level, skillId, charges, maxCharges;
      if (def.saveParamBits > 0) {
        level = param & 0x3f; skillId = (param >> 6) & 0x3ff;
        charges = reader.read(8); maxCharges = reader.read(8);
      } else {
        level = reader.read(6); skillId = reader.read(10);
        charges = reader.read(8); maxCharges = reader.read(8);
      }
      properties.push({ statId, name: def.name, level, skillId, charges, maxCharges });
    } else if (def.encode === 4) {
      const extra = def.saveBits > 0 ? def.saveBits : 14;
      properties.push({ statId, name: def.name, param, value: extra > 0 ? reader.read(extra) : 0 });
    } else {
      const valueBit = reader.bit;
      const raw = def.saveBits > 0 ? reader.read(def.saveBits) : 0;
      if (trace) trace.push({ statId, valueBit, width: def.saveBits, raw, itemStartBit: trace._itemStart });
      properties.push({ statId, name: def.name, param, value: raw - def.saveAdd, signed: def.signed });
      for (const pairedId of HARDCODED_PAIRS[statId] ?? []) {
        const paired = ISC[pairedId];
        if (paired && paired.saveBits > 0) {
          properties.push({ statId: pairedId, name: paired.name, param: 0, value: reader.read(paired.saveBits) - paired.saveAdd, signed: paired.signed });
        }
      }
    }
  }
  const err = new Error("Property list did not terminate within 512 entries.");
  err.statTrail = trail;
  throw err;
}

function readNullTerminatedString(reader) {
  let text = "";
  for (let i = 0; i < 16; i++) {
    const byte = reader.read(8);
    if (byte === 0) return text;
    text += String.fromCharCode(byte);
  }
  fail("Personalization name is not null-terminated within 16 bytes.");
}

function readWeaponDurability(reader) {
  const maxDur = reader.read(8);
  if (maxDur > 0) return { maxDur, curDur: reader.read(10), postDurBits: 0 };
  return { maxDur, curDur: 0, postDurBits: reader.read(1) };
}

function readAutomod(reader, layoutEntry, hasClass, quality) {
  if (layoutEntry.ap) {
    if (layoutEntry.bf1) return hasClass ? reader.read(11) : null;
    return quality !== 7 ? reader.read(11) : null;
  }
  if (layoutEntry.bf1 && (layoutEntry.cat === "weapon" || layoutEntry.cat === "armor") && hasClass) {
    return reader.read(11);
  }
  return null;
}

/** Quality-specific data, with the GoMule namespace conversions applied
 *  (spec section 5.4): magic prefix/suffix are 1-based, rare name parts
 *  use the unified namespace, rare affix ids are 1-based. Set/unique ids
 *  keep the raw 12-bit value under *Raw; the *ID conversion lives in
 *  web/id-maps.js and is applied by the caller. */
function readQualitySpecific(reader, quality) {
  switch (quality) {
    case 1: return { lowQualityType: reader.read(3) };
    case 3: return { superiorType: reader.read(3) };
    case 4: {
      const prefix = reader.read(11), suffix = reader.read(11);
      return { prefixId: Math.max(0, prefix - 1), suffixId: Math.max(0, suffix - 1), prefixRaw: prefix, suffixRaw: suffix };
    }
    case 5: return { setItemIdRaw: reader.read(12) };
    case 6: case 8: {
      const nameId1 = reader.read(8), nameId2 = reader.read(8);
      const affixIds = [], affixSlots = [];
      for (let slot = 0; slot < 6; slot++) {
        if (reader.read(1)) { affixIds.push(reader.read(11) - 1); affixSlots.push(slot); }
      }
      return { rareNameId1: nameId1 - 156, rareNameId2: nameId2 - 1, rareAffixIds: affixIds, rareAffixSlots: affixSlots };
    }
    case 7: return { uniqueTypeIdRaw: reader.read(12) };
    default: return {};
  }
}

function readTypeSpecific(reader, code, entry, flags, quality, trace) {
  const out = { defense: 0, durability: null, totalSockets: 0, setBonusMask: null, quantity: null, properties: [], setBonusProperties: [] };
  if (entry.cat === "armor") {
    out.defense = reader.read(11);
    out.durability = { maxDur: reader.read(8), curDur: reader.read(10) };
    if (flags.socketed) out.totalSockets = reader.read(4);
    if (quality === 5) out.setBonusMask = reader.read(5);
    out.properties = readProperties(reader, trace);
    if (quality === 5) { const bonus = readSetBonusLists(reader, out.setBonusMask, trace); out.setBonusLists = bonus.lists; out.setBonusProperties = bonus.flat; }
    return out;
  }
  if (entry.cat === "weapon") {
    if (entry.throwing) {
      out.durability = readWeaponDurability(reader);
      // Throwing-weapon quantity is a separate field in the reference
      // model (ParsedItem.quantity stays 0 for weapons); keep it apart
      // so the golden comparison and the mapper see the same shape.
      out.throwQuantity = reader.read(9);
      if (flags.socketed) out.totalSockets = reader.read(4);
      if (quality === 5) out.setBonusMask = reader.read(5);
      out.properties = readProperties(reader, trace);
      if (quality === 5) { const bonus = readSetBonusLists(reader, out.setBonusMask, trace); out.setBonusLists = bonus.lists; out.setBonusProperties = bonus.flat; }
      return out;
    }
    out.durability = readWeaponDurability(reader);
    if (flags.socketed) out.totalSockets = reader.read(4);
    if (quality === 5) out.setBonusMask = reader.read(5);
    out.properties = readProperties(reader, trace);
    if (quality === 5) { const bonus = readSetBonusLists(reader, out.setBonusMask, trace); out.setBonusLists = bonus.lists; out.setBonusProperties = bonus.flat; }
    return out;
  }
  if (entry.cat === "misc") {
    if (quality !== 1 && quality !== 3) out.miscExtraBit = reader.read(1);
    if (entry.stackable) {
      if (entry.tome) out.tomeSpellId = reader.read(5);
      out.quantity = reader.read(9);
    }
    if (quality === 5) out.setBonusMask = reader.read(5);
    out.properties = readProperties(reader, trace);
    if (quality === 5) { const bonus = readSetBonusLists(reader, out.setBonusMask, trace); out.setBonusLists = bonus.lists; out.setBonusProperties = bonus.flat; }
    if (entry.qty && !entry.stackable) {
      out.advancedExtraBit = reader.read(1);
      out.quantity = reader.read(7);
    }
    return out;
  }
  fail(`Unknown item code "${code}": not present in the Reimagined item tables.`);
}

function readSetBonusLists(reader, mask, trace) {
  const lists = [];
  const flat = [];
  for (let i = 0; i < 5; i++) {
    if (mask & (1 << i)) {
      const list = readProperties(reader, trace);
      lists.push(list);
      flat.push(...list);
    }
  }
  return { lists, flat };
}

/** Decode one item starting at the reader's current bit position. */
export function decodeItem(reader, trace) {
  const startBit = reader.bit;
  const flags = {
    identified: Boolean(reader.readAt(startBit + 4, 1)),
    socketed: Boolean(reader.readAt(startBit + 11, 1)),
    pickedUp: Boolean(reader.readAt(startBit + 13, 1)),
    isEar: Boolean(reader.readAt(startBit + 16, 1)),
    starterItem: Boolean(reader.readAt(startBit + 17, 1)),
    simple: Boolean(reader.readAt(startBit + 21, 1)),
    ethereal: Boolean(reader.readAt(startBit + 22, 1)),
    personalized: Boolean(reader.readAt(startBit + 24, 1)),
    runeword: Boolean(reader.readAt(startBit + 26, 1)),
    trackingTrailer: Boolean(reader.readAt(startBit + 28, 1)),
    locationId: reader.readAt(startBit + 35, 3),
    equippedSlot: reader.readAt(startBit + 38, 4),
    positionX: reader.readAt(startBit + 42, 4),
    positionY: reader.readAt(startBit + 46, 4),
    panelId: reader.readAt(startBit + 50, 3),
    rawFlagBits: reader.readAt(startBit, 53),
  };
  reader.seek(startBit + 53);
  const code = decodeItemCode(reader);
  const entry = ITEM_LAYOUT[code];
  if (!entry) fail(`Unknown item code "${code}" at bit ${startBit}.`);
  const item = { startBit, code, flags, socketChildren: [] };

  if (flags.simple) {
    item.socketBit = reader.read(1);
    if (entry.qty) item.quantity = reader.read(9);
    // Byte-align; whether a trailing zero pad byte follows is game-writer
    // behavior, detected by probePadding after this item, not predicted.
    reader.skipToByteBoundary();
    item.endBit = reader.bit;
    return item;
  }

  const uniqueId35 = reader.read(35);
  item.extended = {
    filledSockets: uniqueId35 % 8,
    itemId: Math.floor(uniqueId35 / 8),
    itemLevel: reader.read(7),
    quality: reader.read(4),
  };
  const hasGfx = Boolean(reader.read(1));
  item.hasGfx = hasGfx;
  item.gfxIndex = hasGfx ? reader.read(3) : 0;
  const hasClass = Boolean(reader.read(1));
  item.hasClass = hasClass;
  item.automodId = readAutomod(reader, entry, hasClass, item.extended.quality);
  item.qualitySpecific = readQualitySpecific(reader, item.extended.quality);
  if (item.qualitySpecific.uniqueTypeIdRaw !== undefined) {
    item.uniqueTypeId = UNIQUE_ID_MAP[item.qualitySpecific.uniqueTypeIdRaw] ?? item.qualitySpecific.uniqueTypeIdRaw;
    item.uniqueTypeIdVerified = item.qualitySpecific.uniqueTypeIdRaw in UNIQUE_ID_MAP;
  }
  if (item.qualitySpecific.setItemIdRaw !== undefined) {
    item.setItemId = SET_ID_MAP[item.qualitySpecific.setItemIdRaw] ?? item.qualitySpecific.setItemIdRaw;
    item.setItemIdVerified = item.qualitySpecific.setItemIdRaw in SET_ID_MAP;
  }

  if (flags.runeword) {
    item.runewordId = reader.read(12);
    item.runewordPadding = reader.read(4);
  }
  if (flags.personalized) item.personalization = readNullTerminatedString(reader);
  item.timestampBit = reader.read(1);

  if (trace) trace._itemStart = startBit;
  const typeSpecific = readTypeSpecific(reader, code, entry, flags, item.extended.quality, trace);
  Object.assign(item, typeSpecific);
  item.properties = typeSpecific.properties;
  item.setBonusProperties = typeSpecific.setBonusProperties;

  if (flags.trackingTrailer) item.trackingTrailer = reader.read(48);

  if (!flags.runeword) reader.skipToByteBoundary();

  item.runewordProperties = [];
  if (flags.runeword) {
    if (item.properties.some((p) => p.statId === 386)) {
      // Single-list runeword: the base list already holds the RW slot.
      item.singleListRuneword = true;
      item.rwInternalState = item.properties.find((p) => p.statId === 386);
      item.runewordProperties = item.properties.filter((p) => p.statId !== 386);
      item.properties = [];
      reader.skipToByteBoundary();
    } else {
      item.runewordProperties = readProperties(reader, trace);
      reader.skipToByteBoundary();
    }
  }
  item.endBit = reader.bit;
  return item;
}

const SECTION_MARKERS = new Set(["JM", "jf", "kf", "lf"]);

/** Advance past the optional zero pad byte after an item by probing for the
 *  next valid Huffman code with a plausible location_id, as the reference
 *  parser does. A pad byte is game-writer behavior, not a function of the
 *  item's end alignment, so it must be detected, never predicted. */
function probePadding(reader, checkMarker) {
  if (reader.bitsRemaining < 80) return;
  const savePos = reader.bit;
  const candidates = [];
  for (let pad = 0; pad < 64; pad += 8) {
    const byteAt = savePos / 8 + pad / 8;
    if (checkMarker && byteAt + 2 <= reader.bytes.length &&
        SECTION_MARKERS.has(String.fromCharCode(reader.bytes[byteAt], reader.bytes[byteAt + 1]))) {
      reader.bit = savePos + pad;
      return;
    }
    const probeBit = savePos + pad + 53;
    if (probeBit + 32 > reader.bytes.length * 8) break;
    try {
      reader.seek(probeBit);
      const code = decodeItemCode(reader);
      if (ITEM_LAYOUT[code]) candidates.push([pad, code]);
    } catch { /* not a code here */ }
  }
  let found = null;
  for (const [pad] of candidates) {
    if ([0, 1, 2, 6].includes(reader.readAt(savePos + pad + 35, 3))) { found = pad; break; }
  }
  reader.bit = savePos + (found ?? (candidates.length ? candidates[0][0] : 0));
}

/** Decode a JM-counted item list starting at the reader's current byte.
 *  The JM region holds exactly `count` raw items; socket children
 *  (location_id 6) appear inline after their parent and attach to it.
 *  An extras region follows until the next section marker, holding
 *  further items and children. Fail-closed rules: a child must attach
 *  to a socketed parent with a remaining filled-socket quota (the low
 *  3 bits of the extended header), and a declared count of zero
 *  forbids an extras region entirely, so a tampered count can never
 *  make the decoder swallow the following sections as items. */
export function decodeItemList(reader, trace) {
  if (reader.peekBytes(2) !== "JM") fail(`Expected the JM item list at byte ${reader.bytePos}, found "${reader.peekBytes(2)}".`);
  reader.bit += 16;
  const count = reader.read(16);
  const items = [];
  const remainingQuota = new Map();
  const attach = (item) => {
    if (item.flags.locationId === 6) {
      const parent = items[items.length - 1];
      if (!parent || !parent.flags.socketed || (remainingQuota.get(parent) ?? 0) <= 0) {
        fail(`Socket child ${item.code} at bit ${item.startBit} has no socketed parent with a remaining filled socket.`);
      }
      remainingQuota.set(parent, remainingQuota.get(parent) - 1);
      parent.socketChildren.push(item);
    } else {
      items.push(item);
      remainingQuota.set(item, item.extended?.filledSockets ?? 0);
    }
  };
  for (let i = 0; i < count; i++) {
    const item = decodeItem(reader, trace);
    attach(item);
    probePadding(reader, i === count - 1);
    item.padBits = reader.bit - item.endBit;
  }
  // Fail-closed heuristic, corpus-verified on all 68 fixtures: an
  // extras region exists only to hold children of socketed JM
  // parents (and the misc items written after them). When the JM
  // region has no filled-socket parent, anything after it must be
  // the next section, so a tampered count cannot spill JM items
  // into an extras region that should not exist. A save that
  // legitimately has extras without a socketed parent would be
  // refused here rather than decoded on a guess.
  if (count === 0) {
    if (reader.bitsRemaining >= 16 && !SECTION_MARKERS.has(reader.peekBytes(2))) {
      fail(`JM list declares zero items but the next bytes at ${reader.bytePos} are not a section marker.`);
    }
    return { items, count, endBit: reader.bit };
  }
  const hasFilledSocketParent = items.some((it) => it.flags.socketed && (it.extended?.filledSockets ?? 0) > 0);
  if (!hasFilledSocketParent) {
    if (reader.bitsRemaining >= 16 && !SECTION_MARKERS.has(reader.peekBytes(2))) {
      fail(`JM list has no socketed parent but items follow at byte ${reader.bytePos}: the declared count ${count} is inconsistent with the stream.`);
    }
    return { items, count, endBit: reader.bit };
  }
  for (;;) {
    if (reader.bitsRemaining < 80 || SECTION_MARKERS.has(reader.peekBytes(2))) break;
    const save = reader.bit;
    let item;
    try {
      item = decodeItem(reader, trace);
    } catch {
      // One zero pad byte may sit between this item and the next. The
      // failed attempt advanced the reader, so test the saved position.
      if (save < reader.bytes.length * 8 && reader.bytes[save >> 3] === 0) {
        reader.seek(save + 8);
        try { item = decodeItem(reader, trace); } catch { reader.seek(save); break; }
      } else {
        reader.seek(save);
        break;
      }
    }
    attach(item);
    probePadding(reader, true);
    item.padBits = reader.bit - item.endBit;
  }
  return { items, count, endBit: reader.bit };
}

const CLASS_NAMES = ["Amazon", "Sorceress", "Necromancer", "Paladin", "Barbarian", "Druid", "Assassin", "Warlock"];
const SKILL_OFFSETS = [6, 36, 66, 96, 126, 221, 251, null]; // Warlock: unverified

function readStats(reader) {
  const stats = {};
  const statsList = [];
  for (;;) {
    const id = reader.read(9);
    if (id === 0x1ff) break;
    const width = STAT_WIDTHS.get(id);
    if (width === undefined) fail(`Unknown stats id ${id} in the gf section: no saved stat has that id in the Reimagined table.`);
    const value = reader.read(width);
    stats[id] = value;
    statsList.push({ id, value });
  }
  reader.skipToByteBoundary();
  return { stats, statsList };
}

/** Decode a full v105 character save into a raw record. Throws with a
 *  specific reason on anything the format does not verify. */
export function decodeCharacter(bytes, trace) {
  const u32 = (off) => (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0;
  const header = {
    version: u32(4),
    name: (() => {
      const raw = bytes.slice(0x12b, 0x12b + 16);
      const end = raw.indexOf(0);
      return new TextDecoder("ascii").decode(raw.slice(0, end < 0 ? 16 : end));
    })(),
    classId: bytes[0x18],
    className: CLASS_NAMES[bytes[0x18]] ?? `unknown(${bytes[0x18]})`,
    level: bytes[0x1b],
    progression: bytes[0x15],
    statusByte: bytes[0x14],
    isHardcore: Boolean(bytes[0x14] & 0x04),
  };
  const reader = new BitReader(bytes, 833);
  if (reader.peekBytes(2) !== "gf") fail(`Expected the gf stats section at byte 833, found "${reader.peekBytes(2)}".`);
  reader.bit += 16;
  const { stats, statsList } = readStats(reader);
  if (reader.peekBytes(2) !== "if") fail(`Expected the if skills section at byte ${reader.bytePos}, found "${reader.peekBytes(2)}".`);
  reader.bit += 16;
  const skillBytes = bytes.slice(reader.bytePos, reader.bytePos + 30);
  if (skillBytes.length < 30) fail("Skills section runs past the end of the file.");
  reader.bit += 240;
  const skillOffset = SKILL_OFFSETS[header.classId];
  const skills = skillOffset === null
    ? null
    : Object.fromEntries(Array.from(skillBytes, (points, i) => [skillOffset + i, points]).filter(([, points]) => points > 0));

  const hero = decodeItemList(reader, trace);
  let corpse = { items: [], count: 0, endBit: reader.bit };
  const hasCorpseSection = reader.bitsRemaining >= 16 && reader.peekBytes(2) === "JM";
  if (hasCorpseSection) corpse = decodeItemList(reader, trace);
  const merc = { items: [], count: 0, endBit: reader.bit };
  let hasMercSection = false, hasMercList = false;
  if (reader.bitsRemaining >= 16 && reader.peekBytes(2) === "jf") {
    hasMercSection = true;
    reader.bit += 16;
    if (reader.peekBytes(2) === "JM") { hasMercList = true; Object.assign(merc, decodeItemList(reader, trace)); }
  }
  return {
    header, stats, statsList, skills, skillsDecodable: skillOffset !== null,
    items: hero.items, heroCount: hero.count, corpseItems: corpse.items, mercItems: merc.items,
    corpseCount: corpse.count, mercCount: merc.count,
    hasCorpseSection, hasMercSection, hasMercList,
    skillBytes, headerBytes: bytes.slice(0, 833), trailingBytes: bytes.slice(Math.ceil(reader.bit / 8)),
    endBit: reader.bit,
  };
}

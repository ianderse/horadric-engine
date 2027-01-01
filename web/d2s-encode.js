// v105 (D2R Reimagined) encoder: the inverse of web/d2s-items.js.
// Re-emits a decoded character byte-for-byte, except the checksum at
// 0x0C..0x0F (recomputed) and the last-saved timestamp at 0x20..0x23
// (preserved verbatim from the source header). The round-trip test in
// test/d2s-encode.test.ts proves this over every fetched fixture; it
// is what makes the decoder's field handling verifiable without a
// human manifest.
import { ISC, ITEM_LAYOUT } from "./item-layout.js";
import { STAT_WIDTHS, computeChecksum } from "./d2s.js";

class BitWriter {
  constructor() {
    this.bytes = [];
    this.bit = 0;
  }
  write(value, width) {
    for (let i = 0; i < width; i++) {
      const idx = this.bit >> 3;
      if (this.bytes[idx] === undefined) this.bytes[idx] = 0;
      if (value % 2) this.bytes[idx] |= 1 << (this.bit & 7);
      value = Math.floor(value / 2);
      this.bit++;
    }
  }
  writeBits(text) {
    for (const bit of text) this.write(bit === "1" ? 1 : 0, 1);
  }
  align() {
    while (this.bit % 8) this.write(0, 1);
  }
  finish() {
    this.align();
    return Uint8Array.from(this.bytes);
  }
}

// Huffman table, spec section 5.2 (same table as the decoder).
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

function encodeHuffman(writer, code) {
  for (const char of code) {
    const pattern = HUFFMAN[char];
    if (!pattern) throw new Error(`No Huffman pattern for character "${char}".`);
    writer.writeBits(pattern);
  }
  writer.writeBits(HUFFMAN[" "]);
}

const HARDCODED_PAIRS = { 17: [18], 48: [49], 50: [51], 52: [53], 54: [55, 56], 57: [58, 59] };

function encodeProperty(writer, property) {
  const def = ISC[property.statId];
  if (!def) throw new Error(`Cannot encode unknown property stat ${property.statId}.`);
  writer.write(property.statId, 9);
  if (def.saveParamBits > 0) {
    if (def.encode === 2 || def.encode === 3) writer.write(property.level | (property.skillId << 6), def.saveParamBits);
    else writer.write(property.param ?? 0, def.saveParamBits);
  }
  if (def.encode === 1) {
    writer.write(property.value + def.saveAdd, def.saveBits);
    if (def.saveParamBits === 0) {
      const paired = ISC[property.statId + 1];
      writer.write(property.pairedValue ?? 0, paired.saveBits);
    }
  } else if (def.encode === 2) {
    if (def.saveParamBits === 0) {
      writer.write(property.level, 6);
      writer.write(property.skillId, 10);
      writer.write(property.chance, def.saveBits - 16);
    } else {
      writer.write(property.chance, def.saveBits);
    }
  } else if (def.encode === 3) {
    if (def.saveParamBits === 0) {
      writer.write(property.level, 6);
      writer.write(property.skillId, 10);
    }
    writer.write(property.charges, 8);
    writer.write(property.maxCharges, 8);
  } else if (def.encode === 4) {
    writer.write(property.value, def.saveBits > 0 ? def.saveBits : 14);
  } else {
    writer.write(property.value + def.saveAdd, def.saveBits);
  }
}

function encodePropertyList(writer, properties) {
  for (let i = 0; i < properties.length; i++) {
    const property = properties[i];
    if (property.recovery) {
      writer.writeBits(property.rawBits);
      return;
    }
    encodeProperty(writer, property);
    const paired = HARDCODED_PAIRS[property.statId];
    if (paired && ISC[property.statId].encode === 0) {
      for (const pairedId of paired) {
        const next = properties[i + 1];
        if (!next || next.statId !== pairedId) throw new Error(`Hardcoded pair ${pairedId} missing after stat ${property.statId}.`);
        writer.write(next.value + ISC[pairedId].saveAdd, ISC[pairedId].saveBits);
        i++;
      }
    }
  }
  writer.write(0x1ff, 9);
}

function encodeQualitySpecific(writer, item) {
  const q = item.extended.quality;
  const qsd = item.qualitySpecific ?? {};
  switch (q) {
    case 1: writer.write(qsd.lowQualityType, 3); break;
    case 3: writer.write(qsd.superiorType, 3); break;
    case 4:
      writer.write(qsd.prefixRaw, 11);
      writer.write(qsd.suffixRaw, 11);
      break;
    case 5: writer.write(qsd.setItemIdRaw, 12); break;
    case 6: case 8: {
      writer.write(qsd.rareNameId1 + 156, 8);
      writer.write(qsd.rareNameId2 + 1, 8);
      const filled = new Map(qsd.rareAffixSlots.map((slot, i) => [slot, qsd.rareAffixIds[i]]));
      for (let slot = 0; slot < 6; slot++) {
        if (filled.has(slot)) {
          writer.write(1, 1);
          writer.write(filled.get(slot) + 1, 11);
        } else {
          writer.write(0, 1);
        }
      }
      break;
    }
    case 7: writer.write(qsd.uniqueTypeIdRaw, 12); break;
    default: break;
  }
}

export function encodeItem(writer, item) {
  const entry = ITEM_LAYOUT[item.code];
  if (!entry) throw new Error(`Cannot encode unknown item code "${item.code}".`);
  writer.write(item.flags.rawFlagBits, 53);
  encodeHuffman(writer, item.code);
  const flags = item.flags;
  if (flags.simple) {
    writer.write(item.socketBit, 1);
    if (entry.qty) writer.write(item.quantity, 9);
    writer.align();
    writer.write(0, item.padBits ?? 0);
    return;
  }
  writer.write(item.extended.itemId * 8 + item.extended.filledSockets, 35);
  writer.write(item.extended.itemLevel, 7);
  writer.write(item.extended.quality, 4);
  writer.write(item.hasGfx ? 1 : 0, 1);
  if (item.hasGfx) writer.write(item.gfxIndex, 3);
  writer.write(item.hasClass ? 1 : 0, 1);
  if (item.automodId !== null && item.automodId !== undefined) writer.write(item.automodId, 11);
  encodeQualitySpecific(writer, item);
  if (flags.runeword) {
    writer.write(item.runewordId, 12);
    writer.write(item.runewordPadding, 4);
  }
  if (flags.personalized) {
    for (const char of item.personalization) writer.write(char.charCodeAt(0), 8);
    writer.write(0, 8);
  }
  writer.write(item.timestampBit, 1);

  const q = item.extended.quality;
  if (entry.cat === "armor") {
    writer.write(item.defense, 11);
    writer.write(item.durability.maxDur, 8);
    writer.write(item.durability.curDur, 10);
    if (flags.socketed) writer.write(item.totalSockets, 4);
    if (q === 5) writer.write(item.setBonusMask, 5);
    encodePropertyList(writer, item.properties);
    if (q === 5) encodeSetBonusLists(writer, item);
  } else if (entry.cat === "weapon") {
    writer.write(item.durability.maxDur, 8);
    if (item.durability.maxDur > 0) writer.write(item.durability.curDur, 10);
    else writer.write(item.durability.postDurBits ?? 0, 1);
    if (entry.throwing) writer.write(item.throwQuantity, 9);
    if (flags.socketed) writer.write(item.totalSockets, 4);
    if (q === 5) writer.write(item.setBonusMask, 5);
    encodePropertyList(writer, item.properties);
    if (q === 5) encodeSetBonusLists(writer, item);
  } else if (entry.cat === "misc") {
    if (q !== 1 && q !== 3) writer.write(item.miscExtraBit ?? 0, 1);
    if (entry.stackable) {
      if (entry.tome) writer.write(item.tomeSpellId, 5);
      writer.write(item.quantity, 9);
    }
    if (q === 5) writer.write(item.setBonusMask, 5);
    encodePropertyList(writer, item.properties);
    if (q === 5) encodeSetBonusLists(writer, item);
    if (entry.qty && !entry.stackable) {
      writer.write(item.advancedExtraBit ?? 0, 1);
      writer.write(item.quantity, 7);
    }
  } else {
    throw new Error(`Cannot encode unknown item category for "${item.code}".`);
  }

  if (flags.trackingTrailer) writer.write(item.trackingTrailer, 48);
  if (!flags.runeword) writer.align();
  if (flags.runeword) {
    if (item.singleListRuneword) {
      encodePropertyList(writer, [item.rwInternalState, ...item.runewordProperties]);
    } else {
      encodePropertyList(writer, item.runewordProperties);
    }
    writer.align();
  }
  writer.write(0, item.padBits ?? 0);
}

/** Set bonus property lists are read one per mask bit, in order. The
 *  decoder groups them into a single flat list, so re-splitting needs
 *  the per-list terminators: encodeSetBonusLists re-walks the decoded
 *  record's lists. To keep that exact, the decoder records each bonus
 *  list separately on the item (see setBonusLists). */
function encodeSetBonusLists(writer, item) {
  const lists = item.setBonusLists;
  if (!lists) throw new Error("Set bonus item has no recorded setBonusLists.");
  for (const list of lists) encodePropertyList(writer, list);
}

function encodeItemList(writer, items, count) {
  writer.write(0x4a, 8); // "J"
  writer.write(0x4d, 8); // "M"
  writer.write(count, 16);
  for (const item of items) {
    encodeItem(writer, item);
    for (const child of item.socketChildren) encodeItem(writer, child);
  }
}

/** Re-encode a decoded character. The header and trailing regions are
 *  preserved verbatim (they hold quest, waypoint and golem data the
 *  decoder does not model); stats, skills and all item lists are
 *  regenerated from decoded values. The checksum is recomputed. */
export function encodeCharacter(decoded) {
  const writer = new BitWriter();
  const header = new Uint8Array(decoded.headerBytes);
  const stats = new BitWriter();
  for (const { id, value } of decoded.statsList) {
    stats.write(id, 9);
    stats.write(value, STAT_WIDTHS.get(id));
  }
  stats.write(0x1ff, 9);
  stats.align();
  const statsBytes = stats.finish();
  const body = new Uint8Array(833 + 2 + statsBytes.length + 2 + 30);
  body.set(header, 0);
  body.set([0x67, 0x66], 833); // "gf"
  body.set(statsBytes, 835);
  const skillsAt = 835 + statsBytes.length;
  body.set([0x69, 0x66], skillsAt); // "if"
  body.set(decoded.skillBytes, skillsAt + 2);

  const itemWriter = new BitWriter();
  encodeItemList(itemWriter, decoded.items, decoded.heroCount);
  if (decoded.hasCorpseSection) encodeItemList(itemWriter, decoded.corpseItems, decoded.corpseCount);
  if (decoded.hasMercSection) {
    itemWriter.write(0x6a, 8); // "j"
    itemWriter.write(0x66, 8); // "f"
    if (decoded.hasMercList) encodeItemList(itemWriter, decoded.mercItems, decoded.mercCount);
  }
  const out = new Uint8Array(body.length + itemWriter.bytes.length + decoded.trailingBytes.length);
  out.set(body, 0);
  out.set(itemWriter.finish(), body.length);
  out.set(decoded.trailingBytes, body.length + itemWriter.bytes.length);
  // Recompute the checksum over the assembled file.
  const checksum = computeChecksum(out);
  out[12] = checksum & 0xff;
  out[13] = (checksum >> 8) & 0xff;
  out[14] = (checksum >> 16) & 0xff;
  out[15] = (checksum >> 24) & 0xff;
  return out;
}

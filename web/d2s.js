// Bounded, read-only offline .d2s reader. Local only: bytes never leave the
// browser, no writer paths exist, and nothing is logged. Compatibility is
// evidence-gated: a save is decoded only when its header version AND a
// verified Reimagined table profile are both in SUPPORTED_PROFILES. Until a
// consented character has been verified against independently recorded game
// values, the matrix is empty and every save is refused with a specific
// reason after bounded structural validation. No character data is ever
// returned by this module.
//
// Evidence (recorded in docs/offline-character-import.md):
// - tormod23/d2rr-toolkit @ e059a6c (MIT), binary-verified against real D2R
//   v105 (Reimagined) saves: signature, 833-byte header, section markers,
//   stats widths, checksum algorithm.
// - GildyBoye/D2R-Reimagined-Save-Editor @ 88f9faa (no license file; not
//   adopted): inline parser corroborates the signature, version 105 and the
//   name/class offsets.
// - krisives/d2s-format @ ab63360 (documentation only): general header
//   facts, cross-checked above. Earlier versions (96, 97, 98) are classic
//   or early-D2R formats and are not verified for Reimagined.
export const MAX_D2S_BYTES = 4 * 1024 * 1024; // 4 MiB
export const D2S_SIGNATURE = 0xaa55aa55; // uint32 little-endian at offset 0
export const HEADER_BYTES = 833; // v105 header
export const VERIFIED_VERSION = 105;
export const KNOWN_HEADER_VERSIONS = [VERIFIED_VERSION];
// The first 64-byte header of a shared-stash (.d2i) file: same signature, but
// its version field is the section's version (2), not a save version, and the
// file has no file-level checksum. A .d2i must be named by this, never refused
// as a save with a bad version.
export const D2I_SECTION_VERSION = 2;
// version -> table profile id. Version 105 is verified: the structural
// validator passes all 90 upstream fixtures, the item decoder matches
// the upstream golden parses field-for-field, and re-encoding a
// decoded save reproduces the fixture byte-for-byte. The profile id
// names the table revision the decode was verified against, so a table
// bump invalidates the claim instead of silently changing behavior.
export const SUPPORTED_PROFILES = { 105: "f47a440" };

const fail = (msg) => { throw new Error(msg); };
const u32 = (b, off) => (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
const u16 = (b, off) => b[off] | (b[off + 1] << 8);
const hex = (n) => "0x" + n.toString(16).padStart(8, "0");

/** The v105 checksum: zero bytes 12-15, then rotate the running sum left by
 *  one bit and add each byte, all modulo 2^32. Verified in the toolkit spec. */
export function computeChecksum(bytes) {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (((sum << 1) | (sum >>> 31)) >>> 0) + (i >= 12 && i < 16 ? 0 : bytes[i]);
    sum >>>= 0;
  }
  return sum;
}

/** Validate the fixed header without trusting any declared length. */
export function inspectHeader(bytes) {
  if (!(bytes instanceof Uint8Array)) fail("Expected save bytes.");
  if (bytes.length > MAX_D2S_BYTES) fail(`Save exceeds the ${MAX_D2S_BYTES} byte limit.`);
  if (bytes.length < 16) fail("Save is truncated before the fixed header fields end.");
  const sig = u32(bytes, 0);
  if (sig !== D2S_SIGNATURE) fail(`Not a .d2s save: signature is ${hex(sig)}, expected ${hex(D2S_SIGNATURE)}.`);
  const version = u32(bytes, 4);
  if (version === D2I_SECTION_VERSION) fail("Shared-stash file (.d2i): its leading header is a stash section, not a character save; the offline picker reads .d2s saves only.");
  if (version !== VERIFIED_VERSION) fail(`Unsupported save version ${version}: only version ${VERIFIED_VERSION} is verified for D2R Reimagined.`);
  const declaredSize = u32(bytes, 8);
  if (declaredSize !== bytes.length) fail(`Save declares ${declaredSize} bytes but ${bytes.length} were supplied.`);
  const stored = u32(bytes, 12);
  const computed = computeChecksum(bytes);
  if (stored !== computed) fail(`Checksum mismatch: stored ${hex(stored)}, computed ${hex(computed)}.`);
  if (bytes.length < HEADER_BYTES) fail(`Save is truncated before the ${HEADER_BYTES}-byte header ends.`);
  return { version, declaredSize };
}

/** LSB-first bit reader over the stats section. */
class BitReader {
  constructor(bytes, byteOffset) { this.bytes = bytes; this.bit = byteOffset * 8; }
  read(width) {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const byteIndex = this.bit >> 3;
      if (byteIndex >= this.bytes.length) fail("Stats section runs past the end of the file.");
      value |= ((this.bytes[byteIndex] >> (this.bit & 7)) & 1) << i;
      this.bit++;
    }
    return value;
  }
  align() { this.bit = Math.ceil(this.bit / 8) * 8; }
  get byteOffset() { return this.bit / 8; }
}

// Saved-stat widths (toolkit spec 3.5, from ItemStatCost.txt CSvBits). Every
// entry is a row the game actually persists (Saved=1); the binary id is the
// row index and the width is CSvBits. The Reimagined table adds id 438
// (lab_boss_kill) to the sixteen classic rows, so a classic-only list would
// refuse a save from a character who killed the Lab boss. Every saved row has
// CSvParam=0, so an entry is a bare 9-bit id plus CSvBits value bits.
// test/d2s.test.ts pins this table against data/source/tables/itemstatcost.json
// so a table revision that changes a width fails the build, not a save.
export const STAT_WIDTHS = new Map([
  [0, 10], [1, 10], [2, 10], [3, 10], [4, 10], [5, 8],
  [6, 21], [7, 21], [8, 21], [9, 21], [10, 21], [11, 21],
  [12, 7], [13, 32], [14, 25], [15, 25],
  [438, 32], // lab_boss_kill (Reimagined)
]);

/** Walk the verified section markers: gf stats, if skills, JM item list
 *  header. Stops at the item list header: item contents are never decoded
 *  without a verified profile, and no resynchronization is attempted. */
export function scanSections(bytes) {
  const { version } = inspectHeader(bytes);
  const tagAt = (off) => {
    if (off + 2 > bytes.length) fail(`Save ends at offset ${off} before a section marker.`);
    return String.fromCharCode(bytes[off], bytes[off + 1]);
  };
  if (tagAt(HEADER_BYTES) !== "gf") fail(`Expected the gf stats section at byte ${HEADER_BYTES}, found "${tagAt(HEADER_BYTES)}".`);
  const stats = new BitReader(bytes, HEADER_BYTES + 2);
  for (;;) {
    const id = stats.read(9);
    if (id === 0x1ff) break;
    const width = STAT_WIDTHS.get(id);
    if (width === undefined) fail(`Unknown stats id ${id} in the gf section: no saved stat has that id in the Reimagined table.`);
    stats.read(width);
  }
  stats.align();
  if (tagAt(stats.byteOffset) !== "if") fail(`Expected the if skills section at byte ${stats.byteOffset}, found "${tagAt(stats.byteOffset)}".`);
  if (stats.byteOffset + 32 > bytes.length) fail("Skills section runs past the end of the file.");
  const itemsAt = stats.byteOffset + 32;
  if (tagAt(itemsAt) !== "JM") fail(`Expected the JM item list at byte ${itemsAt}, found "${tagAt(itemsAt)}".`);
  if (itemsAt + 4 > bytes.length) fail("Item list header runs past the end of the file.");
  const count = u16(bytes, itemsAt + 2);
  if (count > bytes.length - (itemsAt + 4)) fail(`Item list declares ${count} items but only ${bytes.length - (itemsAt + 4)} bytes remain.`);
  return {
    version,
    sections: [
      { tag: "gf", offset: HEADER_BYTES },
      { tag: "if", offset: stats.byteOffset, size: 32 },
      { tag: "JM", offset: itemsAt, count },
    ],
  };
}

/** Decode a save into a reviewed preview. Throws with a specific reason for
 *  every unverified input; never returns partial character data. The
 *  returned record is the raw decode (header, stats, skills, items);
 *  mapping it into a planner draft is the server's job, so no byte
 *  regions the mapper does not need are sent on. */
export async function decodeD2s(bytes) {
  const { version } = scanSections(bytes);
  const profile = SUPPORTED_PROFILES[version];
  if (!profile) fail(`Save version ${version} has no verified Reimagined profile; decoding is disabled until one is verified.`);
  const { decodeCharacter } = await import("./d2s-items.js");
  const { decodeQuestStates } = await import("./quests.js");
  const decoded = decodeCharacter(bytes);
  const { headerBytes, trailingBytes, skillBytes, ...preview } = decoded;
  // Quest states only: normalized, bounded, and free of raw word values.
  const quests = decodeQuestStates(bytes);
  return { ...preview, profile, quests };
}

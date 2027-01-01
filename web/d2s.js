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
// version -> table profile id. Empty until verified; see OVERNIGHT_PROGRESS.md.
export const SUPPORTED_PROFILES = {};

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

// Verified stats widths (toolkit spec 3.5, from ItemStatCost.txt CSvBits).
// Unknown ids have no verified width, so the walk stops instead of guessing.
const STAT_WIDTHS = new Map([
  [0, 10], [1, 10], [2, 10], [3, 10], [4, 10], [5, 8],
  [6, 21], [7, 21], [8, 21], [9, 21], [10, 21], [11, 21],
  [12, 7], [13, 32], [14, 25], [15, 25],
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
    if (width === undefined) fail(`Unknown stats id ${id} in the gf section: its width is not verified.`);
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
 *  every unverified input; never returns partial character data. */
export function decodeD2s(bytes) {
  const { version } = scanSections(bytes);
  const profile = SUPPORTED_PROFILES[version];
  if (!profile) fail(`Save version ${version} has no verified Reimagined profile; decoding is disabled until one is verified.`);
  fail(`Profile ${profile} is registered but its mapping is not implemented.`);
}

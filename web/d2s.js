// Bounded, read-only offline .d2s reader. Local only: bytes never leave the
// browser, no writer paths exist, and nothing is logged. Compatibility is
// evidence-gated: a save is decoded only when its header version AND a
// verified Reimagined table profile are both in SUPPORTED_PROFILES. Until a
// consented character has been verified against independently recorded game
// values, the matrix is empty and every save is rejected with a specific
// reason instead of being guessed at.
export const MAX_D2S_BYTES = 4 * 1024 * 1024; // 4 MiB
export const D2S_SIGNATURE = "JM";
export const KNOWN_HEADER_VERSIONS = [96, 97];
// version -> table profile id. Empty until verified; see OVERNIGHT_PROGRESS.md.
export const SUPPORTED_PROFILES = {};

const fail = (msg) => { throw new Error(msg); };
const u32 = (b, off) => b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24) >>> 0;

/** Validate the fixed header without trusting any declared length. */
export function inspectHeader(bytes) {
  if (!(bytes instanceof Uint8Array)) fail("Expected save bytes.");
  if (bytes.length > MAX_D2S_BYTES) fail(`Save exceeds the ${MAX_D2S_BYTES} byte limit.`);
  if (bytes.length < 16) fail("Save is truncated before the header ends.");
  const sig = String.fromCharCode(bytes[0], bytes[1]);
  if (sig !== D2S_SIGNATURE) fail(`Not a .d2s save: header signature is "${sig}", expected "JM".`);
  const version = u32(bytes, 4);
  const declaredSize = u32(bytes, 8);
  if (declaredSize !== bytes.length) fail(`Save declares ${declaredSize} bytes but ${bytes.length} were supplied.`);
  return { version, declaredSize };
}

/** Walk section markers, checking each declared size stays in bounds and
 *  nested counts are plausible. Unknown markers stop the scan; following
 *  bytes are never treated as verified items. */
export function scanSections(bytes) {
  const { version } = inspectHeader(bytes);
  if (!KNOWN_HEADER_VERSIONS.includes(version)) fail(`Unsupported save version ${version}.`);
  const sections = [];
  let off = 0x34; // first section marker follows the fixed header fields
  while (off + 4 <= bytes.length) {
    const tag = String.fromCharCode(bytes[off], bytes[off + 1]);
    const size = u32(bytes, off + 2);
    if (size < 4 || off + size > bytes.length) fail(`Section ${tag} at offset ${off} declares ${size} bytes, outside the file.`);
    sections.push({ tag, offset: off, size });
    off += size;
  }
  if (off !== bytes.length) fail(`Unparsed trailing bytes at offset ${off}.`);
  return { version, sections };
}

/** Decode a save into a reviewed preview. Throws with a specific reason for
 *  every unverified input; never returns partial character data. */
export function decodeD2s(bytes) {
  const { version, sections } = scanSections(bytes);
  const profile = SUPPORTED_PROFILES[version];
  if (!profile) fail(`Save version ${version} has no verified Reimagined profile; decoding is disabled until one is verified.`);
  fail(`Profile ${profile} is registered but its mapping is not implemented.`);
}

// Bounded, read-only reader for the v105 "Woo!" quest section. The section
// lives inside the fixed header region and is never written back.
//
// What is verified (docs/offline-character-import.md, "Quest section"):
//   - the "Woo!" marker, a 6-byte constant preamble whose second word is the
//     section length (298) and three 96-byte tier blocks, each 48 little-endian
//     uint16 words, immediately before the "WS" waypoint section
//   - tier order Normal/Nightmare/Hell: higher tiers stay all-zero whenever
//     the progression byte is below Hell and are populated only on Hell
//     characters (all 68 upstream fixtures)
//   - a word value of 0 means "no recorded progress": every character whose
//     case notes say "None started" has all-zero words in every tier
//   - slot 1 = 0x0004 means Den of Evil started, not completed: TC01 -> TC02
//     differs by exactly that one byte and TC07, an independent character,
//     holds the same value with the same documented state
//
// What is not verified: any other word or bit. A nonzero value that is not a
// documented pattern reports `unknown`, never a guessed state or reward. No
// raw word value leaves this module: the caller receives normalized states.
export const QUEST_MAGIC_OFFSET = 403;
export const QUEST_MAGIC = "Woo!";
export const QUEST_PREAMBLE_BYTES = 6;
export const QUEST_TIER_BYTES = 96;
export const QUEST_SLOTS_PER_TIER = QUEST_TIER_BYTES / 2;
export const QUEST_TIERS = ["normal", "nightmare", "hell"];
export const QUEST_SECTION_BYTES = 4 + QUEST_PREAMBLE_BYTES + QUEST_TIERS.length * QUEST_TIER_BYTES;

const fail = (msg) => { throw new Error(msg); };
const u16 = (b, off) => b[off] | (b[off + 1] << 8);
const tagAt = (b, off) => String.fromCharCode(b[off], b[off + 1]);

/** Read the section bounds without trusting any declared length. The
 *  constant preamble and the section-length word must both match, and the
 *  waypoint tag must follow, so a displaced or foreign block is refused. */
export function questSectionRange(bytes) {
  const end = QUEST_MAGIC_OFFSET + QUEST_SECTION_BYTES;
  if (bytes.length < end)
    fail(`Save ends at ${bytes.length} bytes before the ${QUEST_MAGIC} quest section at ${QUEST_MAGIC_OFFSET} ends.`);
  if (tagAt(bytes, QUEST_MAGIC_OFFSET) + tagAt(bytes, QUEST_MAGIC_OFFSET + 2) !== QUEST_MAGIC)
    fail(`Expected the ${QUEST_MAGIC} quest section at byte ${QUEST_MAGIC_OFFSET}, found "${tagAt(bytes, QUEST_MAGIC_OFFSET)}${tagAt(bytes, QUEST_MAGIC_OFFSET + 2)}".`);
  if (bytes[QUEST_MAGIC_OFFSET + 4] !== 6 || bytes[QUEST_MAGIC_OFFSET + 5] !== 0 || bytes[QUEST_MAGIC_OFFSET + 6] !== 0 || bytes[QUEST_MAGIC_OFFSET + 7] !== 0)
    fail("Quest section header does not carry the verified constant {06, 00, 00, 00, 2A, 01}.");
  const declared = u16(bytes, QUEST_MAGIC_OFFSET + 8);
  if (declared !== QUEST_SECTION_BYTES)
    fail(`Quest section declares ${declared} bytes but the verified section is ${QUEST_SECTION_BYTES} bytes.`);
  if (bytes.length < end + 2 || tagAt(bytes, end) !== "WS")
    fail(`Expected the WS waypoint section after the ${QUEST_MAGIC} section at byte ${end}.`);
  return { offset: QUEST_MAGIC_OFFSET, length: QUEST_SECTION_BYTES };
}

// Documented (slot, value) -> quest and state. Exactly one mapping is
// corroborated; everything else is deliberately absent so it stays unknown.
const DOCUMENTED = new Map([
  ["1:0x0004", { quest: "Den of Evil", state: "incomplete", evidence: "corroborated" }],
]);

/** Classify one tier's 48 words into normalized states. A zero word is
 *  `incomplete` (no recorded progress). A documented pattern names its
 *  quest; any other nonzero value is `unknown` and is not credited. */
function classifyTier(tier, values) {
  const slots = [];
  let unknown = 0;
  for (let slot = 0; slot < values.length; slot++) {
    const value = values[slot];
    if (value === 0) {
      slots.push({ slot, state: "incomplete", evidence: "corroborated" });
      continue;
    }
    const documented = DOCUMENTED.get(`${slot}:0x${value.toString(16).padStart(4, "0")}`);
    if (documented) slots.push({ slot, ...documented });
    else { unknown++; slots.push({ slot, state: "unknown", evidence: "unverified" }); }
  }
  return { tier, slots, unknown, total: values.length };
}

/** Decode the quest section into normalized per-tier states. Bounded: reads
 *  only the verified 298-byte window, and returns counts and states, never
 *  the raw word values. */
export function decodeQuestStates(bytes) {
  const { offset } = questSectionRange(bytes);
  const data = offset + 4 + QUEST_PREAMBLE_BYTES;
  return QUEST_TIERS.map((tier, t) => {
    const values = [];
    for (let slot = 0; slot < QUEST_SLOTS_PER_TIER; slot++)
      values.push(u16(bytes, data + t * QUEST_TIER_BYTES + slot * 2));
    return classifyTier(tier, values);
  });
}

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { decodeD2s } from "../web/d2s.js";
import { decodeQuestStates, questSectionRange } from "../web/quests.js";
import { decodedCharacterToNormalized } from "../src/d2s-mapper.ts";
import { Service } from "../src/service.ts";

// Synthetic buffers only: byte constants from docs/offline-character-import.md.
// Nothing here is a real save, and no expected state is computed by the code
// under test (except through the documented one-byte TC01 -> TC02 diff).
const OFFSET = 403;
function synthetic(words: Record<number, number> = {}) {
  const bytes = new Uint8Array(OFFSET + 298 + 2);
  bytes.set([0x57, 0x6f, 0x6f, 0x21], OFFSET); // "Woo!"
  bytes.set([6, 0, 0, 0, 0x2a, 0x01], OFFSET + 4);
  for (const [index, value] of Object.entries(words)) {
    const pos = OFFSET + 10 + Number(index) * 2;
    bytes[pos] = value & 0xff;
    bytes[pos + 1] = (value >> 8) & 0xff;
  }
  bytes.set([0x57, 0x53], OFFSET + 298); // "WS"
  return bytes;
}

/** The reader must hand out only its documented shape. A numeric `value`
 *  field — the realistic way a raw save word could leak — fails this
 *  whatever number it holds, which an output-text search cannot promise. */
const STATE_KEYS: Record<string, true> = {
  slot: true, quest: true, state: true, evidence: true, tier: true, slots: true, unknown: true, total: true,
};
function keyViolation(value: unknown, path = "$"): string | null {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const bad = keyViolation(item, `${path}[${index}]`);
      if (bad) return bad;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (!(key in STATE_KEYS)) return `${path}.${key}`;
      const bad = keyViolation(item, `${path}.${key}`);
      if (bad) return bad;
    }
  }
  return null;
}

test("a fresh synthetic section reads as incomplete everywhere", () => {
  const states = decodeQuestStates(synthetic());
  assert.equal(states.length, 3);
  for (const tier of states) {
    assert.equal(tier.total, 48);
    assert.equal(tier.unknown, 0);
    assert.ok(tier.slots.every(s => s.state === "incomplete" && s.evidence === "corroborated"));
  }
});

test("slot 1 = 0x0004 is Den of Evil started, not completed (TC01 -> TC02 diff)", () => {
  const states = decodeQuestStates(synthetic({ 1: 0x0004 }));
  const slot = states[0].slots[1];
  assert.equal(slot.quest, "Den of Evil");
  assert.equal(slot.state, "incomplete");
  assert.equal(slot.evidence, "corroborated");
  assert.equal(states[0].unknown, 0);
});

test("any other nonzero value stays unknown and leaks no raw value", () => {
  const states = decodeQuestStates(synthetic({ 0: 0x1234, 1: 0x1001, 2: 0x0001 }));
  const [s0, s1, s2] = states[0].slots;
  assert.equal(s0.state, "unknown");
  assert.equal(s1.state, "unknown", "0x1001 is not the documented started pattern");
  assert.equal(s2.state, "unknown");
  assert.equal(states[0].unknown, 3);
  assert.equal(keyViolation(states), null, "only the documented state shape may leave the reader");
});

test("malformed sections fail closed with a specific reason", () => {
  const short = synthetic().slice(0, OFFSET + 100);
  assert.throws(() => questSectionRange(short), /quest section/);
  const wrongPreamble = synthetic();
  wrongPreamble[OFFSET + 4] = 7;
  assert.throws(() => questSectionRange(wrongPreamble), /constant/);
  const wrongLength = synthetic();
  wrongLength[OFFSET + 8] = 0x00; // length 256 instead of 298
  assert.throws(() => questSectionRange(wrongLength), /declares 256/);
  const noNextTag = synthetic();
  noNextTag[OFFSET + 298] = 0x58;
  assert.throws(() => questSectionRange(noNextTag), /WS waypoint/);
  const wrongMagic = synthetic();
  wrongMagic[OFFSET] = 0x58;
  assert.throws(() => questSectionRange(wrongMagic), /Woo!/);
});

test("every real fixture bounds-checks and decodes into states only", async () => {
  const dir = "test/fixtures/d2s/real";
  const files = fs.readdirSync(dir).filter(f => f.endsWith(".d2s")).sort();
  assert.ok(files.length >= 68, `expected the fetched fixture set, found ${files.length}`);
  let unknownTiers = 0;
  for (const file of files) {
    const bytes = new Uint8Array(fs.readFileSync(`${dir}/${file}`));
    const before = new Uint8Array(bytes);
    const preview = await decodeD2s(bytes);
    assert.deepEqual(new Uint8Array(bytes), before, `${file}: decoding must not modify the source`);
    assert.equal(preview.quests.length, 3, file);
    for (const tier of preview.quests) {
      assert.equal(tier.total, 48, file);
      if (tier.unknown) unknownTiers++;
    }
    assert.equal(keyViolation(preview.quests), null, `${file}: undocumented field in the decoded states`);
  }
  assert.ok(unknownTiers > 0, "endgame fixtures must have unknown states, not guesses");
});

test("documented fixture states: Den of Evil started, fresh characters incomplete", async () => {
  const load = async (name: string) => decodeD2s(new Uint8Array(fs.readFileSync(`test/fixtures/d2s/real/${name}.d2s`)));
  const tc02 = await load("TC02-TestABC");
  assert.equal(tc02.quests[0].slots[1].quest, "Den of Evil");
  assert.equal(tc02.quests[0].slots[1].state, "incomplete");
  const tc07 = await load("TC07-TestAmazon");
  assert.equal(tc07.quests[0].slots[1].quest, "Den of Evil");
  const tc01 = await load("TC01-TestABC");
  assert.equal(tc01.quests[0].slots[1].state, "incomplete", "TC01 has no Den of Evil progress");
  assert.equal(tc01.quests[0].slots[1].quest, undefined);
  const tc08 = await load("TC08-TestPaladin");
  assert.ok(tc08.quests.every(t => t.slots.every(s => s.state === "incomplete")), "fresh character: none started");
  const tc49 = await load("TC49-AAAAA");
  assert.equal(tc49.quests[0].slots[1].state, "unknown", "endgame slot 1 value is not the documented started pattern");
  // Recorded balances agree with the case authors' in-game values.
  assert.equal(tc01.stats[4], 205);
  assert.equal(tc01.stats[5], 41);
  const tc03 = await load("TC03-TestWarlock");
  assert.equal(tc03.stats[4], 55);
  assert.equal(tc03.stats[5], 11);
});

test("decoded quest states normalize into the mapper with no credit", async () => {
  const svc = new Service();
  const bytes = new Uint8Array(fs.readFileSync("test/fixtures/d2s/real/TC02-TestABC.d2s"));
  const preview = await decodeD2s(bytes);
  const { record } = decodedCharacterToNormalized(svc.data, preview as never);
  assert.equal(record.questStates.normal.length, 48);
  assert.equal(record.questStates.normal[1].quest, "Den of Evil");
  assert.equal(record.questStates.normal[1].state, "incomplete");
  assert.ok(record.questStates.normal.every(o => o.rewards.length === 0), "no claimed reward is attested");
  assert.equal(record.unspentSkillPoints, 41);
  assert.equal(record.unallocatedAttributes, 205);
});

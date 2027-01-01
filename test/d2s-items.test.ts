import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { decodeCharacter, decodeItem, BitReader } from "../web/d2s-items.js";
import { scanSections } from "../web/d2s.js";
import { compareDecodedToGolden } from "../scripts/golden-compare.mjs";

// The decoder is verified against the upstream golden parses: every
// fetched fixture must decode to the same header, stats, item flags,
// quality data, property values and socket children as
// tormod23/d2rr-toolkit @ e059a6c (MIT). Without fetched fixtures the
// golden suite skips with a message; the structural tests in
// test/d2s.test.ts still run.
const realDir = new URL("../test/fixtures/d2s/real/", import.meta.url);
const goldenDir = new URL("../test/fixtures/d2s/golden/", import.meta.url);
const fetched = existsSync(realDir);

function fixture(name: string): Uint8Array | undefined {
  const path = new URL(name, realDir);
  return existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;
}

test("every fetched character fixture matches its upstream golden parse", { skip: !fetched }, () => {
  const names = readdirSync(realDir).filter((n) => n.endsWith(".d2s")).sort();
  assert.ok(names.length >= 60, `expected the fetched fixture set, found ${names.length}`);
  for (const name of names) {
    const bytes = fixture(name)!;
    const goldenPath = new URL(name.replace(/\.d2s$/, ".json"), goldenDir);
    assert.ok(existsSync(goldenPath), `${name}: golden snapshot missing`);
    const decoded = decodeCharacter(bytes);
    const problems = compareDecodedToGolden(decoded, JSON.parse(readFileSync(goldenPath, "utf8")));
    assert.deepEqual(problems, [], `${name}: ${problems.slice(0, 5).join("; ")}`);
  }
});

test("decoded characters land on the golem section or end of file", { skip: !fetched }, () => {
  for (const name of readdirSync(realDir).filter((n) => n.endsWith(".d2s")).sort()) {
    const bytes = fixture(name)!;
    const decoded = decodeCharacter(bytes);
    const endByte = Math.ceil(decoded.endBit / 8);
    const tail = endByte === bytes.length ? "EOF" : String.fromCharCode(...bytes.slice(endByte, endByte + 2));
    assert.ok(tail === "EOF" || tail === "kf" || tail === "lf", `${name}: decode ends at byte ${endByte} on "${tail}"`);
  }
});

test("solved ISC corrections are in effect for the stats that diverge", () => {
  // The vendored table disagrees with the game build on these; the
  // golden solves are recorded in test/fixtures/d2s/isc-overrides.json.
  const overrides = JSON.parse(
    readFileSync(new URL("../test/fixtures/d2s/isc-overrides.json", import.meta.url), "utf8"),
  ) as Record<string, [number, number]>;
  assert.deepEqual(overrides["76"], [6, 10], "item_maxhp_percent");
  assert.deepEqual(overrides["77"], [6, 10], "item_maxmana_percent");
  assert.deepEqual(overrides["78"], [7, 0], "item_attackertakesdamage");
  assert.deepEqual(overrides["366"], [6, 30], "passive_dmg_pierce");
  assert.deepEqual(overrides["432"], [8, 0], "hpregen_perlevel");
});

function tamperCount(name: string, newCount: number): Uint8Array {
  const bytes = new Uint8Array(readFileSync(new URL(`../test/fixtures/d2s/real/${name}`, import.meta.url)));
  const jm = scanSections(bytes).sections.find((s) => s.tag === "JM");
  assert.ok(jm && (jm.count ?? 0) > newCount, "fixture must declare more hero items than the tampered count");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint16(jm.offset + 2, newCount, true);
  // Recompute the checksum so only the count is inconsistent.
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) if (i < 12 || i >= 16) sum = (sum + bytes[i]) >>> 0;
  view.setUint32(12, sum, true);
  return bytes;
}

test("a zeroed JM count cannot swallow the following items as extras", () => {
  assert.throws(() => decodeCharacter(tamperCount("TC36-TestABC.d2s", 0)), /declares zero items/);
});

test("a reduced JM count is rejected when the JM region has no socketed parent", () => {
  // TC01 has six unsocketed items and no extras region; declaring
  // fewer than six must not let the remaining items decode as extras.
  for (const newCount of [1, 2, 5]) {
    assert.throws(() => decodeCharacter(tamperCount("TC01-TestABC.d2s", newCount)), /inconsistent with the stream/, `count ${newCount}`);
  }
});

test("a reduced count on a socketed fixture decodes to the identical character", () => {
  // The JM count is advisory: an extras region is a legitimate part
  // of the format (all 68 fixtures decode with one), so a count one
  // short spills exactly one raw record into the extras region. The
  // decoded character is byte-for-byte the same either way, which is
  // why the count is not independently verifiable from the stream.
  const name = "TC71-StraFoHdin.d2s";
  const original = decodeCharacter(new Uint8Array(readFileSync(new URL(`../test/fixtures/d2s/real/${name}`, import.meta.url))));
  const tampered = decodeCharacter(tamperCount(name, original.heroCount - 1));
  assert.equal(tampered.items.length, original.items.length);
  assert.deepEqual(
    tampered.items.map((i) => [i.code, i.flags.locationId, i.socketChildren.map((c) => c.code).join(",")]),
    original.items.map((i) => [i.code, i.flags.locationId, i.socketChildren.map((c) => c.code).join(",")]),
  );
  assert.equal(tampered.heroCount, original.heroCount - 1, "the declared count is the only thing that changed");
});

test("unknown item codes are refused, never guessed", () => {
  // A flag block followed by a Huffman code for "zzz" (a valid Huffman
  // sequence that is not an item code).
  const bytes = new Uint8Array(64);
  const reader = new BitReader(bytes);
  reader.read(53); // consume flag bits (zero)
  // Encode "zzz" + terminator at bit 53 using the spec table.
  const encode = (pattern: string) => {
    for (const bit of pattern) {
      if (bit === "1") bytes[reader.bit >> 3] |= 1 << (reader.bit & 7);
      reader.bit++;
    }
  };
  reader.seek(53);
  encode("11011000"); // z
  encode("11011000"); // z
  encode("11011000"); // z
  encode("10"); // terminator
  const probe = new BitReader(bytes);
  assert.throws(() => decodeItem(probe), /Unknown item code "zzz"/);
});

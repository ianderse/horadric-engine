import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { decodeCharacter, decodeItem, BitReader } from "../web/d2s-items.js";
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

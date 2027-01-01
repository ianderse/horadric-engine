import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { decodeCharacter } from "../web/d2s-items.js";
import { encodeCharacter } from "../web/d2s-encode.js";

// Byte-exact round-trip: decode then re-encode must reproduce the
// fixture byte-for-byte, except the checksum at 0x0C..0x0F (recomputed
// over identical content, so it matches too) and the last-saved
// timestamp at 0x20..0x23 (preserved verbatim in the header). This is
// the proof that the decoder models every field the format carries:
// one missed bit anywhere breaks the equality.
const realDir = new URL("../test/fixtures/d2s/real/", import.meta.url);
const fetched = existsSync(realDir);

test("every fetched fixture re-encodes byte-for-byte", { skip: !fetched }, () => {
  const names = readdirSync(realDir).filter((n) => n.endsWith(".d2s")).sort();
  assert.ok(names.length >= 60, `expected the fetched fixture set, found ${names.length}`);
  for (const name of names) {
    const bytes = new Uint8Array(readFileSync(new URL(name, realDir)));
    const encoded = encodeCharacter(decodeCharacter(bytes));
    assert.equal(encoded.length, bytes.length, `${name}: length`);
    const diffs: number[] = [];
    for (let i = 0; i < bytes.length; i++) if (bytes[i] !== encoded[i]) diffs.push(i);
    assert.deepEqual(diffs, [], `${name}: ${diffs.length} differing bytes, first at ${diffs[0]}`);
  }
});

test("re-encoded output decodes to the same character", { skip: !fetched }, () => {
  const bytes = new Uint8Array(readFileSync(new URL("TC56-VikingBarbie.d2s", realDir)));
  const once = decodeCharacter(bytes);
  const twice = decodeCharacter(encodeCharacter(once));
  assert.equal(twice.header.name, once.header.name);
  assert.equal(twice.header.level, once.header.level);
  assert.equal(twice.items.length, once.items.length);
  assert.deepEqual(twice.items.map((i) => i.code), once.items.map((i) => i.code));
});

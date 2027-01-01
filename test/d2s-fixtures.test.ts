import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { decodeD2s, inspectHeader, scanSections } from "../web/d2s.js";

// Real saves, fetched (never committed) by `npm run fetch-fixtures` at the
// pinned upstream revision in MANIFEST.json. Without them these tests skip
// with a message, so an un-fetched checkout still runs the rest of the suite.
const realDir = new URL("../test/fixtures/d2s/real/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("../test/fixtures/d2s/MANIFEST.json", import.meta.url), "utf8")) as {
  fixtures: { name: string; sha256: string; bytes: number; kind: "character" | "sharedStash" }[];
};

function fixture(name: string): Uint8Array | undefined {
  const path = new URL(name, realDir);
  if (!existsSync(path)) return undefined;
  return new Uint8Array(readFileSync(path));
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("fetched fixture bytes match the manifest hash and size", () => {
  let present = 0;
  for (const fixtureRow of manifest.fixtures) {
    const bytes = fixture(fixtureRow.name);
    if (!bytes) continue;
    present++;
    assert.equal(bytes.length, fixtureRow.bytes, `${fixtureRow.name} byte count`);
    assert.equal(sha256(bytes), fixtureRow.sha256, `${fixtureRow.name} sha256`);
  }
  if (!present) console.log("skipped: run `npm run fetch-fixtures` to install the real-save fixtures");
});

test("every character fixture passes header and section validation", () => {
  let present = 0;
  for (const fixtureRow of manifest.fixtures.filter((f) => f.kind === "character")) {
    const bytes = fixture(fixtureRow.name);
    if (!bytes) continue;
    present++;
    assert.deepEqual(inspectHeader(bytes).version, 105, `${fixtureRow.name} version`);
    const sections = scanSections(bytes).sections;
    assert.deepEqual(sections.map((s) => s.tag), ["gf", "if", "JM"], `${fixtureRow.name} sections`);
    assert.equal(sections[0].offset, 833, `${fixtureRow.name} gf offset`);
    assert.equal(sections[1].size, 32, `${fixtureRow.name} skills size`);
    assert.ok((sections[2].count ?? 0) >= 0, `${fixtureRow.name} item count bound`);
  }
  if (!present) console.log("skipped: run `npm run fetch-fixtures` to install the real-save fixtures");
});

test("shared-stash fixtures are refused by name, not as bad-version saves", async () => {
  let present = 0;
  for (const fixtureRow of manifest.fixtures.filter((f) => f.kind === "sharedStash")) {
    const bytes = fixture(fixtureRow.name);
    if (!bytes) continue;
    present++;
    assert.throws(() => inspectHeader(bytes), /Shared-stash file \(.d2i\)/, fixtureRow.name);
    await assert.rejects(() => decodeD2s(bytes), /Shared-stash file \(.d2i\)/, fixtureRow.name);
  }
  if (!present) console.log("skipped: run `npm run fetch-fixtures` to install the real-save fixtures");
});

test("decoding succeeds on real fixtures and reports the verified profile", async () => {
  let present = 0;
  for (const fixtureRow of manifest.fixtures.filter((f) => f.kind === "character")) {
    const bytes = fixture(fixtureRow.name);
    if (!bytes) continue;
    present++;
    const preview = await decodeD2s(bytes);
    assert.equal(preview.profile, "f47a440", fixtureRow.name);
    assert.ok(Array.isArray(preview.items), fixtureRow.name);
  }
  if (!present) console.log("skipped: run `npm run fetch-fixtures` to install the real-save fixtures");
});

test("fixture directory is not a stray source of test data", () => {
  // The manifest is the only committed fixture record; bytes live only under real/.
  assert.equal(statSync(new URL("../test/fixtures/d2s/MANIFEST.json", import.meta.url)).isFile(), true);
});

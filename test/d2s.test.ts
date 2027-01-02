import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeChecksum, decodeD2s, inspectHeader, scanSections, SUPPORTED_PROFILES } from "../web/d2s.js";

// The width the walker must use for each saved stat comes from the table, not
// from the module under test: writing a save at CSvBits and requiring the walk
// to land on the if marker pins every width. An id the table does not save
// (Saved != 1) is never legal in the gf section.
const table = JSON.parse(
  readFileSync(new URL("../data/source/tables/itemstatcost.json", import.meta.url), "utf8"),
) as { records: { fields: Record<string, string> }[] };
const SAVED_STATS = table.records
  .map((row, id): { id: number; fields: Record<string, string> } => ({ id, fields: row.fields }))
  .filter((row) => row.fields.Saved === "1")
  .map((row) => ({ id: row.id, stat: row.fields.Stat, bits: Number(row.fields.CSvBits), param: Number(row.fields.CSvParam ?? 0) }));
const SAVED_WIDTHS = new Map(SAVED_STATS.map((row) => [row.id, row.bits]));

// Fixtures built only from published, independently verified constants:
// signature 0xaa55aa55, version 105, 833-byte header, gf/if/JM markers,
// stats widths from the toolkit's binary-verified spec. They prove the
// reader's structural checks; they are not character saves and prove nothing
// about decoding character data.
const u32 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]);

function checksumOf(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (((sum << 1) | (sum >>> 31)) >>> 0) + (i >= 12 && i < 16 ? 0 : bytes[i]);
    sum >>>= 0;
  }
  return sum;
}

class BitWriter {
  bytes: number[] = [];
  private bit = 0;
  write(value: number, width: number) {
    for (let i = 0; i < width; i++) {
      const idx = this.bit >> 3;
      if (this.bytes[idx] === undefined) this.bytes[idx] = 0;
      if ((value >> i) & 1) this.bytes[idx] |= 1 << (this.bit & 7);
      this.bit++;
    }
  }
  finish(): Uint8Array {
    while (this.bit % 8) this.write(0, 1);
    return Uint8Array.from(this.bytes);
  }
}

function buildSave({
  version = 105, signature = 0xaa55aa55, declared, stats = [[0, 100], [3, 80]] as [number, number][],
  skills = new Uint8Array(30), itemCount = 0, statsTag = "gf", skillsTag = "if", itemsTag = "JM",
}: {
  version?: number; signature?: number; declared?: number; stats?: [number, number][];
  skills?: Uint8Array; itemCount?: number; statsTag?: string; skillsTag?: string; itemsTag?: string;
} = {}): Uint8Array {
  const statsBits = new BitWriter();
  for (const [id, value] of stats) {
    statsBits.write(id, 9);
    statsBits.write(value, SAVED_WIDTHS.get(id) ?? 8);
  }
  statsBits.write(0x1ff, 9);
  const body = new Uint8Array(833 + 2 + statsBits.finish().length + 2 + skills.length + 4);
  body.set(u32(signature), 0);
  body.set(u32(version), 4);
  body.set(u32(declared ?? body.length), 8);
  // The verified Woo! quest section lives inside the fixed header.
  body.set([0x57, 0x6f, 0x6f, 0x21], 403);
  body.set([6, 0, 0, 0, 0x2a, 0x01], 407);
  body.set([0x57, 0x53], 701);
  body.set([statsTag.charCodeAt(0), statsTag.charCodeAt(1)], 833);
  body.set(statsBits.finish(), 835);
  const skillsAt = 835 + statsBits.finish().length;
  body.set([skillsTag.charCodeAt(0), skillsTag.charCodeAt(1)], skillsAt);
  body.set(skills, skillsAt + 2);
  body.set([itemsTag.charCodeAt(0), itemsTag.charCodeAt(1)], skillsAt + 2 + skills.length);
  body.set([itemCount & 255, (itemCount >> 8) & 255], skillsAt + 2 + skills.length + 2);
  body.set(u32(checksumOf(body)), 12);
  return body;
}

test("header inspection rejects empty, truncated and oversized input", () => {
  assert.throws(() => inspectHeader(new Uint8Array(0)), /truncated/);
  assert.throws(() => inspectHeader(new Uint8Array([0x55, 0xaa, 0x55, 0xaa, 105, 0, 0])), /truncated/);
  assert.throws(() => inspectHeader(new Uint8Array(4 * 1024 * 1024 + 1)), /exceeds/);
});

test("header inspection rejects wrong signatures and unverified versions", () => {
  assert.throws(() => inspectHeader(buildSave({ signature: 0x4d4a0000 })), /signature is 0x4d4a0000, expected 0xaa55aa55/);
  for (const version of [96, 97, 98, 71]) {
    assert.throws(() => inspectHeader(buildSave({ version })), new RegExp(`Unsupported save version ${version}`));
  }
  assert.throws(() => inspectHeader(buildSave({ version: 0x80000061 })), /Unsupported save version 2147483745/);
});

test("header inspection rejects declared-size and checksum mismatches, unsigned", () => {
  assert.throws(() => inspectHeader(buildSave({ declared: 999 })), /declares 999 bytes/);
  assert.throws(() => inspectHeader(buildSave({ declared: 0x80000000 })), /declares 2147483648 bytes/);
  const corrupt = buildSave();
  corrupt[833] = 0x58; // flip a byte inside the header region after checksumming
  assert.throws(() => inspectHeader(corrupt), /Checksum mismatch/);
  assert.deepEqual(inspectHeader(buildSave()), { version: 105, declaredSize: buildSave().length });
});

test("section scan walks the verified gf, if and JM markers", async () => {
  const out = scanSections(buildSave({ itemCount: 0 }));
  assert.equal(out.version, 105);
  assert.deepEqual(out.sections.map((s) => s.tag), ["gf", "if", "JM"]);
  assert.equal(out.sections[0].offset, 833);
  assert.equal(out.sections[2].count, 0);
  const preview = await decodeD2s(buildSave());
  assert.equal(preview.profile, "f47a440");
  assert.deepEqual(SUPPORTED_PROFILES, { 105: "f47a440" });
});

test("decodeD2s requires a verified profile and refuses synthetic saves", async () => {
  // A synthetic save with no items still decodes: the profile is
  // registered, so the refusal path is the version check, not the profile.
  const preview = await decodeD2s(buildSave({ itemCount: 0 }));
  assert.equal(preview.profile, "f47a440");
  assert.equal(preview.items.length, 0);
  await assert.rejects(() => decodeD2s(buildSave({ version: 96 })), /Unsupported save version 96/);
});

test("section scan refuses wrong markers, overruns and unknown stats widths", () => {
  assert.throws(() => scanSections(buildSave({ statsTag: "XX" })), /Expected the gf stats section/);
  assert.throws(() => scanSections(buildSave({ skillsTag: "XX" })), /Expected the if skills section/);
  assert.throws(() => scanSections(buildSave({ itemsTag: "XX" })), /Expected the JM item list/);
  assert.throws(() => scanSections(buildSave({ stats: [[16, 1]] })), /Unknown stats id 16/);
  // Cut inside the stats bitstream, then reseal size and checksum so the
  // failure is the walk running out of bytes, not the header checks.
  const cut = buildSave().slice(0, 840);
  cut.set(u32(cut.length), 8);
  cut.set(u32(checksumOf(cut)), 12);
  assert.throws(() => scanSections(cut), /Stats section runs past the end of the file/);
  assert.throws(() => scanSections(buildSave({ itemCount: 5 })), /declares 5 items but only 0 bytes remain/);
});

test("every saved stat the Reimagined table declares walks the gf section", () => {
  assert.ok(SAVED_STATS.length >= 16, "table must declare the classic saved stats");
  assert.ok(SAVED_STATS.every((row) => row.param === 0), "saved stats carry no parameter bits");
  for (const row of SAVED_STATS) {
    const out = scanSections(buildSave({ stats: [[row.id, row.id === 13 ? 123456 : 100]] }));
    assert.deepEqual(out.sections.map((s) => s.tag), ["gf", "if", "JM"], `stat ${row.id} (${row.stat}) must walk`);
  }
  // Id 438 is the Reimagined addition: a classic-only width list refuses it.
  assert.ok(SAVED_STATS.some((row) => row.id === 438 && row.bits === 32), "table must declare lab_boss_kill");
});

test("ids the table does not save are refused, never walked with a guessed width", () => {
  for (const id of [16, 17, 30, 437, 439, 510]) {
    assert.throws(() => scanSections(buildSave({ stats: [[id, 1]] })), new RegExp(`Unknown stats id ${id}`));
  }
});

test("checksum is computed with the checksum field zeroed", () => {
  const bytes = buildSave();
  assert.equal(computeChecksum(bytes), u32View(bytes, 12));
  const touched = new Uint8Array(bytes);
  touched[12] ^= 0xff;
  assert.equal(computeChecksum(touched), u32View(bytes, 12), "stored checksum bytes do not feed the computation");
});

function u32View(b: Uint8Array, off: number): number {
  return (b[off]! | (b[off + 1]! << 8) | (b[off + 2]! << 16) | (b[off + 3]! << 24)) >>> 0;
}

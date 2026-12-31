import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeD2s, inspectHeader, scanSections, SUPPORTED_PROFILES } from "../web/d2s.js";

const u32 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]);

function fixture(version = 97, { sig = "JM", size: declared, sections = [] as [string, number][] }: { sig?: string; size?: number; sections?: [string, number][] } = {}) {
  const body = new Uint8Array(0x34);
  body.set([sig.charCodeAt(0), sig.charCodeAt(1)], 0);
  body.set(u32(version), 4);
  const total = 0x34 + sections.reduce((a, [, s]) => a + s, 0);
  body.set(u32(declared ?? total), 8);
  const out = new Uint8Array(total);
  out.set(body, 0);
  let off = 0x34;
  for (const [tag, size] of sections) {
    out.set([tag.charCodeAt(0), tag.charCodeAt(1)], off);
    out.set(u32(size), off + 2);
    off += size;
  }
  return out;
}

test("header inspection rejects wrong signature, truncation and size mismatch", () => {
  assert.throws(() => inspectHeader(fixture(97, { sig: "XX" })), /Not a \.d2s save/);
  assert.throws(() => inspectHeader(new Uint8Array([74, 77])), /truncated/);
  assert.throws(() => inspectHeader(fixture(97, { size: 999 })), /declares 999 bytes/);
  assert.deepEqual(inspectHeader(fixture(97)), { version: 97, declaredSize: 0x34 });
  assert.throws(() => inspectHeader(new Uint8Array(4 * 1024 * 1024 + 1)), /exceeds/);
});

test("section scan checks boundaries and stops on unknown overruns", () => {
  const ok = fixture(97, { sections: [["JF", 8], ["IF", 12]] });
  assert.deepEqual(scanSections(ok).sections, [
    { tag: "JF", offset: 0x34, size: 8 }, { tag: "IF", offset: 0x3c, size: 12 },
  ]);
  const overrun = fixture(97, { sections: [["JF", 8]] });
  overrun.set(u32(9999), 0x36); // JF claims far more than the file holds
  assert.throws(() => scanSections(overrun), /outside the file/);
  assert.throws(() => scanSections(fixture(98)), /Unsupported save version 98/);
});

test("no unverified profile is decoded: supported saves are refused, not guessed", () => {
  assert.deepEqual(SUPPORTED_PROFILES, {});
  assert.throws(() => decodeD2s(fixture(97, { sections: [["JF", 8]] })), /no verified Reimagined profile/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeShare, encodeShare, projectForShare, shareFileText, sharePreview } from "../web/share.js";
import type { Draft } from "../web/builddoc.js";

const privateDraft = (): Draft => ({
  class: "Sorceress", level: 30, difficulty: "normal", questsDone: true, spareStats: "vitality",
  roll: "avg", objective: "hit", constraints: {}, skill: "Fire Ball",
  equipment: { ring1: { id: "unique:Ring of Engagement", base: "rin", copyId: "secret-copy-1", rolls: { "2:hp": 17 } } },
  locks: [], ranks: { "Fire Ball": 12 }, keep: {},
  ownership: "stash" as const, stashRevision: 42, inventory: { items: ["Magefist"], runes: ["Ort"] },
  extraStats: { item_fastercastrate: 100 },
});

test("projection strips stash bindings, private inventory, revisions and copy ids", () => {
  const payload = projectForShare(privateDraft(), { label: "Public" });
  const text = JSON.stringify(payload);
  for (const sentinel of ["secret-copy-1", "stashRevision", "Magefist", "Ort", "ownership", "inventory"]) {
    assert.ok(!text.includes(sentinel), `payload must not contain ${sentinel}`);
  }
  assert.equal(payload.draft.equipment.ring1.rolls["2:hp"], 17);
  assert.equal(payload.label, "Public");
  const preview = sharePreview(privateDraft());
  assert.equal(preview.ownershipRemoved, true);
});

test("encode/decode round-trips through fragment and bare code", () => {
  const payload = projectForShare(privateDraft(), { label: "Round trip" });
  const code = encodeShare(payload);
  const fromFragment = decodeShare(`http://127.0.0.1:4180/#share=${code}`);
  const fromCode = decodeShare(code);
  assert.equal(fromFragment.draft.class, "Sorceress");
  assert.equal(fromCode.label, "Round trip");
  assert.deepEqual(fromCode.draft.equipment.ring1, { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 17 } });
});

test("malformed, oversized and future-version payloads are rejected", () => {
  assert.throws(() => decodeShare("not base64!!"), /unexpected characters/);
  assert.throws(() => decodeShare(""), /Paste a shared/);
  assert.throws(() => decodeShare(JSON.stringify({ format: "horadric-share", version: 99, draft: {} })), /supports up to/);
  assert.throws(() => decodeShare(JSON.stringify({ format: "other", version: 1, draft: {} })), /Expected shared-build format/);
  assert.throws(() => decodeShare("{" + " ".repeat(262145) + "}"), /256 KiB/);
});

test("link budget rejects oversized builds; file fallback stays sanitized", () => {
  const big = { ...privateDraft(), constraints: Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`k${i}`, i])) };
  assert.throws(() => encodeShare(projectForShare(big)), /8 KiB link budget/);
  const fileText = shareFileText(projectForShare(privateDraft()));
  assert.ok(!fileText.includes("secret-copy-1"));
  assert.equal(decodeShare(fileText).draft.class, "Sorceress");
});

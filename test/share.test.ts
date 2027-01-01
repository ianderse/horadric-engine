import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeShare, encodeShare, projectForShare, shareFileText, sharePreview, shareSizes } from "../web/share.js";
import { validateDraft } from "../web/builddoc.js";

const shareSizesOf = shareSizes;
const validate = validateDraft;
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

// A build that uses the two features the public format has to describe:
// two separately rolled charms of one base, and exact hireling gear.
type Placement = { copyId: string; code: string; x: number; y: number; locked?: boolean; snapshot?: { code: string; mods?: { stat: string; min: number; max: number }[] } };
const placementsOf = (draft: Draft) => (draft.charms as { placements: Placement[] }).placements;

const stagedDraft = (): Draft => ({
  ...privateDraft(),
  charms: {
    grid: { width: 10, height: 8 },
    placements: [
      { copyId: "charm-aaa", code: "cm1", x: 0, y: 0, snapshot: { code: "cm1", mods: [{ stat: "allskills", min: 1, max: 1 }] } },
      { copyId: "charm-bbb", code: "cm1", x: 1, y: 0, locked: true, snapshot: { code: "cm1", mods: [{ stat: "allskills", min: 2, max: 2 }] } },
    ],
    reserved: [[9, 7]],
  },
  mercenary: {
    variant: "Desert Mercenary|Def-Normal|2|1", level: 43, effectsEnabled: true,
    gear: {
      weapon: { id: "unique:The Gnasher", base: "hax", copyId: "gnasher-x", rolls: { "3:dmg%": 100 } },
      armor: { id: "runeword:Smoke", base: "que", fillers: ["r01", null, "r03"] },
    },
  },
});

test("two placed charms and exact hireling gear survive the round trip", () => {
  const decoded = decodeShare(encodeShare(projectForShare(stagedDraft(), { label: "Both actors" })));
  const draft = validateDraft(decoded.draft); // must not throw on receipt
  assert.equal(draft.charms.placements.length, 2);
  assert.deepEqual(placementsOf(draft).map((p) => [p.x, p.y]), [[0, 0], [1, 0]]);
  assert.deepEqual(placementsOf(draft).map((p) => p.snapshot?.mods?.[0]?.max), [1, 2], "each charm keeps its own roll");
  assert.equal(placementsOf(draft)[1].locked, true);
  assert.deepEqual(draft.charms.reserved, [[9, 7]]);
  assert.deepEqual(draft.mercenary.gear.armor.fillers, ["r01", null, "r03"], "an empty socket is a hole, not a missing list");
  assert.equal(draft.mercenary.gear.weapon.rolls["3:dmg%"], 100);
  // The recipient gains nothing it can spend: no stock, no ownership, no sender ids.
  const wire = JSON.stringify(projectForShare(stagedDraft()));
  assert.ok(!wire.includes("copyId"), "the wire format never names a copy");
  const text = JSON.stringify(decoded);
  for (const sentinel of ["charm-aaa", "charm-bbb", "gnasher-x", "secret-copy-1", "ownership", "stashRevision", "Magefist"]) {
    assert.ok(!text.includes(sentinel), `decoded payload must not contain ${sentinel}`);
  }
  // Charm identities are this document's own throwaway references, so a shared
  // board can never resolve against a copy sitting in the recipient's stash.
  const ids = placementsOf(draft).map((p) => p.copyId);
  assert.deepEqual(ids, ["share-ref-1", "share-ref-2"]);
  assert.equal(draft.ownership, undefined);
  assert.equal(draft.inventory, undefined);
});

test("undisclosed extensions and private bindings are refused on the way in", () => {
  const payload = projectForShare(privateDraft()) as unknown as Record<string, unknown>;
  const draft = payload.draft as unknown as Record<string, any>;
  assert.throws(() => decodeShare(JSON.stringify({ ...payload, sponsor: "evil" })), /undisclosed field "sponsor"/);
  assert.throws(
    () => decodeShare(JSON.stringify({ ...payload, draft: { ...draft, equipment: { ring1: { id: "unique:Ring of Engagement", base: "rin", copyId: "victim-copy" } } } })),
    /equipment.ring1 carries an undisclosed field "copyId"/,
  );
  assert.throws(
    () => decodeShare(JSON.stringify({ ...payload, draft: { ...draft, equipment: { ring1: { id: "unique:Ring of Engagement", base: "rin", price: 512 } } } })),
    /undisclosed field "price"/,
  );
});

test("charm references are validated, not guessed", () => {
  const payload = projectForShare(stagedDraft());
  const charms = () => structuredClone(payload.draft.charms);
  const withCharms = (mutate: (c: any) => void) => {
    const clone = structuredClone(payload) as any;
    mutate(clone.draft.charms);
    return JSON.stringify(clone);
  };
  assert.throws(() => decodeShare(withCharms((c) => { c.placements[0].ref = 9; })), /names a charm this document does not carry/);
  assert.throws(() => decodeShare(withCharms((c) => { c.charms[1].ref = 1; })), /is used twice/);
  assert.throws(() => decodeShare(withCharms((c) => { c.charms[0].ref = 0; })), /positive integer/);
  assert.throws(() => decodeShare(withCharms((c) => { c.charms[0].label = "<img src=x onerror=alert(1)>"; })), /undisclosed field "label"/);
  // A dangling reference is refused before anything is stored or rendered.
  assert.throws(() => decodeShare(withCharms((c) => { c.placements[1].snapshot = { code: "bad" }; })), /undisclosed field "snapshot"/);
  assert.equal(charms().placements.length, 2);
});

test("a version 1 link still opens and says its charms need review", () => {
  const legacy = {
    format: "horadric-share", version: 1, label: "Old link",
    draft: {
      ...projectForShare(privateDraft()).draft,
      charms: { grid: { width: 10, height: 8 }, placements: [{ code: "cm1", x: 0, y: 0 }, { code: "cm2", x: 2, y: 0 }] },
    },
  };
  const decoded = decodeShare(JSON.stringify(legacy));
  assert.equal(decoded.legacy, true);
  assert.match(decoded.notes.join(" "), /without accepted values/);
  assert.deepEqual(decoded.draft.charms.placements.map((p: any) => p.copyId), ["share-ref-1", "share-ref-2"]);
  assert.equal(validate(decoded.draft).charms.placements.length, 2);
});

test("sizes are measured, and the file fallback carries what the link cannot", () => {
  const small = projectForShare(privateDraft(), { label: "Small" });
  const sizes = shareSizesOf(small);
  assert.equal(sizes.linkFits, true);
  assert.equal(sizes.fileFits, true);
  const code = encodeShare(small);
  assert.ok(sizes.linkBytes >= code.length, "the reported link size counts the real code");
  assert.deepEqual(decodeShare(shareFileText(small)).draft, decodeShare(code).draft, "file and link decode to the same draft");
  assert.deepEqual(decodeShare(shareFileText(small)).label, decodeShare(code).label);

  const huge = { ...privateDraft(), constraints: Object.fromEntries(Array.from({ length: 14000 }, (_, i) => [`k${i}`, 1e9 + i])) };
  const bigPayload = projectForShare(huge);
  const bigSizes = shareSizesOf(bigPayload);
  assert.equal(bigSizes.linkFits, false);
  assert.equal(bigSizes.fileFits, false);
  assert.throws(() => encodeShare(bigPayload), /256 KiB/);
  assert.throws(() => decodeShare(shareFileText(bigPayload)), /256 KiB/);

  const mid = { ...privateDraft(), constraints: Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`stat${i}`, 1e6 + i])) };
  const midPayload = projectForShare(mid);
  const midSizes = shareSizesOf(midPayload);
  assert.equal(midSizes.linkFits, false, "the link budget is the first thing to run out");
  assert.equal(midSizes.fileFits, true);
  assert.throws(() => encodeShare(midPayload), /8 KiB link budget/);
  assert.equal(decodeShare(shareFileText(midPayload)).draft.class, "Sorceress", "the whole document survives as a file");
});

// The disclosure line and the label are the only prose a receiver reads from
// the sender, so neither may arrive as anything but text.
test("hostile labels arrive as text and cannot spoof the table revision", () => {
  const hostile = "<img src=x onerror=alert(1)>";
  const payload = projectForShare(privateDraft(), { label: hostile, dataRevision: "f47a440" });
  const decoded = decodeShare(encodeShare(payload));
  assert.equal(decoded.label, hostile, "the label is kept verbatim for esc() to render, never parsed here");
  assert.equal(decoded.dataRevision, "f47a440");
  // Tags are the receiver's own annotation, so a sender that tries to ship them
  // is refused rather than quietly relabelled.
  assert.throws(
    () => decodeShare(JSON.stringify({ ...structuredClone(payload), tags: ["do-not-trust"] })),
    /undisclosed field "tags"/,
  );

  // A sender that lies about its table shape in the wrong type gets nothing
  // rendered rather than an object coerced into the disclosure line.
  const lying = structuredClone(payload) as any;
  lying.dataRevision = { toString: () => "f47a440", rev: "evil" };
  assert.equal(decodeShare(JSON.stringify(lying)).dataRevision, undefined);
  const empty = structuredClone(payload) as any;
  empty.dataRevision = "";
  assert.equal(decodeShare(JSON.stringify(empty)).dataRevision, "", "an absent revision stays absent, not invented");
  // The encoder itself cannot smuggle an object past the 40 character cap.
  const projected = projectForShare(privateDraft(), { dataRevision: { toString: () => "x".repeat(200) } } as any);
  assert.equal(typeof projected.dataRevision, "string");
  assert.ok((projected.dataRevision ?? "").length <= 40);
});

// Throwaway reference ids must come from the document alone: two decodes, or a
// second document after the first, may not shift them onto another copy.
test("throwaway copy ids are a function of the document, not of decode order", () => {
  const payload = projectForShare(stagedDraft());
  const first = decodeShare(encodeShare(payload)).draft;
  const other = decodeShare(shareFileText(projectForShare(privateDraft(), { label: "Different build" }))).draft;
  const second = decodeShare(encodeShare(payload)).draft;
  assert.deepEqual(placementsOf(second).map((p) => p.copyId), placementsOf(first).map((p) => p.copyId));
  assert.deepEqual(other.charms, undefined, "a build without charms invents no board");
  assert.equal(validate(second).charms.placements.length, 2);
});

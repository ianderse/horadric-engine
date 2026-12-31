import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CURRENT_VERSION, FORMAT, MAX_IMPORT_BYTES, expandLegacyEquipment, importDocument,
  newRecord, parseDocument, serializeDocument, validateDraft,
} from "../web/builddoc.js";

const starter = () => ({
  class: "Sorceress", level: 30, difficulty: "normal", questsDone: true,
  spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
  skill: "Fire Ball", equipment: {}, locks: [], ranks: {}, keep: {},
});

test("round trip preserves missing vs empty inventory, zeroes and exact gear", () => {
  const withInventory = { ...starter(), inventory: {}, constraints: { life: 0, fcr: 0 }, ranks: { "Fire Ball": 0, "Fire Bolt": 1 }, extraStats: { item_allskills: 0 } };
  const doc = serializeDocument("Test", withInventory);
  const back = parseDocument(JSON.stringify(doc));
  assert.equal(back.version, CURRENT_VERSION);
  assert.deepEqual(back.draft, validateDraft(withInventory));
  assert.ok("inventory" in back.draft);
  assert.deepEqual(back.draft.inventory, {});
  assert.equal(back.draft.constraints.life, 0);
  assert.equal(back.draft.ranks["Fire Ball"], 0);

  const noInventory = parseDocument(JSON.stringify(serializeDocument("", starter())));
  assert.ok(!("inventory" in noInventory.draft));
  assert.ok(!("extraStats" in noInventory.draft));
});

test("legacy single filler expands when socket count is known, preserved otherwise", () => {
  const draft = { ...starter(), equipment: { armor: { id: "runeword:Spirit Forge", base: "qui", filler: "r01" } } };
  const expanded = expandLegacyEquipment(draft, { armor: 2 });
  assert.deepEqual(expanded.equipment.armor, { id: "runeword:Spirit Forge", base: "qui", fillers: ["r01", "r01"] });
  const kept = expandLegacyEquipment(draft);
  assert.equal(kept.equipment.armor.filler, "r01");
  assert.ok(!("fillers" in kept.equipment.armor));
});

test("version 1 documents parse; future versions and malformed files reject", () => {
  const v1 = { format: FORMAT, version: 1, name: "Old", draft: starter() };
  assert.equal(parseDocument(JSON.stringify(v1)).version, 1);
  assert.throws(() => parseDocument(JSON.stringify({ ...v1, version: CURRENT_VERSION + 1 })), /supports up to/);
  assert.throws(() => parseDocument("{not json"), /not valid JSON/);
  assert.throws(() => parseDocument(JSON.stringify({ ...v1, format: "other" })), /expected format/);
  assert.throws(() => parseDocument(JSON.stringify({ ...v1, draft: { ...starter(), level: 100 } })), /level/);
  assert.throws(() => parseDocument(JSON.stringify({ ...v1, draft: { ...starter(), locks: ["helm", "helm"] } })), /locks/);
  assert.throws(() => parseDocument(JSON.stringify({ ...v1, draft: { ...starter(), equipment: { helm: { id: "x", base: "y", filler: "r01", fillers: ["r01"] } } } })), /mixes/);
});

test("partially edited trees and unknown fields are handled explicitly", () => {
  const partial = { ...starter(), ranks: { "Fire Ball": 1 } }; // no Fire Bolt prerequisite
  assert.deepEqual(validateDraft(partial).ranks, { "Fire Ball": 1 });
  assert.throws(() => validateDraft({ ...starter(), surprise: 1 }), /Unknown draft field/);
  assert.throws(() => validateDraft({ ...starter(), ranks: { "Fire Ball": -1 } }), /nonnegative/);
  assert.throws(() => validateDraft({ ...starter(), ranks: { "Fire Ball": 1.5 } }), /nonnegative/);
});

test("importDocument enforces the size bound before parsing", () => {
  assert.throws(() => importDocument(" ".repeat(MAX_IMPORT_BYTES + 1)), /exceeds/);
  assert.equal(importDocument(JSON.stringify(serializeDocument("Ok", starter()))).name, "Ok");
});

test("newRecord carries stable identity and monotonic revision start", () => {
  const a = newRecord("One", starter()), b = newRecord("Two", starter());
  assert.notEqual(a.id, b.id);
  assert.equal(a.revision, 1);
  assert.equal(a.document.format, FORMAT);
});

test("import rejects fractional per-copy rolls", () => {
  const draft = { ...starter(), equipment: { ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 12.5 } } } };
  assert.throws(() => parseDocument(JSON.stringify({ format: FORMAT, version: CURRENT_VERSION, draft })), /whole number/);
});

test("timing profiles preserve class, skill and exact-hand measurement context", () => {
  const draft = {
    ...starter(),
    timing: {
      stat: "ias",
      breakpoints: [{ minimum: 0, frames: 30 }, { minimum: 20, frames: 25 }],
      context: { class: "Paladin", skill: "Zeal", weapon: "unique:The Gnasher|hax", offhand: "empty" },
    },
    recovery: { breakpoints: [{ minimum: 0, frames: 9 }, { minimum: 20, frames: 8 }], source: "measured" },
  };
  assert.deepEqual(parseDocument(JSON.stringify(serializeDocument("Timing", draft))).draft.timing, draft.timing);
  assert.throws(() => validateDraft({ ...draft, timing: { ...draft.timing, context: { class: "Paladin", unexpected: "bad" } } }), /Unknown timing.context/);
});

test("timing and recovery documents reject malformed, non-monotonic or fractional profiles", () => {
  const base = starter();
  const timing = { stat: "fcr", breakpoints: [{ minimum: 0, frames: 13 }, { minimum: 105, frames: 8 }] };
  assert.throws(() => validateDraft({ ...base, timing: { ...timing, breakpoints: [{ minimum: 1, frames: 13 }] } }), /start at zero/);
  assert.throws(() => validateDraft({ ...base, timing: { ...timing, breakpoints: [{ minimum: 0, frames: 13 }, { minimum: 0, frames: 8 }] } }), /must increase/);
  assert.throws(() => validateDraft({ ...base, recovery: { breakpoints: [{ minimum: 0, frames: 9 }, { minimum: 20.5, frames: 8 }] } }), /integer minimums/);
});

test("hireling gear keeps copy identity, rolls and socket holes through a file round trip", () => {
  const draft = {
    ...starter(),
    ownership: "stash" as const,
    mercenary: {
      variant: "Desert Mercenary|Def-Normal|2|1", level: 43, effectsEnabled: false,
      gear: {
        weapon: { id: "unique:The Gnasher", base: "hax", copyId: "gnasher-a", rolls: { "3:dmg%": 100 } },
        armor: { id: "runeword:Smoke", base: "que", fillers: ["r01", null, "r03"] },
      },
    },
  };
  const back = parseDocument(JSON.stringify(serializeDocument("Hired", draft)));
  assert.deepEqual(back.draft.mercenary, validateDraft(draft).mercenary);
  assert.deepEqual(back.draft.mercenary.gear.weapon, { id: "unique:The Gnasher", base: "hax", copyId: "gnasher-a", rolls: { "3:dmg%": 100 } });
  assert.deepEqual(back.draft.mercenary.gear.armor.fillers, ["r01", null, "r03"], "an empty socket is a hole, not a missing list");
  assert.equal(back.draft.mercenary.effectsEnabled, false);
  assert.ok(!("helm" in back.draft.mercenary.gear), "an unfilled slot stays unfilled");
  // Older documents carry no copy identity and must still load unchanged.
  const legacy = validateDraft({ ...starter(), mercenary: { variant: "x", level: 5, gear: { weapon: { id: "unique:The Gnasher", base: "hax" } } } });
  assert.deepEqual(legacy.mercenary.gear.weapon, { id: "unique:The Gnasher", base: "hax" });
  assert.throws(() => validateDraft({ ...starter(), mercenary: { variant: "x", level: 5, gear: { weapon: { id: "a", base: "b", copyId: 3 } } } }), /copyId/);
});

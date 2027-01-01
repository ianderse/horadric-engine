import { test } from "node:test";
import assert from "node:assert/strict";
import { possessionKey, type NormalizedItem } from "../src/offline-import.ts";
import { matchPossessions } from "../src/possession.ts";

const item = (over: Partial<NormalizedItem> & { location: string }): NormalizedItem => over;

test("possessionKey namespaces cells by panel, location and slot", () => {
  const inventory = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 3, positionY: 1 })];
  const stash = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 5, locationId: 0, positionX: 3, positionY: 1 })];
  assert.notEqual(possessionKey(inventory, 0), possessionKey(stash, 0), "inventory (3,1) and stash (3,1) are different possessions");
  const equipped = [item({ location: "ring1", id: "unique:x", base: "amethyst", panelId: 1, locationId: 1, equippedSlot: 6 })];
  const equippedOther = [item({ location: "ring2", id: "unique:x", base: "amethyst", panelId: 1, locationId: 1, equippedSlot: 7 })];
  assert.notEqual(possessionKey(equipped, 0), possessionKey(equippedOther, 0), "ring slots are distinct cells");
  const child = [item({ location: "inventory", id: "r01", base: "r01", panelId: 1, locationId: 6, socketParentKey: "p1:l1:s4" })];
  assert.match(possessionKey(child, 0), /l6:parent:p1:l1:s4/, "socketed children key by parent");
  // Content binding still applies inside a namespaced cell.
  const sameCellDifferentRolls = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 3, positionY: 1, rolls: { strength: 10 } })];
  assert.notEqual(possessionKey(inventory, 0), possessionKey(sameCellDifferentRolls, 0), "same cell, different rolls: different possession");
});

test("a moved item is a match, not a removal plus an addition", () => {
  const before = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 3, positionY: 1 })];
  const after = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 5, locationId: 0, positionX: 3, positionY: 1 })];
  const result = matchPossessions(before, after);
  assert.deepEqual(result.matches, [{ before: 0, after: 0, confidence: "strong" }]);
  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.added, []);
});

test("an unchanged item in the same cell is exact", () => {
  const entry = item({ location: "ring1", id: "unique:x", base: "amethyst", panelId: 1, locationId: 1, equippedSlot: 6 });
  assert.deepEqual(matchPossessions([entry], [entry]).matches, [{ before: 0, after: 0, confidence: "exact" }]);
});

test("different rolls are never the same possession", () => {
  const before = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 1, positionY: 1, rolls: { strength: 10 } })];
  const after = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 1, positionY: 1, rolls: { strength: 12 } })];
  const result = matchPossessions(before, after);
  assert.deepEqual(result.matches, []);
  assert.deepEqual(result.removed, [0]);
  assert.deepEqual(result.added, [0]);
});

test("identical copies at equidistant cells are ambiguous, never guessed", () => {
  const charm = (x: number) => item({ location: "inventory", id: "charm:small", base: "sc", panelId: 1, locationId: 0, positionX: x, positionY: 0, rolls: { life: 5 } });
  // Both assignments cost 4 grid steps: (1->3, 2->4) and (1->4, 2->3).
  const result = matchPossessions([charm(1), charm(2)], [charm(3), charm(4)]);
  assert.equal(result.matches.length, 2);
  assert.ok(result.matches.every((m) => m.confidence === "ambiguous"), "equidistant identical charms cannot be told apart");
  assert.deepEqual(result.matches[0].candidates, [0, 1]);
  // Preserving cells is NOT ambiguous: position breaks the tie.
  const preserved = matchPossessions([charm(1), charm(2)], [charm(2), charm(1)]);
  assert.deepEqual(preserved.matches, [
    { before: 0, after: 1, confidence: "exact" },
    { before: 1, after: 0, confidence: "exact" },
  ]);
});

test("matching is order-independent", () => {
  const a = item({ location: "inventory", id: "unique:a", base: "amethyst", panelId: 1, locationId: 0, positionX: 1, positionY: 1 });
  const b = item({ location: "inventory", id: "unique:b", base: "ruby", panelId: 1, locationId: 0, positionX: 2, positionY: 1 });
  const forward = matchPossessions([a, b], [a, b]);
  const shuffled = matchPossessions([b, a], [b, a]);
  assert.deepEqual(forward.matches.map((m) => [m.before, m.after]).sort(), [[0, 0], [1, 1]]);
  assert.deepEqual(shuffled.matches.map((m) => [m.before, m.after]).sort(), [[0, 0], [1, 1]]);
});

test("the ledger overrides inference", () => {
  const charm = (x: number) => item({ location: "inventory", id: "charm:small", base: "sc", panelId: 1, locationId: 0, positionX: x, positionY: 0, rolls: { life: 5 } });
  const before = [charm(1), charm(2)];
  const after = [charm(2), charm(1)];
  const result = matchPossessions(before, after, new Map([[0, 1], [1, 0]]));
  assert.deepEqual(result.matches, [
    { before: 0, after: 1, confidence: "exact" },
    { before: 1, after: 0, confidence: "exact" },
  ]);
});

test("one item moving to either of two equally plausible cells is ambiguous", () => {
  const charm = (x: number) => item({ location: "inventory", id: "charm:small", base: "sc", panelId: 1, locationId: 0, positionX: x, positionY: 0, rolls: { life: 5 } });
  const result = matchPossessions([charm(1)], [charm(0), charm(2)]);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].confidence, "ambiguous", "both cells cost 1; the matcher must not pick one");
  assert.deepEqual(result.matches[0].candidates, [0, 1]);
  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.added, []);
});

test("a stationary item stays exact while a tied pair is ambiguous", () => {
  const charm = (x: number, y: number) => item({ location: "inventory", id: "charm:small", base: "sc", panelId: 1, locationId: 0, positionX: x, positionY: y, rolls: { life: 5 } });
  const result = matchPossessions(
    [charm(5, 5), charm(0, 0), charm(2, 0)],
    [charm(5, 5), charm(1, 0), charm(1, 2)],
  );
  assert.deepEqual(result.matches[0], { before: 0, after: 0, confidence: "exact" }, "stationary item is settled");
  assert.equal(result.matches[1].confidence, "ambiguous");
  assert.equal(result.matches[2].confidence, "ambiguous");
  assert.deepEqual(result.matches[1].candidates, [1, 2]);
  assert.deepEqual(result.matches[2].candidates, [1, 2]);
  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.added, []);
});

test("a ledger entry linking different fingerprints is ignored", () => {
  const before = [item({ location: "inventory", id: "charm:small", base: "sc", panelId: 1, locationId: 0, positionX: 1, positionY: 0, rolls: { life: 5 } })];
  const after = [item({ location: "inventory", id: "charm:small", base: "sc", panelId: 1, locationId: 0, positionX: 1, positionY: 0, rolls: { life: 6 } })];
  const result = matchPossessions(before, after, new Map([[0, 0]]));
  assert.deepEqual(result.matches, [], "different rolls are never the same possession");
  assert.deepEqual(result.removed, [0]);
  assert.deepEqual(result.added, [0]);
});

test("one before item matches at most one after item", () => {
  const before = [item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 1, positionY: 1 })];
  const after = [
    item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 1, positionY: 1 }),
    item({ location: "inventory", id: "unique:x", base: "amethyst", panelId: 1, locationId: 0, positionX: 2, positionY: 1 }),
  ];
  const result = matchPossessions(before, after);
  assert.equal(result.matches.length, 1);
  assert.deepEqual(result.added, [1]);
});

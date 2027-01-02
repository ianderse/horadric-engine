import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { mapNormalizedCharacter, planImport, possessionKey, type NormalizedCharacter } from "../src/offline-import.ts";
import { Library, MemoryBackend } from "../web/library.js";
import { cancelImport, commitImport } from "../web/offline-import.js";
import { parseDocument, serializeDocument } from "../web/builddoc.js";
import { Stock, stashToInventory } from "../src/inventory.ts";
import { FULL_TIER_IDS } from "../src/quest-rewards.ts";

const svc = new Service();
const items = svc.items;

type DraftShape = {
  level: number; ranks: Record<string, number>; questsDone: boolean; skill: string;
  equipment: Record<string, { id: string; rolls?: Record<string, number>; fillers?: (string | null)[] }>;
  inventory: { items: string[]; runes: string[] };
};
const d = (draft: Record<string, unknown> | null) => draft as unknown as DraftShape;
// Pool order: weapon set 0, weapon set 1, then inventory.
const poolOf = (c: NormalizedCharacter) => [...c.weaponSets[0], ...c.weaponSets[1], ...c.inventory];
const keyOf = (c: NormalizedCharacter, i: number) => possessionKey(poolOf(c), i);
const select = (c: NormalizedCharacter, ...indexes: number[]) => indexes.map((i) => ({ key: keyOf(c, i) }));

// Attested claimed observations for a set of reward ids, one per slot.
function claimedTier(ids: string[], start = 0) {
  return ids.map((id, i) => ({ slot: start + i, state: "claimed" as const, rewards: [id], evidence: "attested" as const }));
}
// A synthetic normalized record, clearly labelled: it exercises the mapping
// only and proves nothing about binary save decoding.
function character(overrides: Partial<NormalizedCharacter> = {}): NormalizedCharacter {
  return {
    digest: "synthetic-digest-1",
    name: "Test Hero",
    class: "Sorceress",
    level: 30,
    difficulty: "normal",
    hardRanks: { "Fire Ball": 12, "Fire Bolt": 1 },
    skillsDecodable: true,
    attributes: { strength: 20, dexterity: 25, vitality: 120, energy: 30 },
    unallocatedAttributes: 5,
    unspentSkillPoints: 2,
    questStates: {
      normal: claimedTier([...FULL_TIER_IDS]),
      nightmare: [], hell: [],
    },
    activeWeaponSet: 0,
    weaponSets: {
      0: [
        { location: "gloves", id: "unique:Magefist", base: "tgl", rolls: { "6:ac%": 25 } },
        { location: "ring1", id: "unique:Nagelring", base: "rin" },
      ],
      1: [{ location: "weapon", id: "unique:Blade of Ali Baba", base: "9fc", sockets: ["r01", "r02", "r03"] }],
    },
    inventory: [
      { location: "inventory", isRune: true, code: "r01", quantity: 3 },
      { key: "inv-1", location: "inventory", id: "unique:Magefist", base: "tgl" },
      { key: "inv-2", location: "inventory", id: "unique:Magefist", base: "tgl" },
      { location: "inventory", id: "unique:Does Not Exist", name: "Phantom Ring" },
    ],
    ...overrides,
  };
}

test("stash copy ids are cell-based: stable per possession, distinct per copy", () => {
  const twoCopies = character({
    weaponSets: { 0: [], 1: [] },
    inventory: [
      { location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 2, positionY: 1 },
      { location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 3, positionY: 1 },
    ],
  });
  const first = planImport(items, twoCopies, { stashSelection: select(twoCopies, 0, 1) });
  assert.equal(first.stashAdditions.length, 2);
  assert.notEqual(first.stashAdditions[0].id, first.stashAdditions[1].id,
    "identical copies in different cells get distinct ids");
  // Reordering the pool must not reassign ids: the third copy stays
  // distinct from both held copies instead of colliding with one.
  // The new copy comes first: pool-order ranks would hand it a held
  // id and commitImport would silently skip it.
  const reordered = character({
    weaponSets: { 0: [], 1: [] },
    inventory: [
      { location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 4, positionY: 1 },
      { location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 3, positionY: 1 },
      { location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 2, positionY: 1 },
    ],
  });
  const second = planImport(items, reordered, { stashSelection: select(reordered, 0, 1, 2) });
  assert.equal(second.stashAdditions.length, 3);
  const held = new Set(first.stashAdditions.map((a) => a.id));
  assert.equal(second.stashAdditions.filter((a) => held.has(a.id)).length, 2,
    "the two held copies keep their ids after reordering");
  assert.equal(second.stashAdditions.filter((a) => !held.has(a.id)).length, 1,
    "the genuinely new third copy gets a fresh id");
});

test("previousPool skips possessions already transferred from a prior save", () => {
  const previous = character({
    weaponSets: { 0: [], 1: [] },
    inventory: [{ location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 1, positionY: 1 }],
  });
  const revised = character({
    digest: "synthetic-digest-2",
    weaponSets: { 0: [], 1: [] },
    inventory: [{ location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 4, positionY: 3 }],
  });
  const plan = planImport(items, revised, {
    stashSelection: select(revised, 0),
    previousPool: [...revised.weaponSets[0], ...revised.weaponSets[1], ...previous.inventory],
  });
  assert.equal(plan.stashAdditions.length, 0, "the moved possession was already transferred");
  assert.ok(plan.report.omissions.some((o) => o.includes("already imported")));
});

test("operation id distinguishes primary skill and projection choices", () => {
  const base = character();
  const strike = planImport(items, base, { primarySkill: "Critical Strike" });
  const dodge = planImport(items, base, { primarySkill: "Dodge" });
  assert.notEqual(strike.operationId, dodge.operationId, "different primary skills are different imports");
  const projected = planImport(items, character({ level: 100 }), { level99Projection: true });
  const unprojected = planImport(items, character({ level: 100 }), { level99Projection: false });
  assert.notEqual(projected.operationId, unprojected.operationId);
  assert.equal(planImport(items, base, { primarySkill: "Critical Strike" }).operationId, strike.operationId, "identical choices reuse the operation");
});

test("only transferred possessions are remembered: unselected items import later", () => {
  const transferred = character({
    weaponSets: { 0: [], 1: [] },
    inventory: [{ location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 1, positionY: 1 }],
  });
  // First import transferred only Magefist; the stash also held a
  // second item the player left unselected.
  const revised = character({
    digest: "synthetic-digest-3",
    weaponSets: { 0: [], 1: [] },
    inventory: [
      { location: "inventory", id: "unique:Magefist", base: "tgl", panelId: 5, locationId: 0, positionX: 1, positionY: 1 },
      { location: "inventory", id: "unique:Nagelring", base: "rin", panelId: 5, locationId: 0, positionX: 2, positionY: 1 },
    ],
  });
  const plan = planImport(items, revised, {
    stashSelection: select(revised, 0, 1),
    previousPool: [...transferred.weaponSets[0], ...transferred.weaponSets[1], ...transferred.inventory],
  });
  assert.equal(plan.stashAdditions.length, 1, "the unselected item still transfers on re-import");
  assert.equal(plan.stashAdditions[0].name, "Nagelring");
  assert.equal(plan.stashAdditions[0].base, "rin");
  assert.ok(plan.report.omissions.some((o) => o.includes("unique:Magefist") && o.includes("already imported")));
});

test("hard ranks are preserved verbatim, gear bonuses never enter the draft", () => {
  const { draft, report } = mapNormalizedCharacter(items, character());
  assert.equal(report.level, 30);
  assert.equal(d(draft).ranks["Fire Ball"], 12, "a gear-boosted Fire Ball keeps its hard rank of 12");
  assert.equal(d(draft).ranks["Fire Bolt"], 1);
  assert.equal(d(draft).skill, "", "no primary is auto-chosen");
  assert.equal(report.unresolved, null);
});

test("level 100 is preserved and unresolved until explicitly projected", () => {
  const high = character({ level: 100, hardRanks: { "Fire Ball": 30, "Fire Bolt": 20, Warmth: 20, Teleport: 20, Nova: 20 } });
  const refused = mapNormalizedCharacter(items, high);
  assert.equal(refused.draft, null);
  assert.match(refused.report.unresolved!, /Level 100/);
  assert.equal(refused.report.level, 100);
  const projected = mapNormalizedCharacter(items, high, { level99Projection: true });
  assert.equal(d(projected.draft).level, 99);
  assert.equal(d(projected.draft).ranks["Fire Ball"], 30, "projection never trims ranks");
  assert.equal(projected.report.level99Projection, true);
  assert.deepEqual(projected.report.overspend, { spent: 110, budget: 102 }, "overspend stays visible");
});

test("partial quest rewards map to an explicit profile with the discrepancy named", () => {
  const partial = character({ questStates: { normal: claimedTier(["skill-1", "skill-2"]), nightmare: [], hell: [] } });
  const { draft, report } = mapNormalizedCharacter(items, partial);
  assert.equal(d(draft).questsDone, false);
  assert.deepEqual((draft as Record<string, unknown>).questRewards, { mode: "explicit", earned: { normal: ["skill-1", "skill-2"] } });
  assert.match(report.questDiscrepancy!, /2 quest skill points are earned/);
  assert.equal(report.questReview.tiers[0].claimed, 2);
  const full = mapNormalizedCharacter(items, character());
  assert.equal(d(full.draft).questsDone, true);
  assert.equal((full.draft as Record<string, unknown>).questRewards, undefined);
  assert.equal(full.report.questDiscrepancy, null);
});

test("the no-quest choice credits nothing even when the record attests rewards", () => {
  const partial = character({ questStates: { normal: claimedTier(["skill-1", "skill-2"]), nightmare: [], hell: [] } });
  // Without a choice, the mapper carries attested credit into the draft.
  const untouched = mapNormalizedCharacter(items, partial);
  assert.deepEqual((untouched.draft as Record<string, unknown>).questRewards, { mode: "explicit", earned: { normal: ["skill-1", "skill-2"] } });
  assert.equal(untouched.report.budgets!.skill!.projectedTotal, 31, "level 30: 29 + 2 attested skill points");
  // The player's explicit "none" choice overrides it: budget is level - 1 only.
  const none = mapNormalizedCharacter(items, partial, { questAssumption: "none" });
  assert.equal((none.draft as Record<string, unknown>).questRewards, undefined);
  assert.equal((none.draft as Record<string, unknown>).questsDone, false);
  assert.match(none.report.questDiscrepancy!, /chose no quest credit/);
  assert.equal(none.report.budgets!.skill!.projectedTotal, 29);
});

test("unattested states never credit, even when they look like rewards", () => {
  const noisy = character({
    questStates: {
      normal: [
        { slot: 0, state: "unknown", rewards: ["skill-1", "attribute-points", "max-life", "all-resistances"], evidence: "unverified" },
        { slot: 1, state: "claimed", rewards: ["skill-1"], evidence: "corroborated" },
        { slot: 2, state: "incomplete", rewards: [], evidence: "corroborated" },
      ],
      nightmare: [], hell: [],
    },
  });
  const { draft, report } = mapNormalizedCharacter(items, noisy);
  assert.equal(d(draft).questsDone, false);
  assert.equal((draft as Record<string, unknown>).questRewards, undefined);
  assert.match(report.questDiscrepancy!, /No quest reward is attested/);
});

test("quest budget matches the engine when questsDone is false", () => {
  // Level 12 with 12 hard points and no quest rewards: the mapper must flag
  // overspend against level - 1, exactly as the engine would refuse it.
  const bare = character({ level: 12, hardRanks: { "Fire Ball": 12 }, questStates: { normal: [], nightmare: [], hell: [] } });
  const { report } = mapNormalizedCharacter(items, bare);
  assert.deepEqual(report.overspend, { spent: 12, budget: 11 });
  const funded = character({ level: 12, hardRanks: { "Fire Ball": 12 } });
  assert.equal(mapNormalizedCharacter(items, funded).report.overspend, null);
});

test("attributes and unspent points are reported as facts, never invented stats", () => {
  const { draft, report } = mapNormalizedCharacter(items, character());
  assert.deepEqual(report.attributes, { strength: 20, dexterity: 25, vitality: 120, energy: 30 });
  assert.equal(report.unallocatedAttributes, 5);
  assert.equal(report.unspentSkillPoints, 2);
  assert.ok(!("extraStats" in draft!), "no compensating stats are manufactured");
  assert.match(report.defaults.join(" "), /spareStats is the planner default/);
});

test("the active weapon set is equipped and the other is reported, not merged", () => {
  const { draft, report } = mapNormalizedCharacter(items, character());
  assert.equal(d(draft).equipment.gloves.id, "unique:Magefist");
  assert.deepEqual(d(draft).equipment.gloves.rolls, { "6:ac%": 25 });
  assert.equal(d(draft).equipment.weapon, undefined);
  assert.equal(report.alternateWeaponSet, 1);
  const switched = mapNormalizedCharacter(items, character(), { selectedWeaponSet: 1 });
  assert.equal(d(switched.draft).equipment.weapon.id, "unique:Blade of Ali Baba");
  assert.equal(d(switched.draft).equipment.gloves, undefined);
});

test("unknown items and bad socket counts become omissions, never substitutes", () => {
  const { draft, report } = mapNormalizedCharacter(items, character());
  assert.match(report.omissions.join(" "), /Phantom Ring.*no planner identity/);
  // Inventory runes are emitted by name, as the engine resolves them.
  assert.deepEqual(d(draft).inventory.runes, ["El Rune", "El Rune", "El Rune"]);
  assert.ok(d(draft).inventory.items.includes("Magefist"), "duplicates are preserved");
  const badSockets = character({
    weaponSets: { 0: [{ location: "gloves", id: "unique:Magefist", base: "tgl", sockets: ["r01", "r02"] }], 1: [] },
  });
  const out = mapNormalizedCharacter(items, badSockets);
  assert.match(out.report.omissions.join(" "), /socket contents do not match/);
  assert.equal(d(out.draft).equipment.gloves.fillers, undefined);
});

test("the complete mapped draft is accepted by the real engine", async () => {
  // Level 50: the fixture's Nagelring requires 43. Equipment and inventory
  // are evaluated together, exactly as /inspect receives them: the draft's
  // inventory restricts evaluation to owned items, so equipped gear must
  // be listed there.
  const { draft } = mapNormalizedCharacter(items, character({ level: 50 }));
  const shape = draft as unknown as {
    equipment: Record<string, { id: string; base: string; rolls?: Record<string, number>; fillers?: (string | null)[] }>;
    inventory: { items: string[]; runes: string[]; runewords?: { name: string; base: string }[] };
    ranks: Record<string, number>;
  };
  assert.ok(shape.inventory.items.includes("Magefist"), "equipped gear is owned");
  assert.ok(shape.inventory.items.includes("Nagelring"), "equipped gear is owned");
  assert.doesNotThrow(() => svc.evaluate({
    class: "Sorceress", level: 50, difficulty: "normal", questsDone: true, roll: "avg",
    skill: "Fire Ball", exactGear: shape.equipment as never, inventory: shape.inventory,
    skillPoints: shape.ranks, restarts: 0,
  }));
  assert.doesNotThrow(() => new Stock(shape.inventory, items, (n: string) => svc.optimizer.runeNumber(n)));
});

test("quest credit is cumulative across difficulties", () => {
  const nightmare = character({ difficulty: "nightmare", questStates: { normal: claimedTier([...FULL_TIER_IDS]), nightmare: claimedTier([...FULL_TIER_IDS], 10), hell: [] } });
  assert.equal(d(mapNormalizedCharacter(items, nightmare).draft).questsDone, true, "full Normal + full Nightmare");
  const hell = character({ difficulty: "hell", questStates: { normal: claimedTier([...FULL_TIER_IDS]), nightmare: claimedTier([...FULL_TIER_IDS], 10), hell: claimedTier([...FULL_TIER_IDS], 20) } });
  assert.equal(d(mapNormalizedCharacter(items, hell).draft).questsDone, true, "full credit through Hell");
  const short = character({
    difficulty: "hell",
    questStates: {
      normal: claimedTier([...FULL_TIER_IDS]),
      nightmare: claimedTier([...FULL_TIER_IDS], 10),
      hell: claimedTier([...FULL_TIER_IDS].slice(0, 6), 20), // missing the resistance reward
    },
  });
  const out = mapNormalizedCharacter(items, short);
  assert.equal(d(out.draft).questsDone, false);
  assert.deepEqual((out.draft as Record<string, unknown>).questRewards, { mode: "explicit", earned: { normal: [...FULL_TIER_IDS], nightmare: [...FULL_TIER_IDS], hell: [...FULL_TIER_IDS].slice(0, 6) } });
  // A duplicate reward identity in one difficulty does not grant credit twice.
  const dup = character({
    difficulty: "normal",
    questStates: { normal: [...claimedTier(["skill-1"]), { slot: 9, state: "claimed" as const, rewards: ["skill-1"], evidence: "attested" as const }], nightmare: [], hell: [] },
  });
  const dupOut = mapNormalizedCharacter(items, dup);
  assert.deepEqual((dupOut.draft as Record<string, unknown>).questRewards, { mode: "explicit", earned: { normal: ["skill-1"] } });
  assert.match(dupOut.report.omissions.join(" "), /duplicate normal reward skill-1/);
});

test("stash transfers validate rolls and bind identity to content", async () => {
  const bad = character({
    inventory: [{ key: "cell-a", location: "inventory", id: "unique:Magefist", base: "tgl", rolls: { "1:mag%": 65, "6:ac%": 25 } }],
  });
  const planned = planImport(items, bad, { stashSelection: select(bad, 3) });
  assert.equal(planned.stashAdditions.length, 1);
  assert.deepEqual(planned.stashAdditions[0].rolls, { "6:ac%": 25 }, "invalid roll is dropped, valid roll survives");
  assert.match(planned.report.omissions.join(" "), /roll override "1:mag%" was not transferred/);
  // Same cell, different item: a different possession, never an overwrite.
  const first = character({ inventory: [{ key: "cell-a", location: "inventory", id: "unique:Magefist", base: "tgl" }] });
  const second = character({ digest: "synthetic-digest-11", inventory: [{ key: "cell-a", location: "inventory", id: "unique:Nagelring", base: "rin" }] });
  const p1 = planImport(items, first, { stashSelection: select(first, 3) });
  const p2 = planImport(items, second, { stashSelection: select(second, 3) });
  assert.notEqual(p1.stashAdditions[0].id, p2.stashAdditions[0].id);
  const { library } = await seededLibrary();
  await commitImport(library, planned, { dataRevision: "f47a440" });
  const validated = stashToInventory(await library.loadStash(), items, n => svc.optimizer.runeNumber(n));
  assert.deepEqual(validated.copies![0].rolls, { "6:ac%": 25 });
  const { library: changed } = await seededLibrary();
  await commitImport(changed, p1, { dataRevision: "f47a440" });
  await commitImport(changed, p2, { dataRevision: "f47a440" });
  assert.deepEqual((await changed.loadStash()).copies.map((c: { name: string }) => c.name).sort(), ["Magefist", "Nagelring"]);
});

test("transferred stash copies evaluate through stashToInventory", async () => {
  const { library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: select(character(), 4) });
  await commitImport(library, plan, { dataRevision: "f47a440" });
  const stash = await library.loadStash();
  assert.doesNotThrow(() => stashToInventory(stash, items, (n: string) => svc.optimizer.runeNumber(n)));
});

test("invalid rolls and rune codes are dropped, not passed to the engine", () => {
  const bad = character({
    weaponSets: { 0: [{ location: "gloves", id: "unique:Magefist", base: "tgl", rolls: { "1:mag%": 65, "6:ac%": 99 } }], 1: [] },
    inventory: [{ location: "inventory", isRune: true, code: "r99", quantity: 1 }],
  });
  const { draft, report } = mapNormalizedCharacter(items, bad);
  assert.equal(d(draft).equipment.gloves.rolls, undefined, "both rolls are engine-invalid");
  assert.deepEqual(d(draft).inventory?.runes ?? [], []);
  assert.match(report.omissions.join(" "), /roll override "1:mag%"/);
  assert.match(report.omissions.join(" "), /roll override "6:ac%"/);
  assert.match(report.omissions.join(" "), /inventory rune r99: not a known rune/);
});

test("planning transfers each possession once, by key, with sockets intact", () => {
  const a = planImport(items, character(), { stashSelection: [...select(character(), 4), ...select(character(), 4), ...select(character(), 5)] });
  assert.equal(a.stashAdditions.length, 2, "two identical copies in different cells transfer separately");
  assert.notEqual(a.stashAdditions[0].id, a.stashAdditions[1].id);
  const weapon = planImport(items, character(), { selectedWeaponSet: 1, stashSelection: [{ key: possessionKey([...character().weaponSets[0], ...character().weaponSets[1], ...character().inventory], 2) }] });
  assert.deepEqual(weapon.stashAdditions[0].fillers, ["r01", "r02", "r03"], "installed runes survive the transfer");
  const missing = planImport(items, character(), { stashSelection: [{ key: "no-such-possession" }] });
  assert.equal(missing.stashAdditions.length, 0);
  assert.match(missing.report.omissions.join(" "), /does not exist/);
  const unknown = planImport(items, character(), { stashSelection: [{ key: possessionKey([...character().weaponSets[0], ...character().weaponSets[1], ...character().inventory], 6) }] });
  assert.equal(unknown.stashAdditions.length, 0, "unknown items are never transferred as phantoms");
});

test("planning dedupes selections and derives a stable operation id", () => {
  const selection = select(character(), 4);
  const a = planImport(items, character(), { stashSelection: selection });
  const b = planImport(items, character(), { stashSelection: selection });
  assert.equal(a.operationId, b.operationId);
  assert.equal(a.stashAdditions.length, 1);
  const changed = planImport(items, character({ digest: "synthetic-digest-2" }), { stashSelection: selection });
  assert.notEqual(changed.operationId, a.operationId);
  assert.equal(changed.stashAdditions[0].id, a.stashAdditions[0].id, "stash identity follows the possession, not the digest");
});

async function seededLibrary() {
  const backend = new MemoryBackend();
  const library = new Library(backend);
  return { backend, library };
}

test("commit creates the build, stash additions and receipt atomically", async () => {
  const { library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: select(character(), 4) });
  const result = await commitImport(library, plan, { dataRevision: "f47a440" });
  assert.equal(result.status, "created");
  const stored = await library.load(result.record.id);
  assert.equal(stored!.document.draft.level, 30);
  assert.equal(stored!.document.draft.ranks["Fire Ball"], 12);
  const stash = await library.loadStash();
  assert.equal(stash.copies.length, 1);
  assert.equal(stash.copies[0].name, "Magefist");
  const receipt = await library.backend.get("meta", `import-receipt:${plan.operationId}`);
  assert.equal(receipt.recordId, result.record.id);
  assert.ok(!("digest" in stored!.document), "receipts and digests stay out of the build document");
  const active = await library.loadActive();
  assert.equal(active!.id, result.record.id, "the imported build becomes the active build");
});

test("duplicate confirmation returns the prior result without duplicating", async () => {
  const { library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: select(character(), 4) });
  const first = await commitImport(library, plan, { dataRevision: "f47a440" });
  const second = await commitImport(library, plan, { dataRevision: "f47a440" });
  assert.equal(first.status, "created");
  assert.deepEqual(second, { status: "duplicate", recordId: first.record.id });
  assert.equal((await library.list()).length, 1);
  assert.equal((await library.loadStash()).copies.length, 1);
});

test("concurrent confirmations of one operation commit exactly once", async () => {
  const { library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: select(character(), 4, 5) });
  const [a, b] = await Promise.all([
    commitImport(library, plan, { dataRevision: "f47a440" }),
    commitImport(library, plan, { dataRevision: "f47a440" }),
  ]);
  // Both callers observe the single creation; neither sees a conflict.
  assert.equal(a.status, "created");
  assert.equal(b.status, "created");
  assert.equal(b.record.id, a.record.id);
  assert.equal((await library.list()).length, 1);
  assert.equal((await library.loadStash()).copies.length, 2);
});

test("cancel writes nothing, and a stale stash revision conflicts safely", async () => {
  const { library } = await seededLibrary();
  assert.deepEqual(cancelImport(), { status: "cancelled" });
  assert.equal((await library.list()).length, 0);
  const plan = planImport(items, character(), { stashSelection: select(character(), 4) });
  await assert.rejects(() => commitImport(library, plan, { dataRevision: "f47a440", stashRevision: 7 }), /Revision conflict/);
  assert.equal((await library.list()).length, 0, "a conflict leaves no partial build");
  assert.equal(await library.loadStash(), undefined);
});

test("a failed write rolls back the whole import", async () => {
  const { backend, library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: select(character(), 4) });
  backend.failNext = true;
  await assert.rejects(() => commitImport(library, plan, { dataRevision: "f47a440" }), /Storage quota exceeded/);
  assert.equal((await library.list()).length, 0);
  assert.equal(await library.loadStash(), undefined);
  assert.equal(await backend.get("meta", `import-receipt:${plan.operationId}`), undefined);
  assert.equal(await library.loadActive(), null, "a failed import leaves the active pointer unset");
  // The same plan still commits cleanly afterwards.
  assert.equal((await commitImport(library, plan, { dataRevision: "f47a440" })).status, "created");
});

test("a changed record imports as a new build, and the result round-trips", async () => {
  const { library } = await seededLibrary();
  await commitImport(library, planImport(items, character()), { dataRevision: "f47a440" });
  const changed = await commitImport(library, planImport(items, character({ digest: "synthetic-digest-9", level: 31 })), { dataRevision: "f47a440" });
  assert.equal(changed.status, "created");
  assert.equal((await library.list()).length, 2);
  const reopened = parseDocument(JSON.stringify(serializeDocument(changed.record.name, changed.record.document.draft, "f47a440")));
  assert.equal(reopened.draft.level, 31);
  assert.equal(reopened.draft.ranks["Fire Ball"], 12);
});

test("re-importing a changed save does not duplicate transferred possessions", async () => {
  const { library } = await seededLibrary();
  await commitImport(library, planImport(items, character(), { stashSelection: select(character(), 4) }), { dataRevision: "f47a440" });
  const again = await commitImport(library, planImport(items, character({ digest: "synthetic-digest-10" }), { stashSelection: select(character({ digest: "synthetic-digest-10" }), 4) }), { dataRevision: "f47a440" });
  assert.equal(again.status, "created", "the changed save still creates its own build");
  assert.equal((await library.loadStash()).copies.length, 1, "the same possession is not duplicated in the stash");
});

test("imported private copies keep installed fillers and runewords through HTTP replay and reload", async t => {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const server = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => server.kill());
  const [line] = await once(server.stdout, "data");
  const root = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const inspect = async (draft: unknown) => (await fetch(root + "/inspect", {
    method: "POST", headers: { origin: root, "Content-Type": "application/json" }, body: JSON.stringify(draft),
  })).json();
  const { library } = await seededLibrary();
  for (const difficulty of ["normal", "nightmare", "hell"] as const) {
    const plan = planImport(items, character({ digest: difficulty, level: 50, difficulty,
      questStates: { normal: claimedTier([...FULL_TIER_IDS]), nightmare: claimedTier([...FULL_TIER_IDS], 10), hell: claimedTier([...FULL_TIER_IDS], 20) },
    }), { primarySkill: "Fire Ball" });
    await commitImport(library, plan, { dataRevision: "f47a440" });
    const draft = (await library.loadActive())!.document.draft;
    assert.equal(draft.questsDone, true);
    const response = await inspect(draft);
    assert.equal(response.result?.feasible, true, response.error);
  }
  const socketed = character({ digest: "socketed", level: 70, weaponSets: { 0: [
    { location: "armor", id: "unique:Spirit Forge", base: "xng", sockets: ["r09", null] },
  ], 1: [] }, inventory: [{ location: "inventory", id: "runeword:Lore", base: "cap" }] });
  const plan = planImport(items, socketed, { primarySkill: "Fire Ball" });
  await commitImport(library, plan, { dataRevision: "f47a440" });
  const record = (await library.loadActive())!;
  const stored = parseDocument(JSON.stringify(serializeDocument(record.name, record.document.draft, "f47a440"))).draft;
  assert.deepEqual(stored.inventory?.runewords, [{ name: "Lore", base: "cap" }]);
  assert.deepEqual(stored.inventory?.runes ?? [], [], "the installed Ort cannot be crafted with");
  const response = await inspect(stored);
  assert.equal(response.result?.feasible, true, response.error);
  const swap = await inspect({ ...stored, equipment: { helm: { id: "runeword:Lore", base: "cap" } } });
  assert.equal(swap.result?.feasible, true, swap.error);
});

test("stash identity ignores roll order and rejects invalid bases before saving", () => {
  const gear = { key: "cell", location: "inventory", id: "unique:Magefist", base: "tgl" };
  const first = { ...gear, rolls: { a: 1, b: 2 } };
  const reordered = { ...gear, rolls: { b: 2, a: 1 } };
  assert.equal(possessionKey([first], 0), possessionKey([reordered], 0));
  const broken = character({ inventory: [{ ...gear, base: "cap" },
    { location: "inventory", id: "runeword:Lore", base: "tgl" }] });
  const plan = planImport(items, broken, { stashSelection: select(broken, 3, 4) });
  assert.deepEqual(plan.stashAdditions, []);
  assert.match(plan.report.omissions.join(" "), /catalog base/);
  assert.match(plan.report.omissions.join(" "), /Lore cannot use base/);
});

test("an installed Ort cannot become a loose rune when replacing imported gear", () => {
  const imported = character({ level: 70, weaponSets: { 0: [
    { location: "armor", id: "unique:Spirit Forge", base: "xng", sockets: ["r09", null] },
  ], 1: [] }, inventory: [{ location: "inventory", isRune: true, code: "r12" }] });
  const { draft } = mapNormalizedCharacter(items, imported);
  const inventory = { ...d(draft).inventory, bases: [{ code: "cap", sockets: 2 }] };
  const craft = (runes: string[]) => svc.optimizer.validateEquipment("Sorceress", 70, "avg",
    { helm: { id: "runeword:Lore", base: "cap" } }, { ...inventory, runes });
  assert.throws(() => craft(inventory.runes), /Invalid item or base|Insufficient inventory/);
  assert.doesNotThrow(() => craft([...inventory.runes, "Ort Rune"]));
});

test("an unreadable or invalid reward profile is refused, never silently zeroed", () => {
  const fresh = character({ questStates: { normal: [], nightmare: [], hell: [] } });
  const cases: [string, RegExp][] = [
    ["{not json", /not readable JSON/],
    ['["skill-1"]', /must map difficulties/],
    ['{"eternal":["skill-1"]}', /unknown difficulty "eternal"/],
    ['{"normal":["skill-1","skill-1"]}', /invalid/],
    ['{"normal":["izual"]}', /invalid/],
    ['{"normal":"skill-1"}', /must be a list/],
  ];
  for (const [value, expected] of cases) {
    const { draft, report } = mapNormalizedCharacter(items, fresh, { questAssumption: value });
    assert.equal(draft, null, `${value} must not produce a build`);
    assert.match(report.unresolved ?? "", expected, value);
    assert.match(report.unresolved ?? "", /No build was created/, value);
  }
});

test("equal reward credit is one import however it was written", () => {
  const fresh = character({ questStates: { normal: [], nightmare: [], hell: [] } });
  const forward = planImport(items, fresh, { questAssumption: '{"normal":["skill-1","skill-2"]}' });
  const reversed = planImport(items, fresh, { questAssumption: '{"normal":["skill-2","skill-1"]}' });
  const scattered = planImport(items, fresh, { questAssumption: '{"hell":["skill-2"],"normal":["skill-1"]}' });
  const none = planImport(items, fresh, {});
  assert.equal(forward.operationId, reversed.operationId, "id order must not change the receipt");
  assert.notEqual(forward.operationId, scattered.operationId, "different tiers are different credit");
  assert.notEqual(forward.operationId, none.operationId, "credit differs from no credit");
  // Level 30 with two earned skill points: 29 + 2.
  assert.equal(forward.report.budgets?.skill!.projectedTotal, 31);
  assert.equal(none.report.budgets?.skill!.projectedTotal, 29);
});

test("the review reconciles both point pools against the loaded tables", () => {
  // Expected values come from the charstats rows read back through the
  // loader, not from the mapper: a fresh level-42 Barbarian has base
  // attributes, 41 skill points and 205 attribute points with no credit.
  const base = svc.data.table("charstats").find((r) => r.class === "Barbarian")!;
  const perLevel = Number(base.StatPerLevel);
  const level = 42;
  const record = character({
    class: "Barbarian", level, difficulty: "normal", hardRanks: {},
    unspentSkillPoints: level - 1,
    unallocatedAttributes: (level - 1) * perLevel,
    attributes: {
      strength: Number(base.str), dexterity: Number(base.dex),
      vitality: Number(base.vit), energy: Number(base.int),
    },
    questStates: { normal: [], nightmare: [], hell: [] },
  });
  const plain = mapNormalizedCharacter(items, record).report.budgets!;
  assert.deepEqual(plain.skill, { sourceSpent: 0, sourceUnspent: 41, sourceTotal: 41, projectedTotal: 41, difference: 0 });
  assert.equal(plain.attribute.sourceSpent, 0);
  assert.equal(plain.attribute.sourceTotal, 205);
  assert.equal(plain.attribute.projectedTotal, 205);
  assert.equal(plain.attribute.difference, 0);
  assert.match(plain.explanation, /match the projected budget exactly/);

  const credited = mapNormalizedCharacter(items, record, { questAssumption: "legacy-all" }).report.budgets!;
  assert.equal(credited.skill!.projectedTotal, 45); // 41 + one tier of four points
  assert.equal(credited.skill!.difference, -4);
  assert.equal(credited.attribute.projectedTotal, 210); // 205 + one tier of five
  assert.equal(credited.attribute.difference, -5);
  assert.match(credited.explanation, /grants 4 more skill point/);
  assert.match(credited.explanation, /grants 5 more attribute point/);

  // A save that accounts for more than the model grants is reported as such.
  const spent = mapNormalizedCharacter(items, {
    ...record,
    attributes: {
      strength: Number(base.str) + 10, dexterity: Number(base.dex),
      vitality: Number(base.vit), energy: Number(base.int),
    },
    unallocatedAttributes: (level - 1) * perLevel - 10,
  }).report.budgets!;
  assert.equal(spent.attribute.sourceTotal, 205);
  assert.equal(spent.attribute.projectedTotal, 205);
  assert.equal(spent.attribute.sourceSpent, 10);
  assert.equal(spent.attribute.difference, 0);

  // An unresolved choice asserts no budget at all.
  assert.equal(mapNormalizedCharacter(items, record, { questAssumption: "unresolved" }).report.budgets, null);
});

test("undecodable skill ranks are never reconciled as zero spent", () => {
  // A Warlock's skill offset is unverified upstream, so its ranks stay empty.
  // Empty is unknown, not zero: the skill pool must be reported as
  // unreconcilable while the attribute pool still reconciles from the tables.
  const war = svc.data.table("charstats").find((r) => r.class === "Warlock")!;
  const perLevel = Number(war.StatPerLevel);
  const level = 12;
  const warlock = character({
    class: "Warlock", level, hardRanks: {}, skillsDecodable: false,
    unspentSkillPoints: level - 1, unallocatedAttributes: (level - 1) * perLevel,
    attributes: {
      strength: Number(war.str), dexterity: Number(war.dex),
      vitality: Number(war.vit), energy: Number(war.int),
    },
    questStates: { normal: [], nightmare: [], hell: [] },
  });
  const budgets = mapNormalizedCharacter(items, warlock).report.budgets!;
  assert.equal(budgets.skill, null, "no skill reconciliation from unknown input");
  assert.equal(budgets.attribute.sourceTotal, (level - 1) * perLevel);
  assert.equal(budgets.attribute.projectedTotal, (level - 1) * perLevel);
  assert.match(budgets.explanation, /skill pool is not reconciled/);
  assert.doesNotMatch(budgets.explanation, /match the projected budget exactly/);
  // Credit still changes what the planner projects; only the reconciliation
  // of the skill side is withheld.
  const credited = mapNormalizedCharacter(items, warlock, { questAssumption: "legacy-all" }).report.budgets!;
  assert.equal(credited.skill, null);
  assert.equal(credited.attribute.projectedTotal, (level - 1) * perLevel + 5);
});

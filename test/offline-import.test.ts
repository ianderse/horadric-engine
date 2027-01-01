import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { mapNormalizedCharacter, planImport, type NormalizedCharacter } from "../src/offline-import.ts";
import { Library, MemoryBackend } from "../web/library.js";
import { cancelImport, commitImport } from "../web/offline-import.js";
import { parseDocument, serializeDocument } from "../web/builddoc.js";

const svc = new Service();
const items = svc.items;

type DraftShape = {
  level: number; ranks: Record<string, number>; questsDone: boolean; skill: string;
  equipment: Record<string, { id: string; rolls?: Record<string, number>; fillers?: (string | null)[] }>;
  inventory: { items: string[]; runes: string[] };
};
const d = (draft: Record<string, unknown> | null) => draft as unknown as DraftShape;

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
    attributes: { strength: 20, dexterity: 25, vitality: 120, energy: 30 },
    unallocatedAttributes: 5,
    unspentSkillPoints: 2,
    questRewards: { normal: ["Countess", "Andariel", "Duriel", "Mephisto"], nightmare: [], hell: [] },
    activeWeaponSet: 0,
    weaponSets: {
      0: [
        { location: "gloves", id: "unique:Magefist", base: "tgl", rolls: { "1:mag%": 65 } },
        { location: "ring1", id: "unique:Nagelring", base: "rin" },
      ],
      1: [{ location: "weapon", id: "unique:Blade of Ali Baba", base: "scm" }],
    },
    inventory: [
      { location: "inventory", isRune: true, code: "r01", quantity: 3 },
      { location: "inventory", id: "unique:Magefist", base: "tgl" },
      { location: "inventory", id: "unique:Does Not Exist", name: "Phantom Ring" },
    ],
    ...overrides,
  };
}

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

test("partial quest rewards map to questsDone false with the discrepancy named", () => {
  const partial = character({ questRewards: { normal: ["Countess", "Andariel"], nightmare: [], hell: [] } });
  const { draft, report } = mapNormalizedCharacter(items, partial);
  assert.equal(d(draft).questsDone, false);
  assert.match(report.questDiscrepancy!, /2 of 4/);
  const full = mapNormalizedCharacter(items, character());
  assert.equal(d(full.draft).questsDone, true);
  assert.equal(full.report.questDiscrepancy, null);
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
  assert.deepEqual(d(draft).equipment.gloves.rolls, { "1:mag%": 65 });
  assert.equal(d(draft).equipment.weapon, undefined);
  assert.equal(report.alternateWeaponSet, 1);
  const switched = mapNormalizedCharacter(items, character(), { selectedWeaponSet: 1 });
  assert.equal(d(switched.draft).equipment.weapon.id, "unique:Blade of Ali Baba");
  assert.equal(d(switched.draft).equipment.gloves, undefined);
});

test("unknown items and bad socket counts become omissions, never substitutes", () => {
  const { draft, report } = mapNormalizedCharacter(items, character());
  assert.match(report.omissions.join(" "), /Phantom Ring.*no planner identity/);
  assert.deepEqual(d(draft).inventory.runes, ["r01", "r01", "r01"]);
  assert.ok(d(draft).inventory.items.includes("Magefist"), "duplicates are preserved");
  const badSockets = character({
    weaponSets: { 0: [{ location: "gloves", id: "unique:Magefist", base: "tgl", sockets: ["r01", "r02"] }], 1: [] },
  });
  const out = mapNormalizedCharacter(items, badSockets);
  assert.match(out.report.omissions.join(" "), /socket contents do not match/);
  assert.equal(d(out.draft).equipment.gloves.fillers, undefined);
});

test("planning dedupes selections and derives a stable operation id", () => {
  const selection = [{ location: "inventory", id: "unique:Magefist" }, { location: "inventory", id: "unique:Magefist" }];
  const a = planImport(items, character(), { stashSelection: selection });
  const b = planImport(items, character(), { stashSelection: selection });
  assert.equal(a.operationId, b.operationId);
  assert.equal(a.stashAdditions.length, 1);
  const changed = planImport(items, character({ digest: "synthetic-digest-2" }), { stashSelection: selection });
  assert.notEqual(changed.operationId, a.operationId);
  const missing = planImport(items, character(), { stashSelection: [{ location: "helm", id: "unique:Nope" }] });
  assert.match(missing.report.omissions.join(" "), /does not exist/);
});

async function seededLibrary() {
  const backend = new MemoryBackend();
  const library = new Library(backend);
  return { backend, library };
}

test("commit creates the build, stash additions and receipt atomically", async () => {
  const { library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: [{ location: "inventory", id: "unique:Magefist" }] });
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
});

test("duplicate confirmation returns the prior result without duplicating", async () => {
  const { library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: [{ location: "inventory", id: "unique:Magefist" }] });
  const first = await commitImport(library, plan, { dataRevision: "f47a440" });
  const second = await commitImport(library, plan, { dataRevision: "f47a440" });
  assert.equal(first.status, "created");
  assert.deepEqual(second, { status: "duplicate", recordId: first.record.id });
  assert.equal((await library.list()).length, 1);
  assert.equal((await library.loadStash()).copies.length, 1);
});

test("cancel writes nothing, and a stale stash revision conflicts safely", async () => {
  const { library } = await seededLibrary();
  assert.deepEqual(cancelImport(), { status: "cancelled" });
  assert.equal((await library.list()).length, 0);
  const plan = planImport(items, character(), { stashSelection: [{ location: "inventory", id: "unique:Magefist" }] });
  await assert.rejects(() => commitImport(library, plan, { dataRevision: "f47a440", stashRevision: 7 }), /Revision conflict/);
  assert.equal((await library.list()).length, 0, "a conflict leaves no partial build");
  assert.equal(await library.loadStash(), undefined);
});

test("a failed write rolls back the whole import", async () => {
  const { backend, library } = await seededLibrary();
  const plan = planImport(items, character(), { stashSelection: [{ location: "inventory", id: "unique:Magefist" }] });
  backend.failNext = true;
  await assert.rejects(() => commitImport(library, plan, { dataRevision: "f47a440" }), /Storage quota exceeded/);
  assert.equal((await library.list()).length, 0);
  assert.equal(await library.loadStash(), undefined);
  assert.equal(await backend.get("meta", `import-receipt:${plan.operationId}`), undefined);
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

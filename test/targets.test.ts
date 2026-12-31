import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { validateDraft } from "../web/builddoc.js";
import { Library, MemoryBackend } from "../web/library.js";

test("override precedence: all=40 then fire=0, clearing restores 40", () => {
  const svc = new Service();
  const both = svc.targetPreview({ kind: "average", enemyResist: { all: 40, fire: 0 } }, "normal");
  assert.equal(both.resists.fire, 0);
  assert.equal(both.resists.cold, 40);
  const fireSteps = both.steps.filter((s) => s.element === "fire");
  assert.equal(fireSteps.length, 2); // all=40 first, then fire=0
  assert.deepEqual([fireSteps[1].from, fireSteps[1].to], [40, 0]);
  const cleared = svc.targetPreview({ kind: "average", enemyResist: { all: 40 } }, "normal");
  assert.equal(cleared.resists.fire, 40);
});

test("missing monster id throws instead of falling back to average", () => {
  const svc = new Service();
  assert.throws(() => svc.optimizer.monsterResistsById("no-such-id", "normal"), /No monster with id/);
  assert.throws(() => svc.targetPreview({ kind: "monster", id: "no-such-id" }, "normal"), /No monster with id/);
});

test("monster list returns stable ids with difficulty-specific resistances", () => {
  const svc = new Service();
  const normal = svc.optimizer.monsterList("normal", "Skeleton", 5);
  const hell = svc.optimizer.monsterList("hell", "Skeleton", 5);
  assert.ok(normal.length > 0 && normal.every((m) => m.id && m.name));
  assert.equal(normal[0].id, hell[0].id);
  assert.ok(Object.values(hell[0].resists).every((v) => Number.isFinite(v)));
});

test("prepare honors the encounter target over flat fields", () => {
  const svc = new Service();
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball", difficulty: "hell" as const,
    target: { kind: "monster" as const, id: "skeleton1", difficulty: "normal" as const, enemyResist: { fire: 0 } },
  };
  const p = svc.optimizer.prepare(req);
  assert.equal(p.b.difficulty, "normal");
  assert.equal(p.b.enemyRes.fire, 0);
  const byId = svc.optimizer.monsterResistsById("skeleton1", "normal");
  assert.equal(p.b.enemyRes.cold, byId.resists.cold);
});

test("target presets round-trip through the named store and survive build edits", async () => {
  const lib = new Library(new MemoryBackend());
  const saved = await lib.putNamed("presets", { key: "p1", name: "Hell Baal", target: { kind: "monster", id: "baal1", difficulty: "hell" } });
  assert.equal(saved.revision, 1);
  const renamed = await lib.putNamed("presets", { ...saved, name: "Baal" }, saved.revision);
  assert.equal(renamed.revision, 2);
  assert.equal((await lib.allNamed("presets"))[0].name, "Baal");
  await assert.rejects(() => lib.putNamed("presets", { ...saved, name: "Stale" }, 1), /changed elsewhere/);
});

test("build documents validate the encounter target shape", () => {
  const draft = validateDraft({
    class: "Sorceress", level: 30, difficulty: "hell", questsDone: true, spareStats: "vitality",
    roll: "avg", objective: "hit", constraints: {}, equipment: {}, locks: [], ranks: {}, keep: {},
    target: { kind: "monster", id: "baal1", difficulty: "hell", enemyResist: { all: 40, fire: 0 }, versus: "demon", sundered: true },
  });
  assert.equal(draft.target.id, "baal1");
  assert.throws(() => validateDraft({ ...draft, target: { kind: "pack" } }), /target\.kind/);
});

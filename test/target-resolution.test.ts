import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { resolveMonster } from "../src/optimize.ts";

test("duplicate localized name is ambiguous and scoring refuses to pick a row", () => {
  const svc = new Service();
  const result = resolveMonster(svc.data, { monster: "Skeleton" });
  assert.equal(result.status, "ambiguous");
  if (result.status !== "ambiguous") return;
  assert.equal(result.query, "Skeleton");
  assert.deepEqual(
    result.matches.map((m) => m.id).sort(),
    ["necroskeleton", "s2_local_skeleton1", "skeleton1"],
  );
  assert.ok(result.matches.every((m) => m.name === "Skeleton"));
  // The scoring path must refuse rather than silently use the first substring hit.
  assert.throws(
    () => svc.optimizer.monsterResists("Skeleton", "normal"),
    (err: Error) => /Skeleton/.test(err.message) && /skeleton1/.test(err.message) && /necroskeleton/.test(err.message),
  );
  assert.throws(() => svc.optimizer.prepare({
    class: "Sorceress", level: 30, skill: "Fire Ball", difficulty: "normal", monster: "Skeleton",
  }), /Skeleton/);
});

test("obsolete id is missing and names the id", () => {
  const svc = new Service();
  const result = resolveMonster(svc.data, { monsterId: "no-such-id-legacy" });
  assert.equal(result.status, "missing");
  if (result.status !== "missing") return;
  assert.equal(result.monsterId, "no-such-id-legacy");
  assert.equal(result.query, "no-such-id-legacy");
  assert.throws(() => svc.optimizer.monsterResistsById("no-such-id-legacy", "normal"), /No monster with id "no-such-id-legacy"/);
});

test("unique exact id resolves with difficulty-specific resists matching monsterList", () => {
  const svc = new Service();
  const result = resolveMonster(svc.data, { monsterId: "skeleton1" });
  assert.equal(result.status, "resolved");
  if (result.status !== "resolved") return;
  assert.equal(result.monster.id, "skeleton1");
  assert.equal(result.monster.name, "Skeleton");
  for (const diff of ["normal", "nightmare", "hell"] as const) {
    const listed = svc.optimizer.monsterList(diff, "skeleton1", 5).find((m) => m.id === "skeleton1");
    assert.ok(listed, `monsterList(${diff}) should include skeleton1`);
    assert.deepEqual(result.monster.resists[diff], listed.resists);
    assert.deepEqual(result.monster.resists[diff], svc.optimizer.monsterResistsById("skeleton1", diff).resists);
  }
  assert.notDeepEqual(result.monster.resists.normal, result.monster.resists.hell);
});

test("raw query text survives in ambiguous and missing results", () => {
  const svc = new Service();
  const ambiguous = resolveMonster(svc.data, { monster: "SKELETON" });
  assert.equal(ambiguous.status, "ambiguous");
  if (ambiguous.status === "ambiguous") assert.equal(ambiguous.query, "SKELETON");
  const missing = resolveMonster(svc.data, { monster: "No Such Monster XYZ" });
  assert.equal(missing.status, "missing");
  if (missing.status === "missing") assert.equal(missing.query, "No Such Monster XYZ");
  const missingId = resolveMonster(svc.data, { monsterId: "Obsolete-Id-99" });
  assert.equal(missingId.status, "missing");
  if (missingId.status === "missing") {
    assert.equal(missingId.monsterId, "Obsolete-Id-99");
    assert.equal(missingId.query, "Obsolete-Id-99");
  }
});

test("monsterId takes precedence over an ambiguous legacy name", () => {
  const svc = new Service();
  const result = resolveMonster(svc.data, { monsterId: "skeleton1", monster: "Skeleton" });
  assert.equal(result.status, "resolved");
  if (result.status === "resolved") assert.equal(result.monster.id, "skeleton1");
  // An id spelled through the legacy name field still resolves uniquely by id.
  assert.equal(svc.optimizer.monsterResists("skeleton1", "hell").id, "skeleton1");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Service } from "../src/service.ts";
import { decodedCharacterToNormalized } from "../src/d2s-mapper.ts";
import { decodeCharacter } from "../web/d2s-items.js";

const svc = new Service();
const fixture = (name: string) => {
  const path = new URL(`../test/fixtures/d2s/real/${name}`, import.meta.url);
  return existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;
};
const map = (name: string) => {
  const bytes = fixture(name);
  assert.ok(bytes, `${name}: run npm run fetch-fixtures`);
  return decodedCharacterToNormalized(svc.data, decodeCharacter(bytes) as never);
};

test("runeword identity comes from the rune recipe, not the decoded id", () => {
  const { record } = map("TC22-TestSorc.d2s");
  const pool = [...record.weaponSets[0], ...record.weaponSets[1], ...record.inventory];
  const word = pool.find((entry) => entry.id?.startsWith("runeword:"));
  assert.ok(word, "expected a runeword in the mapped pool");
  // Decoded runewordId 82 names Lionheart in the local table, but the
  // socketed runes are r10 + r02, which is Revenge.
  assert.equal(word.id, "runeword:Revenge");
  assert.deepEqual(word.sockets, ["r10", "r02"]);
});

test("alternate weapon slots 11/12 land only in weapon set 1", () => {
  const { record } = map("TC71-StraFoHdin.d2s");
  const primary = record.weaponSets[0];
  const alternate = record.weaponSets[1];
  const altWeapon = alternate.find((entry) => entry.location === "weapon");
  const altOffhand = alternate.find((entry) => entry.location === "offhand");
  assert.ok(altWeapon, "set 1 needs a weapon from slot 11");
  assert.ok(altOffhand, "set 1 needs an offhand from slot 12");
  assert.equal(altWeapon.base, "7gl", "slot 11 weapon");
  assert.equal(altOffhand.base, "pa7", "slot 12 offhand");
  assert.ok(!primary.some((entry) => entry.base === "7gl" || entry.base === "pa7"),
    "alternate weapons must not leak into set 0");
  assert.equal(primary.find((e) => e.location === "weapon")?.id, "unique:Goldstrike Arch", "set 0 keeps its own weapon");
  assert.equal(primary.find((e) => e.location === "offhand")?.id, "unique:Skull Grabber", "set 0 keeps its own offhand");
  // Non-weapon equipment is shared by both sets.
  assert.deepEqual(
    alternate.filter((e) => e.location === "helm").map((e) => e.id),
    primary.filter((e) => e.location === "helm").map((e) => e.id),
  );
});

test("digest changes when any normalized state changes", () => {
  const bytes = fixture("TC02-TestABC.d2s")!;
  const first = decodedCharacterToNormalized(svc.data, decodeCharacter(bytes) as never);
  const second = decodedCharacterToNormalized(svc.data, decodeCharacter(bytes) as never);
  assert.equal(first.record.digest, second.record.digest, "identical saves map identically");
  const decoded = decodeCharacter(bytes) as { skills: Record<number, number>; skillsDecodable: boolean };
  decoded.skills[36] = (decoded.skills[36] ?? 0) + 1;
  const revised = decodedCharacterToNormalized(svc.data, decoded as never);
  assert.notEqual(revised.record.digest, first.record.digest, "a changed skill rank is a new import");
});

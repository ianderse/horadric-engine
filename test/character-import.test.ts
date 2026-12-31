import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Service } from "../src/service.ts";
import { mapCharacter, parseCharacterId, parseDetailsPayload } from "../src/character-import.ts";

const s = new Service();
const fixture = JSON.parse(readFileSync(new URL("./fixtures/character-details.json", import.meta.url), "utf8"));

test("parseCharacterId accepts URLs and bare ids, dashed or not", () => {
  const hex = "6b5316a681fc404abf94f2bda90e269d";
  assert.equal(parseCharacterId(`https://www.d2r-reimagined.com/characters/${hex}`), hex);
  assert.equal(parseCharacterId(`https://www.d2r-reimagined.com/characters/6b5316a6-81fc-404a-bf94-f2bda90e269d/`), hex);
  assert.equal(parseCharacterId("6b5316a6-81fc-404a-bf94-f2bda90e269d"), hex);
  assert.equal(parseCharacterId(hex), hex);
});

test("parseCharacterId rejects wrong sites and malformed ids", () => {
  assert.equal(parseCharacterId("https://example.com/characters/6b5316a681fc404abf94f2bda90e269d"), null);
  assert.equal(parseCharacterId("not-an-id"), null);
  assert.equal(parseCharacterId("6b5316a6"), null);
  assert.equal(parseCharacterId(""), null);
  assert.equal(parseCharacterId(42), null);
  assert.equal(parseCharacterId("https://www.d2r-reimagined.com/characters/6b5316a681fc404abf94f2bda90e269"), null);
});

test("example character maps to a Druid with its real ranks", () => {
  const { draft, report } = mapCharacter(s.data, s.items, fixture);
  assert.equal(report.name, "Frank_Dux");
  assert.equal(draft.class, "Druid");
  assert.equal(draft.level, 99);
  assert.equal(report.levelCapped, true);
  // Level 100 save holds 111 points; a level-99 draft allows 102, so the
  // largest non-primary rank (Fenris) is trimmed by 9.
  assert.deepEqual(draft.ranks, {
    "Shape Shifting": 1, "Oak Sage": 1, "Summon Spirit Wolf": 25, Wearbear: 1,
    HoW: 8, "Summon Fenris": 16, "Spirit of Barbs": 25, "Summon Grizzly": 25,
  });
  assert.ok(report.skipped.some((x) => x.includes("trimmed from 111 to 102")));
  assert.equal(draft.skill, "Summon Spirit Wolf"); // first max-rank non-passive, non-aura skill
});

test("example character's worn gear maps by table identity and rune sequence", () => {
  const { draft, report } = mapCharacter(s.data, s.items, fixture);
  const eq = draft.equipment as Record<string, { id: string; base: string; fillers?: (string | null)[] }>;
  assert.equal(eq.helm.id, "unique:Spirit of the Land");
  assert.equal(eq.helm.base, "drd");
  // Cube-socketed: the engine item has no native sockets, so contents drop.
  assert.equal(eq.helm.fillers, undefined);
  assert.ok(report.skipped.some((x) => x.includes("not native")));
  assert.equal(eq.armor.id, "set:Aldur's Deception");
  assert.equal(eq.ring1.id, "unique:Jordan's Sigil");
  assert.equal(eq.ring2.id, "unique:Jordan's Sigil");
  assert.equal(eq.amulet, undefined); // rare amulet: no table identity
  assert.equal(eq.weapon.id, "unique:Fury of the Owlbear");
  assert.equal(eq.offhand.id, "set:Taebaek's Glory");
  assert.equal(eq.gauntlets?.id, undefined);
  assert.equal(eq.gloves.id, "unique:Gryphon's Claw");
  assert.equal(eq.belt.id, "unique:Leash of Cerberus");
  assert.equal(eq.boots.id, "unique:Lustwander");
  // Weapon-switch set (RightHand/LeftHand) is not imported.
  assert.equal(eq.weapon.id, "unique:Fury of the Owlbear");
});

test("imported draft evaluates with the engine", () => {
  const { draft } = mapCharacter(s.data, s.items, fixture);
  const result = s.evaluate({ ...draft, skillPoints: draft.ranks, exactGear: draft.equipment } as never);
  assert.equal(result.character, "Level 99 dru / Summon Spirit Wolf");
  assert.ok(result.averageDamagePerHit > 0);
});

test("stored holdings become inventory; charms and rares are reported", () => {
  const { draft, report } = mapCharacter(s.data, s.items, fixture);
  const inv = draft.inventory as { items?: string[]; runes?: string[] };
  assert.ok(inv.items?.length);
  assert.equal(inv.runes, undefined); // this character holds no loose runes
  assert.ok(report.skipped.some((x) => x.includes("charm")));
  assert.ok(report.unmapped.some((x) => x.includes("mercenary")));
  assert.ok(report.unmapped.some((x) => x.includes("Weapon switch")));
});

test("unknown skill ids and malformed payloads are handled", () => {
  const bad = structuredClone(fixture);
  bad.save.skills.entries.push({ id: 9999, points: 3 });
  const { report } = mapCharacter(s.data, s.items, bad);
  assert.ok(report.skipped.some((x) => x.includes("9999")));
  assert.equal(parseDetailsPayload({ nope: true }), null);
  assert.throws(() => mapCharacter(s.data, s.items, { nope: true }), /unexpected shape/);
});

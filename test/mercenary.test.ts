import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import {
  mercenaryAttributes, mercenaryAuraMods, mercenaryEligibility, mercenaryEvidence, mercenarySkills,
  mercenaryVariants, validateMercenaryGear, weaponFamily,
} from "../src/mercenary.ts";

const svc = new Service();
const variants = mercenaryVariants(svc.data);

test("variant registry covers hireling rows with extrapolated attributes", () => {
  assert.ok(variants.length >= 30);
  const rogue = variants.find((v) => v.id === "Rogue Scout|Fire - Normal|1|1")!;
  assert.ok(rogue);
  assert.deepEqual(mercenaryAttributes(rogue, 3), { str: 35, dex: 45 });
  assert.deepEqual(mercenaryAttributes(rogue, 13), { str: 135, dex: 205 });
  assert.equal(weaponFamily(rogue), "any");
  const barb2hs = variants.find((v) => v.subtype === "2hs-Normal")!;
  assert.equal(weaponFamily(barb2hs), "two-handed");
});

test("hireling skills scale with level and mark auras", () => {
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  const skills = mercenarySkills(svc.data, def, 25);
  assert.ok(skills.find((s) => s.name === "Jab"));
  const defiance = skills.find((s) => s.name === "Defiance")!;
  assert.equal(defiance.aura, true);
  assert.ok(defiance.level > 1);
});

test("wrong weapon family and requirement failures are reported", () => {
  const barb = variants.find((v) => v.id === "Barbarian|2hs-Normal|5|1")!;
  // A one-handed sword base (sst) violates the 2hs subtype rule.
  const errors = validateMercenaryGear(svc.data, svc.items, barb, 10, { weapon: { id: "unique:Akara's Wrath", base: "crs" } });
  assert.match(errors.join(" "), /two-handed/);
  const levelError = validateMercenaryGear(svc.data, svc.items, barb, 1, { helm: { id: "unique:Veil of Steel", base: "uhm" } });
  assert.match(levelError.join(" "), /requires level 73/);
});

test("hero-affecting auras produce modeled mods; unmodeled auras do not", () => {
  const might = variants.find((v) => v.id === "Desert Mercenary|Might-Nightmare|2|2")!;
  const { mods, skills } = mercenaryAuraMods(svc.data, might, 25);
  assert.ok(mods.some((m) => m.stat === "item_aura" && m.param === "Might"));
  assert.ok(skills.some((s) => s.name === "Might" && s.aura));
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  assert.equal(mercenaryAuraMods(svc.data, def, 25).mods.some((m) => m.param === "Defiance"), false, "Defiance armor percent is not in Sim's modeled aura set");
  const prayer = variants.find((v) => v.id === "Desert Mercenary|Prayer-Normal|2|1")!;
  assert.equal(mercenaryAuraMods(svc.data, prayer, 25).mods.some((m) => m.param === "Prayer"), false, "Prayer regen is not a modeled stat");
});

test("aura mods raise hero damage through the shared aura path", () => {
  // damagepercent only feeds weapon skills in Sim; use Zeal, not Fire Ball.
  const req = {
    class: "Paladin", level: 30, skill: "Zeal",
    skillPoints: { Sacrifice: 1, Charge: 1, Zeal: 13 },
    exactGear: { weapon: { id: "unique:The Gnasher", base: "hax" } },
  };
  const might = variants.find((v) => v.id === "Desert Mercenary|Might-Nightmare|2|2")!;
  const { mods } = mercenaryAuraMods(svc.data, might, 25);
  const plain = svc.evaluate(req);
  const withMerc = svc.evaluate({ ...req, mercenaryAuras: mods });
  assert.ok(withMerc.averageDamagePerHit > plain.averageDamagePerHit, "Might damagepercent raises hero damage");
});

test("shared stock reserves mercenary gear before hero search", () => {
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
    exactGear: { helm: { id: "unique:Tarnhelm", base: "skp" } },
    mercenary: { variant: "Rogue Scout|Fire - Normal|1|1", level: 10, gear: { helm: { id: "unique:Tarnhelm", base: "skp" } } },
  };
  // One Tarnhelm cannot serve both the hireling and the hero.
  assert.throws(() => svc.evaluate({ ...req, inventory: { items: ["Tarnhelm"] } }), /Invalid item or base|not available/);
  const ok = svc.evaluate({ ...req, inventory: { items: ["Tarnhelm", "Tarnhelm"] } });
  assert.equal(ok.feasible, true);
});

test("evidence profile marks which rules the tables actually carry", () => {
  const evidence = mercenaryEvidence(svc.data, "f47a440");
  assert.equal(evidence.revision, "f47a440");
  assert.deepEqual(evidence.slots, ["weapon", "helm", "armor"]);
  const requirements = evidence.rules.find((r) => /strength and dexterity/.test(r.rule))!;
  assert.equal(requirements.verified, true);
  assert.match(requirements.source, /hireling/);
  const stacking = evidence.rules.find((r) => /aura stacking/.test(r.rule))!;
  assert.equal(stacking.verified, false, "aura stacking with a hero aura is not carried by any table");
  const restricted = new Map(evidence.classRestrictedTypes.map((t) => [t.type, t.heroClass]));
  assert.equal(restricted.get("phlm"), "Barbarian");
  assert.equal(restricted.get("orb"), "Sorceress");
  assert.equal(restricted.has("helm"), false, "the ordinary helm type is not reserved to a class");
});

test("item types reserved to one hero class are withheld, ordinary gear is not", () => {
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  const bonnet = mercenaryEligibility(svc.data, svc.items, def, 43, "helm", { id: "unique:Biggin's Bonnet", base: "cap" });
  assert.equal(bonnet.ok, true, `ordinary helms must stay available: ${bonnet.reasons.join(" ")}`);
  assert.equal(bonnet.restricted, undefined);
  const arreat = mercenaryEligibility(svc.data, svc.items, def, 99, "helm", { id: "unique:Arreat's Face", base: "baa" });
  assert.equal(arreat.ok, false);
  assert.equal(arreat.restricted?.heroClass, "Barbarian");
  assert.match(arreat.reasons.join(" "), /reserved to Barbarian[\s\S]*not verified/);
  const oculus = mercenaryEligibility(svc.data, svc.items, def, 99, "weapon", { id: "unique:The Oculus", base: "oba" });
  assert.match(oculus.reasons.join(" "), /reserved to Sorceress/);
});

test("a bare base can be judged on its own, which is what the staged picker lists", () => {
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  const tri = mercenaryEligibility(svc.data, svc.items, def, 43, "weapon", { base: "tri" });
  assert.equal(tri.ok, true, tri.reasons.join(" "));
  assert.deepEqual(tri.requirements, { level: 0, str: 38, dex: 24 });
  assert.deepEqual(tri.hireling, { level: 43, str: 533, dex: 448 });
  const later = mercenaryEligibility(svc.data, svc.items, def, 43, "weapon", { base: "6ws" });
  assert.equal(later.ok, false);
  assert.match(later.reasons.join(" "), /requires level 66, hireling is 43/);
  const bogus = mercenaryEligibility(svc.data, svc.items, def, 43, "weapon", { base: "zzz" });
  assert.match(bogus.reasons.join(" "), /unknown item or base/);
});

test("one owned copy cannot be worn by the hero and the hireling at once", () => {
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
    exactGear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "c1" } },
    mercenary: { variant: "Desert Mercenary|Def-Normal|2|1", level: 43, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "c1" } } },
  };
  const copies = [
    { id: "c1", kind: "item" as const, name: "The Gnasher", base: "hax" },
    { id: "c2", kind: "item" as const, name: "The Gnasher", base: "hax" },
  ];
  assert.throws(() => svc.evaluate({ ...req, inventory: { copies } }), /Invalid item or base for weapon/);
  const split = svc.evaluate({
    ...req,
    mercenary: { ...req.mercenary, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "c2" } } },
    inventory: { copies },
  });
  assert.equal(split.feasible, true, "two distinct copies of the same item are two items");
  // Sharing the other copy is refused too: which side reserves first must not decide.
  const reversed = {
    ...req,
    exactGear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "c2" } },
    mercenary: { ...req.mercenary, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "c2" } } },
  };
  assert.throws(() => svc.evaluate({ ...reversed, inventory: { copies } }), /for weapon/);
  const crossed = svc.evaluate({
    ...reversed,
    mercenary: { ...req.mercenary, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "c1" } } },
    inventory: { copies },
  });
  assert.equal(crossed.feasible, true, "hero on copy 2 with the hireling on copy 1 is the same pair the other way round");
});

test("hireling runewords draw runes from the same loose stock as the hero's", () => {
  const insight = { id: "runeword:Insight", base: "tri" };
  const req = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
    exactGear: { weapon: { id: "runeword:Insight", base: "cst" } },
    mercenary: { variant: "Desert Mercenary|Def-Normal|2|1", level: 43, gear: { weapon: insight } },
  };
  const recipe = svc.items.byId("runeword:Insight")!.runes!.map(svc.runeName);
  // Both wearers need their own socketed base as well as their own runes.
  const twoBases = { bases: [{ code: "tri", sockets: 4 }, { code: "cst", sockets: 4 }] };
  const oneSet = { ...twoBases, runes: recipe };
  const twoSets = { ...twoBases, runes: [...recipe, ...recipe] };
  // The hireling reserves its runes first, so the hero is the one left short.
  assert.throws(() => svc.evaluate({ ...req, inventory: oneSet }), /Invalid item or base for weapon/);
  assert.equal(svc.evaluate({ ...req, inventory: twoSets }).feasible, true);
});

test("hireling gear contributes no stats to the hero, only its auras", () => {
  const shared = {
    class: "Sorceress", level: 30, skill: "Fire Ball",
    skillPoints: { "Fire Bolt": 6, "Fire Ball": 12, Warmth: 3, Teleport: 1, Telekinesis: 1 },
  };
  // Tarnhelm carries +1 to all skills. Defiance, this hireling's aura, is not a
  // stat Sim models, so any rise in hero damage could only come from a leak.
  const bare = svc.evaluate({ ...shared });
  const hired = svc.evaluate({
    ...shared,
    inventory: { items: ["Tarnhelm"] },
    mercenary: { variant: "Desert Mercenary|Def-Normal|2|1", level: 43, gear: { helm: { id: "unique:Tarnhelm", base: "skp" } } },
  });
  assert.equal(hired.averageDamagePerHit, bare.averageDamagePerHit);
  const worn = svc.evaluate({
    ...shared,
    inventory: { items: ["Tarnhelm"] },
    exactGear: { helm: { id: "unique:Tarnhelm", base: "skp" } },
  });
  assert.ok(worn.averageDamagePerHit > bare.averageDamagePerHit, "the same helm does raise hero damage when the hero wears it");
});

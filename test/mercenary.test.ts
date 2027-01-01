import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import {
  mercenaryAttributes, mercenaryAuraMods, mercenaryEligibility, mercenaryEvidence, mercenarySkills,
  mercenaryVariants, validateMercenaryGear, weaponFamily,
} from "../src/mercenary.ts";

const svc = new Service();
const variants = mercenaryVariants(svc.data);

/** The table's own rows for one variant, read back through the loader rather
 *  than through the function under test, so the assertions below compare the
 *  engine against the evidence instead of against itself. */
const tableRows = (id: string, version: number) => svc.data.table("hireling")
  .filter((r) => `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}` === id && Number(r.Version) === version)
  .sort((a, b) => Number(a.Level) - Number(b.Level));

test("variant registry covers hireling rows and one row family each", () => {
  assert.ok(variants.length >= 30);
  const rogue = variants.find((v) => v.id === "Rogue Scout|Fire - Normal|1|1")!;
  assert.ok(rogue);
  assert.equal(weaponFamily(rogue), "any");
  const barb2hs = variants.find((v) => v.subtype === "2hs-Normal")!;
  assert.equal(weaponFamily(barb2hs), "two-handed");

  // This group really does hold two families (Version 0 sampled to 49, Version
  // 100 to 67); interleaving them used to advertise five levels for a hireling
  // that has three.
  const both = svc.data.table("hireling")
    .filter((r) => `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}` === rogue.id);
  const families = [...new Set(both.map((r) => Number(r.Version)))].sort((a, b) => a - b);
  assert.ok(families.length > 1, `expected both row families in the group, saw ${families.join("/")}`);
  assert.deepEqual(rogue.levels, [...new Set(tableRows(rogue.id, rogue.version).map((r) => Number(r.Level)))].sort((a, b) => a - b),
    "the advertised levels are one family's samples");
  assert.ok(rogue.levels.length < new Set(both.map((r) => Number(r.Level))).size, "and fewer than a mixture would give");
  assert.equal(rogue.version, 100, "Expansion rows take precedence over Classic");
});

// The independent check: `hireling.txt` states each hireling's attributes at
// sampled levels. `Str/Lvl` is not strength per level — reading it that way gave
// 365/304 at L31 and 701/592 at L55 for this hireling, about five times the
// table's 96/73 and 138/109, and every eligibility answer was unreliable.
test("hireling attributes are the table's sampled rows, not a rate extrapolation", () => {
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  const rows = tableRows(def.id, def.version);
  assert.deepEqual(rows.map((r) => Number(r.Level)), [9, 31, 55], "this hireling is sampled at three levels");
  for (const r of rows)
    assert.deepEqual(mercenaryAttributes(svc.data, def, Number(r.Level)), { str: Number(r.Str), dex: Number(r.Dex) },
      `level ${r.Level} is stated as ${r.Str}/${r.Dex}`);
  assert.deepEqual(mercenaryAttributes(svc.data, def, 31), { str: 96, dex: 73 });
  assert.deepEqual(mercenaryAttributes(svc.data, def, 55), { str: 138, dex: 109 });
  // At L26 interpolation would give 87, but 17 levels at 14/8 give 86.
  assert.deepEqual(mercenaryAttributes(svc.data, def, 26), { str: 86, dex: 65 });
  assert.deepEqual(mercenaryAttributes(svc.data, def, 1), { str: 57, dex: 40 });
  assert.deepEqual(mercenaryAttributes(svc.data, def, 56), { str: 139, dex: 110 });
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
    mercenary: { variant: "Rogue Scout|Fire - Normal|1|1", level: 15, gear: { helm: { id: "unique:Tarnhelm", base: "skp" } } },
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
  const arreat = mercenaryEligibility(svc.data, svc.items, def, 99, "weapon", { id: "unique:Arreat's Face", base: "baa" });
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
  // L43 sits between the sampled L31 (96/73) and L55 (138/109) rows of this
  // hireling: the midpoint of that bracket, floored.
  assert.deepEqual(tri.hireling, { level: 43, str: 117, dex: 91 });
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

// Magefist is gloves gear on a fixed `tgl` base (uniqueitems + armor tables), so
// it is neither a helmet nor available on a Cap. Both the picker's helper and the
// engine have to say so: a request could previously name any slot and any base and
// get a feasible build back.
test("hireling gear is refused when the slot or the fixed base is wrong", () => {
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  const magefist = svc.items.byId("unique:Magefist")!;
  assert.equal(magefist.slot, "gloves", "the tables make Magefist gloves gear");
  assert.equal(magefist.base?.code, "tgl");

  const inHelm = mercenaryEligibility(svc.data, svc.items, def, 43, "helm", { id: "unique:Magefist", base: "tgl" });
  assert.equal(inHelm.ok, false);
  assert.match(inHelm.reasons.join(" "), /Magefist is gloves gear, not helm gear/);
  const onCap = mercenaryEligibility(svc.data, svc.items, def, 43, "helm", { id: "unique:Magefist", base: "cap" });
  assert.match(onCap.reasons.join(" "), /is gloves gear, not helm gear/);
  assert.match(onCap.reasons.join(" "), /fixed to the tgl base/);
  const bareGloves = mercenaryEligibility(svc.data, svc.items, def, 43, "helm", { base: "tgl" });
  assert.equal(bareGloves.ok, false, "a bare base is judged for its own slot too");
  assert.match(bareGloves.reasons.join(" "), /tgl is gloves gear/);
  const genuine = mercenaryEligibility(svc.data, svc.items, def, 55, "armor", { id: "unique:Spirit Forge", base: "xng" });
  assert.equal(genuine.ok, true, `genuine hireling gear stays available: ${genuine.reasons.join(" ")}`);

  // The engine refuses the same payloads with no helper, picker or stock in sight.
  const request = (gear: unknown) => ({
    class: "Sorceress", level: 90, skill: "Fire Ball", roll: "avg", spareStats: "vitality",
    questsDone: true, constraints: {}, keep: {},
    skillPoints: { Blaze: 1, "Fire Bolt": 20, "Fire Ball": 20, "Fire Wall": 20, Meteor: 20, Inferno: 19 },
    mercenary: { variant: def.id, level: 55, gear },
  });
  assert.throws(() => svc.evaluate(request({ helm: { id: "unique:Magefist", base: "cap" } }) as never),
    /Invalid mercenary gear for helm: Magefist is gloves gear/);
  assert.throws(() => svc.evaluate(request({ helm: { id: "unique:Magefist", base: "tgl" } }) as never),
    /Invalid mercenary gear for helm: tgl is gloves gear/);
});

// One Ort cannot be both socketed into the hireling's Spirit Forge and the first
// rune of the hero's Lore. The hero path already refused this; the hireling path
// resolved its named fillers nowhere, so the rune was never spent from stock.
test("a rune socketed into hireling gear is spent from the shared stock", () => {
  const def = variants.find((v) => v.id === "Desert Mercenary|Def-Normal|2|1")!;
  const points = { Blaze: 1, "Fire Bolt": 20, "Fire Ball": 20, "Fire Wall": 20, Meteor: 20, Inferno: 19 };
  const request = (runes: string[], mercGear: unknown, bases = [{ code: "cap", sockets: 2 }]) => ({
    class: "Sorceress", level: 90, difficulty: "hell", skill: "Fire Ball", roll: "avg", spareStats: "vitality",
    questsDone: true, constraints: {}, keep: {}, skillPoints: points,
    inventory: { items: ["Spirit Forge"], runes, bases },
    exactGear: { helm: { id: "runeword:Lore", base: "cap" } },
    mercenary: { variant: def.id, level: 55, gear: mercGear },
  });
  const forge = (fillers?: (string | null)[]) => ({ armor: { id: "unique:Spirit Forge", base: "xng", ...(fillers ? { fillers } : {}) } });

  // Control: one Ort and one Sol are exactly enough for the hero's Lore.
  const alone: any = svc.evaluate(request(["Ort", "Sol"], {}) as never);
  assert.equal(alone.feasible, true);
  assert.deepEqual(alone.inventoryUsed?.map((u: any) => [u.name, u.source, u.runes]), [["Lore", "craft", ["r09", "r12"]]]);

  // The hireling wears the Ort, so the same pair no longer makes the Lore.
  assert.throws(() => svc.evaluate(request(["Ort", "Sol"], forge(["r09", null])) as never),
    /Invalid item or base for helm|No legal gear combination|not available in the shared stock/);
  // With a second Ort there is enough for both claims.
  const both: any = svc.evaluate(request(["Ort", "Ort", "Sol"], forge(["r09", null])) as never);
  assert.equal(both.feasible, true, "two Ort and a Sol cover the hireling and the hero");
  assert.ok(both.inventoryUsed?.some((u: any) => u.name === "Lore"), "the hero still crafts its Lore");
  // Nothing named claims nothing: the pair stays with the hero.
  const unsocketed: any = svc.evaluate(request(["Ort", "Sol"], forge()) as never);
  assert.equal(unsocketed.feasible, true);
  // Two claims on one recipe, from two wearers: refused as well.
  assert.throws(() => svc.evaluate({
    ...request(["Ort", "Sol"], { helm: { id: "runeword:Lore", base: "cap" } }, [{ code: "cap", sockets: 2 }, { code: "cap", sockets: 2 }]),
  } as never), /Invalid item or base for helm|No legal gear combination|not available in the shared stock/);
});

test("Might gains one rank every four levels across the level 75 breakpoint", () => {
  const might = variants.find(v => v.id === "Desert Mercenary|Might-Nightmare|2|2")!;
  assert.deepEqual([43, 44, 45, 47, 74, 75].map(level =>
    mercenarySkills(svc.data, might, level).find(s => s.name === "Might")!.level), [7, 7, 7, 8, 14, 15]);
});

test("exact hireling copies preserve installed sockets and charge only new runes", () => {
  const armor = { id: "unique:Spirit Forge", base: "xng", copyId: "a", fillers: ["r09", null] };
  const check = (installed: string | null, count: number, edits = {}) =>
    svc.optimizer.validateEquipment("Sorceress", 90, "avg", { helm: { id: "runeword:Lore", base: "cap" } },
      { copies: [{ id: "a", name: "Spirit Forge", kind: "item", base: "xng", fillers: [installed, null] }],
        runes: [...Array(count).fill("Ort"), "Sol"], bases: [{ code: "cap", sockets: 2 }] },
      { variant: "Desert Mercenary|Def-Normal|2|1", level: 55, gear: { armor: { ...armor, ...edits } } });
  assert.throws(() => check(null, 1), /Invalid item or base|inventory/);
  check(null, 2);
  check("r09", 1);
  check("r12", 1, { fillers: undefined });
  assert.throws(() => check("r12", 2), /Installed sockets/);
  assert.throws(() => check(null, 2, { rolls: { fake: 999 } }), /rolls/);
  assert.throws(() => check(null, 2, { copyId: "missing" }), /copy/);
  assert.throws(() => check(null, 2, { fillers: undefined, filler: "r09" }), /Invalid item or base|inventory/);
});

test("hireling gear uses the hireling level independently of the hero", () => {
  const check = (hero: number, level: number) => svc.optimizer.validateEquipment("Sorceress", hero, "avg", {}, undefined,
    { variant: "Desert Mercenary|Def-Normal|2|1", level, gear: { armor: { id: "unique:Spirit Forge", base: "xng" } } });
  check(30, 55);
  assert.throws(() => check(90, 30), /requires level/);
});

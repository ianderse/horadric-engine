import { test } from "node:test";
import assert from "node:assert/strict";
import { Service } from "../src/service.ts";
import { mercenaryAttributes, mercenaryAuraMods, mercenarySkills, mercenaryVariants, validateMercenaryGear, weaponFamily } from "../src/mercenary.ts";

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

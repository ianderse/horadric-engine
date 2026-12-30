import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, type Ctx } from "../src/calc.ts";
import { Service } from "../src/service.ts";

const s = new Service();
const ctx: Ctx = { tok: (t) => ({ lvl: 30, blvl: 20, par1: 7, par3: 2 })[t] ?? 0, skill: () => 4, stat: () => 9 };

test("formulas use integer division, precedence, ternaries and calls", () => {
  assert.equal(compile("7/2")(ctx), 3);
  assert.equal(compile("1+2*3")(ctx), 7);
  assert.equal(compile("((lvl<25)?(par1+lvl):(par1+lvl/par3))")(ctx), 22);
  assert.equal(compile("min(1+(skill('Fire Ball'.blvl)/3), 5)*-1")(ctx), -2);
  assert.equal(compile('"max(lvl, 5)"')(ctx), 30);
});

test("every damage-related formula in the mod parses", () => {
  const bad: string[] = [];
  for (const k of s.data.skills.values()) if (k.charclass) for (const c of ["EDmgSymPerCalc", "DmgSymPerCalc", "ELenSymPerCalc", ...Array.from({ length: 14 }, (_, i) => `passivecalc${i + 1}`)])
    try { compile(k[c]); } catch (e) { bad.push(`${k.skill} ${c}: ${(e as Error).message}`); }
  assert.deepEqual(bad, []);
});

test("skill damage matches a by-hand reading of the table row", () => {
  // Independent of sim.ts: level 20, no synergies = base + 7,8,4 steps of the first three brackets, halved by HitShift 7.
  const r = s.data.skill("Fire Ball")!, n = (k: string) => Number(r[k]);
  const want = (k: string) => Math.round(((n(k) + 7 * n(k + "Lev1") + 8 * n(k + "Lev2") + 4 * n(k + "Lev3")) * 2 ** Number(r.HitShift)) / 256);
  assert.equal(s.skill("Sorceress", "Fire Ball", 20).flatDamage.fire, `${want("EMin")}-${want("EMax")}`);
});

test("synergies raise damage by the stated percent per point", () => {
  const hi = (p?: Record<string, number>) => Number(s.skill("Sorceress", "Fire Ball", 20, p).flatDamage.fire!.split("-")[1]);
  const per = Number(s.data.skill("Fire Ball")!.Param8);
  assert.ok(Math.abs(hi({ "Fire Bolt": 10 }) / hi() - (1 + (per * 10) / 100)) < 0.01);
});

test("optimizer respects level, class, constraints and rune cap", () => {
  const r = s.optimize({ class: "Assassin", level: 59, skill: "Blade Fury", constraints: { fireRes: 50 }, maxRune: "Ist", restarts: 2 });
  assert.equal(r.feasible, true);
  assert.ok(r.sheet.fireRes! >= 50);
  for (const g of r.gear) {
    assert.ok(g.levelReq <= 59, g.name);
    for (const it of s.items.find(g.name)) if (it.name === g.name && it.runes && g.kind.startsWith("runeword")) assert.ok(it.runes.every((c) => +c.slice(1) <= s.optimizer.runeNumber("Ist")));
  }
});

test("evaluating the optimizer's own answer gives the same damage", () => {
  const req = { class: "Warlock", level: 75, skill: "Apocalypse", restarts: 2 };
  const a = s.optimize(req), gear = Object.fromEntries(a.gear.filter((g) => g.base).map((g) => [g.slot, g.name]));
  assert.ok(Math.abs(s.evaluate({ ...req, gear }).averageDamagePerHit - a.averageDamagePerHit) < 1);
});

test("no single swap beats the answer", () => {
  const r = s.optimize({ class: "Paladin", level: 80, skill: "Zeal", restarts: 3 });
  for (const [slot, list] of Object.entries(r.alternatives)) for (const x of list) assert.ok(!/\(\+(?!0\.0%)/.test(x), `${slot}: ${x}`);
});

test("runes owned only return makeable runewords", () => {
  const r = s.searchItems({ runes: ["Tal", "Eth"], limit: 50 });
  assert.ok(r.items.every((i) => i.runes!.split(" ").every((x) => ["Tal", "Eth"].includes(x))));
});

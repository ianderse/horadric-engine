import { num, type Data, type Row } from "./data.ts";
import type { Items } from "./items.ts";
import type { Mod } from "./items.ts";

export interface MercenarySkill { name: string; level: number; aura: boolean; mode: string }
export interface MercenaryVariant {
  id: string; hireling: string; subtype: string; act: number; difficulty: number;
  levels: number[]; maxLevelDifference: number;
  base: { level: number; str: number; strPerLevel: number; dex: number; dexPerLevel: number };
  skills: (string | undefined)[];
}
export interface MercenaryGearEntry { id: string; base: string }
export type MercenaryGear = Partial<Record<"weapon" | "helm" | "armor", MercenaryGearEntry>>;

/** Variant registry from the hireling table. The table carries levels,
 *  attributes and skills but no equipment restrictions; weapon family comes
 *  from the subtype token only (2hs / 1hs). Other variants accept any weapon. */
export function mercenaryVariants(d: Data): MercenaryVariant[] {
  const groups = new Map<string, Row[]>();
  for (const r of d.table("hireling")) {
    const key = `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: MercenaryVariant[] = [];
  for (const [id, rows] of groups) {
    const base = [...rows].sort((a, b) => num(a.Level) - num(b.Level))[0];
    out.push({
      id, hireling: base.Hireling!, subtype: base["*SubType"]!, act: num(base.Act), difficulty: num(base.Difficulty),
      levels: [...new Set(rows.map((r) => num(r.Level)))].sort((a, b) => a - b),
      maxLevelDifference: num(base.HiringMaxLevelDifference, 5),
      base: {
        level: num(base.Level), str: num(base.Str), strPerLevel: num(base["Str/Lvl"]),
        dex: num(base.Dex), dexPerLevel: num(base["Dex/Lvl"]),
      },
      skills: [1, 2, 3, 4].map((i) => base[`Skill${i}`]),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function mercenaryAttributes(v: MercenaryVariant, level: number) {
  const span = Math.max(0, level - v.base.level);
  return {
    str: v.base.str + span * v.base.strPerLevel,
    dex: v.base.dex + span * v.base.dexPerLevel,
  };
}

/** Skill levels from the hireling rows: take the highest row at or below the
 *  requested level, then extrapolate with LvlPerLvl (capped at the skill max). */
export function mercenarySkills(d: Data, v: MercenaryVariant, level: number): MercenarySkill[] {
  const rows = d.table("hireling")
    .filter((r) => `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}` === v.id)
    .sort((a, b) => num(a.Level) - num(b.Level));
  const row = [...rows].reverse().find((r) => num(r.Level) <= level) ?? rows[0];
  const out: MercenarySkill[] = [];
  for (let i = 1; i <= 4; i++) {
    const name = row[`Skill${i}`];
    if (!name || name === "mercprop") continue;
    const skillRow = d.skill(name);
    const baseLevel = num(row[`Level${i}`], 1);
    const extrapolated = baseLevel + Math.max(0, level - num(row.Level)) * num(row[`LvlPerLvl${i}`], 0);
    out.push({
      name, aura: skillRow?.aura === "1",
      level: Math.max(1, Math.min(num(skillRow?.maxlvl, 20), Math.floor(extrapolated))),
      mode: row[`Mode${i}`] ?? "",
    });
  }
  return out;
}

export function weaponFamily(v: MercenaryVariant): "two-handed" | "one-handed" | "any" {
  if (v.subtype.startsWith("2hs")) return "two-handed";
  if (v.subtype.startsWith("1hs")) return "one-handed";
  return "any";
}

/** Validate hireling gear against hireling attributes and subtype rules.
 *  Returns error strings; empty means legal. */
export function validateMercenaryGear(d: Data, items: Items, v: MercenaryVariant, level: number, gear: MercenaryGear) {
  const errors: string[] = [];
  const attrs = mercenaryAttributes(v, level);
  const family = weaponFamily(v);
  for (const [slot, entry] of Object.entries(gear)) {
    if (!entry) continue;
    const item = items.all.find((i) => i.id === entry.id);
    const base = d.bases.get(entry.base);
    if (!item || !base) { errors.push(`${slot}: unknown item or base (${entry.id} on ${entry.base}).`); continue; }
    const requiredLevel = Math.max(num(base.levelreq), item.levelReq);
    if (requiredLevel > level) errors.push(`${slot}: ${entry.base} requires level ${requiredLevel}, hireling is ${level}.`);
    if (num(base.reqstr) > attrs.str) errors.push(`${slot}: needs ${base.reqstr} strength, hireling has ${attrs.str}.`);
    if (num(base.reqdex) > attrs.dex) errors.push(`${slot}: needs ${base.reqdex} dexterity, hireling has ${attrs.dex}.`);
    if (slot === "weapon") {
      const twoHanded = base["2handed"] === "1";
      if (family === "two-handed" && !twoHanded) errors.push(`weapon: ${v.subtype} variant requires a two-handed weapon.`);
      if (family === "one-handed" && twoHanded) errors.push(`weapon: ${v.subtype} variant requires a one-handed weapon.`);
    }
  }
  return errors;
}

/** Hero-affecting aura mods for the hireling's aura skills. Sim applies the
 *  same aurastat path as gear auras; auras Sim does not model (Prayer regen,
 *  Thorns, Holy Freeze slow) are reported, not scored. */
export function mercenaryAuraMods(d: Data, v: MercenaryVariant, level: number): { mods: Mod[]; skills: MercenarySkill[] } {
  const skills = mercenarySkills(d, v, level);
  const mods: Mod[] = [];
  for (const s of skills) {
    if (!s.aura) continue;
    const row = d.skill(s.name)!;
    const modeled = Array.from({ length: 6 }, (_, i) => row[`aurastat${i + 1}`])
      .some((st) => ["damagepercent", "fireresist", "coldresist", "lightresist"].includes(st ?? ""));
    if (modeled) mods.push({ stat: "item_aura", param: s.name, min: s.level, max: s.level, code: "mercenary" });
  }
  return { mods, skills };
}

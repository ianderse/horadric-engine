import { CLASS_NAMES, num, type Data, type Row } from "./data.ts";
import type { Items } from "./items.ts";
import type { Mod } from "./items.ts";

/** What the local tables actually say about hireling equipment, with the
 *  source of each rule. Rules the tables do not carry are listed as unverified
 *  instead of being quietly invented. */
export interface MercenaryEvidence {
  revision: string;
  slots: (keyof MercenaryGear)[];
  recipients: { appliesTo: string; source: string; verified: boolean; note: string };
  rules: { rule: string; source: string; verified: boolean; note: string }[];
  classRestrictedTypes: { type: string; heroClass: string }[];
}

export function mercenaryEvidence(d: Data, revision: string): MercenaryEvidence {
  const restricted: MercenaryEvidence["classRestrictedTypes"] = [];
  for (const [type, row] of d.itemTypes) {
    const cls = row.Class;
    if (!cls || cls === "0") continue;
    restricted.push({ type, heroClass: (CLASS_NAMES as Record<string, string>)[cls] ?? cls });
  }
  return {
    revision,
    slots: ["weapon", "helm", "armor"],
    // Which actor can receive a hireling effect. The tables mark a skill as an
    // aura; they carry no recipient list, so only the hero is scored.
    recipients: {
      appliesTo: "hero",
      source: "skills aura flag; Sim applies hireling auras by the same aurastat path as gear auras",
      verified: false,
      note: "Other party members are out of scope for a single-hero planner.",
    },
    rules: [
      {
        rule: "level, strength and dexterity requirements",
        source: "armor/weapons levelreq, reqstr and reqdex against the hireling's Str, Str/Lvl, Dex and Dex/Lvl",
        verified: true, note: "Checked against every slot before Apply.",
      },
      {
        rule: "one-handed or two-handed weapon",
        source: "hireling *SubType token (1hs, 2hs)",
        verified: false,
        note: "The hireling table has no equipment-restriction column, so the subtype name is the only hint. Applied, and labelled as inferred.",
      },
      {
        rule: "item types reserved to one hero class",
        source: "itemtypes Class column",
        verified: false,
        note: "A hireling's use of a class-only item type is not verified in Reimagined, so those items are not offered.",
      },
      {
        rule: "shield, gloves, boots, belt and jewellery",
        source: "none", verified: false,
        note: "Only weapon, helm and armor are planned; nothing is pretended about the other slots.",
      },
      {
        rule: "skill requirements, chance-to-cast on hireling gear and aura stacking with a hero aura",
        source: "none", verified: false,
        note: "Excluded from scoring rather than guessed. A hero who already grants the same aura keeps it and the hireling's copy is held back.",
      },
    ],
    classRestrictedTypes: restricted.sort((a, b) => a.type.localeCompare(b.type)),
  };
}

export interface MercenarySkill { name: string; level: number; aura: boolean; mode: string }
export interface MercenaryVariant {
  id: string; hireling: string; subtype: string; act: number; difficulty: number;
  /** Prefer the Expansion family where the variant exists in both modes. */
  version: number;
  levels: number[]; maxLevelDifference: number;
  /** The first sampled row of the chosen family, as the table states it. */
  base: { level: number; str: number; dex: number };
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
  for (const [id, all] of groups) {
    const version = Math.max(...all.map(r => num(r.Version)));
    const rows = all.filter((r) => num(r.Version) === version).sort((a, b) => num(a.Level) - num(b.Level));
    const base = rows[0];
    out.push({
      id, hireling: base.Hireling!, subtype: base["*SubType"]!, act: num(base.Act), difficulty: num(base.Difficulty),
      version,
      levels: [...new Set(rows.map((r) => num(r.Level)))].sort((a, b) => a - b),
      maxLevelDifference: num(base.HiringMaxLevelDifference, 5),
      base: { level: num(base.Level), str: num(base.Str), dex: num(base.Dex) },
      skills: [1, 2, 3, 4].map((i) => base[`Skill${i}`]),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Every table row for one variant, from its chosen family, lowest level first. */
export function hirelingRows(d: Data, v: Pick<MercenaryVariant, "id" | "version">): Row[] {
  return d.table("hireling")
    .filter((r) => `${r.Hireling}|${r["*SubType"]}|${r.Act}|${r.Difficulty}` === v.id && num(r.Version) === v.version)
    .sort((a, b) => num(a.Level) - num(b.Level));
}

// Hireling.txt uses eighths for attributes and thirty-seconds for skills.
// https://d2r-gimli.github.io/diabloiidatafileguide/ (Hireling.txt)
function progression(d: Data, v: MercenaryVariant, level: number) {
  const rows = hirelingRows(d, v);
  const row = rows.findLast(r => num(r.Level) <= level) ?? rows[0];
  return { row, gained: Math.max(0, level - num(row.Level)) };
}

export function mercenaryAttributes(d: Data, v: MercenaryVariant, level: number) {
  const { row, gained } = progression(d, v, level);
  return {
    str: num(row.Str) + Math.floor(gained * num(row["Str/Lvl"]) / 8),
    dex: num(row.Dex) + Math.floor(gained * num(row["Dex/Lvl"]) / 8),
  };
}

export function mercenarySkills(d: Data, v: MercenaryVariant, level: number): MercenarySkill[] {
  const { row, gained } = progression(d, v, level);
  const out: MercenarySkill[] = [];
  for (let i = 1; i <= 4; i++) {
    const name = row[`Skill${i}`];
    if (!name || name === "mercprop") continue;
    const skillRow = d.skill(name);
    const baseLevel = num(row[`Level${i}`], 1);
    const extrapolated = baseLevel + gained * num(row[`LvlPerLvl${i}`], 0) / 32;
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

/** Why this item can or cannot be given to this hireling, with the hireling's
 *  own attributes beside the item's requirements. */
export interface MercenaryEligibility {
  ok: boolean;
  reasons: string[];
  requirements: { level: number; str: number; dex: number };
  hireling: { level: number; str: number; dex: number };
  restricted?: { type: string; heroClass: string };
}

/** Pass `entry` without an `id` to ask about a bare base: the answer then covers
 *  every item that could sit on it, which is what the staged picker lists. */
export function mercenaryEligibility(
  d: Data, items: Items, v: MercenaryVariant, level: number,
  slot: keyof MercenaryGear, entry: { id?: string; base: string },
): MercenaryEligibility {
  const attrs = mercenaryAttributes(d, v, level);
  const out: MercenaryEligibility = { ok: true, reasons: [], requirements: { level: 0, str: 0, dex: 0 }, hireling: { level, ...attrs } };
  const item = entry.id ? items.byId(entry.id) : undefined;
  const base = d.bases.get(entry.base);
  if (!base || (entry.id && !item)) {
    out.ok = false;
    out.reasons.push(`${slot}: unknown item or base (${entry.id ?? "(no item)"} on ${entry.base}).`);
    return out;
  }
  // Slot and base are decided from the tables, not from what the caller asked
  // for: Magefist is `tgl` (Light Gauntlets, `glov`), so it is gloves gear and it
  // is not available on a Cap. The hero side gets this for free by indexing
  // candidates per slot; the hireling path receives a slot name and a base code
  // from the request and has to check both.
  const baseSlot = items.slotOf(base);
  if (baseSlot !== slot)
    out.reasons.push(`${slot}: ${entry.base} is ${baseSlot ?? "not equippable"} gear, not ${slot} gear.`);
  if (item) {
    if (item.slot && item.slot !== slot)
      out.reasons.push(`${slot}: ${item.name} is ${item.slot} gear, not ${slot} gear.`);
    if (item.runes?.length) {
      if (!items.fits(item, base))
        out.reasons.push(`${slot}: ${item.name} cannot be made on ${entry.base}; the runeword's item types do not allow it.`);
      if (num(base.gemsockets) < item.runes.length)
        out.reasons.push(`${slot}: ${item.name} needs ${item.runes.length} sockets, ${entry.base} has ${num(base.gemsockets)}.`);
    } else if (item.base?.code && item.base.code !== entry.base) {
      out.reasons.push(`${slot}: ${item.name} is fixed to the ${item.base.code} base (${d.baseName(item.base.code)}), not ${entry.base}.`);
    }
  }
  out.requirements = {
    level: Math.max(num(base.levelreq), item?.levelReq ?? 0), str: num(base.reqstr), dex: num(base.reqdex),
  };
  const restrictedType = [...d.baseTypes(base)].find((t) => d.itemTypes.get(t)?.Class && d.itemTypes.get(t)?.Class !== "0");
  const heroClass = restrictedType ? d.itemTypes.get(restrictedType)!.Class! : undefined;
  if (heroClass) {
    const name = (CLASS_NAMES as Record<string, string>)[heroClass] ?? heroClass;
    out.restricted = { type: restrictedType!, heroClass: name };
    out.reasons.push(`${slot}: ${restrictedType} items are reserved to ${name} in the itemtypes table, and hireling use of them is not verified in Reimagined, so they are not offered.`);
  }
  if (out.requirements.level > level)
    out.reasons.push(`${slot}: ${entry.base} requires level ${out.requirements.level}, hireling is ${level}.`);
  if (out.requirements.str > attrs.str)
    out.reasons.push(`${slot}: needs ${out.requirements.str} strength, hireling has ${attrs.str}.`);
  if (out.requirements.dex > attrs.dex)
    out.reasons.push(`${slot}: needs ${out.requirements.dex} dexterity, hireling has ${attrs.dex}.`);
  if (slot === "weapon") {
    const family = weaponFamily(v);
    const twoHanded = num(base["2handed"]) === 1;
    if (family === "two-handed" && !twoHanded) out.reasons.push(`weapon: ${v.subtype} variant requires a two-handed weapon.`);
    if (family === "one-handed" && twoHanded) out.reasons.push(`weapon: ${v.subtype} variant requires a one-handed weapon.`);
  }
  out.ok = out.reasons.length === 0;
  return out;
}

/** Validate hireling gear against hireling attributes and subtype rules.
 *  Returns error strings; empty means legal. */
export function validateMercenaryGear(d: Data, items: Items, v: MercenaryVariant, level: number, gear: MercenaryGear) {
  const errors: string[] = [];
  for (const [slot, entry] of Object.entries(gear)) {
    if (!entry) continue;
    errors.push(...mercenaryEligibility(d, items, v, level, slot as keyof MercenaryGear, entry).reasons);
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

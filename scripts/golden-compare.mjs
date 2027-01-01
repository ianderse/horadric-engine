/** Compare a decodeCharacter() result against an upstream golden parse.
 *
 *  Goldens are `ParsedCharacter.model_dump_json()` captures from
 *  tormod23/d2rr-toolkit @ e059a6c (MIT), fetched by
 *  `npm run fetch-fixtures` into gitignored storage. They are the
 *  independent oracle for decoded *values*: landing on a section
 *  marker proves alignment, matching a golden proves the values.
 *  Returns a list of mismatch strings; empty means the decode agrees
 *  with the upstream parser on every field this module checks.
 */
const STAT_NAMES = {
  0: "strength", 1: "energy", 2: "dexterity", 3: "vitality",
  4: "stat_points_remaining", 5: "skill_points_remaining",
  6: "current_hp", 7: "max_hp", 8: "current_mana", 9: "max_mana",
  10: "current_stamina", 11: "max_stamina", 12: "level",
  13: "experience", 14: "gold_inventory", 15: "gold_stash",
};

function compareProperties(mine, golden, path, problems) {
  if (mine.length !== golden.length) {
    problems.push(`${path}: ${mine.length} properties vs golden ${golden.length}`);
    return;
  }
  for (let i = 0; i < golden.length; i++) {
    const g = golden[i];
    const m = mine[i];
    const at = `${path}[${i}]`;
    if (m.statId !== g.stat_id) { problems.push(`${at}: stat ${m.statId} vs golden ${g.stat_id}`); continue; }
    for (const key of ["value", "pairedValue", "param", "level", "skillId", "chance", "charges", "maxCharges"]) {
      const goldenKey = { pairedValue: "paired_value", skillId: "skill_id", maxCharges: "max_charges" }[key] ?? key;
      if (g[goldenKey] === undefined) continue;
      if (m[key] !== g[goldenKey]) problems.push(`${at} (${g.name ?? g.stat_id}): ${key} ${m[key]} vs golden ${g[goldenKey]}`);
    }
  }
}

function compareItem(mine, golden, path, problems) {
  if (mine.code !== golden.item_code) problems.push(`${path}: code ${mine.code} vs golden ${golden.item_code}`);
  const f = mine.flags;
  for (const [key, goldenKey] of [["identified", "identified"], ["socketed", "socketed"], ["starterItem", "starter_item"], ["simple", "simple"], ["ethereal", "ethereal"], ["personalized", "personalized"], ["runeword", "runeword"], ["locationId", "location_id"], ["equippedSlot", "equipped_slot"], ["positionX", "position_x"], ["positionY", "position_y"], ["panelId", "panel_id"]]) {
    if (f[key] !== golden.flags[goldenKey]) problems.push(`${path}.flags.${goldenKey}: ${f[key]} vs golden ${golden.flags[goldenKey]}`);
  }
  if (mine.extended) {
    const e = mine.extended;
    if (e.itemLevel !== golden.extended.item_level) problems.push(`${path}.item_level: ${e.itemLevel} vs golden ${golden.extended.item_level}`);
    if (e.quality !== golden.extended.quality) problems.push(`${path}.quality: ${e.quality} vs golden ${golden.extended.quality}`);
    const uniqueId = e.itemId * 8 + e.filledSockets;
    if (uniqueId !== golden.extended.unique_item_id) problems.push(`${path}.unique_item_id: ${uniqueId} vs golden ${golden.extended.unique_item_id}`);
    if (mine.hasGfx !== golden.extended.has_custom_graphics) problems.push(`${path}.has_custom_graphics: ${mine.hasGfx} vs golden ${golden.extended.has_custom_graphics}`);
    if (mine.gfxIndex !== golden.extended.gfx_index) problems.push(`${path}.gfx_index: ${mine.gfxIndex} vs golden ${golden.extended.gfx_index}`);
    if (mine.hasClass !== golden.extended.has_class_specific_data) problems.push(`${path}.has_class: ${mine.hasClass} vs golden ${golden.extended.has_class_specific_data}`);
  }
  if (golden.automod_id != null && mine.automodId !== golden.automod_id) problems.push(`${path}.automod_id: ${mine.automodId} vs golden ${golden.automod_id}`);
  if (golden.quantity != null && (mine.quantity ?? 0) !== golden.quantity) problems.push(`${path}.quantity: ${mine.quantity ?? 0} vs golden ${golden.quantity}`);
  if (golden.total_nr_of_sockets != null && (mine.totalSockets ?? 0) !== golden.total_nr_of_sockets) problems.push(`${path}.total_nr_of_sockets: ${mine.totalSockets ?? 0} vs golden ${golden.total_nr_of_sockets}`);
  if (golden.set_bonus_mask != null && (mine.setBonusMask ?? 0) !== golden.set_bonus_mask) problems.push(`${path}.set_bonus_mask: ${mine.setBonusMask} vs golden ${golden.set_bonus_mask}`);
  if (golden.prefix_id != null && (mine.qualitySpecific?.prefixId ?? 0) !== golden.prefix_id) problems.push(`${path}.prefix_id: ${mine.qualitySpecific?.prefixId} vs golden ${golden.prefix_id}`);
  if (golden.suffix_id != null && (mine.qualitySpecific?.suffixId ?? 0) !== golden.suffix_id) problems.push(`${path}.suffix_id: ${mine.qualitySpecific?.suffixId} vs golden ${golden.suffix_id}`);
  if (golden.set_item_id != null && (mine.setItemId ?? 0) !== golden.set_item_id) problems.push(`${path}.set_item_id: ${mine.setItemId} vs golden ${golden.set_item_id}`);
  if (golden.unique_type_id != null && (mine.uniqueTypeId ?? 0) !== golden.unique_type_id) problems.push(`${path}.unique_type_id: ${mine.uniqueTypeId} vs golden ${golden.unique_type_id}`);
  if (golden.superior_type != null && (mine.qualitySpecific?.superiorType ?? 0) !== golden.superior_type) problems.push(`${path}.superior_type: ${mine.qualitySpecific?.superiorType} vs golden ${golden.superior_type}`);
  if (golden.rare_name_id1 != null && mine.qualitySpecific?.rareNameId1 !== golden.rare_name_id1) problems.push(`${path}.rare_name_id1: ${mine.qualitySpecific?.rareNameId1} vs golden ${golden.rare_name_id1}`);
  if (golden.rare_name_id2 != null && mine.qualitySpecific?.rareNameId2 !== golden.rare_name_id2) problems.push(`${path}.rare_name_id2: ${mine.qualitySpecific?.rareNameId2} vs golden ${golden.rare_name_id2}`);
  if (golden.rare_affix_ids != null && JSON.stringify(mine.qualitySpecific?.rareAffixIds ?? []) !== JSON.stringify(golden.rare_affix_ids)) problems.push(`${path}.rare_affix_ids: ${JSON.stringify(mine.qualitySpecific?.rareAffixIds)} vs golden ${JSON.stringify(golden.rare_affix_ids)}`);
  if (golden.rare_affix_slots != null && JSON.stringify(mine.qualitySpecific?.rareAffixSlots ?? []) !== JSON.stringify(golden.rare_affix_slots)) problems.push(`${path}.rare_affix_slots: ${JSON.stringify(mine.qualitySpecific?.rareAffixSlots)} vs golden ${JSON.stringify(golden.rare_affix_slots)}`);
  if (golden.runeword_id != null && (mine.runewordId ?? null) !== golden.runeword_id) problems.push(`${path}.runeword_id: ${mine.runewordId} vs golden ${golden.runeword_id}`);
  if (golden.armor_data) {
    if (mine.defense !== golden.armor_data.defense_raw) problems.push(`${path}.defense_raw: ${mine.defense} vs golden ${golden.armor_data.defense_raw}`);
    if (mine.durability?.maxDur !== golden.armor_data.durability.max_durability) problems.push(`${path}.max_durability: ${mine.durability?.maxDur} vs golden ${golden.armor_data.durability.max_durability}`);
    if (mine.durability?.curDur !== golden.armor_data.durability.current_durability) problems.push(`${path}.current_durability: ${mine.durability?.curDur} vs golden ${golden.armor_data.durability.current_durability}`);
  }
  compareProperties(mine.properties ?? [], golden.magical_properties ?? [], `${path}.magical_properties`, problems);
  compareProperties(mine.setBonusProperties ?? [], golden.set_bonus_properties ?? [], `${path}.set_bonus_properties`, problems);
  compareProperties(mine.runewordProperties ?? [], golden.runeword_properties ?? [], `${path}.runeword_properties`, problems);
  if (mine.socketChildren.length !== (golden.socket_children?.length ?? 0)) {
    problems.push(`${path}.socket_children: ${mine.socketChildren.length} vs golden ${golden.socket_children?.length ?? 0}`);
  } else {
    mine.socketChildren.forEach((child, i) => compareItem(child, golden.socket_children[i], `${path}.socket_children[${i}]`, problems));
  }
}

/** The first property whose decoded value disagrees with the golden,
 *  walking items in stream order. Returns { statId, goldenValue,
 *  startBit } so the width solver can locate the exact bit position
 *  in the decode trace. A wrong width drifts every later field in
 *  the same item, so the earliest mismatch is the right suspect. */
export function firstPropertyMismatch(decoded, golden) {
  const check = (mine, g) => {
    for (const list of [["properties", "magical_properties"], ["setBonusProperties", "set_bonus_properties"], ["runewordProperties", "runeword_properties"]]) {
      const a = mine[list[0]] ?? [], b = g[list[1]] ?? [];
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i].statId !== b[i].stat_id) {
          // The id itself is garbage: the previous property's width
          // drifted the stream, so suspect the previous stat, not this
          // one. If this is the first property, the item's header or
          // QSD is at fault, not a width.
          return i > 0
            ? { statId: a[i - 1].statId, goldenValue: b[i - 1].value, startBit: mine.startBit }
            : { statId: a[i].statId, goldenValue: b[i].value, startBit: mine.startBit };
        }
        for (const key of ["value", "pairedValue"]) {
          const goldenKey = { pairedValue: "paired_value" }[key] ?? key;
          if (b[i][goldenKey] !== undefined && a[i][key] !== b[i][goldenKey]) {
            return { statId: a[i].statId, goldenValue: b[i][goldenKey], startBit: mine.startBit };
          }
        }
      }
    }
    return null;
  };
  for (let i = 0; i < Math.min(decoded.items.length, golden.items.length); i++) {
    const hit = check(decoded.items[i], golden.items[i]);
    if (hit) return hit;
    for (let j = 0; j < Math.min(decoded.items[i].socketChildren.length, golden.items[i].socket_children?.length ?? 0); j++) {
      const child = check(decoded.items[i].socketChildren[j], golden.items[i].socket_children[j]);
      if (child) return child;
    }
  }
  for (let i = 0; i < Math.min(decoded.mercItems?.length ?? 0, golden.merc_items?.length ?? 0); i++) {
    const hit = check(decoded.mercItems[i], golden.merc_items[i]);
    if (hit) return hit;
  }
  return null;
}

export function compareDecodedToGolden(decoded, golden) {
  const problems = [];
  if (decoded.header.name !== golden.header.character_name) problems.push(`header.name: ${decoded.header.name} vs golden ${golden.header.character_name}`);
  if (decoded.header.classId !== golden.header.character_class) problems.push(`header.class: ${decoded.header.classId} vs golden ${golden.header.character_class}`);
  if (decoded.header.level !== golden.header.level) problems.push(`header.level: ${decoded.header.level} vs golden ${golden.header.level}`);
  if (decoded.header.progression !== golden.header.progression) problems.push(`header.progression: ${decoded.header.progression} vs golden ${golden.header.progression}`);
  for (const [id, name] of Object.entries(STAT_NAMES)) {
    const expected = golden.stats[name];
    if (expected === undefined) continue;
    const raw = decoded.stats[id] ?? 0;
    const mine = id >= 6 && id <= 11 ? raw / 256 : raw;
    if (mine !== expected) problems.push(`stats.${name}: ${mine} vs golden ${expected}`);
  }
  if (decoded.items.length !== golden.items.length) {
    problems.push(`items: ${decoded.items.length} vs golden ${golden.items.length}`);
  } else {
    decoded.items.forEach((item, i) => compareItem(item, golden.items[i], `items[${i}]`, problems));
  }
  if ((decoded.mercItems?.length ?? 0) !== (golden.merc_items?.length ?? 0)) {
    problems.push(`merc_items: ${decoded.mercItems?.length ?? 0} vs golden ${golden.merc_items?.length ?? 0}`);
  } else {
    (decoded.mercItems ?? []).forEach((item, i) => compareItem(item, golden.merc_items[i], `merc_items[${i}]`, problems));
  }
  return problems;
}

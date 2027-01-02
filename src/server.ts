import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { SLOTS } from "./optimize.ts";
import { Service } from "./service.ts";

const svc = new Service();
const server = new McpServer({ name: "horadric-engine", version: "0.1.0" }, {
  instructions: "Theorycrafting for the Diablo II Reimagined mod, computed from the mod's own tables. Reimagined changes most items, runewords and synergies, so use these tools instead of recalling vanilla Diablo II numbers. Report the caveats that come back with damage results.",
});
const reply = (f: () => unknown) => {
  try { return { content: [{ type: "text" as const, text: JSON.stringify(f(), null, 1) }] }; }
  catch (e) { return { isError: true, content: [{ type: "text" as const, text: (e as Error).message }] }; }
};
const slotMap = (what: string) => z.strictObject(Object.fromEntries(SLOTS.map((s) => [s, z.string().optional()]))).optional().describe(what);
const ints = (what: string) => z.record(z.string(), z.number()).optional().describe(what);
const target = {
  objective: z.enum(["hit", "dps"]).optional().describe("Default hit. DPS uses estimated Sorceress timing for Fire Ball, Lightning or Chain Lightning, otherwise provide timing."),
  timing: z.strictObject({
    stat: z.enum(["ias", "fcr"]),
    breakpoints: z.array(z.object({ minimum: z.number().int(), frames: z.number().int().positive() })).min(1),
    hitsPerCycle: z.number().positive().optional(), hitChance: z.number().positive().max(1).optional(),
  }).optional().describe("Measured frames by sheet stat starting at zero. IAS requires fixed hands. Hit probability and hits per cycle default to one."),
  class: z.string().describe("Amazon, Sorceress, Necromancer, Paladin, Barbarian, Druid, Assassin or Warlock"),
  level: z.number().int().min(1).max(99), skill: z.string().describe("Main damage skill"),
  difficulty: z.enum(["normal", "nightmare", "hell"]).optional().describe("Default hell. Sets the character's resistance penalty and typical enemy resistances"),
  questsDone: z.boolean().optional().describe("Credit quest rewards through the selected difficulty (default true). Set false for no quest rewards."),
  questRewards: z.object({
    earned: z.object({
      normal: z.array(z.string()).max(7).optional(),
      nightmare: z.array(z.string()).max(7).optional(),
      hell: z.array(z.string()).max(7).optional(),
    }).strict().optional(),
  }).strict().optional().describe("Explicit quest reward profile: earned reward ids per difficulty (skill-1..skill-4, attribute-points, max-life, all-resistances). Amounts come from the engine. Cannot be combined with questsDone set to true."),
  skillPoints: ints('Hard points including prerequisites, e.g. {"Fire Bolt":1,"Fire Ball":1} at level 12. Omit for automatic allocation.'),
  monster: z.string().optional().describe("Use this monster's resistances, e.g. Mephisto"),
  enemyResist: ints("Override enemy resistance by element: phys, fire, cold, ltng, pois, mag, or all"),
  sundered: z.boolean().optional().describe("True if a sunder charm breaks the immunity"),
  versus: z.enum(["demon", "undead"]).optional(),
  roll: z.enum(["min", "avg", "max"]).optional().describe("Item roll quality, default avg"),
  spareStats: z.enum(["vitality", "energy", "strength", "dexterity"]).optional().describe("Where leftover attribute points go, default vitality"),
  extraStats: ints("Flat stats from charms, jewels or buffs using itemstatcost names, e.g. {\"item_allskills\":3,\"item_fastercastrate\":10,\"fireresist\":40}"),
};
const STATS = "life, mana, strength, dexterity, vitality, energy, fireRes, coldRes, lightRes, poisonRes, fcr, ias, fhr, frw, mf, gf, xp, lifeSteal, manaSteal, damageReduction, cannotBeFrozen, allSkills, crushingBlow, openWounds";
const inventory = z.strictObject({
  items: z.array(z.string()).optional(),
  runewords: z.array(z.strictObject({ name: z.string(), base: z.string() })).optional(),
  bases: z.array(z.strictObject({ code: z.string(), sockets: z.number().int().positive() })).optional(),
  runes: z.array(z.string()).optional(),
}).optional().describe("Only use listed unique/set names, finished runewords, socketed base codes and rune names. Repeat entries for copies. Loose sockets remain empty.");
const exactGear = z.partialRecord(z.enum(SLOTS), z.strictObject({
  id: z.string(), base: z.string(),
  filler: z.string().optional(),
  fillers: z.array(z.string().nullable()).optional(),
  rolls: z.record(z.string(), z.number().int()).optional(),
})).optional();
const optimizeShape = {
  minimumSkillPoints: ints("Hard rank floors, including utility skills. Adds prerequisites, then optimizes ranks and gear. Omit skillPoints."),
  exactGear,
  inventory,
  ...target,
  constraints: ints(`Minimum character sheet values, e.g. {"fcr":105,"fireRes":75}. Stats: ${STATS}`),
  weights: ints("Value of each point of a sheet stat as percent damage, e.g. {\"life\":0.05}"),
  locked: slotMap("Items that must stay, by slot. Use \"empty\" to keep a slot empty"),
  exclude: z.array(z.string()).optional().describe("Item names not to use"),
  kinds: z.array(z.enum(["unique", "set", "runeword"])).optional(),
  maxRune: z.string().optional().describe("Highest rune available, e.g. Ist"),
  seed: z.number().int().optional(), restarts: z.number().int().min(0).max(40).optional().describe("Search effort, default 16"),
  thorough: z.boolean().optional().describe("Also try every pair of item swaps. Takes up to a minute or two; use for a final answer"),
};

server.registerTool("optimize_build", { description: "Find the gear that maximizes a skill's damage under level, stat and item constraints. Returns gear, skill points, character sheet and next-best alternatives per slot.", inputSchema: optimizeShape, annotations: { readOnlyHint: true } }, (a) => reply(() => svc.optimize(a as never)));
server.registerTool("evaluate_build", { description: "Calculate damage and character sheet for specific gear. Sockets on unique and set items are filled with whatever helps most.", inputSchema: { ...target, exactGear, gear: slotMap("Item names by slot; omitted slots are empty") }, annotations: { readOnlyHint: true } }, (a) => reply(() => svc.evaluate({ ...a, gear: a.gear ?? {} } as never)));
server.registerTool("recommend_upgrades", {
  description: "Rank independent one-slot improvements over current gear at fixed skill points. Inventory includes equipped items. Budget uses only supplied item prices.",
  inputSchema: {
    ...target, inventory, constraints: optimizeShape.constraints, maxRune: optimizeShape.maxRune,
    kinds: optimizeShape.kinds, exclude: optimizeShape.exclude,
    gear: slotMap("Current equipment by slot").unwrap(), slots: z.array(z.enum(SLOTS)).optional(),
    prices: z.record(z.string(), z.number().nonnegative()).optional(), budget: z.number().nonnegative().optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }, annotations: { readOnlyHint: true },
}, (a) => reply(() => svc.upgrades(a as never)));
server.registerTool("search_items", {
  description: "Search uniques, set items and runewords by name, stat text, slot, level, class or the runes you own. With stat, results are sorted by the biggest number on that line.",
  inputSchema: {
    text: z.string().optional().describe("Part of the item name"), stat: z.string().optional().describe("Words that must appear in one stat line, e.g. \"faster cast\" or \"conviction aura\""),
    slot: z.enum(["helm", "armor", "weapon", "offhand", "gloves", "belt", "boots", "amulet", "ring"]).optional(), kind: z.enum(["unique", "set", "runeword"]).optional(),
    class: z.string().optional().describe("Hide items other classes can't use"), maxLevel: z.number().int().optional(),
    runes: z.array(z.string()).optional().describe("Runes you own, repeats allowed; returns only runewords you can make now"), limit: z.number().int().min(1).max(50).optional(),
  }, annotations: { readOnlyHint: true },
}, (a) => reply(() => svc.searchItems(a)));
server.registerTool("skill_info", { description: "Skill details at a given level: damage before weapon and mastery, synergies, formulas. Omit skill to list a class's skills.", inputSchema: { class: z.string(), skill: z.string().optional(), level: z.number().int().min(1).max(60).optional(), skillPoints: ints("Hard points in synergies") }, annotations: { readOnlyHint: true } }, (a) => reply(() => (a.skill ? svc.skill(a.class, a.skill, a.level ?? 20, a.skillPoints) : svc.skills(a.class))));
server.registerTool("search_recipes", { description: "Search Horadric Cube recipes. All words must match. Bulk rune, orb and gem stacking recipes are hidden unless includeBulk is true.", inputSchema: { query: z.string(), includeBulk: z.boolean().optional(), limit: z.number().int().min(1).max(50).optional() }, annotations: { readOnlyHint: true } }, (a) => reply(() => svc.recipes.search(a.query, a.limit ?? 15, a.includeBulk)));
server.registerTool("monster_info", { description: "A monster's resistances at a difficulty.", inputSchema: { name: z.string(), difficulty: z.enum(["normal", "nightmare", "hell"]).optional() }, annotations: { readOnlyHint: true } }, (a) => reply(() => svc.monster(a.name, a.difficulty ?? "hell")));

await server.connect(new StdioServerTransport());

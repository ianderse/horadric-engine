import { validateCopy } from "./stash.js";
// Versioned, portable build documents and stable library record identity.
// Pure functions only: no DOM, no storage. The planner server validates the
// same draft shape independently; this codec guards files and local saves.
export const FORMAT = "horadric-build";
export const CURRENT_VERSION = 2;
// Version 1 used a single `filler` per equipped item. Version 2 adds ordered
// `fillers` (one entry per native socket, null = empty) and per-copy `rolls`.
export const MAX_IMPORT_BYTES = 262144; // 256 KiB; a complete draft is a few KiB.
export const MAX_HISTORY = 20;

export const SLOTS = ["helm", "armor", "weapon", "offhand", "gloves", "belt", "boots", "amulet", "ring1", "ring2"];
const DIFFICULTIES = ["normal", "nightmare", "hell"];
const SPARE = ["strength", "dexterity", "energy", "vitality"];
const ROLLS = ["min", "avg", "max"];
const OBJECTIVES = ["hit", "dps"];
const VERSUS = ["demon", "undead"];
const DRAFT_KEYS = new Set([
  "class", "level", "difficulty", "questsDone", "spareStats", "roll", "objective",
  "constraints", "skill", "equipment", "locks", "ranks", "keep",
  "monster", "enemyResist", "sundered", "versus", "extraStats", "timing", "inventory",
  "ownership", "stashRevision", "monsterId", "target", "recovery", "charms", "mercenary",
  "questRewards",
]);
const QUEST_REWARD_IDS = new Set(["skill-1", "skill-2", "skill-3", "skill-4", "attribute-points", "max-life", "all-resistances"]);
const INVENTORY_KEYS = new Set(["items", "runes", "bases", "runewords", "copies"]);
const TIMING_KEYS = new Set(["stat", "hitsPerCycle", "hitChance", "breakpoints", "context", "source"]);

const fail = (msg) => { throw new Error(msg); };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const name = (v, what) => {
  if (typeof v !== "string" || !v.trim() || v.length > 150) fail(`${what} must be a non-empty string of at most 150 characters.`);
  return v;
};
const numberMap = (v, what) => {
  if (!isObj(v)) fail(`${what} must be an object of finite numbers.`);
  for (const [k, n] of Object.entries(v)) if (!Number.isFinite(n)) fail(`${what}.${k} must be a finite number.`);
  return structuredClone(v);
};
const intMap = (v, what) => {
  if (!isObj(v)) fail(`${what} must be an object of nonnegative integers.`);
  for (const [k, n] of Object.entries(v)) if (!Number.isInteger(n) || n < 0) fail(`${what}.${k} must be a nonnegative integer.`);
  return structuredClone(v);
};
const enumOf = (v, values, what) => {
  if (!values.includes(v)) fail(`${what} must be one of: ${values.join(", ")}.`);
  return v;
};

function validateTiming(v) {
  if (!isObj(v)) fail("timing must be an object.");
  for (const k of Object.keys(v)) if (!TIMING_KEYS.has(k)) fail(`Unknown timing field "${k}".`);
  enumOf(v.stat, ["ias", "fcr"], "timing.stat");
  validateBreakpointRows(v.breakpoints, "timing.breakpoints");
  for (const k of ["hitsPerCycle", "hitChance"])
    if (v[k] !== undefined && !Number.isFinite(v[k])) fail(`timing.${k} must be a finite number.`);
  if (v.hitChance !== undefined && !(v.hitChance > 0 && v.hitChance <= 1)) fail("timing.hitChance must be above zero and at most one.");
  if (v.hitsPerCycle !== undefined && v.hitsPerCycle <= 0) fail("timing.hitsPerCycle must be positive.");
  if (v.source !== undefined && (typeof v.source !== "string" || v.source.length > 150)) fail("timing.source must be a string of at most 150 characters.");
  if (v.context !== undefined) {
    if (!isObj(v.context)) fail("timing.context must be an object.");
    for (const k of Object.keys(v.context)) if (!["class", "skill", "weapon", "offhand"].includes(k)) fail(`Unknown timing.context field "${k}".`);
    for (const [k, x] of Object.entries(v.context)) if (typeof x !== "string" || !x) fail(`timing.context.${k} must be a non-empty string.`);
  }
  return structuredClone(v);
}

function validateBreakpointRows(rows, path) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100)
    fail(`${path} must contain 1 to 100 entries.`);
  if (rows[0]?.minimum !== 0) fail(`${path} must start at zero.`);
  for (const [i, bp] of rows.entries()) {
    if (!isObj(bp) || !Number.isSafeInteger(bp.minimum) || !Number.isSafeInteger(bp.frames) || bp.frames < 1)
      fail(`${path} entries need integer minimums and positive integer frames.`);
    if (i && (bp.minimum <= rows[i - 1].minimum || bp.frames >= rows[i - 1].frames))
      fail(`${path} minimums must increase and frames must decrease.`);
  }
}

function validateInventory(v) {
  if (!isObj(v)) fail("inventory must be an object.");
  for (const k of Object.keys(v)) if (!INVENTORY_KEYS.has(k)) fail(`Unknown inventory field "${k}".`);
  const out = structuredClone(v);
  for (const k of ["items", "runes"]) {
    if (out[k] !== undefined && (!Array.isArray(out[k]) || out[k].some((x) => typeof x !== "string"))) fail(`inventory.${k} must be an array of strings.`);
  }
  if (out.copies !== undefined) {
    if (!Array.isArray(out.copies) || out.copies.length > 10000) fail("inventory.copies must contain at most 10000 entries.");
    const ids = new Set();
    out.copies = out.copies.map((entry, i) => {
      const copy = validateCopy(entry, `inventory.copies[${i}]`);
      if (copy.kind === "charm" || !copy.base || ids.has(copy.id)) fail("Inventory gear needs a base and distinct copy ids.");
      ids.add(copy.id);
      return copy;
    });
  }
  if (out.bases !== undefined) {
    if (!Array.isArray(out.bases)) fail("inventory.bases must be an array.");
    for (const b of out.bases) if (!isObj(b) || typeof b.code !== "string" || !Number.isInteger(b.sockets)) fail("inventory.bases entries need a code and integer sockets.");
  }
  if (out.runewords !== undefined) {
    if (!Array.isArray(out.runewords)) fail("inventory.runewords must be an array.");
    for (const r of out.runewords) if (!isObj(r) || typeof r.base !== "string" || typeof r.name !== "string") fail("inventory.runewords entries need base and name.");
  }
  return out;
}

/** One exact item: identity, per-socket fillers, per-copy rolls and optional
 *  copy identity. Shared by hero equipment and hireling wear so a companion's
 *  rolled and socketed copy survives files, storage and reloads unchanged. */
function validateExactEntry(eq, path) {
  if (!isObj(eq)) fail(`${path} must be an object.`);
  for (const k of Object.keys(eq)) if (!["id", "base", "filler", "fillers", "rolls", "copyId"].includes(k)) fail(`Unknown ${path} field "${k}".`);
  name(eq.id, `${path}.id`);
  name(eq.base, `${path}.base`);
  const entry = { id: eq.id, base: eq.base };
  if (eq.copyId !== undefined) {
    if (typeof eq.copyId !== "string" || !eq.copyId) fail(`${path}.copyId must be a non-empty string.`);
    entry.copyId = eq.copyId;
  }
  if (eq.filler !== undefined) {
    if (typeof eq.filler !== "string" || !eq.filler) fail(`${path}.filler must be a non-empty string.`);
    entry.filler = eq.filler;
  }
  if (eq.fillers !== undefined) {
    if (!Array.isArray(eq.fillers) || eq.fillers.length > 6) fail(`${path}.fillers must be an array of at most 6 positions.`);
    for (const f of eq.fillers) if (f !== null && (typeof f !== "string" || !f)) fail(`${path}.fillers entries must be strings or null.`);
    entry.fillers = [...eq.fillers];
  }
  if (eq.filler !== undefined && eq.fillers !== undefined) fail(`${path} mixes legacy filler with fillers.`);
  if (eq.rolls !== undefined) {
    if (!isObj(eq.rolls)) fail(`${path}.rolls must be an object.`);
    for (const [k, n] of Object.entries(eq.rolls)) if (!Number.isSafeInteger(n)) fail(`${path}.rolls.${k} must be a whole number.`);
    entry.rolls = structuredClone(eq.rolls);
  }
  return entry;
}

function validateEquipment(v) {
  if (!isObj(v)) fail("equipment must be an object keyed by slot.");
  const out = {};
  for (const [slot, eq] of Object.entries(v)) {
    if (!SLOTS.includes(slot)) fail(`Unknown equipment slot "${slot}".`);
    out[slot] = validateExactEntry(eq, `equipment.${slot}`);
  }
  return out;
}

/** Validate and normalize a draft. Missing optional keys stay missing; explicit
 *  zeroes and empty objects are preserved. Returns a deep copy. */
export function validateDraft(input) {
  if (!isObj(input)) fail("Draft must be a JSON object.");
  for (const k of Object.keys(input)) if (!DRAFT_KEYS.has(k)) fail(`Unknown draft field "${k}".`);
  name(input.class, "class");
  if (!Number.isInteger(input.level) || input.level < 1 || input.level > 99) fail("level must be an integer from 1 to 99.");
  const out = {
    class: input.class,
    level: input.level,
    difficulty: enumOf(input.difficulty, DIFFICULTIES, "difficulty"),
    questsDone: typeof input.questsDone === "boolean" ? input.questsDone : fail("questsDone must be a boolean."),
    spareStats: enumOf(input.spareStats, SPARE, "spareStats"),
    roll: enumOf(input.roll, ROLLS, "roll"),
    objective: enumOf(input.objective, OBJECTIVES, "objective"),
    constraints: numberMap(input.constraints ?? {}, "constraints"),
    equipment: validateEquipment(input.equipment ?? {}),
    locks: Array.isArray(input.locks) ? input.locks : fail("locks must be an array."),
    ranks: intMap(input.ranks ?? {}, "ranks"),
    keep: intMap(input.keep ?? {}, "keep"),
  };
  if (new Set(out.locks).size !== out.locks.length || out.locks.some((s) => !SLOTS.includes(s)) || out.locks.length > 10)
    fail("locks must list each known slot at most once.");
  if (input.skill !== undefined) {
    if (typeof input.skill !== "string" || input.skill.length > 150) fail("skill must be a string.");
    out.skill = input.skill;
  }
  if (input.monster !== undefined) out.monster = name(input.monster, "monster");
  if (input.enemyResist !== undefined) out.enemyResist = numberMap(input.enemyResist, "enemyResist");
  if (input.sundered !== undefined) {
    if (typeof input.sundered !== "boolean") fail("sundered must be a boolean.");
    out.sundered = input.sundered;
  }
  if (input.versus !== undefined) out.versus = enumOf(input.versus, VERSUS, "versus");
  if (input.extraStats !== undefined) out.extraStats = numberMap(input.extraStats, "extraStats");
  if (input.timing !== undefined) out.timing = validateTiming(input.timing);
  if (input.inventory !== undefined) out.inventory = validateInventory(input.inventory);
  if (input.ownership !== undefined) out.ownership = enumOf(input.ownership, ["unrestricted", "private", "stash"], "ownership");
  if (input.stashRevision !== undefined) {
    if (!Number.isInteger(input.stashRevision) || input.stashRevision < 0) fail("stashRevision must be a nonnegative integer.");
    out.stashRevision = input.stashRevision;
  }
  if (input.monsterId !== undefined) out.monsterId = name(input.monsterId, "monsterId");
  if (input.target !== undefined) out.target = validateTarget(input.target);
  if (input.recovery !== undefined) out.recovery = validateRecovery(input.recovery);
  if (input.charms !== undefined) out.charms = validateCharms(input.charms);
  if (input.mercenary !== undefined) out.mercenary = validateMercenary(input.mercenary);
  if (input.questRewards !== undefined) {
    out.questRewards = validateQuestRewards(input.questRewards);
    if (out.questRewards && out.questsDone) fail("Quest reward modes conflict: a quest reward profile cannot be combined with questsDone set to true.");
  }
  return out;
}

function validateQuestRewards(v) {
  if (!isObj(v)) fail("questRewards must be an object.");
  for (const k of Object.keys(v)) if (!["mode", "earned", "note"].includes(k)) fail(`Unknown questRewards field "${k}".`);
  const out = { mode: enumOf(v.mode, ["explicit", "unresolved"], "questRewards.mode") };
  if (v.earned !== undefined) {
    if (!isObj(v.earned)) fail("questRewards.earned must be an object.");
    const earned = {};
    for (const [tier, ids] of Object.entries(v.earned)) {
      if (!DIFFICULTIES.includes(tier)) fail(`Unknown quest difficulty "${tier}".`);
      if (!Array.isArray(ids) || ids.length > 7) fail(`questRewards.earned.${tier} must list at most 7 reward ids.`);
      const seen = new Set();
      for (const id of ids) {
        if (typeof id !== "string" || !QUEST_REWARD_IDS.has(id)) fail(`Unknown quest reward "${id}" in ${tier}.`);
        if (seen.has(id)) fail(`Quest reward "${id}" is claimed twice in ${tier}.`);
        seen.add(id);
      }
      if (ids.length) earned[tier] = [...ids];
    }
    if (Object.keys(earned).length) out.earned = earned;
  }
  if (v.note !== undefined) {
    if (typeof v.note !== "string" || v.note.length > 300) fail("questRewards.note must be a string of at most 300 characters.");
    out.note = v.note;
  }
  return out;
}

function validateTarget(v) {
  if (!isObj(v)) fail("target must be an object.");
  for (const k of Object.keys(v)) if (!["kind", "id", "difficulty", "enemyResist", "versus", "sundered"].includes(k)) fail(`Unknown target field "${k}".`);
  const out = { kind: enumOf(v.kind, ["average", "monster"], "target.kind") };
  if (v.id !== undefined) out.id = name(v.id, "target.id");
  if (v.difficulty !== undefined) out.difficulty = enumOf(v.difficulty, DIFFICULTIES, "target.difficulty");
  if (v.enemyResist !== undefined) out.enemyResist = numberMap(v.enemyResist, "target.enemyResist");
  if (v.versus !== undefined) out.versus = enumOf(v.versus, VERSUS, "target.versus");
  if (v.sundered !== undefined) {
    if (typeof v.sundered !== "boolean") fail("target.sundered must be a boolean.");
    out.sundered = v.sundered;
  }
  return out;
}

function validateRecovery(v) {
  if (!isObj(v)) fail("recovery must be an object.");
  for (const k of Object.keys(v)) if (!["breakpoints", "source"].includes(k)) fail(`Unknown recovery field "${k}".`);
  validateBreakpointRows(v.breakpoints, "recovery.breakpoints");
  const out = { breakpoints: structuredClone(v.breakpoints) };
  if (v.source !== undefined) {
    if (typeof v.source !== "string") fail("recovery.source must be a string.");
    out.source = v.source;
  }
  return out;
}

function validateCharms(v) {
  if (!isObj(v)) fail("charms must be an object.");
  for (const k of Object.keys(v)) if (!["grid", "placements", "reserved", "verified"].includes(k)) fail(`Unknown charms field "${k}".`);
  if (!isObj(v.grid) || !Number.isInteger(v.grid.width) || !Number.isInteger(v.grid.height) || v.grid.width < 1 || v.grid.height < 1)
    fail("charms.grid needs positive integer width and height.");
  if (!Array.isArray(v.placements) || v.placements.length > 80) fail("charms.placements must be an array of at most 80 entries.");
  const seenPlacements = new Set();
  for (const [i, p] of v.placements.entries()) {
    if (!isObj(p) || typeof p.copyId !== "string" || !p.copyId || typeof p.code !== "string" || !p.code ||
        !Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 0 || p.y < 0)
      fail("charms.placements entries need copyId, code and nonnegative integer x and y.");
    if (seenPlacements.has(p.copyId)) fail(`charms.placements repeats copy ${p.copyId}.`);
    seenPlacements.add(p.copyId);
    if (p.locked !== undefined && typeof p.locked !== "boolean") fail("charms.placements.locked must be a boolean.");
    // The exact snapshot accepted with the placement. The planner rechecks it
    // against the owned copy; a document cannot widen what may contribute.
    if (p.snapshot !== undefined) {
      const path = `charms.placements[${i}].snapshot`;
      if (!isObj(p.snapshot)) fail(`${path} must be an object.`);
      for (const k of Object.keys(p.snapshot)) if (k !== "code" && k !== "mods") fail(`Unknown ${path} field "${k}".`);
      name(p.snapshot.code, `${path}.code`);
      if (p.snapshot.mods !== undefined) {
        if (!Array.isArray(p.snapshot.mods) || p.snapshot.mods.length > 12) fail(`${path}.mods must be an array of at most 12 entries.`);
        for (const m of p.snapshot.mods ?? [])
          if (!isObj(m) || typeof m.stat !== "string" || !m.stat || !Number.isFinite(m.min) || !Number.isFinite(m.max))
            fail(`${path}.mods entries need a stat and numeric min/max.`);
      }
    }
  }
  if (v.reserved !== undefined) {
    if (!Array.isArray(v.reserved)) fail("charms.reserved must be an array.");
    for (const cell of v.reserved) if (!Array.isArray(cell) || cell.length !== 2 || !cell.every((n) => Number.isInteger(n) && n >= 0)) fail("charms.reserved entries must be [x, y] nonnegative integer pairs.");
  }
  if (v.verified !== undefined && typeof v.verified !== "boolean") fail("charms.verified must be a boolean.");
  return structuredClone(v);
}

function validateMercenary(v) {
  if (!isObj(v)) fail("mercenary must be an object.");
  for (const k of Object.keys(v)) if (!["variant", "level", "difficulty", "gear", "effectsEnabled"].includes(k)) fail(`Unknown mercenary field "${k}".`);
  const out = { variant: name(v.variant, "mercenary.variant") };
  if (!Number.isInteger(v.level) || v.level < 1 || v.level > 99) fail("mercenary.level must be an integer from 1 to 99.");
  out.level = v.level;
  if (v.difficulty !== undefined) out.difficulty = enumOf(v.difficulty, DIFFICULTIES, "mercenary.difficulty");
  if (v.gear !== undefined) {
    if (!isObj(v.gear)) fail("mercenary.gear must be an object.");
    const gear = {};
    for (const [slot, eq] of Object.entries(v.gear)) {
      if (!["weapon", "helm", "armor"].includes(slot)) fail(`Unknown mercenary gear slot "${slot}".`);
      gear[slot] = validateExactEntry(eq, `mercenary.gear.${slot}`);
    }
    out.gear = gear;
  }
  if (v.effectsEnabled !== undefined) {
    if (typeof v.effectsEnabled !== "boolean") fail("mercenary.effectsEnabled must be a boolean.");
    out.effectsEnabled = v.effectsEnabled;
  }
  return out;
}

/** Expand a version-1 single filler into the version-2 ordered list, when the
 *  socket count is known. Without a count the legacy field is preserved and the
 *  server expands it against the resolved item. */
export function expandLegacyEquipment(draft, socketCounts = {}) {
  const out = structuredClone(draft);
  for (const [slot, eq] of Object.entries(out.equipment ?? {})) {
    if (eq.filler !== undefined && eq.fillers === undefined) {
      const n = socketCounts[slot] ?? eq.sockets;
      if (Number.isInteger(n) && n > 0) { eq.fillers = Array(n).fill(eq.filler); delete eq.filler; }
    }
  }
  return out;
}

export function serializeDocument(nameValue, draft, dataRevision) {
  return {
    format: FORMAT,
    version: CURRENT_VERSION,
    name: nameValue ?? "",
    ...(dataRevision ? { dataRevision } : {}),
    draft: validateDraft(draft),
  };
}

export function parseDocument(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { fail("Import failed: the file is not valid JSON."); }
  if (!isObj(doc)) fail("Import failed: the build document must be a JSON object.");
  if (doc.format !== FORMAT) fail(`Import failed: expected format "${FORMAT}".`);
  if (!Number.isInteger(doc.version) || doc.version < 1) fail("Import failed: document version is missing or invalid.");
  if (doc.version > CURRENT_VERSION) fail(`Import failed: this build uses format version ${doc.version}, but this planner supports up to version ${CURRENT_VERSION}.`);
  if (doc.name !== undefined && typeof doc.name !== "string") fail("Import failed: document name must be a string.");
  if (!isObj(doc.draft)) fail("Import failed: document has no draft.");
  let draft;
  try { draft = validateDraft(doc.draft); }
  catch (e) { fail(`Import failed: ${e.message}`); }
  return { name: doc.name ?? "", version: doc.version, dataRevision: typeof doc.dataRevision === "string" ? doc.dataRevision : undefined, draft };
}

/** Size-gated import: rejects oversized payloads before parsing. */
export function importDocument(text) {
  if (typeof text !== "string") fail("Import failed: expected file contents as text.");
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES)
    fail(`Import failed: file exceeds the ${MAX_IMPORT_BYTES} byte limit for build documents.`);
  return parseDocument(text);
}

export function newRecordId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "build-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

/** A library record: stable identity, monotonic revision, portable document. */
export function newRecord(nameValue, draft, dataRevision) {
  return {
    id: newRecordId(),
    name: nameValue ?? "",
    revision: 1,
    updatedAt: Date.now(),
    document: serializeDocument(nameValue ?? "", draft, dataRevision),
  };
}

export function isUntitled(record) { return !record.name?.trim(); }
export function displayName(record) { return record.name?.trim() || "Untitled draft"; }

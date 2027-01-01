// Shared local stash: versioned, portable, revision-checked.
// Pure functions only: no DOM, no storage. A stash is one document per browser
// origin. Copies are distinct even when identical in name; loose runes and
// socketed bases are counted resources. Installed fillers belong to their
// copy and never count as loose stock.
export const STASH_FORMAT = "horadric-stash";
export const STASH_VERSION = 1;
export const MAX_STASH_BYTES = 262144; // 256 KiB

const fail = (msg) => { throw new Error(msg); };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const name = (v, what) => {
  if (typeof v !== "string" || !v.trim() || v.length > 150) fail(`${what} must be a non-empty string of at most 150 characters.`);
  return v;
};

export function emptyStash() {
  return { format: STASH_FORMAT, version: STASH_VERSION, revision: 1, updatedAt: Date.now(), copies: [], runes: {}, bases: [] };
}

export function newCopyId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "copy-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

/** Validate and normalize a copy. `path` prefixes errors with the copy location. */
export function validateCopy(input, path = "copies") {
  if (!isObj(input)) fail(`${path} entries must be objects.`);
  const out = { id: name(input.id, `${path}.id`) };
  if (!["item", "runeword", "charm"].includes(input.kind)) fail(`${path}.kind must be item, runeword or charm.`);
  out.kind = input.kind;
  out.name = name(input.name, `${path}.name`);
  if (input.base !== undefined) {
    if (typeof input.base !== "string" || !input.base) fail(`${path}.base must be a non-empty string.`);
    out.base = input.base;
  }
  // A charm copy always carries its table base: the footprint and the
  // distinction between Small, Large, Grand and Sunder come from it.
  if (out.kind === "charm") {
    if (input.code !== undefined && (typeof input.code !== "string" || !input.code)) fail(`${path}.code must be a non-empty string.`);
    if (input.code === undefined && input.base === undefined) fail(`${path}.code is required for a charm copy (for example cm1, cm2, cm3).`);
    out.code = input.code ?? input.base;
  } else if (input.code !== undefined) fail(`${path}.code is only valid on charm copies.`);
  if (input.rolls !== undefined) {
    if (!isObj(input.rolls)) fail(`${path}.rolls must be an object.`);
    for (const [k, n] of Object.entries(input.rolls)) if (!Number.isSafeInteger(n)) fail(`${path}.rolls.${k} must be a whole number.`);
    out.rolls = structuredClone(input.rolls);
  }
  if (input.fillers !== undefined) {
    if (!Array.isArray(input.fillers) || input.fillers.length > 6) fail(`${path}.fillers must be an array of at most 6 positions.`);
    for (const f of input.fillers) if (f !== null && (typeof f !== "string" || !f)) fail(`${path}.fillers entries must be strings or null.`);
    out.fillers = [...input.fillers];
  }
  if (input.mods !== undefined) {
    // Declared properties: only used for charms with no table counterpart,
    // always labelled as declared and still gated by activation and modelling.
    if (!Array.isArray(input.mods) || input.mods.length > 12) fail(`${path}.mods must be an array of at most 12 entries.`);
    for (const m of input.mods ?? []) {
      if (!isObj(m) || typeof m.stat !== "string" || !m.stat || !Number.isFinite(m.min) || !Number.isFinite(m.max))
        fail(`${path}.mods entries need a stat and numeric min/max.`);
      if (m.param !== undefined && typeof m.param !== "string") fail(`${path}.mods.param must be a string.`);
    }
    out.mods = structuredClone(input.mods);
  }
  return out;
}

/** Validate a whole stash document. Duplicate copy IDs anywhere fail the whole document. */
export function validateStash(input) {
  if (!isObj(input)) fail("Stash must be a JSON object.");
  if (input.format !== STASH_FORMAT) fail(`Expected stash format "${STASH_FORMAT}".`);
  if (!Number.isInteger(input.version) || input.version < 1) fail("Stash version is missing or invalid.");
  if (input.version > STASH_VERSION) fail(`This stash uses version ${input.version}, but this planner supports up to version ${STASH_VERSION}.`);
  if (input.revision !== undefined && (!Number.isInteger(input.revision) || input.revision < 1)) fail("Stash revision must be a positive integer.");
  if (!Array.isArray(input.copies)) fail("Stash copies must be an array.");
  const seen = new Set();
  const copies = input.copies.map((c, i) => {
    const copy = validateCopy(c, `copies[${i}]`);
    if (seen.has(copy.id)) fail(`Duplicate copy id "${copy.id}" at copies[${i}].`);
    seen.add(copy.id);
    return copy;
  });
  if (!isObj(input.runes)) fail("Stash runes must be an object of counts.");
  const runes = {};
  for (const [k, n] of Object.entries(input.runes)) {
    if (!isCount(n)) fail(`runes.${k} must be a nonnegative integer count.`);
    if (n > 0) runes[k] = n;
  }
  if (!Array.isArray(input.bases)) fail("Stash bases must be an array.");
  const bases = [];
  for (let i = 0; i < input.bases.length; i++) {
    const b = input.bases[i];
    if (!isObj(b) || typeof b.code !== "string" || !b.code || !Number.isInteger(b.sockets) || b.sockets < 1 || !isCount(b.count))
      fail(`bases[${i}] needs a code, positive integer sockets and a nonnegative integer count.`);
    if (b.count > 0) bases.push({ code: b.code, sockets: b.sockets, count: b.count });
  }
  return { format: STASH_FORMAT, version: STASH_VERSION, revision: input.revision ?? 1, updatedAt: typeof input.updatedAt === "number" ? input.updatedAt : Date.now(), copies, runes, bases };
}

export function serializeStash(stash) {
  const v = validateStash(stash);
  return { ...v, updatedAt: Date.now() };
}

export function parseStash(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { fail("Stash import failed: the file is not valid JSON."); }
  return validateStash(doc);
}

/** Size-gated import: rejects oversized payloads before parsing. */
export function importStash(text) {
  if (typeof text !== "string") fail("Stash import failed: expected file contents as text.");
  if (new TextEncoder().encode(text).length > MAX_STASH_BYTES)
    fail(`Stash import failed: file exceeds the ${MAX_STASH_BYTES} byte limit for stash backups.`);
  return parseStash(text);
}

export function addCopy(stash, copy) {
  const v = validateStash(stash);
  const next = validateCopy({ ...copy, id: copy.id ?? newCopyId() });
  if (v.copies.some((c) => c.id === next.id)) fail(`A copy with id "${next.id}" already exists.`);
  return { ...v, copies: [...v.copies, next] };
}

export function updateCopy(stash, id, patch) {
  const v = validateStash(stash);
  const idx = v.copies.findIndex((c) => c.id === id);
  if (idx < 0) fail(`No stash copy with id "${id}".`);
  // A null patch value clears an optional field, so removing every roll or
  // declared property really removes it. Stored documents stay strict.
  const merged = { ...v.copies[idx], ...patch, id };
  for (const key of ["base", "rolls", "fillers", "mods"]) if (merged[key] === null) delete merged[key];
  const next = validateCopy(merged);
  return { ...v, copies: v.copies.map((c) => (c.id === id ? next : c)) };
}

export function removeCopy(stash, id) {
  const v = validateStash(stash);
  if (!v.copies.some((c) => c.id === id)) fail(`No stash copy with id "${id}".`);
  return { ...v, copies: v.copies.filter((c) => c.id !== id) };
}

export function setRuneCount(stash, rune, count) {
  if (!isCount(count)) fail(`Rune count for ${rune} must be a nonnegative integer.`);
  const v = validateStash(stash);
  const runes = { ...v.runes };
  if (count === 0) delete runes[rune]; else runes[rune] = count;
  return { ...v, runes };
}

export function setBaseCount(stash, code, sockets, count) {
  if (!Number.isInteger(sockets) || sockets < 1) fail("Base sockets must be a positive integer.");
  if (!isCount(count)) fail("Base count must be a nonnegative integer.");
  const v = validateStash(stash);
  const bases = v.bases.filter((b) => !(b.code === code && b.sockets === sockets));
  if (count > 0) bases.push({ code, sockets, count });
  return { ...v, bases };
}

/** Stable JSON for the copy-shaped values this module accepts: two documents
 *  that mean the same thing must produce the same string whatever order their
 *  roll or mod keys happened to arrive in. */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
}
const content = JSON.stringify;

/** Difference between two stash documents, both validated first, by copy id and
 *  resource key. `revision` and `updatedAt` are bookkeeping, not content, so a
 *  backup that differs only in those is reported identical: confirming it again
 *  changes nothing. */
export function stashDiff(before, after) {
  const a = validateStash(before), b = validateStash(after);
  const byId = new Map(a.copies.map((c) => [c.id, c]));
  const added = [], changed = [];
  for (const copy of b.copies) {
    const previous = byId.get(copy.id);
    if (!previous) { added.push(copy); continue; }
    const fields = [...new Set([...Object.keys(previous), ...Object.keys(copy)])]
      .filter((k) => k !== "id")
      .filter((k) => content(canonical(previous[k])) !== content(canonical(copy[k])))
      .sort();
    if (fields.length) changed.push({ id: copy.id, name: copy.name, from: previous, to: copy, fields });
  }
  const nextIds = new Set(b.copies.map((c) => c.id));
  const removed = a.copies.filter((c) => !nextIds.has(c.id));
  const runes = [...new Set([...Object.keys(a.runes), ...Object.keys(b.runes)])].sort()
    .map((rune) => ({ rune, from: a.runes[rune] ?? 0, to: b.runes[rune] ?? 0, delta: (b.runes[rune] ?? 0) - (a.runes[rune] ?? 0) }))
    .filter((r) => r.delta !== 0);
  const baseKey = (x) => `${x.code}|${x.sockets}`;
  const baseFrom = new Map(a.bases.map((x) => [baseKey(x), x]));
  const baseTo = new Map(b.bases.map((x) => [baseKey(x), x]));
  const bases = [...new Set([...baseFrom.keys(), ...baseTo.keys()])].sort()
    .map((k) => {
      const from = baseFrom.get(k)?.count ?? 0, to = baseTo.get(k)?.count ?? 0;
      return { code: baseFrom.get(k)?.code ?? baseTo.get(k).code, sockets: baseFrom.get(k)?.sockets ?? baseTo.get(k).sockets, from, to, delta: to - from };
    })
    .filter((x) => x.delta !== 0);
  return {
    identical: added.length === 0 && removed.length === 0 && changed.length === 0 && runes.length === 0 && bases.length === 0,
    copyCount: { from: a.copies.length, to: b.copies.length },
    added, removed, changed, runes, bases,
  };
}

/** Project a stash onto the engine's Inventory shape. Installed fillers are
 *  not loose stock; only the counted `runes`/`bases` entries appear. */
export function inventoryFromStash(stash) {
  const v = validateStash(stash);
  const items = [], runewords = [], bases = [], runes = [];
  for (const c of v.copies) {
    if (c.kind === "item") items.push(c.name);
    else if (c.kind === "runeword") runewords.push({ name: c.name, base: c.base ?? "" });
  }
  for (const b of v.bases) for (let i = 0; i < b.count; i++) bases.push({ code: b.code, sockets: b.sockets });
  for (const [r, n] of Object.entries(v.runes)) for (let i = 0; i < n; i++) runes.push(r);
  return { items, runewords, bases, runes };
}

/** Missing runes for a craft, given already-reserved loose runes (e.g. runes
 *  committed to another craft). Installed fillers are never available. */
export function craftShortage(stash, recipeRunes, reserved = {}) {
  const v = validateStash(stash);
  const need = new Map();
  for (const r of recipeRunes) need.set(r, (need.get(r) ?? 0) + 1);
  const missing = [];
  for (const [r, n] of need) {
    const have = (v.runes[r] ?? 0) - (reserved[r] ?? 0);
    if (n > have) missing.push({ rune: r, missing: n - Math.max(0, have) });
  }
  return missing;
}

/** True when an owned finished copy of this runeword on this base exists;
 *  crafting then costs nothing. */
export function hasFinishedWord(stash, nameValue, base) {
  const v = validateStash(stash);
  return v.copies.some((c) => c.kind === "runeword" && c.name === nameValue && (base === undefined || c.base === base));
}

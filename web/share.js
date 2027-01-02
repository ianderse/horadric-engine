// Portable build sharing: an allowlisted public projection in a versioned
// base64url envelope. No server, no fetching, no compression. Private
// inventory, stash bindings, prices, local IDs and import diagnostics are
// stripped by construction, never by filtering after the fact.
//
// Version 2 carries what the two follow-up changes added: charm placements
// addressed by document-local references (so no stored copy id can travel) and
// exact hireling gear. Older payloads still decode, and arrive flagged.
import { validateDraft } from "./builddoc.js";

export const SHARE_FORMAT = "horadric-share";
export const SHARE_VERSION = 2;
export const MIN_SUPPORTED_VERSION = 1;
export const MAX_LINK_BYTES = 8192; // complete link, including fragment
export const MAX_DECODED_BYTES = 262144; // 256 KiB decoded JSON
export const MAX_CHARMS = 80;
/** Prefix for the throwaway ids given to shared charms. Real copy ids are
 *  generated ids, so a recipient's own copies can never look like these. */
export const CHARM_REF_PREFIX = "share-ref-";

const PAYLOAD_KEYS = ["format", "version", "label", "dataRevision", "draft"];
const EQUIPMENT_KEYS = ["id", "base", "filler", "fillers", "rolls"];
const CHARMS_KEYS = ["grid", "charms", "placements", "reserved", "verified"];
const CHARM_COPY_KEYS = ["ref", "code", "mods"];
const PLACEMENT_KEYS = ["ref", "x", "y", "locked"];
const SNAPSHOT_KEYS = ["code", "mods"];
// `param` is the func-11 table parameter (e.g. proc_SplashDamage), not private
// data: the engine attaches it to charm mods and the wire format carries it.
const MOD_KEYS = ["stat", "min", "max", "param"];
const MERCENARY_KEYS = ["variant", "level", "difficulty", "gear", "effectsEnabled"];
// The decoded draft may carry exactly what the projection can emit, plus
// `monster` (added with the legacy free-text target fix). Private fields
// (inventory, ownership, stashRevision) and unknowns are refused by name.
const DRAFT_KEYS = ["class", "level", "difficulty", "questsDone", "spareStats", "roll", "objective",
  "constraints", "equipment", "locks", "ranks", "keep", "skill", "monsterId", "monster", "target",
  "enemyResist", "sundered", "versus", "extraStats", "timing", "recovery", "charms", "mercenary",
  "questRewards"];
// Timing context and hit assumptions affect DPS. Breakpoint annotations and
// machine-local identifiers are excluded from the public document.
const TIMING_KEYS = ["stat", "source", "breakpoints", "hitsPerCycle", "hitChance", "context"];
const CONTEXT_KEYS = ["class", "skill", "weapon", "offhand"];
const RECOVERY_KEYS = ["source", "breakpoints"];
const BREAKPOINT_KEYS = ["minimum", "frames"];
const LEGACY_PLACEMENT_KEYS = ["code", "x", "y", "locked"];
// Worst-case allowance for `scheme://host[:port]/` when no origin is known
// (preview dialog, pasted code). Covers `https://` plus a 63-character host
// and a port. One measurement — linkBytesForCodeLength — feeds the encoder
// gate, shareSizes.linkBytes and linkFits, so the three cannot disagree.
export const HOST_ALLOWANCE_BYTES = 64;
function linkBytesForCodeLength(codeLength) {
  return codeLength + "#share=".length + HOST_ALLOWANCE_BYTES;
}

const fail = (msg) => { throw new Error(msg); };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const utf8Length = (s) => new TextEncoder().encode(s).length;

function onlyKeys(value, allowed, path) {
  if (!isObj(value)) fail(`${path} must be an object.`);
  for (const k of Object.keys(value)) if (!allowed.includes(k)) fail(`${path} carries an undisclosed field "${k}".`);
}

/** One equipped item, public fields only: identity, sockets, rolls. The
 *  sender's own binding fields (copyId and friends) are not copied, which is
 *  how they stay private; the decoder rejects them outright. */
function publicEntry(eq) {
  const out = { id: eq.id, base: eq.base };
  if (eq.fillers !== undefined) out.fillers = [...eq.fillers];
  else if (eq.filler !== undefined) out.filler = eq.filler;
  if (eq.rolls !== undefined) out.rolls = structuredClone(eq.rolls);
  return out;
}

function publicMods(mods, path) {
  if (!Array.isArray(mods) || mods.length > 12) fail(`${path} must be an array of at most 12 entries.`);
  return mods.map((m, i) => {
    // `code` is the public property-table descriptor the engine attaches to a
    // mod; the wire format re-reads it from the tables, so it is tolerated
    // here and dropped, never carried. `param` is kept: it is the func-11
    // table parameter that identifies the row (e.g. proc_SplashDamage).
    // copyId, price and anything else are refused by name.
    onlyKeys(m, [...MOD_KEYS, "code"], `${path}[${i}]`);
    if (typeof m.stat !== "string" || !m.stat || !Number.isFinite(m.min) || !Number.isFinite(m.max))
      fail(`${path} entries need a stat and numeric min/max.`);
    if (m.param !== undefined && typeof m.param !== "string")
      fail(`${path}[${i}].param must be a string.`);
    return { stat: m.stat, min: m.min, max: m.max, ...(m.param !== undefined ? { param: m.param } : {}) };
  });
}

// Projection picks the allowlisted fields and drops the rest by construction;
// shareOmissions names what was dropped. The decoder (checkShare*) is the
// side that refuses a row carrying anything else, by name.
function publicBreakpoints(rows, path) {
  if (!Array.isArray(rows)) fail(`${path} must be an array.`);
  return rows.map((row) => ({ minimum: row.minimum, frames: row.frames }));
}

function publicTiming(t, path) {
  const out = { stat: t.stat };
  for (const key of ["source", "hitsPerCycle", "hitChance"]) if (t[key] !== undefined) out[key] = t[key];
  if (t.context) out.context = Object.fromEntries(CONTEXT_KEYS.filter(k => t.context[k] !== undefined).map(k => [k, t.context[k]]));
  if (t.breakpoints !== undefined) out.breakpoints = publicBreakpoints(t.breakpoints, `${path}.breakpoints`);
  return out;
}

function publicRecovery(r, path) {
  const out = {};
  if (r.breakpoints !== undefined) out.breakpoints = publicBreakpoints(r.breakpoints, `${path}.breakpoints`);
  if (r.source !== undefined) out.source = r.source;
  return out;
}

/** Decoder-side mirror of the projection allowlists: a timing, recovery or
 *  breakpoint row carrying an undisclosed field is refused by name. */
function checkShareBreakpoints(rows, path) {
  if (!Array.isArray(rows)) fail(`${path} must be an array.`);
  rows.forEach((row, i) => onlyKeys(row, BREAKPOINT_KEYS, `${path}[${i}]`));
}
function checkShareTiming(t, path) {
  onlyKeys(t, TIMING_KEYS, path);
  if (t.context !== undefined) onlyKeys(t.context, CONTEXT_KEYS, `${path}.context`);
  if (t.breakpoints !== undefined) checkShareBreakpoints(t.breakpoints, `${path}.breakpoints`);
}
function checkShareRecovery(r, path) {
  onlyKeys(r, RECOVERY_KEYS, path);
  if (r.breakpoints !== undefined) checkShareBreakpoints(r.breakpoints, `${path}.breakpoints`);
}
function validateShareMods(mods, path) {
  if (!Array.isArray(mods)) fail(`${path} must be an array.`);
  mods.forEach((m, i) => {
    onlyKeys(m, MOD_KEYS, `${path}[${i}]`);
    if (typeof m.stat !== "string" || !m.stat || !Number.isFinite(m.min) || !Number.isFinite(m.max))
      fail(`${path} entries need a stat and numeric min/max.`);
    if (m.param !== undefined && typeof m.param !== "string")
      fail(`${path}[${i}].param must be a string.`);
  });
}

/** charms.placements speak `copyId`; the public format speaks document-local
 *  references. Two charms of one base stay two distinct entries, and no id
 *  that means anything in the sender's stash is ever written. */
function publicCharms(charms, path) {
  onlyKeys(charms, CHARMS_KEYS, path);
  const refs = new Map(); // sender copyId -> ordinal reference
  const list = [];
  const placements = [];
  charms.placements.forEach((p, i) => {
    const from = `${path}.placements[${i}]`;
    if (typeof p.code !== "string" || !p.code || !Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 0 || p.y < 0)
      fail(`${from} needs a base code and nonnegative integer x and y.`);
    let ref = refs.get(p.copyId);
    if (ref === undefined) {
      ref = list.length + 1;
      refs.set(p.copyId, ref);
      const entry = { ref, code: p.code };
      if (p.snapshot) {
        onlyKeys(p.snapshot, SNAPSHOT_KEYS, `${from}.snapshot`);
        if (p.snapshot.code !== undefined && p.snapshot.code !== p.code)
          fail(`${from}.snapshot describes base ${p.snapshot.code}, not ${p.code}.`);
        if (p.snapshot.mods !== undefined) entry.mods = publicMods(p.snapshot.mods, `${from}.snapshot.mods`);
      }
      list.push(entry);
    }
    const placement = { ref, x: p.x, y: p.y };
    if (p.locked !== undefined) placement.locked = p.locked === true;
    placements.push(placement);
  });
  const out = { grid: { width: charms.grid.width, height: charms.grid.height }, charms: list, placements };
  if (charms.reserved !== undefined) out.reserved = structuredClone(charms.reserved);
  // A sender's claim is carried as a disclosure only; the receiver's own
  // evidence decides whether any charm counts.
  if (charms.verified !== undefined) out.verified = charms.verified === true;
  return out;
}

/** Build the public projection from a validated draft. */
export function projectForShare(draft, { label, dataRevision } = {}) {
  const d = validateDraft(draft);
  const equipment = {};
  for (const [slot, eq] of Object.entries(d.equipment ?? {})) equipment[slot] = publicEntry(eq);
  const out = {
    class: d.class, level: d.level, difficulty: d.difficulty, questsDone: d.questsDone,
    spareStats: d.spareStats, roll: d.roll, objective: d.objective,
    constraints: structuredClone(d.constraints ?? {}), equipment, locks: [...(d.locks ?? [])],
    ranks: structuredClone(d.ranks ?? {}), keep: structuredClone(d.keep ?? {}),
  };
  if (d.skill) out.skill = d.skill;
  if (d.monsterId) out.monsterId = d.monsterId;
  if (d.monster) out.monster = d.monster;
  if (d.target) out.target = structuredClone(d.target);
  if (d.enemyResist) out.enemyResist = structuredClone(d.enemyResist);
  if (d.sundered !== undefined) out.sundered = d.sundered;
  if (d.versus) out.versus = d.versus;
  if (d.extraStats) out.extraStats = structuredClone(d.extraStats);
  if (d.timing) out.timing = publicTiming(d.timing, "timing");
  if (d.recovery) out.recovery = publicRecovery(d.recovery, "recovery");
  if (d.charms) out.charms = publicCharms(d.charms, "charms");
  if (d.mercenary) {
    const m = d.mercenary;
    const gear = {};
    for (const [slot, eq] of Object.entries(m.gear ?? {})) gear[slot] = publicEntry(eq);
    out.mercenary = {
      variant: m.variant, level: m.level,
      ...(m.difficulty !== undefined ? { difficulty: m.difficulty } : {}),
      ...(m.effectsEnabled !== undefined ? { effectsEnabled: m.effectsEnabled !== false } : {}),
      gear,
    };
  }
  if (d.questRewards) {
    // The disclosed modeled credit travels; the private note never does.
    out.questRewards = {
      mode: d.questRewards.mode,
      ...(d.questRewards.earned ? { earned: structuredClone(d.questRewards.earned) } : {}),
    };
  }
  const payload = { format: SHARE_FORMAT, version: SHARE_VERSION, draft: out };
  if (label) payload.label = String(label).slice(0, 150);
  if (dataRevision) payload.dataRevision = String(dataRevision).slice(0, 40);
  return payload;
}

/** Names what a share will NOT send, for the UI to disclose before the user
 *  copies a link. Pure inspection of the draft as held; nothing is sent or
 *  stored. The projection drops the same things by construction, so this
 *  list and the wire format cannot drift apart in what they claim. */
export function shareOmissions(draft) {
  if (!isObj(draft)) return [];
  const out = [];
  const privateTop = ["inventory", "ownership", "stashRevision"].filter((k) => draft[k] !== undefined);
  if (privateTop.length) out.push(`private fields not shared: ${privateTop.join(", ")}`);
  const copyIdsIn = (map) => (isObj(map) ? Object.values(map).filter((e) => isObj(e) && e.copyId !== undefined).length : 0);
  const gearCopyIds = copyIdsIn(draft.equipment) + (isObj(draft.mercenary) ? copyIdsIn(draft.mercenary.gear) : 0);
  if (gearCopyIds) out.push(`${gearCopyIds} local copy id${gearCopyIds === 1 ? "" : "s"} dropped from equipment`);
  const placements = Array.isArray(draft.charms?.placements) ? draft.charms.placements : [];
  if (placements.length)
    out.push(`${placements.length} charm copy id${placements.length === 1 ? "" : "s"} replaced by document-local references`);
  const rowExtras = (rows) => (Array.isArray(rows)
    ? rows.reduce((n, row) => n + (isObj(row) ? Object.keys(row).filter((k) => !BREAKPOINT_KEYS.includes(k)).length : 0), 0)
    : 0);
  const topExtras = (obj, allowed) => (isObj(obj) ? Object.keys(obj).filter((k) => !allowed.includes(k)) : []);
  if (topExtras(draft.charms?.grid, ["width", "height"]).length) out.push("Private charm grid fields omitted");
  if (draft.timing !== undefined) {
    const n = rowExtras(draft.timing.breakpoints);
    if (n) out.push(`${n} private key${n === 1 ? "" : "s"} dropped from timing breakpoints`);
    const dropped = topExtras(draft.timing, TIMING_KEYS);
    if (dropped.length) out.push(`timing fields not shared: ${dropped.join(", ")}`);
  }
  if (draft.recovery !== undefined) {
    const n = rowExtras(draft.recovery.breakpoints);
    if (n) out.push(`${n} private key${n === 1 ? "" : "s"} dropped from recovery breakpoints`);
  }
  const modCodes = placements.reduce(
    (n, p) => n + (Array.isArray(p.snapshot?.mods) ? p.snapshot.mods.filter((m) => isObj(m) && m.code !== undefined).length : 0), 0);
  if (modCodes) out.push(`${modCodes} mod property code${modCodes === 1 ? "" : "s"} dropped from charm snapshots`);
  if (draft.questRewards?.note !== undefined) out.push("quest reward note is private text and is not shared");
  return out;
}

/** What a share contains and what it never contains, computed from the payload
 *  that would actually be sent, for the preview dialog. */
export function sharePreview(draft, { label, dataRevision } = {}) {
  const payload = projectForShare(draft, { label, dataRevision });
  const d = payload.draft;
  const gearSlots = Object.keys(d.equipment ?? {}).length;
  const included = [
    `class, level, difficulty, primary skill, ${Object.keys(d.ranks ?? {}).length} hard ranks`,
    `${gearSlots} equipped item${gearSlots === 1 ? "" : "s"} by id, base, sockets and rolls`,
    "locks, constraints, objective, spare stats, roll policy",
  ];
  if (d.target || d.monsterId) included.push("target encounter");
  if (d.extraStats) included.push("measured extra stats you entered");
  if (d.timing || d.recovery) included.push("timing and recovery profiles");
  const charms = d.charms;
  const withValues = charms ? charms.charms.filter((c) => c.mods).length : 0;
  if (charms) included.push(`${charms.placements.length} placed charm${charms.placements.length === 1 ? "" : "s"} on a ${charms.grid.width}×${charms.grid.height} board (${withValues} with accepted values)`);
  const mercGear = d.mercenary ? Object.keys(d.mercenary.gear ?? {}).length : 0;
  if (d.mercenary) included.push(`hireling ${d.mercenary.variant} at level ${d.mercenary.level} with ${mercGear} item${mercGear === 1 ? "" : "s"}`);
  if (payload.label) included.push(`the public label "${payload.label}"`);
  const excluded = [
    "private inventory and shared-stash bindings",
    "stash revision and every local copy id",
    "prices, purchase info and import history",
    "charm copy identities (replaced by document-local references)",
    "player name, unless you add a public label",
  ];
  const dropped = [];
  if (draft.ownership !== undefined || draft.inventory !== undefined || draft.stashRevision !== undefined)
    dropped.push("ownership limits and stock references were removed; the recipient searches unrestricted");
  if (charms && withValues < charms.charms.length)
    dropped.push(`${charms.charms.length - withValues} charm copy/ies carry no accepted values; the recipient re-reads them from its own tables`);
  const sizes = shareSizes(payload);
  return {
    payload, included, excluded, dropped,
    ownershipRemoved: draft.ownership === "stash" || draft.ownership === "private" || draft.inventory !== undefined || draft.stashRevision !== undefined,
    legacy: false,
    ...sizes,
  };
}

/** Exact byte counts for the link and the file, so the dialog can promise the
 *  reader which of the two will work. */
export function shareSizes(payload) {
  const json = JSON.stringify(payload);
  // fileBytes measures the bytes of the file actually emitted by
  // shareFileText (pretty-printed), the same text the decoder bounds — not
  // the compact JSON that happens to be encoded into a link.
  const fileText = shareFileText(payload);
  const jsonBytes = utf8Length(json);
  // Exact base64url length for jsonBytes, padding stripped.
  const codeLength = Math.ceil(jsonBytes / 3) * 4 - ((3 - (jsonBytes % 3)) % 3);
  const linkBytes = linkBytesForCodeLength(codeLength);
  return {
    jsonBytes,
    fileBytes: utf8Length(fileText),
    linkBytes,
    linkFits: linkBytes <= MAX_LINK_BYTES,
    fileFits: utf8Length(fileText) <= MAX_DECODED_BYTES,
  };
}

function encodeBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function decodeBase64Url(text) {
  const b64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Encode a payload. Returns the fragment code; throws when the complete
 *  link would exceed the documented budget (caller offers the file fallback). */
export function encodeShare(payload) {
  const json = JSON.stringify(payload);
  if (utf8Length(json) > MAX_DECODED_BYTES) fail("Shared build exceeds the 256 KiB document limit.");
  const code = encodeBase64Url(new TextEncoder().encode(json));
  const linkBytes = linkBytesForCodeLength(code.length);
  if (linkBytes > MAX_LINK_BYTES)
    fail(`Shared build link would be ${linkBytes} bytes, over the ${MAX_LINK_BYTES}-byte limit (8 KiB link budget); use the sanitized file instead.`);
  return code;
}

/** Turn a validated public payload into a draft this planner can evaluate:
 *  charm references become throwaway copy ids, so a shared board never borrows
 *  a identity from the recipient's stash. */
function materialize(json) {
  const legacy = json.version < SHARE_VERSION;
  const notes = [];
  const raw = json.draft;
  // Refuse private fields at draft level by name, before anything is cloned
  // into a draft: inventory, ownership and stashRevision never travel.
  onlyKeys(raw, DRAFT_KEYS, "draft");
  if (raw.questRewards !== undefined) onlyKeys(raw.questRewards, ["mode", "earned"], "questRewards");
  if (raw.timing !== undefined) checkShareTiming(raw.timing, "timing");
  if (raw.recovery !== undefined) checkShareRecovery(raw.recovery, "recovery");
  if (legacy) notes.push(`This link was written by an older planner (format version ${json.version}).`);
  const draft = structuredClone(raw);
  // Private bindings are not merely unused here: they are refused, so a sender
  // cannot hand the recipient an id that resolves inside the recipient's stash.
  for (const [slot, eq] of Object.entries(draft.equipment ?? {})) onlyKeys(eq, EQUIPMENT_KEYS, `equipment.${slot}`);
  const charms = draft.charms;
  if (charms) {
    onlyKeys(charms, CHARMS_KEYS, "charms");
    if (charms.grid !== undefined) onlyKeys(charms.grid, ["width", "height"], "charms.grid");
    if (Array.isArray(charms.charms)) {
      const byRef = new Map();
      charms.charms.forEach((c, i) => {
        const path = `charms.charms[${i}]`;
        onlyKeys(c, CHARM_COPY_KEYS, path);
        if (c.mods !== undefined) validateShareMods(c.mods, `${path}.mods`);
        if (!Number.isInteger(c.ref) || c.ref < 1 || c.ref > MAX_CHARMS) fail(`${path}.ref must be a positive integer.`);
        if (byRef.has(c.ref)) fail(`${path}.ref ${c.ref} is used twice.`);
        byRef.set(c.ref, { code: c.code, mods: c.mods });
      });
      charms.placements = (charms.placements ?? []).map((p, i) => {
        const path = `charms.placements[${i}]`;
        onlyKeys(p, PLACEMENT_KEYS, path);
        const copy = byRef.get(p.ref);
        if (!copy) fail(`${path}.ref ${p.ref} names a charm this document does not carry.`);
        return { copyId: CHARM_REF_PREFIX + p.ref, code: copy.code, x: p.x, y: p.y, ...(p.locked !== undefined ? { locked: p.locked } : {}), snapshot: { code: copy.code, ...(copy.mods ? { mods: copy.mods } : {}) } };
      });
      delete charms.charms;
      if (charms.placements.length > MAX_CHARMS) fail(`charms.placements carries more than ${MAX_CHARMS} entries.`);
    } else {
      // Version 1 stripped placement identities altogether, which the ordinary
      // draft validator cannot accept. Give each position its own throwaway id
      // and tell the reader the board needs re-checking.
      if (!Array.isArray(charms.placements)) fail("charms.placements must be an array.");
      // Version 1 placements go through the same key check as everything
      // else: a copyId, price or inventory field is refused by name, never
      // spread into the materialized draft.
      charms.placements = charms.placements.map((p, i) => {
        const path = `charms.placements[${i}]`;
        onlyKeys(p, LEGACY_PLACEMENT_KEYS, path);
        return { code: p.code, x: p.x, y: p.y, ...(p.locked !== undefined ? { locked: p.locked } : {}), copyId: CHARM_REF_PREFIX + (i + 1) };
      });
      notes.push("This older link carries charm positions without accepted values: review the board before trusting its charms.");
    }
  }
  const merc = draft.mercenary;
  if (merc) onlyKeys(merc, MERCENARY_KEYS, "mercenary");
  if (merc?.gear) {
    for (const [slot, eq] of Object.entries(merc.gear)) onlyKeys(eq, EQUIPMENT_KEYS, `mercenary.gear.${slot}`);
  }
  return { draft, legacy, notes };
}

/** Decode a pasted URL fragment, bare code, or JSON file text. Validates
 *  structure and bounds before any rendering; never fetches. */
export function decodeShare(text) {
  if (typeof text !== "string" || !text.trim()) fail("Paste a shared link, code, or choose a shared-build file.");
  const trimmed = text.trim();
  let json;
  if (trimmed.startsWith("{")) {
    if (utf8Length(trimmed) > MAX_DECODED_BYTES) fail("Shared build exceeds the 256 KiB document limit.");
    try { json = JSON.parse(trimmed); } catch { fail("Shared build file is not valid JSON."); }
  } else {
    const code = trimmed.includes("#share=") ? trimmed.split("#share=")[1].split("&")[0] : trimmed;
    if (!/^[A-Za-z0-9_-]+$/.test(code)) fail("Shared code contains unexpected characters.");
    // Even with an empty host, a code this long cannot fit the link budget.
    // (The encoder gate measures with the worst-case host allowance instead.)
    if (code.length + "#share=".length > MAX_LINK_BYTES)
      fail(`Shared build link would be at least ${code.length + "#share=".length} bytes, over the ${MAX_LINK_BYTES}-byte limit (8 KiB link budget).`);
    let bytes;
    try { bytes = decodeBase64Url(code); } catch { fail("Shared code is not valid base64url."); }
    if (bytes.length > MAX_DECODED_BYTES) fail("Shared build exceeds the 256 KiB document limit.");
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { fail("Shared code does not decode to JSON."); }
  }
  onlyKeys(json, PAYLOAD_KEYS, "shared build");
  if (json.format !== SHARE_FORMAT) fail(`Expected shared-build format "${SHARE_FORMAT}".`);
  if (!Number.isInteger(json.version) || json.version < MIN_SUPPORTED_VERSION) fail("Shared build version is missing or invalid.");
  if (json.version > SHARE_VERSION) fail(`This shared build uses version ${json.version}, but this planner supports up to version ${SHARE_VERSION}.`);
  if (!isObj(json.draft)) fail("Shared build has no draft.");
  const { draft, legacy, notes } = materialize(json);
  try { validateDraft(draft); } catch (e) { fail(`Shared build draft is invalid: ${e.message}`); }
  return {
    label: typeof json.label === "string" ? json.label : undefined,
    dataRevision: typeof json.dataRevision === "string" ? json.dataRevision : undefined,
    version: json.version, legacy, notes, draft,
  };
}

/** Sanitized file text for the oversize fallback: the public projection only. */
export function shareFileText(payload) {
  return JSON.stringify(payload, null, 2);
}

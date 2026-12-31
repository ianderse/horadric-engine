// Portable build sharing: an allowlisted public projection in a versioned
// base64url envelope. No server, no fetching, no compression. Private
// inventory, stash bindings, prices, local IDs and import diagnostics are
// stripped by construction, never by filtering after the fact.
import { validateDraft } from "./builddoc.js";

export const SHARE_FORMAT = "horadric-share";
export const SHARE_VERSION = 1;
export const MAX_LINK_BYTES = 8192; // complete link, including fragment
export const MAX_DECODED_BYTES = 262144; // 256 KiB decoded JSON

const fail = (msg) => { throw new Error(msg); };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Build the public projection from a validated draft. */
export function projectForShare(draft, { label, dataRevision } = {}) {
  const d = validateDraft(draft);
  const equipment = {};
  for (const [slot, eq] of Object.entries(d.equipment ?? {})) {
    const entry = { id: eq.id, base: eq.base };
    if (eq.fillers) entry.fillers = [...eq.fillers];
    else if (eq.filler) entry.filler = eq.filler;
    if (eq.rolls) entry.rolls = structuredClone(eq.rolls);
    equipment[slot] = entry;
  }
  const out = {
    class: d.class, level: d.level, difficulty: d.difficulty, questsDone: d.questsDone,
    spareStats: d.spareStats, roll: d.roll, objective: d.objective,
    constraints: structuredClone(d.constraints ?? {}), equipment, locks: [...(d.locks ?? [])],
    ranks: structuredClone(d.ranks ?? {}), keep: structuredClone(d.keep ?? {}),
  };
  if (d.skill) out.skill = d.skill;
  if (d.monsterId) out.monsterId = d.monsterId;
  if (d.target) out.target = structuredClone(d.target);
  if (d.enemyResist) out.enemyResist = structuredClone(d.enemyResist);
  if (d.sundered !== undefined) out.sundered = d.sundered;
  if (d.versus) out.versus = d.versus;
  if (d.extraStats) out.extraStats = structuredClone(d.extraStats);
  if (d.timing) out.timing = structuredClone(d.timing);
  if (d.recovery) out.recovery = structuredClone(d.recovery);
  if (d.charms) {
    out.charms = {
      grid: structuredClone(d.charms.grid),
      placements: d.charms.placements.map((p) => ({ code: p.code, x: p.x, y: p.y, ...(p.locked !== undefined ? { locked: p.locked } : {}) })),
      ...(d.charms.reserved ? { reserved: structuredClone(d.charms.reserved) } : {}),
      ...(d.charms.verified !== undefined ? { verified: d.charms.verified } : {}),
    };
  }
  if (d.mercenary) out.mercenary = structuredClone(d.mercenary);
  const payload = { format: SHARE_FORMAT, version: SHARE_VERSION, draft: out };
  if (label) payload.label = String(label).slice(0, 150);
  if (dataRevision) payload.dataRevision = dataRevision;
  return payload;
}

/** What a share contains and what it never contains, for the preview dialog. */
export function sharePreview(draft) {
  const d = validateDraft(draft);
  const included = ["class, level, difficulty, skill, hard ranks, keep-priorities", "exact equipped gear (ids, bases, fillers, rolls)", "locks, constraints, objective, timing"];
  if (d.target || d.monsterId) included.push("target encounter");
  if (d.charms) included.push("charm layout (positions and bases, no copy ids)");
  if (d.mercenary) included.push("mercenary variant, level and gear");
  const excluded = ["private inventory and shared-stash bindings", "stash revision and local copy ids", "prices, purchase info and import history", "player name (unless you add a public label)"];
  return { included, excluded, ownershipRemoved: d.ownership === "stash" || d.ownership === "private" || d.inventory !== undefined };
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
  if (new TextEncoder().encode(json).length > MAX_DECODED_BYTES) fail("Shared build exceeds the 256 KiB document limit.");
  const code = encodeBase64Url(new TextEncoder().encode(json));
  if (code.length + "#share=".length + 1 > MAX_LINK_BYTES) fail("Shared build exceeds the 8 KiB link budget; use the sanitized file instead.");
  return code;
}

/** Decode a pasted URL fragment, bare code, or JSON file text. Validates
 *  structure and bounds before any rendering; never fetches. */
export function decodeShare(text) {
  if (typeof text !== "string" || !text.trim()) fail("Paste a shared link, code, or choose a shared-build file.");
  const trimmed = text.trim();
  let json;
  if (trimmed.startsWith("{")) {
    if (new TextEncoder().encode(trimmed).length > MAX_DECODED_BYTES) fail("Shared build exceeds the 256 KiB document limit.");
    try { json = JSON.parse(trimmed); } catch { fail("Shared build file is not valid JSON."); }
  } else {
    const code = trimmed.includes("#share=") ? trimmed.split("#share=")[1].split("&")[0] : trimmed;
    if (!/^[A-Za-z0-9_-]+$/.test(code)) fail("Shared code contains unexpected characters.");
    let bytes;
    try { bytes = decodeBase64Url(code); } catch { fail("Shared code is not valid base64url."); }
    if (bytes.length > MAX_DECODED_BYTES) fail("Shared build exceeds the 256 KiB document limit.");
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { fail("Shared code does not decode to JSON."); }
  }
  if (!isObj(json)) fail("Shared build must be a JSON object.");
  if (json.format !== SHARE_FORMAT) fail(`Expected shared-build format "${SHARE_FORMAT}".`);
  if (!Number.isInteger(json.version) || json.version < 1) fail("Shared build version is missing or invalid.");
  if (json.version > SHARE_VERSION) fail(`This shared build uses version ${json.version}, but this planner supports up to version ${SHARE_VERSION}.`);
  if (!isObj(json.draft)) fail("Shared build has no draft.");
  let draft;
  try { draft = validateDraft(json.draft); } catch (e) { fail(`Shared build draft is invalid: ${e.message}`); }
  return { label: typeof json.label === "string" ? json.label : undefined, dataRevision: typeof json.dataRevision === "string" ? json.dataRevision : undefined, draft };
}

/** Sanitized file text for the oversize fallback: the public projection only. */
export function shareFileText(payload) {
  return JSON.stringify(payload, null, 2);
}

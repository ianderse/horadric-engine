import { icon, glyph } from "./art.js";
import {
  MAX_HISTORY, displayName, expandLegacyEquipment, importDocument, isUntitled,
  newRecord, serializeDocument, validateDraft,
} from "./builddoc.js";
import { ConflictError, Library, indexedDBBackend } from "./library.js";
import { buildComparison, damageComparable, tierAt, unroundedDps } from "./compare.js";
import { validateEdits } from "./itemedit.js";
import {
  MAX_STASH_BYTES, addCopy, emptyStash, importStash,
  removeCopy, serializeStash, setBaseCount, setRuneCount, stashDiff, updateCopy, validateStash,
} from "./stash.js";
import { MAX_D2S_BYTES } from "./d2s.js";
import { QUEST_DIFFICULTIES, REWARD_RULES, questAssumptionLabel, skillPointTotal } from "./quest-rewards.js";
import { commitImport } from "./offline-import.js";
import {
  MAX_DECODED_BYTES, MAX_LINK_BYTES, decodeShare, encodeShare,
  projectForShare, shareFileText, shareOmissions, sharePreview, shareSizes,
} from "./share.js";
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const fmt = (n) => (typeof n === "number" ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—");
const title = (text) => text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const choices = (opts, v) =>
  opts
    .map((k) => `<option value="${esc(k)}" ${v === k ? "selected" : ""}>${esc(title(k).trim())}</option>`)
    .join("");
const slotNames = {
  helm: "Helm",
  armor: "Armor",
  weapon: "Weapon",
  offhand: "Offhand",
  gloves: "Gloves",
  belt: "Belt",
  boots: "Boots",
  amulet: "Amulet",
  ring1: "Left ring",
  ring2: "Right ring",
};
const slots = Object.keys(slotNames);
const blank = (cls = "Sorceress") => ({
  class: cls,
  level: 30,
  difficulty: "normal",
  questsDone: true,
  spareStats: "vitality",
  roll: "avg",
  objective: "hit",
  constraints: {},
  skill: "",
  equipment: {},
  locks: [],
  ranks: {},
  keep: {},
});
const starterDraft = () => ({
  ...blank(),
  skill: "Fire Ball",
  ranks: { "Fire Ball": 12, "Fire Bolt": 6, Warmth: 3, Teleport: 1, Telekinesis: 1 },
  equipment: {
    gloves: { id: "unique:Magefist", base: "tgl" },
    armor: { id: "runeword:Stealth", base: "qui" },
    helm: { id: "unique:Tarnhelm", base: "skp" },
    weapon: { id: "runeword:Leaf", base: "sst" },
  },
  locks: ["gloves"],
});
let d = starterDraft();
let localRevision = "",
  cat,
  tab,
  selected = d.skill,
  version = 0,
  timer,
  search,
  preview,
  result,
  reservation,
  conflict,
  manualError,
  // Set when the ranks no longer fit the available pool: the sheet stops showing
  // numbers rather than showing numbers that assume an illegal build.
  deficit = "",
  mercenaryInfo;
let lib,
  activeRecord = null,
  histories = new Map(),
  saveTimer,
  saveTail = Promise.resolve(),
  saveState = "Saved",
  conflictState = null,
  saveFailed = false,
  channel;
let stashDoc = emptyStash(),
  stashRevision = 0,
  stashLoaded = false,
  runewordCache = null;
/** Attach the shared-stash snapshot when this build searches against it or
 *  evaluates charm copies owned in the stash. */
const withStash = (data) =>
  data.ownership === "stash" || data.charms ? { ...data, stash: stashDoc, stashRevision } : data;
async function persistStash(next, expectedRevision) {
  const checked = validateStash(next);
  if (new TextEncoder().encode(JSON.stringify(checked)).length > MAX_STASH_BYTES)
    throw Error("Stash exceeds the 256 KiB backup limit.");
  if (expectedRevision !== 0) await post("validate-stash", checked);
  const saved = await lib.saveStash(checked, expectedRevision);
  stashDoc = saved;
  stashRevision = saved.revision;
  stashLoaded = true;
  channel?.postMessage({ type: "stash", revision: stashRevision });
  return saved;
}
/** Adopt a newer stored stash before another editor opens it, so the revision
 *  check below has something honest to compare against. */
async function syncStash() {
  const current = await lib.loadStash();
  if (current && current.revision !== stashRevision) {
    stashDoc = current;
    stashRevision = current.revision;
  }
  return current;
}
const historyFor = (id) => {
  let h = histories.get(id ?? "session");
  if (!h) histories.set(id ?? "session", (h = { undo: [], redo: [] }));
  return h;
};
const setSaveState = (text) => {
  saveState = text;
  const el = $("savestate");
  if (el) el.textContent = text;
};
const skill = (id) => cat.skills.find((s) => s.id === id);
const item = (slot, eq = d.equipment[slot]) =>
  eq && cat.gear[slot].find((x) => x.id === eq.id && x.base === eq.base);
const showName = (id) => skill(id)?.name || id;
const sum = (a) => Object.values(a).reduce((x, y) => x + y, 0);
const total = () => skillPointTotal(d);
const value = (r) => r?.throughput?.expectedDps ?? r?.averageDamagePerHit;
const status = (message = "", bad = false) => {
  $("status").textContent = message;
  $("status").classList.toggle("bad", bad);
};
// One mutation boundary: capture the prior draft, clear redo on divergence,
// persist the new revision, then refresh. Undo/redo go through the same
// autosave but record no new history.
function commit(next, { reload = false, pointsOnly = false } = {}) {
  const h = historyFor(activeRecord?.id);
  h.undo.push(structuredClone(d));
  if (h.undo.length > MAX_HISTORY) h.undo.shift();
  h.redo.length = 0;
  d = structuredClone(next);
  autosave();
  refresh(reload, pointsOnly);
}
function undoStep() {
  const h = historyFor(activeRecord?.id);
  const prev = h.undo.pop();
  if (!prev) return;
  h.redo.push(structuredClone(d));
  d = prev;
  selected = d.skill || selected;
  autosave();
  refresh(true);
}
function redoStep() {
  const h = historyFor(activeRecord?.id);
  const next = h.redo.pop();
  if (!next) return;
  h.undo.push(structuredClone(d));
  d = next;
  selected = d.skill || selected;
  autosave();
  refresh(true);
}
function autosave() {
  if (!activeRecord) return;
  setSaveState("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTail = saveTail.then(runSave, runSave); }, 120);
}
/** Flush pending autosaves. Resolves false when the current draft could not
 *  be persisted; callers must not switch builds in that case. */
async function flushSave() {
  clearTimeout(saveTimer);
  saveTail = saveTail.then(runSave, runSave);
  return saveTail;
}
async function runSave() {
  if (!activeRecord) return true;
  const id = activeRecord.id, expected = activeRecord.revision;
  let rec;
  try {
    rec = { ...activeRecord, document: serializeDocument(activeRecord.name, d) };
  } catch (e) {
    setSaveState("Save failed");
    status("The draft could not be encoded for saving: " + e.message, true);
    return false;
  }
  try {
    // A save carries the draft of the record it was scheduled for. If the
    // player switched builds while it was queued, it still persists that
    // record — but never moves the active pointer onto it.
    const saved = activeRecord?.id === id
      ? await lib.saveActive(rec, expected)
      : await lib.save(rec, expected);
    if (activeRecord?.id !== id) {
      // The build changed hands during the write itself, and `saveActive`
      // moves the pointer inside its transaction: bring the pointer back to
      // the build the player is actually on.
      if (activeRecord) await lib.activate(activeRecord.id).catch(() => {});
      return true;
    }
    activeRecord = saved;
    conflictState = null;
    saveFailed = false;
    setSaveState("Saved");
    channel?.postMessage({ type: "saved", id, revision: saved.revision });
    return true;
  } catch (e) {
    if (activeRecord?.id !== id) return true;
    saveFailed = true;
    if (e instanceof ConflictError) {
      conflictState = { id, expected };
      setSaveState("Save conflict");
      status("This build changed in another tab. Your edits are kept locally — open Builds and choose Save as to keep both.", true);
    } else {
      setSaveState("Save failed");
      status("Local save failed: " + e.message + " Your draft is still editable; use Builds → Export to back it up.", true);
    }
    return false;
  }
}
async function switchTo(record) {
  stop();
  clearTimeout(saveTimer);
  try {
    d = expandLegacyEquipment(validateDraft(record.document.draft));
  } catch (e) {
    status("Saved build could not be read: " + e.message, true);
    return;
  }
  selected = d.skill || "";
  activeRecord = record;
  conflictState = null;
  saveFailed = false;
  try { await lib.activate(record.id); } catch { /* pointer is best-effort; the record itself is authoritative */ }
  setSaveState("Saved");
  refresh(true);
}
async function newBuild() {
  if (!(await flushSave())) {
    status("Your current edits could not be saved, so the build was not switched. Resolve the conflict first (Builds → Save as).", true);
    return;
  }
  const created = await lib.create(newRecord("", blank(d.class)));
  await switchTo(created);
  status("New build started. The previous draft stays in Builds.");
}
function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportRecord(record) {
  const slug = (record.name || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
  download(`horadric-${slug}.json`, JSON.stringify(record.document, null, 2));
}
async function importFile(file) {
  const text = await file.text();
  let parsed;
  try {
    parsed = importDocument(text);
  } catch (e) {
    status(e.message, true);
    return;
  }
  if (!(await flushSave())) {
    status("Import canceled to protect unsaved edits. Choose Builds → Save as, then retry the import.", true);
    return;
  }
  const created = await lib.create(newRecord(parsed.name || "Imported build", parsed.draft, parsed.dataRevision));
  await switchTo(created);
  status(`Imported “${displayName(created)}” as a new build.`);
}
async function post(route, data, signal) {
  const response = await fetch("/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  const answer = await response.json();
  if (!response.ok) throw Error(answer.error || "Planner unavailable");
  return answer;
}
$("sigil").innerHTML = icon("sigil");
function settings() {
  const select = (id, label, opts) => `<label>${label}<select id="${id}">${choices(opts, d[id])}</select></label>`;
  $("settings").innerHTML =
    select("class", "Class", cat.classes) +
    `<label>Level<input id="level" type="number" min="1" max="99" value="${d.level}"></label>` +
    select("difficulty", "Difficulty", ["normal", "nightmare", "hell"]) +
    `<label>Primary skill<select id="primary"><option value="">Choose skill</option>${cat.skills.map((s) => `<option value="${esc(s.id)}" ${s.id === d.skill ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
    <label>Optimize for<select id="objective"><option value="hit">Damage per hit</option><option value="dps" ${d.objective === "dps" ? "selected" : ""}>DPS</option></select></label>
    <label>Ownership<select id="ownership"><option value="unrestricted" ${d.ownership === "unrestricted" || (!d.ownership && d.inventory === undefined) ? "selected" : ""}>Unrestricted</option><option value="private" ${d.ownership === "private" || (!d.ownership && d.inventory !== undefined) ? "selected" : ""}>Private inventory</option><option value="stash" ${d.ownership === "stash" ? "selected" : ""}>Shared stash</option></select></label>
    <button id="stash">Stash</button><button id="target">Target</button><button id="charms">Charms</button><button id="mercenary">Mercenary</button><button id="options">Settings</button>`;
}
function gear() {
  $("count").textContent = Object.keys(d.equipment).length + " / 10";
  $("slots").innerHTML = slots
    .map((k) => {
      const x = item(k),
        locked = d.locks.includes(k);
      return `<div class="slot ${x ? "filled" : ""}" style="grid-area:${k}">
    <button data-slot="${k}" aria-label="${slotNames[k]} · ${esc(x?.name || "Empty")}">
    <span>${slotNames[k]}</span>${icon(k)}<b>${esc(x?.name || (d.equipment[k] ? "Unavailable" : "Empty"))}</b></button>
    <button class="lock" data-lock="${k}" aria-pressed="${locked}" aria-label="${locked ? "Unlock" : "Lock"} ${slotNames[k]}">${icon(locked ? "lock" : "open")}</button></div>`;
    })
    .join("");
}
function tree(keepEditor = false) {
  const tabs = [...new Set(cat.skills.map((s) => s.tab))];
  $("tabs").innerHTML = tabs
    .map(
      (t) => `<button data-tab="${esc(t)}" aria-pressed="${t === tab}">${esc(t.replace(/ Skills$/, ""))}</button>`,
    )
    .join("");
  const nodes = cat.skills.filter((s) => s.tab === tab);
  const grid =
    nodes.every((s) => s.row && s.col && s.col <= 3) &&
    new Set(nodes.map((s) => s.row + "-" + s.col)).size === nodes.length;
  const lines = [];
  const cells = nodes.map((s) => {
    const hard = d.ranks[s.id] || 0,
      kept = d.keep[s.id] || 0,
      pinned = d.skill === s.id;
    if (grid)
      for (const id of s.requires) {
        const p = nodes.find((x) => x.id === id);
        if (p)
          lines.push(
            `<path class="${selected === s.id || selected === id ? "lit" : ""}" d="M${p.col * 100 - 50} ${p.row * 100 - 50} V${s.row * 100 - 100} H${s.col * 100 - 50} V${s.row * 100 - 50}"/>`,
          );
      }
    return `<button class="node ${hard ? "spent" : ""} ${pinned ? "primary" : ""} ${s.unlock > d.level ? "future" : ""}" data-skill="${esc(s.id)}" aria-pressed="${selected === s.id}" style="${grid ? "grid-area:" + s.row + "/" + s.col : ""}">
    <span class="stone">${icon(glyph(s))}<b>${hard}</b></span><span class="name">${pinned ? "★ " : ""}${esc(s.name)}${kept ? " ◆" + kept : ""}</span></button>`;
  });
  $("tree").className = /Fire|Chaos/.test(tab) ? "fire" : /Cold|Lightning/.test(tab) ? "ice" : "";
  $("tree").innerHTML =
    `<svg aria-hidden="true" class="links" viewBox="0 0 300 ${Math.max(...nodes.map((s) => s.row)) * 100 || 100}" preserveAspectRatio="none">${lines.join("")}</svg>` +
    cells.join("");
  if (!keepEditor) editor();
}
const detailCache = new Map();
async function skillDetails() {
  const key = d.class + ":" + selected;
  const host = $("skill-detail");
  if (!host) return;
  let detail = detailCache.get(key);
  if (!detail) {
    try {
      detail = await post("skill-detail", { class: d.class, skill: selected });
      detailCache.set(key, detail);
    } catch (e) {
      host.innerHTML = `<p class="bad">${esc(e.message)}</p>`;
      return;
    }
  }
  if (host.id !== "skill-detail" || selected !== detail.id) return;
  const hard = d.ranks[detail.id] || 0;
  const effective = result?.effectiveSkills[detail.id];
  const link = (id, note) => `<button data-jump="${esc(id)}">${esc(showName(id))} <small>(${hardOf(id)} hard · ${note})</small></button>`;
  const hardOf = (id) => d.ranks[id] || 0;
  host.innerHTML =
    `${detail.description
      ? `<p class="skill-desc">${esc(detail.description)}</p>`
      : `<p class="hint">No description available for this skill.</p>`}
    <p>Hard ${hard} · Effective ${effective ?? "—"}${effective > hard ? ` (+${effective - hard} bonus)` : ""} · Unlocks at level ${detail.unlock} · Max ${detail.max}</p>
    ${detail.synergies.length ? `<p>Benefits from: ${detail.synergies.map((id) => link(id, "feeds this skill")).join(" · ")}</p>` : ""}
    ${detail.incoming.length ? `<p>Benefits: ${detail.incoming.map((id) => link(id, "this skill feeds it")).join(" · ")}</p>` : ""}
    ${detail.unmodeled.length ? `<p class="hint">Some formula references are not fully modeled: ${detail.unmodeled.map(showName).join(", ")}. No percentage is claimed for those.</p>` : ""}
    ${detail.caveats.length ? `<p class="hint">${esc(detail.caveats.join(" "))}</p>` : ""}
    <div class="actions"><button id="preview-point">Preview +1 point</button></div>
    <p id="preview-result" aria-live="polite"></p>`;
  $("preview-point").onclick = () => void previewPoint(detail.id);
}
let previewSerial = 0;
async function previewPoint(id) {
  const run = ++previewSerial, el = $("preview-result");
  try {
    const a = await post("skill-preview", { ...withStash(d), previewSkill: id });
    if (run !== previewSerial || !el.isConnected) return;
    if (a.blocker) { el.textContent = a.blocker; return; }
    if (a.beforeError) { el.textContent = "Current draft cannot be evaluated: " + a.beforeError; return; }
    if (a.afterError) { el.textContent = "Preview cannot be evaluated: " + a.afterError; return; }
    const sign = (n) => (n > 0 ? "+" : "") + fmt(n);
    const dps = a.after?.throughput?.expectedDps ?? null;
    const beforeDps = a.before?.throughput?.expectedDps ?? null;
    el.textContent =
      `Primary ${showName(d.skill)}: ${fmt(a.before.damageExact ?? a.before.averageDamagePerHit)} → ${fmt(a.after.damageExact ?? a.after.averageDamagePerHit)} per hit` +
      (a.delta ? ` (${sign(a.delta.perHit)}${a.delta.pct !== null ? `, ${sign(a.delta.pct)}%` : ""})` : "") +
      (dps !== null && beforeDps !== null ? ` · DPS ${fmt(beforeDps)} → ${fmt(dps)}` : "") +
      ` · Free points ${a.freeBefore} → ${a.freeAfter}. No points were spent.`;
  } catch (e) {
    if (run === previewSerial && el.isConnected) el.textContent = e.message;
  }
}
function editor() {
  const s = skill(selected);
  if (!s) return;
  const input = (id, label, val) =>
    `<label>${label}<span class="spinner"><button data-step="-1" data-field="${id}" aria-label="Decrease ${label}">−</button><input id="${id}" type="number" min="0" max="${s.max}" value="${val || 0}" aria-label="${label}"><button data-step="1" data-field="${id}" aria-label="Increase ${label}">+</button></span></label>`;
  const hard = d.ranks[selected] || 0,
    effective = result?.effectiveSkills[selected];
  $("editor").innerHTML =
    `<div class="line"><strong>${esc(s.name)}</strong><span>Level ${s.unlock} · Max ${s.max}<span id="bonus">${effective > hard ? " · +" + (effective - hard) + " bonus" : ""}</span></span></div>
  <div class="editrow">${input("rank", "Hard points", hard)}${input("keep", "Keep at least", d.keep[selected])}<button id="make" ${selected === d.skill ? "disabled" : ""}>${selected === d.skill ? "★ Primary" : "Make primary"}</button></div>
  <div class="prereqs">${s.requires.length ? "Requires " + s.requires.map((id) => `<button data-jump="${esc(id)}" class="${d.ranks[id] ? "" : "bad"}">${esc(showName(id))}</button>`).join(" · ") : "No prerequisites"}${s.unlock > d.level ? " · Unlocks at level " + s.unlock : ""}</div>
  <div id="skill-detail"></div>`;
  void skillDetails();
}
const groups = [
  ["Attributes", "strength", "dexterity", "vitality", "energy"],
  ["Survival", "life", "mana", "fireRes", "coldRes", "lightRes", "poisonRes"],
  ["Speed & utility", "fcr", "ias", "fhr", "frw", "mf", "allSkills"],
];
const labels = {
  fcr: "Cast rate",
  ias: "Attack speed",
  fhr: "Hit recovery",
  frw: "Run / walk",
  mf: "Magic find",
  lightRes: "Lightning res",
};
function timingContext(stat) {
  const hand = slot => {
    const eq = d.equipment[slot];
    return eq ? eq.id + "|" + eq.base : "empty";
  };
  return { class: d.class, ...(d.skill ? { skill: d.skill } : {}),
    ...(stat === "ias" ? { weapon: hand("weapon"), offhand: hand("offhand") } : {}) };
}
const traceStepNames = {
  base: "Start", override: "Override", sunder: "Sunder", curse: "Curse", pierce: "Pierced by",
  immunity: "Immunity", crit: "Critical", expected: "Expected", unsupported: "Not modeled",
};
const elementNames = { phys: "Physical", fire: "Fire", cold: "Cold", ltng: "Lightning", pois: "Poison", mag: "Magic" };
let traceSerial = 0;
/** One ordered chain per element, in the order the engine applied it. A step the
 *  engine could not take is shown as such: a missing step is information, not a
 *  row to drop. */
function traceChainHtml(answer) {
  const lines = Object.values(answer.elements).map((t) => {
    const steps = t.steps.map((s) => {
      const label = traceStepNames[s.kind] ?? s.kind;
      if (!s.supported) {
        return `<li class="bad">${esc(s.kind === "unsupported" ? "Not modeled" : `Not applied — ${label}`)}: ${esc(s.reason ?? "no reason given")}</li>`;
      }
      const value = s.from !== undefined && s.to !== undefined ? `${fmt(s.from)} → ${fmt(s.to)}`
        : s.amount !== undefined ? `×${fmt(s.amount)}` : fmt(s.to);
      return `<li>${esc(label)} ${esc(value)}${s.source ? ` <small>(${esc(s.source)})</small>` : ""}</li>`;
    }).join("");
    return `<h4>${esc(elementNames[t.element] ?? t.element)}${t.immune ? ' <span class="bad">immune</span>' : ""}${t.expected !== undefined ? ` · expected ${fmt(t.expected)} per hit` : ""}</h4>`
      + `<ol class="trace-chain">${steps}</ol>`
      + (t.unsupported?.length && !t.steps.some((s) => !s.supported)
        ? `<p class="bad">Unexplained for this element: ${esc(t.unsupported.map((u) => `${u.step} — ${u.reason}`).join(" · "))}</p>` : "");
  }).join("");
  return `<p>${esc(answer.name)} · ${esc(answer.difficulty)}${answer.sundered ? " · sundered" : ""}${answer.versus ? ` · versus ${esc(answer.versus)}` : ""} · chains reconcile to ${fmt(answer.total)} per hit.</p>` + lines;
}
function speedTiers() {
  const sections = [];
  const timing = d.timing ?? result?.throughput;
  if (timing?.breakpoints?.length) {
    const current = result?.sheet[timing.stat];
    const tier = current !== undefined ? tierAt(timing.breakpoints, current) : null;
    const expected = timingContext(timing.stat);
    const stale = (timing.stat === "ias" && (!timing.context?.weapon || !timing.context.offhand)) ||
      Object.entries(timing.context ?? {}).some(([key, value]) => expected[key] !== value);
    sections.push(`<h3>Speed tiers · ${timing.stat.toUpperCase()}${stale ? ' <span class="bad">profile changed — reconfirm</span>' : ""}</h3>
      <p>${tier ? `Current ${current}% → ${tier.frames} frames${tier.last ? " (last tier)" : ` · next ${tier.nextMinimum}% (gap ${tier.gap})`}` : "No current value."} · Source: ${esc(timing.source ?? "user-measured")}</p>
      <label>What-if ${timing.stat.toUpperCase()}<input id="whatif-${timing.stat}" type="number" min="0" value="${current ?? 0}"></label> <span id="whatif-${timing.stat}-out"></span>
      ${tier && !tier.last ? `<button data-set-tier="${timing.stat}">Set next tier (${tier.nextMinimum}%) as minimum</button>` : ""}
      ${stale ? `<button data-confirm-hands>Confirm timing for current skill and gear</button>` : ""}`);
  }
  if (d.recovery) {
    const current = result?.sheet.fhr;
    const tier = current !== undefined ? tierAt(d.recovery.breakpoints, current) : null;
    sections.push(`<h3>Recovery tiers · FHR</h3>
      <p>${tier ? `Current ${current}% → ${tier.frames} frames${tier.last ? " (last tier)" : ` · next ${tier.nextMinimum}% (gap ${tier.gap})`}` : "No current value."} · Recovery never multiplies outgoing DPS. Source: ${esc(d.recovery.source ?? "user-measured")}</p>
      <label>What-if FHR<input id="whatif-fhr" type="number" min="0" value="${current ?? 0}"></label> <span id="whatif-fhr-out"></span>
      ${tier && !tier.last ? `<button data-set-tier="fhr">Set next tier (${tier.nextMinimum}%) as minimum</button>` : ""}`);
  } else {
    sections.push(`<h3>Recovery tiers · FHR</h3><p class="hint">No recovery profile: FHR is shown raw. Reimagined recovery frames are unverified, so no default curve is invented.</p>`);
  }
  sections.push(`<button id="edit-timing">Edit timing profiles</button>`);
  return sections.join("");
}
function pointSummary() {
  const balance = total() - sum(d.ranks);
  // Unresolved rewards assert no budget, so none is shown: a number here
  // would be an assumption the player never chose.
  const unresolved = d.questRewards?.mode === "unresolved";
  $("priorities").innerHTML = Object.entries(d.keep)
    .map(([id, n]) => `<button data-jump="${esc(id)}">◆ ${esc(showName(id))} ≥ ${n}</button>`)
    .join("");
  $("focus").textContent = showName(d.skill) || "Select a primary";
  $("budget").textContent = unresolved ? "quest rewards unresolved" : balance + " free · " + (reservation?.reserved ?? "—") + " reserved";
  $("spent").textContent = unresolved ? sum(d.ranks) + " spent · budget not chosen" : sum(d.ranks) + " / " + total() + " spent";
  $("spent").classList.toggle("bad", !unresolved && sum(d.ranks) > total());
}
/** Owned copies are identified by uuid in the document; the player knows them
 *  by the number the stash editor gave them. */
const copyLabel = (copyId) => {
  const index = (stashDoc?.copies ?? []).findIndex((c) => c.id === copyId);
  return index < 0 ? String(copyId).slice(0, 8) : "copy " + (index + 1);
};
function sheet() {
  pointSummary();
  $("damage").textContent = fmt(value(result)) + (d.objective === "hit" ? " per hit" : " DPS");
  $("stats").innerHTML =
    (deficit ? `<p class="bad">${esc(deficit)}</p>` : "") +
    (mercenaryInfo ? `<h3>Mercenary · ${esc(mercenaryInfo.hireling)} ${esc(mercenaryInfo.subtype)} · level ${mercenaryInfo.level}</h3>
      <p>${esc(mercenaryInfo.skills.map((s) => `${s.name} ${s.level}${s.aura ? " (aura)" : ""}`).join(" · "))}</p>
      <p>${mercenaryInfo.gear?.length ? "Carrying: " + esc(mercenaryInfo.gear.map((g) => `${slotNames[g.slot] ?? g.slot} ${g.name}${g.copyId ? ` (owned ${copyLabel(g.copyId)})` : ""}`).join(" · ")) : "Carrying nothing."}</p>
      <p>${mercenaryInfo.aurasApplied?.length ? "Hero auras applied: " + esc(mercenaryInfo.aurasApplied.map((a) => `${a.skill} ${a.level}`).join(", ")) : "No hero-affecting auras applied."}${mercenaryInfo.aurasSuppressed?.length ? ` Suppressed (already on hero gear): ${esc(mercenaryInfo.aurasSuppressed.join(", "))}` : ""}${mercenaryInfo.effectsEnabled === false ? " Effects switched off." : ""}</p>` : "") +
    `<div class="readout"><small>${d.objective === "hit" ? "Average damage per hit" : "Expected DPS"}</small><strong>${fmt(value(result))}</strong><span>${esc(showName(d.skill))} ${result ? " · Rank " + result.skillLevel : ""}</span></div>` +
    (result?.throughput
      ? `<p>${result.throughput.frames} frames · Next threshold ${result.throughput.nextBreakpoint ?? "—"}%<br>${esc(result.throughput.source)}</p>`
      : "") +
    speedTiers() +
    (result?.trace
      ? `<h3>Damage breakdown</h3>
      <table><thead><tr><th>Element</th><th>Range</th><th>Resistance</th><th>Expected</th></tr></thead><tbody>
      ${Object.entries(result.trace.elements).map(([e, t]) => `<tr><th>${esc(e)}</th><td>${fmt(t.min)}–${fmt(t.max)}</td><td>${fmt(t.resBefore)} → ${fmt(t.resAfter)}${t.pierce ? ` (pierce ${fmt(t.pierce)})` : ""}${t.immune ? " · immune" : ""}</td><td>${fmt(t.expected)}</td></tr>`).join("")}
      </tbody></table>
      <details id="trace-detail"><summary>How each resistance was reached</summary>
        <div id="trace-out" role="status">Asked for on purpose: this re-runs the calculation to put the steps in engine order.</div>
      </details>
      <p class="hint">${result.trace.synergyPhysical ? `Physical synergy ×${fmt(result.trace.synergyPhysical)} · ` : ""}${result.trace.synergyElemental ? `Elemental synergy ×${fmt(result.trace.synergyElemental)} · ` : ""}${result.trace.mastery.fire || result.trace.mastery.cold || result.trace.mastery.ltng ? `Mastery: ${Object.entries(result.trace.mastery).map(([e, v]) => `${esc(e)} ×${fmt(v)}`).join(", ")} · ` : ""}${result.trace.crit ? `Critical expectation +${Math.round(result.trace.crit * 100)}% on physical · ` : ""}${result.trace.flock ? `Raven flock ×${result.trace.flock.count} · ` : ""}Reconciles to ${fmt(result.trace.total)} per hit.</p>`
      : "") +
    groups
      .map(
        ([heading, ...fields]) =>
          `<h3>${heading}</h3>` +
          fields
            .map((k) => {
              const v = result?.sheet[k],
                pct = k.endsWith("Res") || ["fcr", "ias", "fhr", "frw", "mf"].includes(k);
              return `<div class="line"><span>${labels[k] || title(k)}</span><b class="${v < 0 ? "bad" : ""}">${fmt(v)}${v != null && pct ? "%" : ""}</b></div>`;
            })
            .join(""),
      )
      .join("") +
    `<p class="hint">${esc(result?.caveats.join(" ") || "Complete your draft to see the sheet.")}</p>`;
  $("optimize").disabled = !d.skill || !!conflict;
  // The chain is a re-run, not a reformat: fetch it only when opened, and never
  // let an answer for a previous build describe the one on screen.
  const traceDetail = $("trace-detail");
  if (traceDetail) traceDetail.addEventListener("toggle", async () => {
    if (!traceDetail.open || traceDetail.dataset.loaded) return;
    traceDetail.dataset.loaded = "1";
    const id = ++traceSerial;
    try {
      const answer = await post("resistance-trace", withStash(d));
      if (id !== traceSerial || !$("trace-out")) return;
      if (answer.error) throw Error(answer.error);
      $("trace-out").innerHTML = traceChainHtml(answer);
    } catch (err) {
      if (id !== traceSerial) return;
      delete traceDetail.dataset.loaded;
      if ($("trace-out")) $("trace-out").innerHTML = `<p class="bad">Could not trace the steps: ${esc(err.message)}</p>`;
    }
  });
  const attackProfile = d.timing ?? result?.throughput;
  for (const stat of ["fcr", "ias", "fhr"]) {
    const input = $(`whatif-${stat}`);
    if (!input) continue;
    const bps = stat === "fhr" ? d.recovery?.breakpoints : attackProfile?.stat === stat ? attackProfile.breakpoints : undefined;
    if (!bps) continue;
    input.oninput = () => {
      const tier = tierAt(bps, +input.value);
      // The projection holds damage per hit equal: only the frame count moves.
      const gain = 100 * (result?.throughput ? result.throughput.frames / tier.frames - 1 : 0);
      const effect = stat !== "fhr" && result?.throughput
        ? " · " + fmt((result.damageExact ?? result.averageDamagePerHit) * 25 * result.throughput.hitsPerCycle * result.throughput.hitChance / tier.frames)
          + ` projected DPS (${fmt(Math.abs(gain))}% ${gain >= 0 ? "more" : "less"} at equal damage)`
        : "";
      $(`whatif-${stat}-out`).textContent = `${+input.value}% → ${tier.frames} frames${tier.last ? " (last tier)" : ` · next ${tier.nextMinimum}%`}` + effect;
    };
  }
  document.querySelectorAll("[data-set-tier]").forEach((b) => {
    b.onclick = () => {
      const stat = b.dataset.setTier;
      const bps = stat === "fhr" ? d.recovery?.breakpoints : attackProfile?.breakpoints;
      const current = result?.sheet[stat];
      if (!bps || current === undefined) return;
      const tier = tierAt(bps, current);
      if (tier.last) return;
      const key = stat;
      const next = structuredClone(d);
      next.constraints = { ...next.constraints, [key]: Math.max(next.constraints[key] ?? 0, tier.nextMinimum) };
      commit(next);
    };
  });
  const confirmHands = document.querySelector("[data-confirm-hands]");
  if (confirmHands) confirmHands.onclick = () => {
    const next = structuredClone(d);
    next.timing.context = timingContext(next.timing.stat);
    commit(next);
  };
  $("edit-timing").onclick = showTiming;
}
async function showTiming() {
  // One row per tier, and a row you no longer measure has to be removable: the
  // alternative is clearing the whole profile to drop one threshold.
  const rowHtml = (prefix, b, i) => `<tr><td><input data-min="${i}" type="number" value="${b.minimum}"></td><td><input data-frames="${i}" type="number" value="${b.frames}"></td><td><button type="button" data-drop="${prefix}" data-row="${i}">Remove</button></td></tr>`;
  const rows = (prefix, bps) => (bps ?? []).map((b, i) => rowHtml(prefix, b, i)).join("");
  open("Timing profiles", `
    <p class="hint">Measured profiles only. Rows must start at zero with increasing integer minimums and decreasing positive integer frames. Recovery frames never change outgoing DPS. Saving an invalid profile keeps the current one.</p>
    <fieldset><legend>Attack / cast timing (${d.timing ? esc(d.timing.stat.toUpperCase()) : "none set"})</legend>
      <label>Stat<select id="tm-stat"><option value="fcr" ${d.timing?.stat === "fcr" ? "selected" : ""}>FCR</option><option value="ias" ${d.timing?.stat === "ias" ? "selected" : ""}>IAS</option></select></label>
      <label>Source<input id="tm-source" value="${esc(d.timing?.source ?? "user-measured")}"></label>
      <label>Cycle hits<input id="tm-hits" type="number" step="any" value="${d.timing?.hitsPerCycle ?? ""}"></label>
      <label>Hit chance<input id="tm-chance" type="number" step="any" min="0" max="1" value="${d.timing?.hitChance ?? ""}"></label>
      <table><thead><tr><th>Minimum</th><th>Frames</th><th></th></tr></thead><tbody id="tm-rows">${rows("tm", d.timing?.breakpoints)}</tbody></table>
      <button id="tm-add">Add row</button><button id="tm-clear">Clear attack profile</button>
    </fieldset>
    <fieldset><legend>Recovery (FHR)</legend>
      <label>Source<input id="rc-source" value="${esc(d.recovery?.source ?? "user-measured")}"></label>
      <table><thead><tr><th>Minimum</th><th>Frames</th><th></th></tr></thead><tbody id="rc-rows">${rows("rc", d.recovery?.breakpoints)}</tbody></table>
      <button id="rc-add">Add row</button><button id="rc-clear">Clear recovery profile</button>
    </fieldset>
    <p id="tm-msg" role="status"></p>
    <div class="actions sticky"><button id="tm-cancel">Cancel</button><button id="tm-save" class="gold">Save profiles</button></div>`);
  const readRows = (prefix) => [...document.querySelectorAll(`#${prefix}-rows tr`)].map((tr) => ({
    minimum: tr.querySelector("[data-min]").valueAsNumber, frames: tr.querySelector("[data-frames]").valueAsNumber,
  }));
  // Values as typed, so removing a row cannot rewrite the others' empty cells.
  const keptRows = (prefix, drop) => [...document.querySelectorAll(`#${prefix}-rows tr`)]
    .map((tr) => ({ minimum: tr.querySelector("[data-min]").value, frames: tr.querySelector("[data-frames]").value }))
    .filter((_, i) => i !== drop);
  const bindRemove = () => {
    document.querySelectorAll("[data-drop]").forEach((button) => {
      button.onclick = () => {
        const prefix = button.dataset.drop;
        for (const tr of document.querySelectorAll(`#${prefix}-rows tr`)) tr.classList.remove("bad");
        $(`${prefix}-rows`).innerHTML = rows(prefix, keptRows(prefix, +button.dataset.row));
        bindRemove();
        $("tm-msg").textContent = "Row removed. Save the profiles to keep the change; Cancel leaves the saved profile alone.";
        $("tm-msg").classList.remove("bad");
      };
    });
  };
  bindRemove();
  const validate = (bps, label, prefix) => {
    for (const [i, b] of bps.entries()) {
      if (!Number.isSafeInteger(b.minimum) || !Number.isSafeInteger(b.frames) || b.frames < 1 ||
          (i === 0 ? b.minimum !== 0 : b.minimum <= bps[i - 1].minimum || b.frames >= bps[i - 1].frames)) {
        document.querySelector(`#${prefix}-rows tr:nth-child(${i + 1})`)?.classList.add("bad");
        throw Error(`${label} row ${i + 1} needs a whole-number threshold ${i ? "above the previous one" : "of zero"} and a positive whole frame count${i ? " below the previous one" : ""}.`);
      }
    }
  };
  const addRow = (prefix) => {
    const i = document.querySelectorAll(`#${prefix}-rows tr`).length;
    $(prefix + "-rows").insertAdjacentHTML("beforeend", rowHtml(prefix, { minimum: "", frames: "" }, i));
    bindRemove();
  };
  $("tm-add").onclick = () => addRow("tm");
  $("rc-add").onclick = () => addRow("rc");
  for (const prefix of ["tm", "rc"]) {
    $(prefix + "-clear").onclick = () => $(prefix + "-rows").replaceChildren();
  }
  $("tm-cancel").onclick = () => $("modal").close();
  $("tm-save").onclick = () => {
    try {
      const timingBps = readRows("tm");
      const recoveryBps = readRows("rc");
      if (timingBps.length) {
        validate(timingBps, "Attack", "tm");
        const chance = $("tm-chance").value === "" ? 1 : $("tm-chance").valueAsNumber;
        const hits = $("tm-hits").value === "" ? 1 : $("tm-hits").valueAsNumber;
        if (!(chance > 0 && chance <= 1 && hits > 0)) throw Error("Use positive cycle hits and a hit chance above zero through one.");
      }
      if (recoveryBps.length) validate(recoveryBps, "Recovery", "rc");
      const next = structuredClone(d);
      if (timingBps.length) next.timing = {
        stat: $("tm-stat").value, breakpoints: timingBps, source: $("tm-source").value || "user-measured",
        ...( $("tm-hits").value !== "" ? { hitsPerCycle: +$("tm-hits").value } : {}),
        ...( $("tm-chance").value !== "" ? { hitChance: +$("tm-chance").value } : {}),
        context: timingContext($("tm-stat").value),
      };
      else delete next.timing;
      if (recoveryBps.length) next.recovery = { breakpoints: recoveryBps, source: $("rc-source").value || "user-measured" };
      else delete next.recovery;
      const checked = validateDraft(next);
      $("modal").close();
      commit(checked);
    } catch (e) { $("tm-msg").textContent = e.message; $("tm-msg").classList.add("bad"); }
  };
}
function stop() {
  search?.abort();
  search = null;
  $("optimize").textContent = "✧ Optimize";
}
function restoreFocus(focus) {
  if (!focus) return;
  const target = focus.id
    ? $(focus.id)
    : [...document.querySelectorAll("button")].find(
        (b) =>
          b.outerHTML &&
          Object.keys(focus.dataset).length &&
          Object.keys(focus.dataset).every((k) => b.dataset[k] === focus.dataset[k]),
      );
  target?.focus({ preventScroll: true });
}
async function refresh(reload = false, pointsOnly = false) {
  const v = ++version,
    focus = document.activeElement;
  clearTimeout(timer);
  stop();
  preview = null;
  $("stats").removeAttribute("aria-busy");
  if (!pointsOnly) result = reservation = conflict = manualError = null;
  const h = historyFor(activeRecord?.id);
  $("undo").disabled = !h.undo.length;
  $("redo").disabled = !h.redo.length;
  if (reload) {
    $("columns").inert = true;
    $("damage").textContent = "—";
    $("stats").replaceChildren();
    status("Reading class tables…");
    $("optimize").disabled = true;
    try {
      const data = await post("catalog", { class: d.class, level: d.level, roll: d.roll });
      if (v !== version) return;
      cat = data;
      localRevision = cat.revision ?? "";
      $("columns").inert = false;
    } catch (e) {
      status(e.message, true);
      return;
    }
  }
  $("columns").inert = false;
  if (!skill(selected)) selected = skill(d.skill)?.id || cat.skills[0].id;
  tab = skill(selected).tab;
  if (pointsOnly) {
    // Preserve the active stepper and the last sheet's geometry through the debounce.
    tree(true);
    pointSummary();
  } else {
    settings();
    gear();
    tree();
    sheet();
    restoreFocus(focus);
  }
  if (!d.skill) {
    status("Choose a primary skill to calculate damage.");
    return;
  }
  // A pool that cannot cover the ranks is a question for the player, not a number
  // to recalculate. Ranks are left alone, the stale results are withdrawn, and
  // only removing points or Undo brings calculations back.
  const pool = total(), spent = sum(d.ranks);
  // Unresolved rewards refuse at the server with a specific message, so
  // the deficit shortcut must not mask it with a pool calculation.
  if (spent > pool && d.questRewards?.mode !== "unresolved") {
    deficit = `${title(d.difficulty)}${d.questsDone ? "" : " with quest points unclaimed"} provides ${pool} skill points, but ${spent} are spent: ${spent - pool} too many. `
      + "Your ranks are kept exactly as they were and no result is shown until you remove points or press Undo.";
    result = null;
    reservation = null;
    $("stats").removeAttribute("aria-busy");
    status(deficit, true);
    sheet();
    return;
  }
  deficit = "";
  $("stats").setAttribute("aria-busy", "true");
  timer = setTimeout(async () => {
    try {
      const a = await post("inspect", withStash(d));
      if (v !== version) return;
      result = a.result;
      reservation = a.reservation;
      conflict = a.conflict;
      manualError = a.error;
      mercenaryInfo = a.mercenary;
      const msg = [...new Set([conflict, manualError, ...(result?.unmet || [])].filter(Boolean))].join(" · ");
      if (!search) status(msg, !!msg);
      sheet();
      if ($("skill-detail")) void skillDetails();
      if (skill(selected)) {
        const n = (result?.effectiveSkills[selected] || 0) - (d.ranks[selected] || 0);
        $("bonus").textContent = n > 0 ? " · +" + n + " bonus" : "";
      }
    } catch (e) {
      if (v !== version) return;
      result = reservation = null;
      sheet();
      $("bonus").textContent = "";
      status(e.message, true);
    } finally {
      if (v === version) $("stats").removeAttribute("aria-busy");
    }
  }, 80);
}
function choose(id) {
  selected = id;
  tab = skill(id).tab;
  tree();
  if ($("editor").getBoundingClientRect().bottom > innerHeight) $("editor").scrollIntoView({ block: "nearest" });
  const btn = [...document.querySelectorAll("[data-skill]")].find((b) => b.dataset.skill === id);
  btn?.focus({ preventScroll: true });
}
function rank(field, n) {
  const value = Math.min(skill(selected).max, Math.max(0, Math.trunc(n)));
  const next = structuredClone(d);
  const map = field === "rank" ? next.ranks : next.keep;
  if (value) map[selected] = value;
  else delete map[selected];
  commit(next, { pointsOnly: true });
  $(field).value = value;
}
function open(title, html) {
  $("title").textContent = title;
  $("content").innerHTML = html;
  $("modal").showModal();
  $("content").scrollTop = 0;
}
// Both Equip buttons can commit only the exact snapshot validated by the server.
// A missing primary or an incomplete skill tree prevents damage calculation, not gear editing.
function equipmentPreview(button, el, candidate, errors = () => []) {
  const source = d, revision = version;
  let serial = 0;
  const current = () => button.isConnected && $("modal").open && d === source && version === revision;
  return async () => {
    const run = ++serial;
    button.disabled = true;
    el.classList.remove("bad");
    el.textContent = "Checking equipment…";
    try {
      const problems = errors();
      if (problems.length) throw Error(problems.join(" "));
      const next = candidate();
      const a = await post("equipment-preview", { ...withStash(next), previous: Object.values(source.equipment).map(x => x.id) });
      if (run !== serial || !current()) return;
      const notes = [...a.changes];
      if (!a.result) notes.push(a.error);
      else if (!result) notes.push("Equip to see the sheet change.");
      else {
        const signed = n => (n > 0 ? "+" : "") + fmt(n);
        notes.push(...a.result.unmet);
        if (a.result.skillLevel !== result.skillLevel) notes.push("Skill level " + signed(a.result.skillLevel - result.skillLevel));
        if (value(a.result) !== value(result))
          notes.push((next.objective === "hit" ? "Per hit " : "DPS ") + signed(value(a.result) - value(result)));
        for (const [key, val] of Object.entries(a.result.sheet))
          if (val !== result.sheet[key]) notes.push((labels[key] || title(key)) + " " + signed(val - result.sheet[key]));
      }
      el.textContent = notes.join(" · ") || "No change to the sheet.";
      button.onclick = () => {
        if (run !== serial || !current()) return;
        $("modal").close();
        commit(next);
      };
      button.disabled = false;
    } catch (e) {
      if (run !== serial || !current()) return;
      el.classList.add("bad");
      el.textContent = e.message;
    }
  };
}

function picker(slot) {
  const x = item(slot);
  open(
    slotNames[slot],
    `<div id="current"></div><input id="query" type="search" placeholder="Search items or bases" aria-label="Search items or bases"><div id="matches"></div>`,
  );
  const catalog = cat.gear[slot];
  const owned = d.ownership === "stash" ? stashDoc.copies.flatMap((copy, index) => {
    const row = catalog.find(g => g.name === copy.name && (!copy.base || g.base === copy.base));
    if (!row || copy.kind === "charm") return [];
    const label = [row.label, "Owned #" + (index + 1), ...Object.values(copy.rolls ?? {}), ...(copy.fillers ?? []).map(f => f ?? "empty")];
    return [{ ...row, label: label.join(" · "), copy }];
  }) : [];
  const results = d.ownership === "stash" ? [...owned, ...catalog.filter(g => g.kind === "runeword")] : catalog;
  function details(y) {
    return `<p>${esc(y.label)} · Level ${y.level} · ${y.strength} Str · ${y.dexterity} Dex · ${d.roll} roll</p>
    <p class="mods">${esc(y.stats.join(" · "))}</p>${y.runes ? `<p>${esc(y.runes.join(" + "))}</p>` : ""}`;
  }
  function select(y) {
    // Re-equipping the item already worn must keep its rolls and per-socket
    // fillers unless the picker filler control is changed.
    const currentEq = y?.copy ? {
      id: y.id, base: y.base, copyId: y.copy.id, rolls: y.copy.rolls, fillers: y.copy.fillers,
    } : x === y ? d.equipment[slot] : undefined;
    const mixed = new Set(currentEq?.fillers).size > 1;
    const initialFiller = mixed ? "mixed" : currentEq?.filler ?? currentEq?.fillers?.[0] ?? "";
    $("current").innerHTML =
      `<div class="line"><strong>${esc(y?.name || "Empty")}</strong><button id="remove">Remove</button></div>` +
      (y
        ? details(y) +
          (y.sockets
            ? `<label>All ${y.sockets} sockets<select id="filler">${mixed ? '<option value="mixed" selected>Keep individual sockets</option>' : ""}<option value="">Leave empty</option>${cat.fillers.map((f) => `<option value="${esc(f.code)}" ${initialFiller === f.code ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>`
            : "") +
          '<p id="delta"></p><button id="details">Details</button><button class="gold" id="equip">Equip</button>'
        : "");
    $("remove").onclick = () => {
      const next = structuredClone(d);
      delete next.equipment[slot];
      $("modal").close();
      commit(next);
    };
    if (!y) return;
    const choice = () => {
      const fillerChanged = !!$("filler") && $("filler").value !== initialFiller;
      if (currentEq && !fillerChanged) return structuredClone(currentEq);
      const next = currentEq && fillerChanged ? { ...structuredClone(currentEq) } : { id: y.id, base: y.base };
      delete next.fillers;
      if ($("filler")?.value) next.filler = $("filler").value;
      else delete next.filler;
      return next;
    };
    $("details").onclick = () => void itemDetail(slot, choice());
    const delta = equipmentPreview($("equip"), $("delta"), () => ({
      ...d, equipment: { ...d.equipment, [slot]: choice() },
    }));
    if ($("filler")) $("filler").onchange = delta;
    delta();
  }
  function filter() {
    const q = $("query").value.toLowerCase().trim();
    const matches = results.filter((y) => (y.name + " " + y.label + " " + y.base).toLowerCase().includes(q));
    $("matches").innerHTML =
      matches
        .map(
          (y, i) =>
            `<button class="match" data-index="${i}"><b>${esc(y.name)}</b> ${esc(y.label)} · L${y.level}</button>`,
        )
        .join("") || "<p>No matching items at this level.</p>";
    $("matches").onclick = (e) => {
      const b = e.target.closest("[data-index]");
      if (b) {
        select(matches[b.dataset.index]);
        $("details").focus();
      }
    };
  }
  select(x);
  filter();
  $("query").oninput = filter;
  $("query").focus();
}
async function itemDetail(slot, eq, { readOnly = false, equipped, context, editCopy } = {}) {
  if (!eq) return;
  // Set progress must count the proposed swap, not the currently worn gear.
  const proposed = { ...(equipped ?? d.equipment), [slot]: eq };
  const origin = $("content").firstElementChild, revision = version;
  const roll = context?.roll ?? d.roll;
  let detail;
  try {
    detail = await post("item-detail", {
      id: eq.id, base: eq.base, slot,
      class: context?.class ?? d.class, level: context?.level ?? d.level, roll,
      rolls: eq.rolls, equipped: proposed,
    });
  } catch (e) {
    status(e.message, true);
    return;
  }
  if (!origin?.isConnected || !$("modal").open || revision !== version) return;
  const currentFillers = eq.fillers ?? (eq.filler ? Array(detail.sockets).fill(eq.filler) : Array(detail.sockets).fill(null));
  const edits = { rolls: { ...(eq.rolls ?? {}) }, fillers: [...currentFillers] };
  const propRow = (p) => {
    const value = edits.rolls[p.key] ?? (roll === "min" ? p.min : roll === "max" ? p.max : (p.min + p.max) / 2);
    return `<div class="line"><span>${esc(p.label)}<br><small>${p.min}–${p.max}${p.editable ? "" : " · " + esc(p.reason || "fixed")}</small></span>${
      p.editable
        ? `<input type="number" min="${p.min}" max="${p.max}" step="1" value="${value}" data-roll="${esc(p.key)}" aria-label="${esc(p.label)}">`
        : `<b>${fmt(value)}</b>`
    }</div>`;
  };
  open(
    detail.name,
    `<p>${esc(detail.kind)} · ${esc(detail.base)} · Level ${detail.levelReq} · ${esc(detail.slot)}</p>
    <p class="mods">${esc(detail.stats.join(" · "))}</p>
    <p>Requirements: ${detail.requirements.strength} Str · ${detail.requirements.dexterity} Dex${detail.requirements.ethereal ? " · ethereal" : ""}</p>
    ${detail.runes ? `<p>Runes (fixed recipe): ${esc(detail.runes.join(" + "))}</p>` : ""}
    ${detail.set ? `<h3>${esc(detail.set.name)} · ${detail.set.piecesWorn}/${detail.set.totalPieces} pieces</h3>
      ${detail.set.bonuses.map((b) => `<p class="${b.active ? "" : "hint"}">${b.need} pieces${b.active ? " — active" : " — not yet"}: ${esc(b.stats.join(" · "))}</p>`).join("")}` : ""}
    <fieldset id="item-fields" ${readOnly ? "disabled" : ""}><h3>Rolls</h3><div id="detail-props">${detail.props.map(propRow).join("")}</div>
    ${detail.sockets ? `<h3>Sockets</h3>${detail.sockets ? edits.fillers.map((f, i) => `<label>Socket ${i + 1}<select data-socket="${i}" ${detail.recipeFixed ? "disabled" : ""}><option value="">Empty</option>${cat.fillers.map((x) => `<option value="${esc(x.code)}" ${f === x.code ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`).join("") : ""}` : ""}
    ${detail.recipeFixed ? `<p class="hint">Runeword sockets are fixed by the recipe.</p>` : ""}
    ${detail.notes?.length ? `<p class="hint">${esc(detail.notes.join(" "))}</p>` : ""}
    </fieldset><p id="detail-delta" aria-live="polite"></p>
    ${readOnly ? "" : `<div class="actions sticky"><button id="detail-reset">Reset rolls</button><button class="gold" id="detail-equip">${editCopy ? "Update copy" : "Equip"}</button>${editCopy ? '<button id="copy-cancel">Back</button>' : ""}</div>`}`,
  );
  if (readOnly) return;
  const candidate = () => {
    const entry = { id: eq.id, base: eq.base, ...(eq.copyId ? { copyId: eq.copyId } : {}) };
    if (detail.sockets) entry.fillers = [...edits.fillers];
    if (Object.keys(edits.rolls).length) entry.rolls = { ...edits.rolls };
    return { ...d, equipment: { ...d.equipment, [slot]: entry } };
  };
  const check = () => validateEdits(detail, edits);
  const preview = editCopy ? () => {
    const errors = check();
    $("detail-delta").textContent = errors.join(" ");
    $("detail-equip").disabled = errors.length > 0;
  } : equipmentPreview($("detail-equip"), $("detail-delta"), candidate, check);
  if (editCopy) {
    $("copy-cancel").onclick = () => editCopy();
    $("detail-equip").onclick = () => {
      if (!check().length) editCopy(candidate().equipment[slot]);
    };
  }
  $("item-fields").oninput = (e) => {
    if (e.target.dataset.roll) edits.rolls[e.target.dataset.roll] = e.target.valueAsNumber;
    if (e.target.dataset.socket !== undefined) edits.fillers[+e.target.dataset.socket] = e.target.value || null;
    void preview();
  };
  $("detail-reset").onclick = openDetailAgain;
  function openDetailAgain() { void itemDetail(slot, { ...eq, rolls: {}, fillers: edits.fillers }, { editCopy }); }
  void preview();
}
function questStateTable(quests) {
  if (!Array.isArray(quests)) return "";
  const rows = quests.map((t) => {
    const named = t.slots.filter((s) => s.quest).map((s) => `${esc(s.quest)}: ${esc(s.state)}`).join(", ");
    const incomplete = t.slots.filter((s) => s.state === "incomplete").length;
    return `<tr><td>${esc(title(t.tier))}</td><td>${incomplete} incomplete · ${t.unknown} unknown</td><td>${named || "—"}</td></tr>`;
  }).join("");
  return `<table><thead><tr><th>Difficulty</th><th>Quest states</th><th>Named quests</th></tr></thead><tbody>${rows}</tbody></table>`;
}
// Quest credit: legacy tier switch, an explicit modeled profile, or
// unresolved. Explicit rewards are modeled assumptions (labeled as such),
// never save-proven facts; the save review reports what was decoded.
function questSettingsHtml() {
  const mode = d.questRewards?.mode ?? (d.questsDone ? "legacy-on" : "legacy-off");
  const checked = (v) => mode === v ? "checked" : "";
  const explicit = mode === "explicit";
  const tiers = QUEST_DIFFICULTIES.map((tier) => {
    const chosen = new Set(d.questRewards?.earned?.[tier] ?? []);
    const boxes = REWARD_RULES
      .map((r) => `<label><input type="checkbox" class="q-earned" data-tier="${tier}" data-id="${r.id}" ${chosen.has(r.id) ? "checked" : ""}> ${esc(r.label)} (+${r.amount} ${r.effect})</label>`)
      .join("");
    return `<fieldset><legend>${title(tier)} (modeled)</legend>${boxes}</fieldset>`;
  }).join("");
  return `<fieldset><legend>Quest rewards — ${esc(questAssumptionLabel(d))}</legend>
    <label><input type="radio" name="qmode" value="legacy-on" ${checked("legacy-on")}> Legacy credit through current difficulty</label>
    <label><input type="radio" name="qmode" value="legacy-off" ${checked("legacy-off")}> No quest credit</label>
    <label><input type="radio" name="qmode" value="explicit" ${checked("explicit")}> Explicit earned rewards (modeled assumption)</label>
    <label><input type="radio" name="qmode" value="unresolved" ${checked("unresolved")}> Leave unresolved — do not score</label>
    <div class="q-explicit" ${explicit ? "" : "hidden"}>${tiers}<p class="hint">Amounts are the planner's per-tier model, not verified against Reimagined quest data. Nothing is credited without checking it.</p></div>
  </fieldset>`;
}
function applyQuestSettings(next) {
  const mode = document.querySelector('input[name="qmode"]:checked')?.value ?? "legacy-off";
  delete next.questRewards;
  if (mode === "legacy-on") next.questsDone = true;
  else if (mode === "legacy-off") next.questsDone = false;
  else if (mode === "unresolved") {
    next.questsDone = false;
    next.questRewards = { mode: "unresolved" };
  } else {
    next.questsDone = false;
    const earned = {};
    for (const el of document.querySelectorAll(".q-earned:checked")) {
      (earned[el.dataset.tier] ??= []).push(el.dataset.id);
    }
    next.questRewards = Object.keys(earned).length ? { mode: "explicit", earned } : { mode: "explicit" };
  }
}
function options() {
  const advanced = ["enemyResist", "constraints", "extraStats", "inventory", "timing"];
  open(
    "Build settings",
    `<form id="form"><div class="pair">
    <label>Item rolls<select id="roll">${choices(["min", "avg", "max"], d.roll)}</select></label>
    <label>Spare points<select id="spare">${choices(["vitality", "strength", "dexterity", "energy"], d.spareStats)}</select></label>
    ${d.target || d.monsterId ? '<p>Use Target to change the selected monster.</p>' : ""}
    <label ${d.target || d.monsterId ? "hidden" : ""}>Monster<input id="monster" placeholder="Average enemy" value="${esc(d.monster)}"></label>
    <label>Enemy type<select id="versus">${choices(["", "demon", "undead"], d.target ? d.target.versus : d.versus)}</select></label>
    ${questSettingsHtml()}
    <label><input type="checkbox" id="sunder" ${(d.target ? d.target.sundered : d.sundered) ? "checked" : ""}> Sundered</label>
    </div><p>Minimum sheet values</p><div class="pair">${["life", "fcr", "ias", "fhr", "fireRes", "coldRes", "lightRes", "poisonRes"].map((k) => `<label>${labels[k] || title(k)}<input type="number" id="min-${k}" value="${esc(d.constraints[k])}"></label>`).join("")}</div>
    <details><summary>Advanced inputs · JSON</summary>${advanced
      .filter((k) => k !== "constraints")
      .map(
        (k, i) =>
          `<label>${title(k)}<textarea id="json-${k}" placeholder="${esc(['{"all":0}', '{"item_allskills":1}', '{"items":["Magefist"]}', '{"stat":"ias","breakpoints":[{"minimum":0,"frames":25}]}'][i])}">${esc(JSON.stringify(k === "enemyResist" && d.target ? d.target.enemyResist : d[k]))}</textarea></label>`,
      )
      .join(
        "",
      )}<p>Include equipped items in inventory. For IAS timing lock both hands, including empty slots.</p></details>
    <p class="bad" id="problem"></p><button class="gold">Save settings</button></form>`,
  );
  for (const radio of document.querySelectorAll('input[name="qmode"]'))
    radio.addEventListener("change", () => { document.querySelector(".q-explicit").hidden = radio.value !== "explicit"; });
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const next = structuredClone(d);
    try {
      for (const k of advanced.filter((k) => k !== "constraints")) {
        const text = $("json-" + k).value.trim();
        if (!text) {
          delete next[k];
          continue;
        }
        next[k] = JSON.parse(text);
        if (!next[k] || Array.isArray(next[k]) || typeof next[k] !== "object")
          throw Error(title(k) + " needs a JSON object.");
      }
    } catch (err) {
      $("problem").textContent = err.message;
      return;
    }
    for (const el of document.querySelectorAll('[id^="min-"]')) {
      const key = el.id.slice(4);
      if (el.value === "") delete next.constraints[key];
      else next.constraints[key] = Number(el.value);
    }
    next.monster = $("monster").value.trim() || undefined;
    next.versus = $("versus").value || undefined;
    next.sundered = $("sunder").checked;
    if (next.target) {
      next.target = { ...next.target, versus: next.versus, sundered: next.sundered, enemyResist: next.enemyResist };
      delete next.monster; delete next.versus; delete next.sundered; delete next.enemyResist;
    }
    applyQuestSettings(next);
    next.roll = $("roll").value;
    next.spareStats = $("spare").value;
    try {
      const checked = validateDraft(next);
      $("modal").close();
      commit(checked, { reload: true });
    } catch (err) { $("problem").textContent = err.message; }
  };
}
function compare(a) {
  preview = a;
  const r = a.result;
  const row = (k, b, c) =>
    `<tr><th>${esc(k)}</th><td>${esc(b ?? "—")}</td><td>${esc(c ?? "—")}</td><td>${typeof b === "number" && typeof c === "number" && c !== b ? (c > b ? "+" : "") + fmt(c - b) : ""}</td></tr>`;
  const gearText = (eq, k) => gearLabelFor(k)(eq[k]);
  const changes = slots
    .filter((k) => gearText(d.equipment, k) !== gearText(a.next.equipment, k))
    .map((k) => row(slotNames[k], gearText(d.equipment, k), gearText(a.next.equipment, k)));
  for (const s of cat.skills) {
    const b = d.ranks[s.id] || 0,
      c = a.next.ranks[s.id] || 0;
    if (b !== c) changes.push(row(s.name, b, c));
  }
  for (const k of Object.keys(r.sheet))
    if (result?.sheet[k] !== r.sheet[k]) changes.push(row(labels[k] || title(k), result?.sheet[k], r.sheet[k]));
  const crafts = r.inventoryUsed?.filter((x) => x.source === "craft") || [];
  open(
    a.status === "ready" ? "Compare builds" : "Unmet targets",
    `<p>Heuristic search · ${result ? "Same target and assumptions" : "Current draft incomplete. Baseline unavailable."}</p>
    <p class="bad">${esc(r.unmet.join(" · "))}</p><table><thead><tr><th>Change</th><th>Current</th><th>Proposed</th><th>Δ</th></tr></thead><tbody>
    ${row(d.objective === "hit" ? "Per hit" : "DPS", value(result), value(r))}
    ${r.throughput ? row("Frames", result?.throughput?.frames, r.throughput.frames) + row("Next threshold", result?.throughput?.nextBreakpoint, r.throughput.nextBreakpoint) : ""}
    ${changes.join("")}</tbody></table>
    ${crafts.map((x) => `<p>Craft ${esc(x.name)} · ${esc(x.base)} · ${esc(x.runes.join(" + "))}</p>`).join("")}
    <p>${esc(r.throughput?.source)} ${esc(r.caveats.join(" "))}</p>
    <div class="actions sticky"><button id="discard">Discard</button><button id="apply" class="gold" ${a.status === "ready" ? "" : "disabled"}>Apply build</button></div>`,
  );
  $("discard").onclick = () => $("modal").close();
  $("apply").onclick = async () => {
    if (a.status !== "ready") return;
    const button = $("apply");
    if (a.stashRevision !== undefined) {
      try {
        const latest = await lib.loadStash();
        if (!button.isConnected || !$("modal").open) return;
        if (a.stashRevision !== latest?.revision || a.stashRevision !== stashRevision) {
          $("modal").close();
          status("The shared stash changed after this search. Run Optimize again before applying.", true);
          return;
        }
      } catch (err) {
        $("modal").close();
        status("Could not verify shared stash. " + err.message, true);
        return;
      }
    }
    if (preview !== a) {
      $("modal").close();
      return status("Build changed. Run Optimize again.", true);
    }
    $("modal").close();
    commit(validateDraft(a.next));
  };
}
async function optimize() {
  if (search) {
    stop();
    status("Search canceled. Draft unchanged.");
    return;
  }
  const current = version,
    control = new AbortController();
  search = control;
  $("optimize").textContent = "Cancel";
  status("Searching gear and skill allocations…");
  try {
    const a = await post("optimize", withStash(d), control.signal);
    if (current !== version || search !== control) return;
    if (a.error) throw Error(a.error);
    if (a.status === "unchanged") status("No better feasible build found. Your draft is unchanged.");
    else {
      status();
      compare(a);
    }
  } catch (e) {
    if (search === control) status(e.message, true);
  } finally {
    if (search === control) stop();
  }
}
async function showLibrary() {
  let records;
  try {
    records = await lib.list();
  } catch (e) {
    status("Builds could not be read: " + e.message, true);
    return;
  }
  const row = (r) => {
    const meta = `${esc(r.document.draft.class)} · level ${r.document.draft.level} · ${new Date(r.updatedAt).toLocaleString()}`;
    return `<div class="library-row ${r.id === activeRecord?.id ? "active" : ""}">
      <div><strong>${esc(displayName(r))}</strong>${isUntitled(r) ? ' <small>(scratch)</small>' : ""}<br><small>${meta}</small></div>
      <div class="actions">
        <button data-open="${esc(r.id)}" ${r.id === activeRecord?.id ? "disabled" : ""}>Open</button>
        <button data-rename="${esc(r.id)}">Rename</button>
        <button data-duplicate="${esc(r.id)}">Duplicate</button>
        <button data-export="${esc(r.id)}">Export</button>
        <button data-delete="${esc(r.id)}">Delete</button>
      </div></div>`;
  };
  open(
    "Your builds",
    `<p class="hint">Stored only in this browser and origin. Export a JSON file for a portable backup. ${conflictState ? '<span class="bad">A conflict is pending: your local edits are kept. Save as to keep both copies.</span>' : ""}</p>
    <form id="saveas"><input name="name" placeholder="Name for this build" value="${esc(activeRecord?.name ?? "")}" aria-label="Build name"><button class="gold">Save as</button></form>
    <label class="import">Import JSON<input id="import-file" type="file" accept="application/json,.json" hidden></label>
    <label class="import">Import offline save (.d2s)<input id="d2s-file" type="file" accept=".d2s" hidden></label>
    <form id="charimport"><label>Character URL<input id="char-url" placeholder="d2r-reimagined.com/characters/…" aria-label="Character URL or id"></label><button>Import character</button></form>
    <p id="char-report" aria-live="polite"></p>
    <p id="d2s-report" role="status"></p>
    <div id="library-list">${records.map(row).join("") || "<p>No saved builds yet.</p>"}</div>`,
  );
  let pendingImport = null;
  $("charimport").onsubmit = async (e) => {
    e.preventDefault();
    const el = $("char-report");
    el.textContent = "Fetching character…";
    try {
      const a = await post("character-import", { url: $("char-url").value });
      pendingImport = a;
      const r = a.report;
      el.innerHTML = `<p><strong>${esc(a.name)}</strong> · ${esc(r.class)} · level ${r.level}${r.levelCapped ? " (capped from 100)" : ""}</p>` +
        `<p>Imported: ${esc(r.imported.join(" · ")) || "nothing"}</p>` +
        (r.skipped.length ? `<p class="bad">Skipped: ${esc(r.skipped.join(" · "))}</p>` : "") +
        (r.unmapped.length ? `<p class="hint">Not imported: ${esc(r.unmapped.join(" · "))}</p>` : "") +
        `<div class="actions"><button id="char-cancel">Cancel</button><button class="gold" id="char-confirm">Create build</button></div>`;
      $("char-cancel").onclick = () => { pendingImport = null; $("char-report").textContent = "Import cancelled."; };
      $("char-confirm").onclick = async () => {
        if (!pendingImport) return;
        if (!(await flushSave())) {
          status("Your current edits could not be saved, so the import was not applied.", true);
          return;
        }
        const created = await lib.create(newRecord(pendingImport.name, pendingImport.draft));
        pendingImport = null;
        await switchTo(created);
        $("modal").close();
        status(`Imported “${displayName(created)}”.`);
      };
    } catch (err) {
      el.textContent = err.message;
      el.classList.add("bad");
    }
  };
  $("saveas").onsubmit = async (e) => {
    e.preventDefault();
    const nameValue = new FormData(e.target).get("name").trim();
    if (!nameValue) return;
    await flushSave();
    const created = await lib.create(newRecord(nameValue, d));
    await switchTo(created);
    $("modal").close();
    status(`Saved as “${nameValue}”.`);
  };
  $("import-file").onchange = async (e) => {
    const file = e.target.files[0];
    if (file) await importFile(file);
    $("modal").close();
  };
  $("d2s-file").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    // A new selection supersedes any inspection still running, including
    // ones whose verdict has not landed yet: cancel first, so an early
    // refusal below can never be overwritten by a stale worker answer.
    // Advance the review sequence too, so a pending plan request from a
    // previous review cannot render its confirmation over this refusal.
    cancelD2s();
    d2sReviewSeq++;
    const seq = d2sSeq;
    const report = $("d2s-report");
    report.classList.remove("bad");
    const refuse = (reason) => {
      report.textContent = `Offline import unavailable: ${reason} No build, stash or draft was changed.`;
      report.classList.add("bad");
    };
    // Size is checked before any allocation: an oversized file is refused
    // without ever being read into memory, and the original is never written.
    if (file.size > MAX_D2S_BYTES) return refuse(`save exceeds the ${MAX_D2S_BYTES} byte limit.`);
    if (file.size === 0) return refuse("the file is empty.");
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      // A newer selection may have replaced this one while the read was
      // in flight; its verdict must not be overwritten by this failure.
      if (seq !== d2sSeq) return;
      return refuse("the file could not be read.");
    }
    if (seq !== d2sSeq) return; // a newer selection replaced this one
    if (bytes.length > MAX_D2S_BYTES) return refuse(`save exceeds the ${MAX_D2S_BYTES} byte limit.`);
    report.textContent = "Inspecting save…";
    const worker = new Worker("/d2s-worker.js", { type: "module" });
    d2sWorker = worker;
    d2sTimer = setTimeout(() => {
      if (seq !== d2sSeq) return;
      cancelD2s();
      refuse("inspection took too long and was stopped.");
    }, 10000);
    worker.onmessage = (ev) => {
      if (ev.data.seq !== seq || d2sWorker !== worker) return;
      clearTimeout(d2sTimer); d2sTimer = null;
      d2sWorker = null;
      // The verdict is in: release the worker instead of leaking it for the
      // lifetime of the page.
      worker.terminate();
      if (ev.data.ok) showD2sReview(ev.data.preview);
      else refuse(ev.data.error);
    };
    worker.onerror = () => {
      if (d2sWorker !== worker) return;
      cancelD2s();
      refuse("the inspection worker failed.");
    };
    worker.postMessage({ seq, bytes });
  };
  // Review a decoded save before anything is created. The plan is built
  // server-side (it needs the item catalog); the browser only chooses
  // the primary skill, weapon set and level-99 projection, then commits
  // the returned plan through the same atomic transaction as a manual
  // import. Nothing is written until Confirm.
  // The possessions actually transferred on the last import per
  // character name, so a re-import of a revised save can match
  // possessions against what was imported instead of transferring
  // them a second time. Unselected items are deliberately not
  // remembered, so they stay importable on a later pass.
  const transferredKey = (name) => `d2s-transferred:${name}`;
  const loadTransferred = (name) => {
    try { const raw = localStorage.getItem(transferredKey(name)); return raw ? JSON.parse(raw) : undefined; }
    catch { return undefined; }
  };
  // History accumulates as a multiset: one entry per transferred
  // copy, duplicates included. Deduplicating by fingerprint would
  // collapse two identical transferred items into one remembered
  // possession and let the second be transferred again. The matcher
  // already skips possessions it recognizes, so saveTransferred only
  // ever receives genuinely new transfers; appending is safe.
  const saveTransferred = (name, transferred) => {
    try {
      localStorage.setItem(transferredKey(name), JSON.stringify([...(loadTransferred(name) ?? []), ...transferred]));
    } catch { /* storage is best-effort */ }
  };
  let d2sReviewSeq = 0;
  const showD2sReview = (preview) => {
    const mySeq = ++d2sReviewSeq;
    const report = $("d2s-report");
    report.classList.remove("bad");
    const s = preview.stats ?? {};
    const skillOptions = preview.skillsDecodable
      ? Object.entries(preview.skills ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([id, points]) => `<option value="${esc(id)}">skill ${esc(id)} (${esc(points)} pts)</option>`).join("")
      : "";
    report.innerHTML =
      `<p><strong>${esc(preview.header.name)}</strong> · ${esc(preview.header.className)} · level ${esc(preview.header.level)} · profile ${esc(preview.profile)}</p>` +
      `<p>Attributes: Str ${esc(s[0] ?? 0)} · Dex ${esc(s[2] ?? 0)} · Vit ${esc(s[3] ?? 0)} · Energy ${esc(s[1] ?? 0)} · unallocated ${esc(s[4] ?? 0)} · unspent skill points ${esc(s[5] ?? 0)}</p>` +
      `<p>Equipped ${esc(preview.items.filter((i) => i.flags.locationId === 1).length)} · inventory ${esc(preview.items.filter((i) => i.flags.locationId === 0).length)} · mercenary ${esc(preview.mercItems.length)} (not imported)</p>` +
      (preview.skillsDecodable
        ? `<label>Primary skill<select id="d2s-skill"><option value="">(none)</option>${skillOptions}</select></label>`
        : `<p class="bad">Skill ranks cannot be decoded for this class (unverified skill offset); the draft will have no ranks.</p>`) +
      `<label>Weapon set<select id="d2s-weapon-set"><option value="0">Primary</option><option value="1">Alternate</option></select></label>` +
      (preview.header.level > 99
        ? `<label><input type="checkbox" id="d2s-projection"> Project level ${esc(preview.header.level)} onto the level-99 planner (overspending stays visible)</label>`
        : "") +
      `<p class="hint">Quest states are decoded per difficulty (incomplete / unknown — no state is credited without in-game evidence). Per-copy rolls are not translated; roll mode stays avg. Decoding happens in this browser; only the decoded record (including the character name) is sent to this local planner server, never uploaded anywhere. Profile ${esc(preview.profile)} is corroborated by upstream golden parses and byte-exact round-trip, not yet attested in-game. Nothing is written until you confirm.</p>` +
      questStateTable(preview.quests) +
      `<div class="actions"><button class="gold" id="d2s-plan">Review import</button></div>`;
    $("d2s-plan").onclick = async () => {
      // Read the player's choices before replacing the form's contents:
      // once report.innerHTML is overwritten the controls are gone.
      const choices = {
        primarySkill: $("d2s-skill")?.value || undefined,
        selectedWeaponSet: Number($("d2s-weapon-set")?.value ?? 0),
        level99Projection: $("d2s-projection")?.checked ?? false,
      };
      const planChoices = async (questAssumption, stashSelection) => {
        const { plan, transferred } = await post("offline-import", {
          decoded: preview, ...choices, questAssumption,
          ...(stashSelection.length ? { stashSelection } : {}),
          previousPool: loadTransferred(preview.header.name),
        });
        return { plan, transferred };
      };
      let current = null;
      let planSeq = 0;
      const checkedStash = () => [...report.querySelectorAll(".d2s-stash:checked")].map((el) => ({ key: el.dataset.key }));
      // The explicit-profile value is built from the fixed vocabulary in a
      // fixed order, so the same credit always produces the same text — and
      // the same import identity — however the boxes were ticked.
      const explicitValue = () => {
        const chosen = new Set([...report.querySelectorAll(".d2s-earned:checked")].map((el) => `${el.dataset.tier}:${el.dataset.id}`));
        const earned = {};
        for (const tier of QUEST_DIFFICULTIES) {
          const ids = REWARD_RULES.map((rule) => rule.id).filter((id) => chosen.has(`${tier}:${id}`));
          if (ids.length) earned[tier] = ids;
        }
        return JSON.stringify(earned);
      };
      const assumptionValue = (radio) => (radio === "explicit" ? explicitValue() : radio);
      const renderPlan = async (questAssumption, stashSelection) => {
        const seq = ++planSeq;
        // Reflect the choice the moment it is made. The panel is rebuilt from
        // the answer, and a control that snapped back to the old assumption
        // while the answer was in flight would read as a refusal of it.
        const radioValue = questAssumption.trim().startsWith("{") ? "explicit" : questAssumption;
        const pending = report.querySelector(`input[name="d2s-assumption"][value="${radioValue}"]`);
        if (!pending) {
          report.textContent = "Building import plan…";
        } else {
          // The previous numbers stay on screen with a note instead of
          // vanishing, so a slow answer never looks like a refusal.
          pending.checked = true;
          const box = report.querySelector(".d2s-explicit");
          if (box) box.hidden = radioValue !== "explicit";
          const state = report.querySelector(".d2s-plan-state");
          if (state) state.textContent = "Replanning with this assumption…";
        }
        try {
          const { plan, transferred } = await planChoices(questAssumption, stashSelection);
          if (seq !== planSeq || mySeq !== d2sReviewSeq) return; // a newer answer won
          current = { plan, transferred, questAssumption };
          const r = plan.report;
          // radioValue, not the raw assumption text: an explicit profile's
          // submitted value is the profile itself, and the row it belongs to
          // is "explicit" — comparing raw text left no row checked, so the
          // next read fell back to "none" and dropped the chosen credit.
          const assumptionRow = (value, label) =>
            `<label><input type="radio" name="d2s-assumption" value="${value}" ${value === radioValue ? "checked" : ""}> ${esc(label)}</label>`;
          let chosen = null;
          const isExplicit = questAssumption.trim().startsWith("{");
          if (isExplicit) {
            try { chosen = new Set(Object.entries(JSON.parse(questAssumption)).flatMap(([tier, ids]) => (ids ?? []).map((id) => `${tier}:${id}`))); } catch { chosen = null; }
          }
          const explicitBoxes = QUEST_DIFFICULTIES.map((tier) =>
            `<fieldset><legend>${esc(title(tier))}</legend>${REWARD_RULES.map((rule) =>
              `<label><input type="checkbox" class="d2s-earned" data-tier="${tier}" data-id="${rule.id}" ${chosen?.has(`${tier}:${rule.id}`) ? "checked" : ""}> ${esc(rule.label)} (+${rule.amount} ${rule.effect})</label>`).join("")}</fieldset>`).join("");
          // A pool the save cannot account for (a class whose skill ranks are
          // not decoded) says so; no difference is computed from unknowns.
          const budgetRows = r.budgets
            ? `<table><thead><tr><th>Pool</th><th>Accounted for by the save</th><th>Planner projects</th><th>Difference</th></tr></thead><tbody>${
                [["Skill", r.budgets.skill], ["Attribute", r.budgets.attribute]].map(([label, b]) => b
                  ? `<tr><td>${label}</td><td>${esc(b.sourceSpent)} spent + ${esc(b.sourceUnspent)} unspent = ${esc(b.sourceTotal)}</td><td>${esc(b.projectedTotal)}</td><td>${b.difference > 0 ? "+" : ""}${esc(b.difference)}</td></tr>`
                  : `<tr><td>${label}</td><td class="bad">spent ${esc(label.toLowerCase())} points are not decoded for this class</td><td>—</td><td>not reconcilable</td></tr>`).join("")
              }</tbody></table><p class="hint">${esc(r.budgets.explanation)}</p>`
            : "";
          // Whatever the player ticked while this answer was in flight
          // survives the rebuild. Restoring the request's snapshot silently
          // dropped a transfer chosen after the click.
          const keepStash = new Set((report.querySelector("#d2s-confirm") ? checkedStash() : stashSelection)
            .map((s) => s.key));
          report.innerHTML =
            `<p><strong>${esc(r.name)}</strong> · ${esc(r.class)} · level ${esc(r.level)}${r.level99Projection ? " (level-99 projection)" : ""}</p>` +
            (r.overspend ? `<p class="bad">Overspend: ${esc(r.overspend.spent)} points spent against a budget of ${esc(r.overspend.budget)}.</p>` : "") +
            (r.questDiscrepancy ? `<p class="hint">${esc(r.questDiscrepancy)}</p>` : "") +
            (r.questReview ? `<p>Quest states by difficulty (recorded unspent skill points ${esc(r.questReview.recordedUnspentSkillPoints)} · unallocated attribute points ${esc(r.questReview.recordedUnallocatedAttributes)}): ${r.questReview.tiers.map((t) => `${esc(t.difficulty)}: ${t.incomplete} incomplete, ${t.claimed} claimed, ${t.unclaimed} unclaimed, ${t.unknown} unknown`).join(" · ")}</p>` : "") +
            budgetRows +
            // A review with no draft (unsupported class, unprojected level)
            // has nothing to assume about: no credit choice is offered, and
            // nothing here reads the absent draft.
            (r.unresolved ? "" : `<fieldset><legend>Quest credit assumption</legend>
              ${assumptionRow("none", "No quest credit (default — the save proves nothing)")}
              ${assumptionRow("legacy-all", `Full legacy credit through ${r.difficulty} (disclosed assumption)`)}
              ${assumptionRow("explicit", "Explicit earned rewards (modeled assumption)")}
              ${assumptionRow("unresolved", "Leave unresolved — do not score")}
              <div class="d2s-explicit" ${isExplicit ? "" : "hidden"}>${explicitBoxes}<p class="hint">Amounts are the planner's per-tier reward model, not verified Reimagined quest data.</p></div>
              <p class="hint d2s-plan-state">The numbers above are for the chosen assumption; changing it re-plans before anything is written.</p>
            </fieldset>`) +
            `<p>Imported: ${esc(r.imported.join(" · ")) || "nothing"}</p>` +
            (r.omissions.length ? `<p class="bad">Omitted: ${esc(r.omissions.join(" · "))}</p>` : "") +
            (r.defaults.length ? `<p class="hint">Assumptions: ${esc(r.defaults.join(" · "))}</p>` : "") +
            (r.unresolved
              ? `<p class="bad">Unresolved: ${esc(r.unresolved)} No build was created.</p>`
              : (plan.stashCandidates.length
                  ? `<fieldset><legend>Transfer from shared stash</legend>${plan.stashCandidates.map((c) => `<label><input type="checkbox" class="d2s-stash" data-key="${esc(c.key)}" ${keepStash.has(c.key) ? "checked" : ""}> ${esc(c.name)}</label>`).join("")}</fieldset>`
                  : "") +
                `<div class="actions"><button id="d2s-cancel">Cancel</button><button class="gold" id="d2s-confirm">Create build</button></div>`);
          if (r.unresolved) return;
          $("d2s-cancel").onclick = () => {
            // Cancel retires this review: both request tokens move, so an
            // answer still in flight — a re-plan, or a Create build whose
            // response arrives after this click — can neither render nor
            // reach the commit that would write the build and its transfer.
            planSeq += 1;
            d2sReviewSeq += 1;
            report.textContent = "Import cancelled.";
          };
          const replan = () => void renderPlan(assumptionValue(
            report.querySelector('input[name="d2s-assumption"]:checked')?.value ?? "none",
          ), checkedStash());
          for (const control of report.querySelectorAll('input[name="d2s-assumption"], .d2s-earned'))
            control.onchange = () => {
              const explicit = report.querySelector('input[name="d2s-assumption"][value="explicit"]');
              if (control.classList.contains("d2s-earned") && control.checked) explicit.checked = true;
              report.querySelector(".d2s-explicit").hidden = !report.querySelector('input[name="d2s-assumption"][value="explicit"]')?.checked;
              replan();
            };
          $("d2s-confirm").onclick = async () => {
            if (!(await flushSave())) {
              status("Your current edits could not be saved, so the import was not applied.", true);
              return;
            }
            // The transfer selection and the quest assumption are part of the
            // plan, so the displayed plan is re-planned with the final choice
            // before committing; the operation id covers both.
            const stashSelection = checkedStash();
            const questAssumption = assumptionValue(report.querySelector('input[name="d2s-assumption"]:checked')?.value ?? "none");
            const finalResponse = (stashSelection.length || questAssumption !== current.questAssumption)
              ? await planChoices(questAssumption, stashSelection)
              : current;
            if (mySeq !== d2sReviewSeq) return; // superseded while planning
            const finalPlan = finalResponse.plan;
            const result = await commitImport(lib, finalPlan);
            if (result.status === "created" && finalResponse.transferred) {
              saveTransferred(preview.header.name, finalResponse.transferred);
            }
            if (mySeq !== d2sReviewSeq) {
              // The write had already started when the review was cancelled
              // or superseded: the transaction is atomic, so say the build
              // exists instead of closing as if nothing happened.
              const saved = result.status === "created"
                ? displayName(result.record)
                : displayName(records.find((x) => x.id === result.recordId) ?? { name: "an existing build" });
              status(`The commit had already been written as “${esc(saved)}” when this review was cancelled — remove it from the list to discard it.`, true);
              return;
            }
            if (result.status === "duplicate") {
              status(`That save was already imported as “${esc(displayName(records.find((r) => r.id === result.recordId) ?? { name: "an existing build" }))}”.`);
              return;
            }
            await switchTo(result.record);
            $("modal").close();
            status(`Imported “${displayName(result.record)}”.`);
          };
          // An answer that lost the race — including an error — may not
          // overwrite a newer character selection or its own preview.
          } catch (err) {
          if (seq !== planSeq || mySeq !== d2sReviewSeq) return;
          report.textContent = err.message;
          report.classList.add("bad");
        }
      };
      await renderPlan("none", []);
    };
  };
  $("library-list").onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const id = b.dataset.open || b.dataset.rename || b.dataset.duplicate || b.dataset.export || b.dataset.delete;
    const record = records.find((r) => r.id === id);
    if (!record) return;
    if (b.dataset.open) {
      if (record.id !== activeRecord?.id && !(await flushSave())) {
        status("Your current edits could not be saved, so the build was not switched. Resolve the conflict first (Builds → Save as).", true);
        return;
      }
      await switchTo(record);
      $("modal").close();
    } else if (b.dataset.export) {
      // The active row may have a newer draft than IndexedDB, especially after a failed write.
      if (id === activeRecord?.id) {
        exportRecord({ ...activeRecord, document: serializeDocument(activeRecord.name, d, activeRecord.document.dataRevision) });
      } else exportRecord(record);
    } else if (b.dataset.duplicate) {
      const copy = await lib.create(newRecord(displayName(record) + " copy", record.document.draft));
      status(`Duplicated as “${displayName(copy)}”.`);
      $("modal").close();
      showLibrary();
    } else if (b.dataset.rename) {
      const nameValue = prompt("Name for this build", record.name || "");
      if (nameValue === null) return;
      const next = { ...record, name: nameValue.trim() };
      if (record.id === activeRecord?.id) {
        activeRecord = next;
        await flushSave();
      } else {
        await lib.save(next, record.revision);
      }
      $("modal").close();
      showLibrary();
    } else if (b.dataset.delete) {
      if (!confirm(`Delete “${displayName(record)}”? This cannot be undone.`)) return;
      if (record.id === activeRecord?.id) {
        if (!(await flushSave())) {
          status("Your current edits could not be saved, so the build was not deleted. Resolve the conflict first.", true);
          return;
        }
        const created = await lib.create(newRecord("", blank(d.class)));
        await switchTo(created);
        await lib.remove(record.id);
      } else {
        await lib.remove(record.id);
      }
      $("modal").close();
      showLibrary();
    }
  };
}
const gearLabelFor = (slot) => (eq) => {
  if (!eq) return "Empty";
  const found = item(slot, eq);
  let text = (found?.name || eq.id) + " · " + (found?.label || eq.base);
  const fillers = eq.fillers ?? (eq.filler ? Array(found?.sockets || 1).fill(eq.filler) : []);
  if (fillers.length) text += " · " + fillers.map((f) => (f ? cat.fillers.find((x) => x.code === f)?.name || f : "empty")).join(", ");
  if (eq.copyId) text += " · " + copyLabel(eq.copyId);
  if (eq.rolls) text += " · rolls " + Object.entries(eq.rolls).map(([k, v]) => `${k}=${v}`).join(", ");
  return text;
};
function withAssumptions(draft, source) {
  const copy = structuredClone(draft);
  for (const k of ["difficulty", "target", "monsterId", "monster", "enemyResist", "sundered", "versus", "objective"]) {
    if (source[k] === undefined || (source.target && !["difficulty", "target", "objective"].includes(k))) delete copy[k];
    else copy[k] = structuredClone(source[k]);
  }
  if (copy.objective === "hit") delete copy.timing;
  if (copy.target) copy.target.difficulty = copy.difficulty;
  return copy;
}
async function compareBuilds() {
  const records = await lib.list();
  if (records.length < 2) {
    status("Save at least two builds to compare them.", true);
    return;
  }
  let aId = activeRecord?.id ?? records[0].id;
  let bId = records.find((r) => r.id !== aId)?.id ?? records[0].id;
  let mode = "saved", diffOnly = false, serial = 0, stale = false, lastDrafts = null;
  const byId = new Map(records.map((r) => [r.id, r]));
  const option = (r, selected) => `<option value="${esc(r.id)}" ${r.id === selected ? "selected" : ""}>${esc(displayName(r))}</option>`;
  open(
    "Compare builds",
    `<div class="compare-controls">
      <label>A<select id="cmp-a">${records.map((r) => option(r, aId)).join("")}</select></label>
      <button id="cmp-swap">Swap</button>
      <label>B<select id="cmp-b">${records.map((r) => option(r, bId)).join("")}</select></label>
      <label>Assumptions<select id="cmp-mode">
        <option value="saved">Saved assumptions</option>
        <option value="a">Use A's difficulty, target and objective</option>
        <option value="b">Use B's difficulty, target and objective</option>
      </select></label>
      <label><input type="checkbox" id="cmp-diff"> Differences only</label>
    </div>
    <p class="hint">Shared assumptions change both evaluations only; saved builds are untouched. Difficulty also changes quest credit. Damage deltas appear only when primary, objective, difficulty and target match.</p>
    <p id="cmp-stale" class="bad" hidden>One source changed since this snapshot. Refresh to update.</p>
    <p id="cmp-errors"></p>
    <div id="cmp-body" aria-live="polite">Evaluating…</div>
    <div class="actions sticky"><button id="cmp-refresh" hidden>Refresh</button><button class="gold" id="cmp-close">Done</button></div>`,
  );
  const cell = (v) => (v === null || v === undefined ? "—" : typeof v === "number" ? fmt(v) : esc(String(v)));
  const deltaCell = (r) => {
    if (!r.comparable || r.delta === null) return r.reason ? `<span class="bad">${esc(r.reason)}</span>` : "";
    const sign = r.delta > 0 ? "+" : "";
    if (r.unit === "pp") return sign + fmt(r.delta) + " pp";
    if (r.unit === "pct") return sign + fmt(r.delta) + (r.pct !== null ? ` (${r.pct > 0 ? "+" : ""}${fmt(r.pct)}%)` : "");
    if (r.unit === "text") return "";
    return sign + fmt(r.delta);
  };
  const body = $("cmp-body");
  async function evaluate() {
    const run = ++serial;
    const current = () => run === serial && body.isConnected && $("modal").open;
    body.textContent = "Evaluating…";
    const aRec = byId.get(aId), bRec = byId.get(bId);
    if (!aRec || !bRec) return;
    const drafts = { a: validateDraft(aRec.document.draft), b: validateDraft(bRec.document.draft) };
    lastDrafts = drafts;
    if (mode === "a") { drafts.b = withAssumptions(drafts.b, drafts.a); }
    if (mode === "b") { drafts.a = withAssumptions(drafts.a, drafts.b); }
    // Staleness: the stored revisions must still match the snapshots loaded.
    const freshA = await lib.load(aId), freshB = await lib.load(bId);
    if (!current()) return;
    stale = freshA?.revision !== aRec.revision || freshB?.revision !== bRec.revision;
    $("cmp-stale").hidden = !stale;
    $("cmp-refresh").hidden = !stale;
    const inspectSide = async (draft) => {
      try {
        const answer = await post("inspect", withStash(draft));
        return { draft, result: answer.result ?? null, error: answer.error ?? answer.conflict ?? null };
      } catch (e) {
        return { draft, result: null, error: e.message };
      }
    };
    const [sideA, sideB] = await Promise.all([inspectSide(drafts.a), inspectSide(drafts.b)]);
    if (!current()) return;
    const { rows, errors } = buildComparison(sideA, sideB, {
      diffOnly,
      gearLabels: {
        ...Object.fromEntries(slots.map((s) => [s, gearLabelFor(s)])),
        // Hireling gear is named from the same catalog rows; only the hero's slots exist there.
        "merc:weapon": gearLabelFor("weapon"), "merc:helm": gearLabelFor("helm"), "merc:armor": gearLabelFor("armor"),
      },
    });
    $("cmp-errors").innerHTML =
      (errors.a ? `<p class="bad">A (${esc(displayName(aRec))}): ${esc(errors.a)}</p>` : "") +
      (errors.b ? `<p class="bad">B (${esc(displayName(bRec))}): ${esc(errors.b)}</p>` : "");
    let html = "", section = "";
    for (const r of rows) {
      if (r.section !== section) {
        if (section) html += "</tbody></table>";
        section = r.section;
        html += `<h3>${esc(section)}</h3><table><thead><tr><th>${esc(r.section === "Equipment" ? "Slot" : "Row")}</th><th>A · ${esc(displayName(aRec))}</th><th>B · ${esc(displayName(bRec))}</th><th>Δ (B − A)</th></tr></thead><tbody>`;
      }
      const detailBtn = (side) => r.section === "Equipment" && drafts[side].equipment?.[r.label]
        ? ` <button data-cmp-detail="${esc(r.label)}" data-cmp-side="${side}">Details</button>` : "";
      html += `<tr><th>${esc(r.label)}</th><td>${cell(r.a)}${detailBtn("a")}</td><td>${cell(r.b)}${detailBtn("b")}</td><td>${deltaCell(r)}</td></tr>`;
    }
    if (section) html += "</tbody></table>";
    $("cmp-body").innerHTML = html || "<p>No differences.</p>";
  }
  $("cmp-a").onchange = (e) => { aId = e.target.value; void evaluate(); };
  $("cmp-b").onchange = (e) => { bId = e.target.value; void evaluate(); };
  $("cmp-swap").onclick = () => { [aId, bId] = [bId, aId]; $("cmp-a").value = aId; $("cmp-b").value = bId; void evaluate(); };
  $("cmp-mode").onchange = (e) => { mode = e.target.value; void evaluate(); };
  $("cmp-diff").onchange = (e) => { diffOnly = e.target.checked; void evaluate(); };
  $("cmp-body").onclick = (e) => {
    const b = e.target.closest("[data-cmp-detail]");
    if (!b) return;
    const side = lastDrafts?.[b.dataset.cmpSide ?? "a"];
    const eq = side?.equipment?.[b.dataset.cmpDetail];
    if (eq) void itemDetail(b.dataset.cmpDetail, eq, { readOnly: true, equipped: side.equipment, context: { class: side.class, level: side.level, roll: side.roll } });
  };
  $("cmp-refresh").onclick = () => { void compareBuilds(); };
  $("cmp-close").onclick = () => $("modal").close();
  void evaluate();
}
async function showShare() {
  const preview = sharePreview(d, { dataRevision: localRevision || undefined });
  open("Share build", `
    <p class="hint">Recipients decode locally in their own planner. The payload is readable by anyone who sees the link; browser history may keep it. Ownership limits are removed, so recipients search unrestricted.</p>
    <p><strong>What the shared document contains:</strong></p>
    <ul>${preview.included.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <p><strong>Never included:</strong> ${esc(preview.excluded.join(" · "))}</p>
    ${preview.dropped.length ? `<p class="bad">${esc(preview.dropped.join(" "))}</p>` : ""}
    ${shareOmissions(d).length ? `<p class="hint">Not sent from this build: ${esc(shareOmissions(d).join(" · "))}</p>` : ""}
    <p class="hint">Link ${preview.linkBytes} bytes (budget ${MAX_LINK_BYTES}) · sanitized file ${preview.fileBytes} bytes (limit ${MAX_DECODED_BYTES}).</p>
    <form id="share-form"><label>Public label (optional)<input id="share-label" placeholder="e.g. Hell Fire Ball"></label><button class="gold">Create link</button></form>
    <p id="share-out" role="status"></p>
    <div class="actions"><button id="share-download" ${preview.fileFits ? "" : "disabled"}>Download sanitized file</button><button id="share-open">Open a shared build…</button></div>
    <div id="shared-list"></div>`);
  const renderShared = async () => {
    const entries = await lib.allNamed("shared").catch(() => []);
    const term = $("shared-filter")?.value.trim().toLowerCase() ?? "";
    const shown = term
      ? entries.filter((e) => `${e.label ?? ""} ${(e.tags ?? []).join(" ")}`.toLowerCase().includes(term))
      : entries;
    $("shared-list").innerHTML = `<h3>Received builds</h3>` + (entries.length === 0
      ? `<p class="hint">Nothing kept yet. Opening a link never saves it; use Keep in collection in the preview.</p>`
      : `<label>Filter<input id="shared-filter" placeholder="label or tag" value="${esc(term)}"></label>` +
        (shown.length === 0 ? `<p class="hint">No kept build matches that filter.</p>` : shown.map((e) => `<div class="library-row"><div><strong>${esc(e.label || "Shared build")}</strong>${(e.tags ?? []).map((t) => ` <small>#${esc(t)}</small>`).join("")} <small>${esc(e.draft?.class ?? "")} · level ${e.draft?.level ?? "?"}${e.dataRevision ? " · data " + esc(e.dataRevision) : ""}</small></div>
      <div class="actions"><button data-shared-open="${esc(e.key)}">Preview</button><button data-shared-fork="${esc(e.key)}">Fork</button><button data-shared-delete="${esc(e.key)}">Delete</button></div></div>`).join("")));
    // The filter box only exists once something has been kept.
    if ($("shared-filter")) $("shared-filter").oninput = () => void renderShared();
    $("shared-list").onclick = async (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const entry = entries.find((x) => x.key === (b.dataset.sharedOpen || b.dataset.sharedFork || b.dataset.sharedDelete));
      if (!entry) return;
      if (b.dataset.sharedOpen) {
        reviewShared({ ...entry, keptKey: entry.key, notes: [] }, "your kept collection");
        return;
      }
      if (b.dataset.sharedDelete) {
        if (!confirm(`Remove “${entry.label || "Shared build"}” from the local collection? Forks you made are unaffected.`)) return;
        await lib.removeNamed("shared", entry.key);
        if (received?.key === entry.key) { received = null; $("modal").close(); }
        void renderShared();
      }
      if (b.dataset.sharedFork) {
        if (!(await flushSave())) { status("Your current edits could not be saved, so the fork was not created.", true); return; }
        const created = await lib.create(newRecord(entry.label || "Shared build", structuredClone(entry.draft), entry.dataRevision));
        await switchTo(created);
        $("modal").close();
        status(`Forked “${displayName(created)}”. It stays yours if you delete the received copy.`);
      }
    };
  };
  $("share-form").onsubmit = (e) => {
    e.preventDefault();
    const label = $("share-label").value.trim() || undefined;
    const payload = projectForShare(d, { label, dataRevision: localRevision || undefined });
    const sizes = shareSizes(payload);
    try {
      const code = encodeShare(payload);
      $("share-out").innerHTML = `<p>Link (fragment only — nothing is sent anywhere, ${sizes.linkBytes} bytes):</p><p><code id="share-link">${esc(location.origin + location.pathname + "#share=" + code)}</code></p>
        <p><button id="share-copy">Copy code</button></p>`;
      $("share-copy").onclick = async () => { await navigator.clipboard.writeText(code); $("share-copy").textContent = "Copied"; };
    } catch (err) {
      $("share-out").innerHTML = `<p class="bad">${esc(err.message)}</p><p>The sanitized file below is the same document, in full.</p>`;
    }
  };
  $("share-download").onclick = () => {
    const payload = projectForShare(d, { label: $("share-label")?.value.trim() || undefined, dataRevision: localRevision || undefined });
    if (!shareSizes(payload).fileFits) {
      $("share-out").textContent = "The labeled file exceeds the import limit. Shorten the label or reduce the build size.";
      return;
    }
    download("horadric-shared-build.json", shareFileText(payload));
  };
  $("share-open").onclick = () => showSharedImport();
  await renderShared();
}

// One in-memory review for every way a build can arrive: a link fragment, a
// pasted link or code, a file, or a copy kept earlier. Nothing is written here.
// Keep and Fork are the only paths into storage, and the figures shown are
// recomputed against this machine's tables, never taken from the sender.
let received = null;

function reviewShared(decoded, source) {
  received = {
    label: decoded.label ?? "", tags: [...(decoded.tags ?? [])],
    dataRevision: decoded.dataRevision, version: decoded.version, legacy: !!decoded.legacy,
    notes: [...(decoded.notes ?? [])], draft: structuredClone(decoded.draft),
    key: decoded.keptKey ?? null, source, saving: false,
    token: (received?.token ?? 0) + 1,
  };
  void renderReceived();
}

/** Side-by-side of a received snapshot against the live build, both evaluated
 *  here. Damage is only ever compared when the two builds are scored under the
 *  same primary skill, objective and difficulty, as in the saved-build compare. */
function versusHtml(theirs, mine, theirsAnswer, mineAnswer) {
  const scored = (a) => !!a && !a.error && Number.isFinite(a.result?.averageDamagePerHit);
  const num = (a, pick) => {
    if (!a || a.error) return `<span class="bad">not scored here</span>`;
    const v = pick(a.result ?? {});
    return v === undefined || v === null ? "—" : esc(String(typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : v));
  };
  const damage = (a) => num(a, (res) => (Number.isFinite(res?.averageDamagePerHit) ? res.averageDamagePerHit : undefined));
  const sheet = (a, key) => num(a, (res) => res?.sheet?.[key]);
  const resistances = (a) => (a && !a.error ? ["fireRes", "coldRes", "lightRes", "poisonRes"].map((k) => sheet(a, k)).join(" / ")
    : `<span class="bad">not scored here</span>`);
  const legal = (a) => (!a || a.error ? `<span class="bad">not scored here</span>`
    : a.result?.feasible ? "legal on your tables" : `short: ${esc((a.result?.unmet ?? []).join("; ") || "unknown")}`);
  // Same rule as the saved-build comparison, from the same helper: two builds
  // only have a meaningful damage delta when nothing but the gear differs. The
  // old inline check compared skill, difficulty and objective and missed the
  // whole encounter — a received build targeting a fire-immune monster scored
  // "+5.6 damage per hit" against an identical build with no override, when the
  // difference was entirely the target. Level and roll move damage too, and an
  // illegal build is not a comparable one.
  const sameDeal = !!theirs.skill && damageComparable(theirs, mine)
    && theirs.level === mine.level && (theirs.roll ?? "avg") === (mine.roll ?? "avg")
    && !!theirs.questsDone === !!mine.questsDone;
  const delta = scored(theirsAnswer) && scored(mineAnswer) && sameDeal
    && theirsAnswer.result.feasible && mineAnswer.result.feasible
    ? theirsAnswer.result.averageDamagePerHit - mineAnswer.result.averageDamagePerHit
    : null;
  const row = (label, a, b) => `<tr><th>${label}</th><td>${a}</td><td>${b}</td></tr>`;
  return `<table>
    <caption class="hint">Both columns were computed on this machine from the same tables. The sender's own figures never arrived and are not shown.</caption>
    ${row("Build", `${esc(theirs.class)} · level ${theirs.level} · ${esc(theirs.difficulty)}`, `${esc(mine.class)} · level ${mine.level} · ${esc(mine.difficulty)}`)}
    ${row("Primary", esc(theirs.skill || "unset"), esc(mine.skill || "unset"))}
    ${row("Damage per hit", damage(theirsAnswer), damage(mineAnswer))}
    ${row("Frames per cast", num(theirsAnswer, (r) => r?.throughput?.frames), num(mineAnswer, (r) => r?.throughput?.frames))}
    ${row("Life", sheet(theirsAnswer, "life"), sheet(mineAnswer, "life"))}
    ${row("Fire / cold / lightning / poison", resistances(theirsAnswer), resistances(mineAnswer))}
    ${row("Requirements", legal(theirsAnswer), legal(mineAnswer))}
    ${row("Charms placed", String(theirs.charms?.placements.length ?? 0), String(mine.charms?.placements.length ?? 0))}
    ${row("Quest rewards", esc(questAssumptionLabel(theirs)), esc(questAssumptionLabel(mine)))}
    ${row("Hireling", theirs.mercenary ? `${esc(theirs.mercenary.variant)} · level ${theirs.mercenary.level}` : "none",
      mine.mercenary ? `${esc(mine.mercenary.variant)} · level ${mine.mercenary.level}` : "none")}
  </table>
  ${delta === null
    ? `<p class="hint">No damage delta: the two builds do not measure the same thing — primary skill, objective, difficulty, level, roll, quest rewards or the encounter (monster, overrides, sundering) differ — so their damage figures are not comparable.</p>`
    : `<p>${delta >= 0 ? "+" : "−"}${Math.abs(Math.round(delta * 10) / 10)} damage per hit for the received build under these assumptions.</p>`}`;
}

async function renderReceived() {
  const r = received;
  if (!r) return;
  const token = r.token;
  const charmCount = r.draft.charms?.placements.length ?? 0;
  const charmValues = r.draft.charms ? r.draft.charms.placements.filter((p) => p.snapshot?.mods?.length).length : 0;
  const gear = Object.entries(r.draft.equipment ?? {});
  const merc = r.draft.mercenary;
  const tablesDiffer = r.dataRevision && localRevision && r.dataRevision !== localRevision;
  // Built from pieces rather than one nested template literal: this block has
  // to interpolate HTML the sender chose, and flat concatenation keeps that
  // escaping visible line by line.
  const rankText = Object.entries(r.draft.ranks ?? {}).map(([k, v]) => k + " " + v).join(", ") || "no hard ranks";
  const gearText = gear.map(([s, eq]) => s + ": " + eq.id + " (" + eq.base + ")").join(" \u00b7 ") || "empty";
  const mercText = merc
    ? "Hireling: " + merc.variant + " \u00b7 level " + merc.level + " \u00b7 " +
      Object.entries(merc.gear ?? {}).map(([s, eq]) => s + ": " + eq.id + " (" + eq.base + ")").join(", ") +
      (merc.effectsEnabled === false ? " \u00b7 effects switched off by the sender" : "")
    : "";
  const charmText = charmCount
    ? charmCount + " placed charm" + (charmCount === 1 ? "" : "s") + " on a " + r.draft.charms.grid.width + "\u00d7" + r.draft.charms.grid.height +
      " board, " + charmValues + " with accepted values. These name the sender's copies: nothing is added to your stash and nothing is claimed as owned."
    : "";
  const tableText = (r.dataRevision || localRevision)
    ? "Data: sender " + (r.dataRevision || "did not say") + " \u00b7 this planner " + (localRevision || "unknown") +
      (tablesDiffer ? " \u2014 different tables, so every figure below was recomputed here and the sender's totals were discarded." : ".")
    : "";
  open("Received build (read-only)", [
    `<p class="hint">Untrusted content, evaluated on this machine only. Nothing is saved until you keep it. Arrived from ${esc(r.source)}.</p>`,
    `<label>Label<input id="rcv-label" value="${esc(r.label)}" placeholder="named when you keep it"></label>`,
    `<label>Tags<input id="rcv-tags" value="${esc(r.tags.join(", "))}" placeholder="comet, ladder"></label>`,
    `<p><strong>${esc(r.draft.class)}</strong> \u00b7 level ${r.draft.level} \u00b7 ${esc(r.draft.difficulty)} \u00b7 primary ${esc(r.draft.skill || "unset")} \u00b7 ${esc(rankText)}</p>`,
    `<p>Gear: ${esc(gearText)}</p>`,
    mercText ? `<p>${esc(mercText)}</p>` : "",
    charmText ? `<p>${esc(charmText)}</p>` : "",
    r.draft.charms?.verified ? `<p class="bad">The sender marked this board verified. That claim grants nothing here: your own tables decide.</p>` : "",
    tableText ? `<p>${esc(tableText)}</p>` : "",
    r.notes.length ? `<p class="bad">${esc(r.notes.join(" "))}</p>` : "",
    `<p id="rcv-out" role="status">Recomputing locally\u2026</p>`,
    `<p><button id="rcv-compare">Compare with your active build</button></p>`,
    `<div id="rcv-cmp"></div>`,
    `<div class="actions sticky"><button id="rcv-close">Close without keeping</button><button id="rcv-keep">${r.key ? "Update kept copy" : "Keep in collection"}</button><button id="rcv-fork" class="gold">Fork editable copy</button></div>`,
  ].join(""));
  const stale = () => received !== r || r.token !== token;
  $("rcv-close").onclick = () => { if (received === r) received = null; $("modal").close(); };
  $("rcv-label").oninput = (e) => { r.label = e.target.value; };
  $("rcv-tags").oninput = (e) => { r.tags = e.target.value.split(",").map((t) => t.trim()).filter(Boolean); };
  $("rcv-keep").onclick = async () => {
    if (r.saving) return; // a double click is one action, not two entries
    r.saving = true;
    $("rcv-keep").disabled = true;
    $("rcv-out").textContent = "Keeping…";
    // A refused write leaves nothing behind, so repeating it adds exactly one
    // entry; the label and tags live on this review, not on a per-attempt key.
    const key = r.key ?? "shared-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    try {
      await lib.putNamed("shared", {
        key, label: r.label.trim() || undefined, tags: r.tags,
        dataRevision: r.dataRevision, receivedAt: new Date().toISOString(), draft: r.draft,
      });
      r.key = key;
      r.saving = false;
      $("rcv-keep").disabled = false;
      $("rcv-keep").textContent = "Update kept copy";
      $("rcv-out").textContent = `Kept as “${r.label.trim() || "Shared build"}”. Your active build is untouched.`;
      status(`Kept “${r.label.trim() || "Shared build"}” in Received builds.`);
    } catch (e) {
      r.saving = false;
      $("rcv-keep").disabled = false;
      $("rcv-out").innerHTML = `<span class="bad">Could not keep it: ${esc(e.message)} Nothing was half-written; try again.</span>`;
    }
  };
  // A received copy is comparable the moment it is opened: both sides are
  // evaluated here, so the comparison is between your tables and theirs, never
  // between their numbers and yours.
  $("rcv-compare").onclick = async () => {
    const btn = $("rcv-compare"), box = $("rcv-cmp");
    btn.disabled = true;
    box.innerHTML = `<p class="hint">Evaluating your active build on the same tables…</p>`;
    let mine;
    try {
      mine = await post("inspect", { ...d });
    } catch (e) {
      if (!stale()) box.innerHTML = `<p class="bad">Your own build could not be evaluated: ${esc(e.message)}</p>`;
      btn.disabled = false;
      return;
    }
    if (stale()) return; // this review was closed or replaced while comparing
    box.innerHTML = versusHtml(r.draft, d, answer, mine);
    btn.disabled = false;
  };
  $("rcv-fork").onclick = async () => {
    if (!(await flushSave())) { status("Your current edits could not be saved, so the fork was not created.", true); return; }
    let created;
    try {
      created = await lib.create(newRecord(r.label.trim() || "Shared build", structuredClone(r.draft), r.dataRevision));
    } catch (e) { status(`Fork failed: ${e.message} Your build and edits are unchanged.`, true); return; }
    received = null;
    await switchTo(created);
    $("modal").close();
    status(`Forked “${displayName(created)}” as an unrestricted build.`);
  };
  let answer;
  try {
    answer = await post("inspect", { ...r.draft });
  } catch (e) {
    if (stale()) return;
    $("rcv-out").innerHTML = `<span class="bad">Your planner cannot evaluate it: ${esc(e.message)}</span>`;
    return;
  }
  if (stale()) return; // the preview was closed or replaced while this ran
  const res = answer.result ?? null;
  const unbound = (answer.charms?.unresolved ?? []).length;
  $("rcv-out").innerHTML = answer.error
    ? `<span class="bad">Your planner cannot score it: ${esc(answer.error)}</span>`
    : `<p>${Number.isFinite(res?.averageDamagePerHit) ? esc(res.averageDamagePerHit.toFixed(1)) + " average damage per hit, computed here" : "no damage figure"}${res?.throughput?.frames ? ` · ${res.throughput.frames} frames per cast` : ""}</p>
       <p>${res?.feasible ? "Legal on your tables" : `Short of its requirements: ${esc((res?.unmet ?? []).join("; ") || "unknown")}`}</p>
       ${unbound ? `<p class="hint">${unbound} charm placement${unbound === 1 ? "" : "s"} could not be matched to a copy you own, so they score nothing.</p>` : ""}
       ${res?.sheet ? `<p class="hint">Sheet: life ${esc(res.sheet.life ?? "?")} · fire ${esc(res.sheet.fireRes ?? "?")} · cold ${esc(res.sheet.coldRes ?? "?")} · lightning ${esc(res.sheet.lightRes ?? "?")}</p>` : ""}`;
}

async function showSharedImport() {
  open("Open a shared build", `
    <p class="hint">Paste a link or code from another planner, or choose a sanitized file. Decoding is local and bounded; nothing is fetched and existing drafts are never overwritten.</p>
    <form id="shared-paste"><label>Shared link or code<textarea id="shared-text" rows="3" placeholder="…#share=…"></textarea></label><button>Open preview</button></form>
    <label class="import">Shared-build file<input id="shared-file" type="file" accept="application/json,.json" hidden></label>
    <p id="shared-msg" role="status"></p>`);
  const report = (err) => { $("shared-msg").textContent = err.message; $("shared-msg").classList.add("bad"); };
  // Review only: opening content must not create a record. Keep lives in the
  // preview, so a player who closes it leaves no trace.
  const openDecoded = (decoded, source) => {
    $("modal").close();
    reviewShared(decoded, source);
  };
  $("shared-paste").onsubmit = (e) => {
    e.preventDefault();
    try { openDecoded(decodeShare($("shared-text").value), "pasted content"); } catch (err) { report(err); }
  };
  $("shared-file").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { openDecoded(decodeShare(await file.text()), `the file “${file.name}”`); } catch (err) { report(err); }
  };
}

// Hireling gear is staged: nothing reaches the build until Hire, so an
// incomplete or illegal outfit can never damage a saved build. Every verdict
// (eligibility, requirements, effects, copy conflicts) comes from the planner;
// this view only shows what the tables said.
async function showMercenary() {
  let variants = [];
  try { variants = await post("mercenaries", {}); } catch { variants = []; }
  const start = d.mercenary ?? { level: Math.max(1, d.level - 5), gear: {} };
  const working = structuredClone({
    variant: start.variant ?? variants[0]?.id ?? "",
    level: start.level,
    gear: start.gear ?? {},
    effectsEnabled: start.effectsEnabled !== false,
  });
  let prof = null, profileRequest = 0;
  let view = { kind: "main" };
  open("Mercenary", `<div id="merc-body"><p class="hint">Checking the hireling tables…</p></div><p id="merc-msg" role="status"></p>`);
  const say = (text = "", bad = false) => {
    const el = $("merc-msg");
    if (el) { el.textContent = text; el.className = bad ? "bad" : ""; }
  };
  const draftOf = () => withStash({ ...d, mercenary: { ...working } });
  const difficulty = (v) => title(["normal", "nightmare", "hell"][v?.difficulty - 1] ?? "");
  const fillerLabel = (code) => code
    ? (prof?.fillers ?? []).find((f) => f.code === code)?.name ?? code
    : "empty";
  const baseNames = () => new Map(Object.values(prof?.slots ?? {}).flatMap((s) => s.bases.map((b) => [b.base, b.name])));
  const rollText = (rolls) => Object.entries(rolls ?? {}).map(([k, v]) => `${k} ${v}`).join(", ");
  const entrySummary = (st) => [
    st.name, st.label,
    st.copyId ? `owned ${copyLabel(st.copyId)}` : "",
    st.rolls && Object.keys(st.rolls).length ? rollText(st.rolls) : "",
    st.fillers?.some((f) => f) ? st.fillers.map(fillerLabel).join(" / ") : "",
  ].filter(Boolean).join(" · ");

  async function reload(reset = false) {
    const request = ++profileRequest;
    if ($("merc-hire")) $("merc-hire").disabled = true;
    try {
      const next = await post("mercenary-profile", { draft: draftOf(), variant: working.variant, level: working.level, gear: working.gear });
      if (request !== profileRequest || !$("merc-body")) return;
      prof = next;
      if (reset) view = { kind: "main" };
      say();
      render();
    } catch (e) {
      if (request === profileRequest) say(e.message, true);
    }
  }
  /** One item choice goes back to the planner before it may be staged, so an
   *  illegal pick never becomes build state. */
  async function stage(slot, entry) {
    say("");
    let check;
    try {
      check = await post("mercenary-check", { draft: draftOf(), variant: working.variant, level: working.level, slot, entry });
    } catch (e) {
      return say(e.message, true);
    }
    if (!check.ok) return say(check.reasons.join(" "), true);
    if (!check.detail) return say(check.detailError ?? "This item has no editable properties.", true);
    view = {
      kind: "edit", slot, entry: { ...entry }, detail: check.detail,
      edits: {
        rolls: { ...(entry.rolls ?? {}) },
        fillers: [...(entry.fillers ?? (entry.filler ? Array(check.detail.sockets).fill(entry.filler) : Array(check.detail.sockets).fill(null)))],
      },
    };
    render();
  }
  function keepEdit() {
    const { slot, entry, detail, edits } = view;
    const errors = validateEdits(detail, edits);
    if (errors.length) return say(errors.join(" "), true);
    const next = { ...entry };
    delete next.filler;
    if (detail.sockets) next.fillers = [...edits.fillers];
    else delete next.fillers;
    const filled = Object.keys(edits.rolls).filter((k) => Number.isFinite(edits.rolls[k]));
    if (filled.length) next.rolls = Object.fromEntries(filled.map((k) => [k, edits.rolls[k]]));
    else delete next.rolls;
    for (const k of ["rolls", "fillers", "copyId"]) if (next[k] === undefined) delete next[k];
    working.gear[slot] = next;
    view = { kind: "main" };
    say("");
    void reload();
  }
  async function previewEffects() {
    const out = $("merc-preview-out");
    out.textContent = "Evaluating…";
    try {
      const both = await Promise.all([
        post("inspect", { ...draftOf(), mercenary: { ...working, effectsEnabled: true } }),
        post("inspect", { ...draftOf(), mercenary: { ...working, effectsEnabled: false } }),
      ]);
      const failure = both.find((a) => a.error);
      if (failure) return void (out.textContent = failure.error);
      const withOn = value(both[0].result), withOff = value(both[1].result);
      if (!Number.isFinite(withOn) || !Number.isFinite(withOff)) return void (out.textContent = "Choose a primary skill to compare damage.");
      const gain = withOn - withOff;
      out.textContent = `${fmt(withOn)} with hireling effects, ${fmt(withOff)} without (${gain >= 0 ? "+" : ""}${fmt(gain)}). The build shown is not changed by this comparison.`;
    } catch (e) {
      out.textContent = e.message;
    }
  }

  const slotRow = (slot) => {
    const s = prof.slots[slot], st = s.staged;
    const need = slot === "weapon" && s.family !== "any" ? ` · ${esc(s.family)} weapon required` : "";
    return `<fieldset class="line" data-slot="${slot}"><legend>${slotNames[slot]}${need}</legend>
      <div>${st ? esc(entrySummary(st)) : '<span class="hint">Empty</span>'}</div>
      ${st && !st.ok ? `<p class="bad">${esc(st.reasons.join(" "))}</p>` : ""}
      <p><button type="button" data-act="choose" data-slot="${slot}">${st ? "Change" : "Choose"}</button>${st
        ? `<button type="button" data-act="edit" data-slot="${slot}">Rolls and sockets</button><button type="button" data-act="clear" data-slot="${slot}">Remove</button>` : ""}</p></fieldset>`;
  };
  const effectRow = (x, cls) => `<p class="${cls}"><b>${esc(x.skill)}</b> ${x.level} — ${esc(x.decision)}</p>`;
  const mainView = () => `
    <details><summary>What the tables say · data ${esc(prof.revision)}</summary>
      <ul>${prof.evidence.rules.map((r) => `<li>${r.verified ? "Verified" : "Not verified"} · ${esc(r.rule)} · source: ${esc(r.source)}${r.note ? ` · ${esc(r.note)}` : ""}</li>`).join("")}</ul>
      <p class="hint">Item types reserved to one hero class (${prof.evidence.classRestrictedTypes.length}): ${esc(prof.evidence.classRestrictedTypes.map((t) => `${t.type}=${t.heroClass}`).join(", "))}</p></details>
    <div class="line"><span>Hireling<small>${esc(prof.variant.hireling)} · ${esc(prof.variant.subtype)} · Act ${prof.variant.act} · ${esc(difficulty(prof.variant))}</small></span>
      <select id="merc-variant" aria-label="Hireling variant">${variants.map((v) => `<option value="${esc(v.id)}" ${v.id === working.variant ? "selected" : ""}>${esc(v.hireling)} · ${esc(v.subtype)} (Act ${v.act}, ${esc(title(["normal", "nightmare", "hell"][v.difficulty - 1] ?? ""))})</option>`).join("")}</select></div>
    <div class="line"><span>Level<small>These hireling rows cover levels ${prof.levels.min}–${prof.levels.max}</small></span>
      <input id="merc-level" type="number" min="1" max="99" value="${working.level}" aria-label="Hireling level"></div>
    <p>Attributes at level ${prof.level}: ${prof.hireling.str} Str · ${prof.hireling.dex} Dex.</p>
    <p class="mods">${esc(prof.skills.map((s) => `${s.name} ${s.level}${s.aura ? " (aura)" : ""}`).join(" · "))}</p>
    <label class="line">Hireling effects on<input id="merc-effects" type="checkbox" ${working.effectsEnabled ? "checked" : ""}></label>
    ${["weapon", "helm", "armor"].map(slotRow).join("")}
    <h3>Effects on the hero</h3>
    ${[...prof.effects.applied.map((x) => effectRow(x, "")), ...prof.effects.held.map((x) => effectRow(x, "hint")), ...prof.effects.unmodeled.map((x) => effectRow(x, "hint"))].join("") || '<p class="hint">This hireling grants no hero-facing effect.</p>'}
    <p><button type="button" id="merc-preview">Compare with and without hireling effects</button></p>
    <p id="merc-preview-out" aria-live="polite"></p>
    <p class="hint">Fixed hireling gear is reserved from shared stock before hero searches, so a copy cannot be spent twice.</p>
    <div class="actions sticky">${d.mercenary ? '<button type="button" id="merc-dismiss">Dismiss</button>' : ""}<button type="button" class="gold" id="merc-hire">${d.mercenary ? "Update" : "Hire"}</button></div>`;

  const matches = (slot) => {
    const s = prof.slots[slot], q = (view.query ?? "").toLowerCase().trim();
    const names = baseNames();
    const owned = s.owned.map((o) => ({ kind: "owned", id: o.id, base: o.base, copyId: o.copyId, name: `${o.name} · ${o.label}`, note: `owned ${copyLabel(o.copyId)}${o.rolls ? " · " + rollText(o.rolls) : ""}`, ok: o.ok, reasons: o.reasons }));
    const items = s.items.map((i) => i.kind === "runeword"
      ? { kind: "runeword", id: i.id, name: `${i.name} · runeword`, note: i.runes.join(" + "), bases: i.bases, ok: true, reasons: [] }
      : { kind: "item", id: i.id, base: i.base, name: `${i.name} · ${names.get(i.base) ?? i.base}`, note: `level ${i.level}`, ok: true, reasons: [] });
    return [...owned, ...items].filter((r) => !q || r.name.toLowerCase().includes(q) || r.note.toLowerCase().includes(q));
  };
  const pickView = (slot) => `<p><button type="button" data-act="back">Back</button> <b>${slotNames[slot]}</b> for a level ${prof.level} ${esc(prof.variant.hireling)} (${prof.hireling.str} Str · ${prof.hireling.dex} Dex)</p>
    <input id="merc-query" type="search" placeholder="Search items, bases and owned copies" aria-label="Search hireling items" value="${esc(view.query ?? "")}">
    <div id="merc-matches"></div>`;
  function renderMatches() {
    const rows = matches(view.slot);
    $("merc-matches").innerHTML = rows.map((r, i) => `<div class="line" data-row="${i}"><span><b>${esc(r.name)}</b><br><small>${esc(r.note)}${r.ok ? "" : " · " + esc(r.reasons.join(" "))}</small></span>${
      r.kind === "runeword"
        ? r.bases.map((b) => `<button type="button" data-act="pick" data-base="${esc(b)}">${esc(baseNames().get(b) ?? b)}</button>`).join("")
        : `<button type="button" data-act="pick" ${r.ok ? "" : "disabled"}>Choose</button>`}</div>`).join("")
      || "<p>No hireling options match.</p>";
  }

  const propRow = (p) => {
    const { detail, edits } = view;
    const value = edits.rolls[p.key] ?? (d.roll === "min" ? p.min : d.roll === "max" ? p.max : (p.min + p.max) / 2);
    return `<div class="line"><span>${esc(p.label)}<br><small>${p.min}–${p.max}${p.editable ? "" : " · " + esc(p.reason || "fixed")}</small></span>${
      p.editable
        ? `<input type="number" min="${p.min}" max="${p.max}" step="1" value="${value}" data-roll="${esc(p.key)}" aria-label="${esc(p.label)}">`
        : `<b>${fmt(value)}</b>`}</div>`;
  };
  const editView = () => {
    const { slot, detail, edits } = view;
    return `<p><b>${esc(detail.name)}</b> · ${esc(detail.kind)} · ${esc(detail.base)} · level ${detail.levelReq}${detail.runes ? ` · ${esc(detail.runes.join(" + "))}` : ""}</p>
      <p class="mods">${esc(detail.stats.join(" · "))}</p>
      <p>Needs ${detail.requirements.strength} Str · ${detail.requirements.dexterity} Dex; the hireling has ${prof.hireling.str} Str · ${prof.hireling.dex} Dex.</p>
      <fieldset><h3>Rolls</h3><div id="merc-props">${detail.props.map(propRow).join("") || '<p class="hint">Nothing to roll on this item.</p>'}</div>
      ${detail.sockets ? `<h3>Sockets</h3>${edits.fillers.map((f, i) => `<label>Socket ${i + 1}<select data-socket="${i}" ${detail.recipeFixed ? "disabled" : ""}><option value="">Empty</option>${prof.fillers.map((x) => `<option value="${esc(x.code)}" ${f === x.code ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`).join("")}` : ""}
      ${detail.recipeFixed ? '<p class="hint">Runeword sockets are fixed by the recipe.</p>' : ""}</fieldset>
      <p id="merc-edit-msg" aria-live="polite"></p>
      <div class="actions sticky"><button type="button" data-act="back">Cancel</button><button type="button" class="gold" id="merc-keep">Keep</button></div>`;
  };

  function render() {
    const body = $("merc-body");
    if (!body) return;
    if (!prof) return;
    body.innerHTML = view.kind === "main" ? mainView() : view.kind === "pick" ? pickView(view.slot) : editView();
    // The edit view is the only one with live number inputs; leaving a stale
    // handler bound would make the variant and level controls throw.
    body.oninput = null;
    if (view.kind === "pick") {
      renderMatches();
      $("merc-query").oninput = () => { view.query = $("merc-query").value; renderMatches(); };
      $("merc-query").focus();
    }
    if (view.kind === "edit") {
      body.oninput = (e) => {
        if (e.target.dataset.roll) view.edits.rolls[e.target.dataset.roll] = e.target.valueAsNumber;
        if (e.target.dataset.socket !== undefined) view.edits.fillers[+e.target.dataset.socket] = e.target.value || null;
        const errors = validateEdits(view.detail, view.edits);
        $("merc-edit-msg").textContent = errors.join(" ");
        $("merc-keep").disabled = errors.length > 0;
      };
      $("merc-keep").onclick = keepEdit;
      return;
    }
    if (view.kind === "main") {
      $("merc-variant").onchange = () => { working.variant = $("merc-variant").value; void reload(); };
      $("merc-level").onchange = () => { working.level = Math.max(1, Math.min(99, Math.trunc($("merc-level").valueAsNumber) || 1)); void reload(); };
      $("merc-effects").onchange = () => { working.effectsEnabled = $("merc-effects").checked; void reload(); };
      $("merc-preview").onclick = () => void previewEffects();
      $("merc-hire").onclick = () => {
        if (prof.equipmentError) return say(prof.equipmentError, true);
        const bad = Object.entries(prof.slots).find(([, s]) => s.staged && !s.staged.ok);
        if (bad) return say(`${bad[0]}: ${bad[1].staged.reasons.join(" ")}`, true);
        const next = structuredClone(d);
        next.mercenary = structuredClone(working);
        $("modal").close();
        commit(next);
      };
      if ($("merc-dismiss")) $("merc-dismiss").onclick = () => {
        if (!confirm("Dismiss the hireling? Reserved gear and effects leave with them.")) return;
        const next = structuredClone(d);
        delete next.mercenary;
        $("modal").close();
        commit(next);
      };
    }
  }
  $("merc-body").onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act, slot = b.dataset.slot ?? view.slot;
    if (act === "back") return (view = { kind: "main" }, render());
    if (act === "choose") return (view = { kind: "pick", slot, query: "" }, render());
    if (act === "clear") return (delete working.gear[slot], void reload());
    if (act === "edit") {
      const st = prof?.slots[slot]?.staged;
      if (st) void stage(slot, { id: st.id, base: st.base, ...(st.copyId ? { copyId: st.copyId } : {}), ...(st.rolls ? { rolls: st.rolls } : {}), ...(st.fillers ? { fillers: st.fillers } : {}) });
      return;
    }
    if (act === "pick") {
      const row = matches(slot)[+b.closest("[data-row]").dataset.row];
      const base = b.dataset.base ?? row.base;
      const entry = { id: row.id, base, ...(row.copyId ? { copyId: row.copyId } : {}) };
      if (row.kind === "owned") {
        const copy = (stashDoc?.copies ?? []).find((c) => c.id === row.copyId);
        if (copy?.rolls) entry.rolls = structuredClone(copy.rolls);
        if (copy?.fillers) entry.fillers = structuredClone(copy.fillers);
      }
      void stage(slot, entry);
    }
  };
  void reload();
}

/** The offline save inspection in flight. Its worker is same-origin, bounded
 *  by a timeout, and terminated when a new selection replaces it or the
 *  dialog closes, so a stale verdict can never overwrite a newer one. */
let d2sWorker = null, d2sSeq = 0, d2sTimer = null;
function cancelD2s() {
  d2sSeq++; // any answer still in flight is now stale
  if (d2sTimer) { clearTimeout(d2sTimer); d2sTimer = null; }
  if (d2sWorker) { d2sWorker.terminate(); d2sWorker = null; }
}
/** The charm layout search in flight. It runs in a planner worker that holds one
 *  of the planner's two search slots, so anything that throws the answer away —
 *  dismissing the dialog, editing the board — has to release that worker too. */
let charmSearch = null;
function stopCharmSearch() {
  charmSearch?.abort();
  charmSearch = null;
}
let charmData = null;
async function charmCatalogData() {
  if (!charmData) charmData = await post("charm-catalog", {});
  return charmData;
}
const charmFootprint = (catalog, code) => catalog?.bases.find((b) => b.code === code);
const charmCells = (fp, x, y) => {
  const cells = [];
  for (let dy = 0; dy < fp.height; dy++) for (let dx = 0; dx < fp.width; dx++) cells.push([x + dx, y + dy]);
  return cells;
};
/** Copy label: table footprint plus whether the values come from the tables. */
function charmCopyText(catalog, copy) {
  const fp = charmFootprint(catalog, copy.code ?? copy.base);
  const known = catalog?.charms.find((c) => c.name.toLowerCase() === copy.name.toLowerCase());
  return `${copy.name}${fp ? ` · ${fp.width}×${fp.height}` : " · unknown base"}${known ? "" : " · declared properties"}`;
}

/** Edit one owned charm copy. A charm with a table counterpart edits its rolls
 *  inside the table ranges; only a charm without one may declare properties. */
function charmCopyEditor(catalog, copy, onSave) {
  const known = catalog.charms.find((c) => c.name.toLowerCase() === copy.name.toLowerCase());
  const fp = charmFootprint(catalog, copy.code ?? copy.base);
  const rolls = { ...(copy.rolls ?? {}) };
  const declared = structuredClone(copy.mods ?? []);
  const declaredRows = () => declared
    .map((m, i) => `<div class="line"><input data-stat="${i}" value="${esc(m.stat)}" placeholder="stat name" aria-label="Property ${i + 1} stat">
      <input data-min="${i}" type="number" step="any" value="${esc(m.min)}" aria-label="Property ${i + 1} minimum">
      <input data-max="${i}" type="number" step="any" value="${esc(m.max)}" aria-label="Property ${i + 1} maximum">
      <button data-drop="${i}" type="button">Remove</button></div>`)
    .join("") || "<p>No declared properties.</p>";
  function renderDeclared() {
    const box = $("charm-declared");
    box.innerHTML = declaredRows();
    box.querySelectorAll("[data-stat]").forEach((input) => { input.oninput = () => { declared[+input.dataset.stat].stat = input.value.trim(); }; });
    box.querySelectorAll("[data-min]").forEach((input) => { input.oninput = () => { declared[+input.dataset.min].min = input.valueAsNumber; }; });
    box.querySelectorAll("[data-max]").forEach((input) => { input.oninput = () => { declared[+input.dataset.max].max = input.valueAsNumber; }; });
    box.querySelectorAll("[data-drop]").forEach((button) => { button.onclick = () => { declared.splice(+button.dataset.drop, 1); renderDeclared(); }; });
  }
  // A property only ever scores if the engine reads that stat, whatever the
  // document claims, so say up front which ones do.
  const modeledStats = new Set((known?.mods ?? []).filter((m, i) => known.modeled[i]).map((m) => m.stat));
  open(known ? copy.name : "Charm properties", `
    <p class="hint">${esc(charmCopyText(catalog, copy))} · base ${esc(copy.code ?? copy.base ?? "?")}${fp ? ` · ${fp.width}×${fp.height} cells` : ""}${catalog.grid ? ` · hero grid ${catalog.grid.width}×${catalog.grid.height}` : ""}</p>
    ${known
      ? `<p class="mods">${esc(known.stats.join(" · "))}</p>
      <p>Leave a value empty to keep the table range. Only properties the engine simulates can ever be scored.</p>
      <div id="charm-props">${known.props.map((p) => `<div class="line"><span>${esc(p.label)}<br><small>${p.min}–${p.max}${p.editable ? "" : " · " + esc(p.reason || "fixed")}</small></span>${
        p.editable
          ? `<input type="number" min="${p.min}" max="${p.max}" step="1" value="${rolls[p.key] ?? ""}" placeholder="${p.min}–${p.max}" data-prop="${esc(p.key)}" aria-label="${esc(p.label)}">`
          : `<b>${fmt(p.min === p.max ? p.min : (p.min + p.max) / 2)}</b>`}
      ${modeledStats.has(p.stat) ? "" : "<small class=\"hint\"> Not simulated by the engine, so never scored.</small>"
      }</div>`).join("")}</div>`
      : `<p class="bad">This charm has no table counterpart, so its properties are yours. They stay labelled as declared, and a property the engine does not simulate is disclosed instead of scored.</p>
      <div id="charm-declared">${declaredRows()}</div>
      <button id="charm-add-declared" type="button">Add property</button>`}
    ${known?.notes?.length ? `<p class="hint">${esc(known.notes.join(" "))}</p>` : ""}
    <p id="charm-copy-msg" role="status"></p>
    <div class="actions sticky"><button id="charm-copy-cancel" type="button">Back</button><button class="gold" id="charm-copy-save">Save copy</button></div>`);
  $("charm-copy-cancel").onclick = () => onSave(null);
  if (!known) {
    $("charm-add-declared").onclick = () => {
      if (declared.length >= 12) { $("charm-copy-msg").textContent = "At most 12 declared properties per copy."; return; }
      declared.push({ stat: "", min: 0, max: 0 });
      renderDeclared();
    };
    renderDeclared();
  }
  $("charm-props")?.querySelectorAll("[data-prop]").forEach((input) => {
    input.oninput = () => {
      if (input.value === "") delete rolls[input.dataset.prop];
      else rolls[input.dataset.prop] = input.valueAsNumber;
    };
  });
  $("charm-copy-save").onclick = () => {
    const msg = $("charm-copy-msg");
    msg.classList.remove("bad");
    if (known) {
      for (const [key, value] of Object.entries(rolls)) {
        const prop = known.props.find((p) => p.key === key);
        if (!prop) { msg.textContent = `Unknown property "${key}".`; msg.classList.add("bad"); return; }
        if (!Number.isSafeInteger(value)) { msg.textContent = `${prop.label} needs a whole number.`; msg.classList.add("bad"); return; }
        if (value < prop.min || value > prop.max) { msg.textContent = `${prop.label} must be between ${prop.min} and ${prop.max}.`; msg.classList.add("bad"); return; }
      }
      onSave({ rolls, mods: null });
      return;
    }
    for (const m of declared) {
      if (!m.stat) { msg.textContent = "Every declared property needs a stat name."; msg.classList.add("bad"); return; }
      if (!Number.isFinite(m.min) || !Number.isFinite(m.max) || m.max < m.min) { msg.textContent = `${m.stat || "A property"} needs numbers with max at least min.`; msg.classList.add("bad"); return; }
    }
    onSave({ mods: declared.length ? declared.map((m) => ({ stat: m.stat, min: m.min, max: m.max })) : null, rolls: null });
  };
}

async function showCharms() {
  let catalog;
  try {
    await syncStash();
    catalog = await charmCatalogData();
  } catch (e) {
    status("Charm bases could not be read: " + e.message, true);
    return;
  }
  const board = catalog.grid;
  const stored = d.charms ? structuredClone(d.charms) : null;
  const oversized = !!stored && (stored.grid.width > board.width || stored.grid.height > board.height);
  let working = stored && !oversized ? stored : { grid: structuredClone(board), placements: [] };
  const copies = stashDoc.copies.filter((c) => c.kind === "charm");
  let selected = null, moving = null, reserve = false, result = null, report = null;
  let applyVersion = 0;
  const invalidateProposal = () => {
    applyVersion++;
    stopCharmSearch();
    result = null;
  };
  let serial = 0, minCode = "", minCount = 0;
  const copyName = (id) => copies.find((c) => c.id === id)?.name ?? id;
  const signature = () => JSON.stringify(working);
  const cellCharm = (x, y) => working.placements.find((p) => {
    const fp = charmFootprint(catalog, p.code);
    return fp && charmCells(fp, p.x, p.y).some(([cx, cy]) => cx === x && cy === y);
  });
  /** Why a whole footprint cannot sit at x,y, or null when it fits. */
  const conflictMessage = (code, x, y, skipId) => {
    const fp = charmFootprint(catalog, code);
    if (!fp) return `Base ${code} is not a charm in the current tables.`;
    for (const [cx, cy] of charmCells(fp, x, y)) {
      if (cx >= working.grid.width || cy >= working.grid.height)
        return `The ${fp.width}×${fp.height} footprint would leave the ${working.grid.width}×${working.grid.height} board.`;
    }
    const reserved = new Set((working.reserved ?? []).map(([rx, ry]) => `${rx},${ry}`));
    for (const p of working.placements) {
      if (p.copyId === skipId) continue;
      const other = charmFootprint(catalog, p.code);
      if (!other) continue;
      const hit = charmCells(other, p.x, p.y).find(([px, py]) => charmCells(fp, x, y).some(([cx, cy]) => px === cx && py === cy));
      if (hit) return `${copyName(p.copyId)} already occupies ${hit[0]},${hit[1]}.`;
    }
    const inside = charmCells(fp, x, y).find(([cx, cy]) => reserved.has(`${cx},${cy}`));
    if (inside) return `Cell ${inside[0]},${inside[1]} is reserved.`;
    return null;
  };
  const reportHtml = () => {
    if (!report) return "<p>Choose cells to see what each charm contributes.</p>";
    const counted = report.counted.map((c) => `<li>${esc(c.name ?? c.copyId)} · ${esc(c.stat)} ${fmt(c.value)} · ${esc(c.cells)} · from ${esc(c.source)}</li>`).join("");
    const excluded = report.excluded.map((e) => `<li>${esc(copyName(e.copyId))}${e.stat ? " · " + esc(e.stat) : ""} — ${esc(e.reason)}</li>`).join("");
    return `<p>${report.verified ? "A locally measured activation region applies." : "Nothing is scored: " + esc(report.activation.note)}</p>
      ${counted ? `<h4>Counted</h4><ul>${counted}</ul>` : "<p>Nothing is counted.</p>"}
      ${excluded ? `<h4>Excluded</h4><ul class="hint">${excluded}</ul>` : ""}
      ${report.overlap?.length ? `<p class="bad">Also set as a manual bonus: ${esc(report.overlap.join(", "))}. Manual stats stay separate and unchanged.</p>` : ""}`;
  };
  /** One row per placement, with what the server said about it last time. */
  const listHtml = () => working.placements.map((p) => {
    const fp = charmFootprint(catalog, p.code);
    const state = report?.counted?.some((c) => c.copyId === p.copyId) ? "counted"
      : (report?.excluded ?? []).find((e) => e.copyId === p.copyId)?.reason ?? "not checked yet";
    return `<div class="library-row"><div><strong>${esc(copyName(p.copyId))}</strong> <small>${esc(p.code)} · ${fp ? fp.width + "×" + fp.height : "?"} · ${p.x},${p.y}${
      p.locked ? " · locked" : ""} · ${esc(state)}${p.snapshot ? " · values accepted at apply" : ""}</small></div>
      <div class="actions"><button data-move="${esc(p.copyId)}" aria-pressed="${moving === p.copyId}">${moving === p.copyId ? "Cancel move" : "Move"}</button>
      <button data-lock="${esc(p.copyId)}" aria-pressed="${!!p.locked}">${p.locked ? "Unlock" : "Lock"}</button>
      <button data-remove="${esc(p.copyId)}">Remove</button></div></div>`;
  }).join("") || "<p>No placements yet.</p>";
  const searchSummary = () => {
    const before = new Map(result.before.placements.map((p) => [p.copyId, `${p.x},${p.y}`]));
    const after = new Map(result.layout.placements.map((p) => [p.copyId, `${p.x},${p.y}`]));
    let moved = 0, added = 0, removed = 0;
    for (const [id, at] of after) { if (!before.has(id)) added++; else if (before.get(id) !== at) moved++; }
    for (const id of before.keys()) if (!after.has(id)) removed++;
    return `<h3>Proposed layout</h3>
      <p>Objective ${esc(result.objective)} · score ${fmt(result.beforeScore)} → ${fmt(result.score)} · ${added} added, ${moved} moved, ${removed} removed · ${result.visited} layouts scored of ${result.work} examined${result.truncated ? " (stopped at the work limit)" : ""}.</p>
      ${result.minimums?.length ? `<p>Minimums: ${result.minimums.map((m) => `at least ${m.count}× ${esc(m.code)} → ${m.placed} ${m.met ? "met" : "not met"}`).join(" · ")}</p>` : ""}
      ${result.stalled ? `<p>Searching would prove nothing yet: ${esc(result.stalled)} at revision ${esc(result.evidence?.revision ?? "the current tables")}, so every legal board scores the same as this one. The layout you arrange is still yours to apply.</p>`
        : !result.improved ? "<p>No legal layout beat the current board, so Apply is disabled and nothing will change.</p>" : ""}`;
  };
  const refreshReport = async () => {
    const run = ++serial;
    const msg = $("charm-msg");
    try {
      const a = await post("charm-report", withStash({ ...d, charms: structuredClone(working) }));
      if (run !== serial || !$("modal").open || !$("charm-report")) return;
      report = a.report;
      $("charm-report").innerHTML = `<legend>Contributions</legend>${reportHtml()}`;
      // Row states come from the same answer, so refresh them together.
      $("charm-list").innerHTML = listHtml();
    } catch (e) {
      if (run !== serial || !$("modal").open) return;
      report = null;
      msg.textContent = e.message;
      msg.classList.add("bad");
    }
  };
  const placeOrMove = (x, y) => {
    const msg = $("charm-msg");
    msg.classList.remove("bad");
    if (moving) {
      const p = working.placements.find((q) => q.copyId === moving);
      const keep = p.x, keepY = p.y;
      const problem = conflictMessage(p.code, x, y, moving);
      if (problem) { msg.textContent = `Move canceled: ${problem} ${copyName(moving)} stays at ${keep},${keepY}.`; msg.classList.add("bad"); return; }
      working.placements = working.placements.map((q) => (q.copyId === moving ? { ...q, x, y } : q));
      moving = null;
      invalidateProposal();
      render();
      void refreshReport();
      return;
    }
    if (!selected) { msg.textContent = "Choose a copy below, or select a placed charm to move it."; return; }
    const copy = copies.find((c) => c.id === selected);
    const problem = conflictMessage(copy.code ?? copy.base, x, y, selected);
    if (problem) { msg.textContent = `Not placed: ${problem}`; msg.classList.add("bad"); return; }
    working.placements = [...working.placements.filter((p) => p.copyId !== selected), { copyId: selected, code: copy.code ?? copy.base, x, y }];
    invalidateProposal();
    render();
    void refreshReport();
  };
  const render = () => {
    const occupiedBy = new Map();
    for (const p of working.placements) {
      const fp = charmFootprint(catalog, p.code);
      if (fp) for (const [x, y] of charmCells(fp, p.x, p.y)) occupiedBy.set(`${x},${y}`, p);
    }
    const anchors = new Map(working.placements.map((p) => [`${p.x},${p.y}`, p]));
    const reserved = new Set((working.reserved ?? []).map(([x, y]) => `${x},${y}`));
    const rows = [];
    for (let y = 0; y < working.grid.height; y++) {
      const cells = [];
      for (let x = 0; x < working.grid.width; x++) {
        const p = occupiedBy.get(`${x},${y}`), anchor = anchors.get(`${x},${y}`), isReserved = reserved.has(`${x},${y}`);
        const chosen = p && p.copyId === (moving ?? selected);
        cells.push(`<button role="gridcell" data-cell="${x},${y}" tabindex="${x === 0 && y === 0 ? 0 : -1}"${chosen ? ' class="selected"' : ""}
          aria-label="${x},${y}${p ? " · " + esc(copyName(p.copyId)) + (anchor?.locked ? " · locked" : "") : isReserved ? " · reserved" : " · empty"}" aria-pressed="${!!chosen}">${
          anchor ? esc(copyName(p.copyId).slice(0, 3)) : p ? "│" : isReserved ? "▨" : ""}</button>`);
      }
      rows.push(`<div role="row">${cells.join("")}</div>`);
    }
    $("content").innerHTML = `
    <p class="hint">Board ${working.grid.width}×${working.grid.height} from the inventory table; footprints from the misc table. ${
      catalog.activation.verified
        ? "A locally measured activation region applies."
        : `At revision ${esc(catalog.revision)} the activation region is unverified in Reimagined, so no charm is scored yet.`}</p>
    ${oversized ? `<p class="bad">This build saved a ${stored.grid.width}×${stored.grid.height} board, larger than the ${board.width}×${board.height} table grid. The board was reset; nothing else was touched.</p>` : ""}
    ${copies.length ? "" : `<p class="bad">No charm copies yet. Create one in Stash → Add charm copy.</p>`}
    <label>Charm to place<select id="charm-pick"><option value="">Choose an owned copy…</option>${copies.map((c) => `<option value="${esc(c.id)}" ${selected === c.id ? "selected" : ""}>${esc(charmCopyText(catalog, c))}${working.placements.some((p) => p.copyId === c.id) ? " — placed" : ""}</option>`).join("")}</select></label>
    <label class="import"><input type="checkbox" id="charm-reserve" ${reserve ? "checked" : ""}> Reserve or release the clicked empty cell</label>
    <div id="charm-grid" role="grid" aria-label="Charm board">${rows.join("")}</div>
    <p id="charm-msg" role="status"></p>
    <fieldset id="charm-report"><legend>Contributions</legend>${reportHtml()}</fieldset>
    <div id="charm-list">${listHtml()}</div>
    <p class="hint">Arrow keys move between cells, Enter places or selects, Delete removes the charm on the focused cell.</p>
    <label>Search minimum: at least<input id="charm-min-count" type="number" min="0" value="${minCount}"> of base<input id="charm-min-code" value="${esc(minCode)}" placeholder="cm3"></label>
    ${result ? searchSummary() : ""}
    <div class="actions sticky"><button id="charm-search">${charmSearch ? "Cancel search" : "Search better layout"}</button><button id="charm-apply" class="gold" ${result && !result.improved && !result.stalled ? "disabled" : ""}>Apply layout</button></div>`;
    // A proposal was measured against the old minimums: changing them
    // invalidates it and stops any search still running for it, exactly
    // like a board edit. Re-render, then restore focus to the field.
    const onMinimum = (id) => (e) => {
      if (id === "charm-min-count") minCount = Math.max(0, Math.trunc(+e.target.value || 0));
      else minCode = e.target.value.trim();
      invalidateProposal();
      render();
      $(id)?.focus();
    };
    $("charm-min-count").oninput = onMinimum("charm-min-count");
    $("charm-min-code").oninput = onMinimum("charm-min-code");
    $("charm-pick").onchange = (e) => { selected = e.target.value || null; moving = null; render(); };
    $("charm-reserve").onchange = (e) => { reserve = e.target.checked; };
    const grid = $("charm-grid");
    const activate = (x, y) => {
      const msg = $("charm-msg");
      const here = cellCharm(x, y);
      // Reserve mode is about the cell, so it wins over a still-selected copy.
      if (reserve && !here && !moving) {
        const key = `${x},${y}`;
        const rest = (working.reserved ?? []).filter(([rx, ry]) => `${rx},${ry}` !== key);
        working.reserved = rest.length === (working.reserved ?? []).length ? [...rest, [x, y]] : rest;
        // Reserving a cell is a board change: a proposal measured against the
        // old board must not stay applicable, and a search still running would
        // keep holding a planner slot for an answer that can no longer be used.
        invalidateProposal();
        render();
        void refreshReport();
        return;
      }
      if (moving || selected) { placeOrMove(x, y); return; }
      if (here) { msg.textContent = `${copyName(here.copyId)} selected. Use Move, Lock or Remove below.`; return; }
      msg.textContent = "Pick a copy above to place it here, or check the reserve box to keep this cell free.";
    };
    grid.onclick = (e) => {
      const cell = e.target.closest("button[data-cell]");
      if (!cell) return;
      const [x, y] = cell.dataset.cell.split(",").map(Number);
      activate(x, y);
    };
    grid.onkeydown = (e) => {
      const cell = e.target.closest("button[data-cell]");
      if (!cell) return;
      const [x, y] = cell.dataset.cell.split(",").map(Number);
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (step) {
        e.preventDefault();
        const next = grid.querySelector(`[data-cell="${Math.min(working.grid.width - 1, Math.max(0, x + step[0]))},${Math.min(working.grid.height - 1, Math.max(0, y + step[1]))}"]`);
        grid.querySelectorAll("button").forEach((b) => { b.tabIndex = -1; });
        next.tabIndex = 0;
        next.focus({ preventScroll: true });
        return;
      }
      if (e.key !== "x" && e.key !== "Delete") return;
      const here = cellCharm(x, y);
      if (!here) return;
      working.placements = working.placements.filter((p) => p.copyId !== here.copyId);
      invalidateProposal();
      render();
      void refreshReport();
    };
    $("charm-list").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.remove) working.placements = working.placements.filter((p) => p.copyId !== b.dataset.remove);
      if (b.dataset.move) moving = moving === b.dataset.move ? null : b.dataset.move;
      if (b.dataset.lock) {
        const p = working.placements.find((q) => q.copyId === b.dataset.lock);
        if (p) p.locked = !p.locked;
      }
      invalidateProposal();
      render();
      void refreshReport();
    };
    $("charm-apply").onclick = applyLayout;
    // Read the live state when clicked: the label is re-rendered on every
    // state change, so a handler bound to the state at render time would
    // restart a running search instead of cancelling it.
    $("charm-search").onclick = () => { if (charmSearch) charmSearch.abort(); else void runSearch(); };
  };
  const applyLayout = async () => {
    const started = signature(), revision = stashRevision, attempt = ++applyVersion;
    const dialog = $("modal");
    const invalidate = () => { applyVersion++; };
    const msg = $("charm-msg");
    msg.classList.remove("bad");
    // What gets applied is what the player read. A search result is a proposal
    // about the board it started from, so it is applied only while that board is
    // still the staged one; with no improvement on screen the arranged board is.
    const proposal = result?.improved ? result.layout : null;
    if (proposal && JSON.stringify(result.before) !== JSON.stringify(working)) {
      msg.textContent = "The board changed after that search, so its proposal no longer matches what you see. Search again.";
      msg.classList.add("bad");
      return;
    }
    dialog.addEventListener("close", invalidate, { once: true });
    const applied = proposal ?? working;
    msg.textContent = "Replaying the layout…";
    try {
      // The draft must carry the staged layout, or the server would resolve the
      // copies against a build that owns none and capture nothing.
      const staged = { ...d, charms: structuredClone(applied) };
      const a = await post("charm-apply", { draft: withStash(staged), layout: structuredClone(applied) });
      const currentRevision = (await lib.loadStash())?.revision;
      // Check after the final await. Even changing a minimum back to its old
      // value cannot revive a proposal that the user already withdrew.
      if (attempt !== applyVersion || !dialog.open) {
        const fresh = $("charm-msg");
        if (dialog.open && fresh && !charmSearch) {
          fresh.textContent = "The board or search settings changed while applying. Nothing was applied.";
          fresh.classList.add("bad");
        }
        return;
      }
      if (proposal && !a.replay?.feasible) throw new Error("The proposed layout failed the build requirements on replay. Nothing was applied.");
      if (revision !== stashRevision || currentRevision !== stashRevision) {
        msg.textContent = "The shared stash changed. Nothing was applied; search again.";
        msg.classList.add("bad");
        return;
      }
      if (started !== signature()) {
        msg.textContent = "The board changed while applying. Nothing was changed.";
        msg.classList.add("bad");
        return;
      }
      working = structuredClone(a.layout);
      $("modal").close();
      commit(validateDraft({ ...d, charms: a.layout }));
      status(`Charm layout applied (${a.charms?.counted.length ?? 0} counted, ${a.charms?.excluded.length ?? 0} excluded). Undo restores the previous board.`);
    } catch (err) {
      if (attempt !== applyVersion) return;
      msg.textContent = "Apply failed, board unchanged: " + err.message;
      msg.classList.add("bad");
    } finally {
      dialog.removeEventListener("close", invalidate);
    }
  };
  const runSearch = async () => {
    invalidateProposal();
    const control = new AbortController();
    charmSearch = control;
    const started = signature(), revision = stashRevision;
    const minimums = minCount > 0 && minCode ? [{ code: minCode, count: minCount }] : undefined;
    $("charm-search").textContent = "Cancel search";
    const msg = $("charm-msg");
    msg.classList.remove("bad");
    msg.textContent = "Searching layouts…";
    try {
      const a = await post("charms", { draft: withStash({ ...d, charms: structuredClone(working) }), ...(minimums ? { minimums } : {}) }, control.signal);
      if (charmSearch !== control) return;
      if (a.error) throw Error(a.error);
      if (revision !== stashRevision) { msg.textContent = "The shared stash changed during the search. Nothing was changed."; return; }
      if (started !== signature()) { msg.textContent = "The board changed during the search. Search again before applying."; return; }
      result = a;
      msg.textContent = "";
      render();
    } catch (err) {
      if (charmSearch !== control) return;
      msg.textContent = err.name === "AbortError" ? "Search canceled. The board is unchanged." : err.message;
      msg.classList.add("bad");
    } finally {
      if (charmSearch === control) {
        charmSearch = null;
        $("charm-search").textContent = "Search better layout";
      }
    }
  };
  open("Charms", "");
  render();
  void refreshReport();
}

async function showTarget() {
  const current = d.target ?? { kind: d.monsterId ? "monster" : "average", ...(d.monsterId ? { id: d.monsterId } : {}), difficulty: d.difficulty, ...(d.enemyResist ? { enemyResist: d.enemyResist } : {}), ...(d.versus ? { versus: d.versus } : {}), ...(d.sundered !== undefined ? { sundered: d.sundered } : {}) };
  let working = { ...structuredClone(current), difficulty: d.difficulty };
  const elems = [["all", "All"], ["phys", "Physical"], ["fire", "Fire"], ["cold", "Cold"], ["ltng", "Lightning"], ["pois", "Poison"], ["mag", "Magic"]];
  const render = async () => {
    const anchor = document.createElement("div");
    $("content").replaceChildren(anchor);
    const presets = await lib.allNamed("presets").catch(() => []);
    if (!anchor.isConnected || !$("modal").open) return;
    $("content").innerHTML = `
    <p class="hint">One encounter at a time. Blank means no override (distinct from zero). Applying a preset replaces the whole target context in one undoable edit. Enemy resistance is what the target has; your hero resistance is on the sheet.</p>
    <form id="target-form">
      <label>Difficulty<select id="t-difficulty">${["normal", "nightmare", "hell"].map((x) => `<option value="${x}" ${working.difficulty === x ? "selected" : ""}>${esc(title(x))}</option>`).join("")}</select></label>
      <label>Monster search<input id="t-q" type="search" placeholder="Name or id"></label>
      <div id="t-results"></div>
      <fieldset><legend>Resistance overrides (blank = none)</legend>
        ${elems.map(([k, label]) => `<label>${label}<input data-elem="${k}" type="number" min="-100" max="100" value="${working.enemyResist?.[k] ?? ""}"></label>`).join("")}
      </fieldset>
      <label>Enemy type<select id="t-versus"><option value="">None</option><option value="demon" ${working.versus === "demon" ? "selected" : ""}>Demon</option><option value="undead" ${working.versus === "undead" ? "selected" : ""}>Undead</option></select></label>
      <label>Sundered<input id="t-sundered" type="checkbox" ${working.sundered ? "checked" : ""}></label>
      <div class="actions sticky"><button id="t-average" type="button">Use average enemy</button><button class="gold">Apply target</button></div>
    </form>
    <p id="t-preview" role="status"></p>
    <div id="t-diagnose"></div>
    <fieldset><legend>Saved encounters</legend>
      <form id="t-save-preset"><label>Name<input id="t-preset-name" placeholder="e.g. Hell Baal"></label><button>Save preset</button></form>
      ${presets.map((p) => `<div class="library-row"><div><strong>${esc(p.name)}</strong> <small>${esc(p.target?.kind ?? "")}${p.target?.id ? " · " + esc(p.target.id) : ""} · ${esc(p.target?.difficulty ?? "")}</small></div>
        <div class="actions"><button data-preset-apply="${esc(p.key)}">Apply</button><button data-preset-rename="${esc(p.key)}">Rename</button><button data-preset-duplicate="${esc(p.key)}">Duplicate</button><button data-preset-delete="${esc(p.key)}">Delete</button></div></div>`).join("") || "<p>No saved encounters.</p>"}
    </fieldset>`;
    let previewId = 0, searchId = 0;
    const targetPreview = $("t-preview"), results = $("t-results");
    const preview = async () => {
      const id = ++previewId;
      try {
        const a = await post("target-preview", { target: working, difficulty: working.difficulty });
        if (id !== previewId) return;
        targetPreview.classList.remove("bad");
        targetPreview.textContent = `${a.name} (${a.difficulty}) · ${Object.entries(a.resists).map(([k, v]) => `${k} ${v}`).join(", ")}${a.steps.length ? " · overrides: " + a.steps.map((s) => `${s.element} ${s.from}→${s.to}`).join(", ") : ""}`;
      } catch (e) { if (id === previewId) { targetPreview.textContent = e.message; targetPreview.classList.add("bad"); } }
    };
    // A build can arrive naming a monster from older tables. Say what that
    // reference still means before anything is calculated against it: several
    // rows is a question, a vanished id is a dead end, and both are repairable
    // from here without losing the text the build carried.
    const diagnose = async () => {
      const legacy = { ...(current.id ? { monsterId: current.id } : {}), ...(d.monster ? { monster: d.monster } : {}) };
      const box = $("t-diagnose");
      if (!box) return;
      if (!legacy.monsterId && !legacy.monster) { box.replaceChildren(); return; }
      box.innerHTML = `<p class="hint">Checking the reference this build carries…</p>`;
      try {
        const verdict = await post("target-resolve", legacy);
        const raw = verdict.query ?? legacy.monsterId ?? legacy.monster;
        if (verdict.status === "ambiguous") {
          box.innerHTML = `<p class="bad">"${esc(raw)}" matches ${verdict.matches.length} monsters in the current tables, so nothing is scored against a guess. Choose which one you meant:</p>`
            + `<div class="actions">${verdict.matches.map((m) => `<button type="button" data-resolve-id="${esc(m.id)}">${esc(m.name)} <small>· ${esc(m.id)}</small></button>`).join("")}</div>`;
          box.querySelectorAll("[data-resolve-id]").forEach((b) => {
            b.onclick = () => { working = { ...working, kind: "monster", id: b.dataset.resolveId }; render(); };
          });
        } else if (verdict.status === "missing") {
          box.innerHTML = `<p class="bad">"${esc(raw)}" is not a monster in the current tables, so nothing is scored against it. Search by name below and apply the encounter you meant.</p>`;
        } else {
          const m = verdict.monster;
          box.innerHTML = `<p class="hint">"${esc(raw)}" is ${esc(m.name)} (${esc(m.id)}) · `
            + Object.entries(m.resists).map(([diff, r]) => `${esc(title(diff))}: fire ${r.fire}, cold ${r.cold}, ltng ${r.ltng}, pois ${r.pois}`).join(" · ") + "</p>";
        }
      } catch (e) { box.innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
    };
    const search = async () => {
      const id = ++searchId, q = $("t-q").value.trim();
      try {
        const hits = await post("monsters", { difficulty: working.difficulty, query: q || undefined, limit: 20 });
        if (id !== searchId) return;
        results.innerHTML = hits.map((m) => `<button type="button" data-monster="${esc(m.id)}">${esc(m.name)} <small>· ${esc(m.id)} · level ${m.level} · fire ${m.resists.fire}, cold ${m.resists.cold}, ltng ${m.resists.ltng}</small></button>`).join("") || "<p>No matches.</p>";
        results.onclick = (e) => {
          const id = e.target.closest("button")?.dataset.monster;
          if (id) { working = { ...working, kind: "monster", id }; render(); }
        };
      } catch (e) { if (id === searchId) results.textContent = e.message; }
    };
    $("t-q").oninput = search;
    $("t-difficulty").onchange = (e) => { working.difficulty = e.target.value; search(); preview(); };
    $("t-average").onclick = () => { working = { ...working, kind: "average", id: undefined }; render(); };
    document.querySelectorAll("[data-elem]").forEach((input) => {
      input.onchange = () => {
        working.enemyResist ??= {};
        if (input.value === "") delete working.enemyResist[input.dataset.elem];
        else working.enemyResist[input.dataset.elem] = +input.value;
        if (!Object.keys(working.enemyResist).length) delete working.enemyResist;
        preview();
      };
    });
    $("t-versus").onchange = (e) => { working.versus = e.target.value || undefined; preview(); };
    $("t-sundered").onchange = (e) => { working.sundered = e.target.checked; preview(); };
    $("target-form").onsubmit = (e) => {
      e.preventDefault();
      // Full replacement: stale monster, overrides and enemy type never survive.
      const next = structuredClone(d);
      next.target = structuredClone(working);
      delete next.monster; delete next.monsterId; delete next.enemyResist; delete next.versus; delete next.sundered;
      if (working.difficulty) next.difficulty = working.difficulty;
      $("modal").close();
      commit(next);
    };
    $("t-save-preset").onsubmit = async (e) => {
      e.preventDefault();
      const nameValue = $("t-preset-name").value.trim();
      if (!nameValue) return;
      await lib.putNamed("presets", { key: "preset-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8), name: nameValue, target: structuredClone(working) });
      render();
    };
    document.querySelectorAll("[data-preset-apply]").forEach((b) => {
      b.onclick = () => {
        const p = presets.find((x) => x.key === b.dataset.presetApply);
        if (!p) return;
        const next = structuredClone(d);
        next.target = structuredClone(p.target);
        delete next.monster; delete next.monsterId; delete next.enemyResist; delete next.versus; delete next.sundered;
        if (p.target.difficulty) next.difficulty = p.target.difficulty;
        $("modal").close();
        commit(next);
      };
    });
    document.querySelectorAll("[data-preset-rename]").forEach((b) => {
      b.onclick = async () => {
        const p = presets.find((x) => x.key === b.dataset.presetRename);
        const nameValue = prompt("Name for this encounter", p?.name ?? "");
        if (nameValue === null || !p) return;
        await lib.putNamed("presets", { ...p, name: nameValue.trim() }, p.revision);
        render();
      };
    });
    document.querySelectorAll("[data-preset-duplicate]").forEach((b) => {
      b.onclick = async () => {
        const p = presets.find((x) => x.key === b.dataset.presetDuplicate);
        if (!p) return;
        await lib.putNamed("presets", { key: "preset-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8), name: p.name + " copy", target: structuredClone(p.target) });
        render();
      };
    });
    document.querySelectorAll("[data-preset-delete]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("Delete this saved encounter? Builds using it keep their own copy.")) return;
        await lib.removeNamed("presets", b.dataset.presetDelete);
        render();
      };
    });
    await Promise.all([search(), preview(), diagnose()]);
  };
  open("Target encounter", "");
  await render();
}

async function showUpgrades() {
  let serial = 0;
  // One search at a time, and the player can stop it: an aborted request releases
  // its server worker immediately instead of holding the slot until it finishes.
  let search = null;
  const snapshot = () => JSON.stringify([activeRecord?.id, withStash(d)]);
  const exactText = (eq, runes) => eq
    ? `${eq.name ?? eq.id ?? "(none)"}${eq.base ? " · " + eq.base : ""}${eq.copyId ? " · copy " + eq.copyId : ""}${eq.rolls ? " · rolls " + JSON.stringify(eq.rolls) : ""}`
      + `${(eq.fillers ?? []).length ? " · sockets " + eq.fillers.map((f) => f ?? "empty").join(", ") : ""}${runes?.length ? " · sockets " + runes.join(" + ") : ""}`
    : "(empty slot)";
  const render = (a, signature, filters = {}) => {
    const rows = (a?.recommendations ?? []).map((r, i) => `<tr>
      <th>${esc(slotNames[r.slot])}</th><td><strong>${esc(r.item)} · ${esc(r.base)}</strong>
        <details><summary>Both sides of this swap</summary>
          <p>Wearing now: ${esc(exactText(r.replaceName ? { ...r.replaceExact, name: r.replaceName } : r.replaceExact))}</p>
          <p>Would wear: ${esc(exactText({ ...r.exact, name: r.item }, r.runes))}</p>
          ${r.setChanges?.length ? `<p class="bad">Set bonuses: ${esc(r.setChanges.join(" · "))}</p>` : "<p>Set bonuses: no threshold changes.</p>"}
          <p>Score ${fmt(a?.before)} → ${fmt(r.after)} at objective ${esc(d.objective || "hit")}</p>
          <p>${r.framesBefore && r.frames !== r.framesBefore && r.frames
            ? `Timing ${r.framesBefore} → ${r.frames} frames per cast (${fmt(100 * (r.framesBefore / r.frames - 1))}% ${r.frames < r.framesBefore ? "faster" : "slower"} at equal damage)`
            : r.framesBefore ? `Timing ${r.framesBefore} frames per cast, unchanged` : `Frames per cast ${r.frames ?? "unchanged"}`}</p>
          <p>${esc(r.source)}${r.cost !== null ? " · costs " + esc(String(r.cost)) : " · no price given"}</p>
        </details></td>
      <td>${r.gain >= 0 ? "+" : ""}${fmt(r.gain)}${r.percent !== null ? ` (${fmt(r.percent)}%)` : " (no baseline)"}</td>
      <td>${esc(r.source)}${r.cost !== null ? " · " + esc(String(r.cost)) : ""}${r.runes?.length ? " · " + esc(r.runes.join(" + ")) : ""}${r.frames ? " · " + r.frames + " frames" : ""}</td>
      <td>${esc(Object.entries(r.sheetChanges ?? {}).map(([k, v]) => `${k} ${v >= 0 ? "+" : ""}${fmt(v)}`).join(", "))}</td>
      <td><button data-apply="${i}">Apply</button></td></tr>`).join("");
    $("content").innerHTML = `
    <p class="hint">One replacement at a time against your exact loadout, hard points and target. Locked slots and fixed IAS hands are excluded. Prices use your own units; a budget excludes unpriced options.</p>
    <form id="upg-filters">
      <label>Slot<select id="upg-slot"><option value="">All slots</option>${slots.map((s) => `<option value="${s}">${esc(slotNames[s])}</option>`).join("")}</select></label>
      <label>Source<select id="upg-source"><option value="all">All sources</option><option value="owned">Owned only</option><option value="craft">Craftable only</option><option value="catalog">Catalog only</option></select></label>
      <label>Budget<input id="upg-budget" type="number" min="0" step="any" placeholder="none"></label>
      <label>Prices by item name (JSON)<input id="upg-prices" placeholder='{"Magefist": 5}'></label>
      <label>Limit<input id="upg-limit" type="number" min="1" max="50" value="10"></label>
      <button type="submit" id="upg-search">Search upgrades</button><button type="button" id="upg-cancel" hidden>Cancel search</button>
    </form>
    <p id="upg-msg" role="status">${a ? (a.recommendations.length ? "" : "No improvement found within the tested scope.") : "Choose filters and search."}</p>
    ${a?.rejected?.length ? `<p class="hint">Excluded as infeasible: ${esc(a.rejected.map((r) => `${r.item} (${r.reason})`).join(" · "))}</p>` : ""}
    ${a?.shortages?.length ? `<p class="hint">Crafts this search could not run, with what is still missing after your other slots and hireling took their share: ${esc(a.shortages.map((s) => `${s.item} (${slotNames[s.slot]}): ${[...s.missing.map((m) => `${m.count}× ${m.rune}`), s.base ? `a ${s.base} base` : []].join(" + ") || "nothing"}`).join(" · "))}</p>` : ""}
    <table><thead><tr><th>Slot</th><th>Item</th><th>Gain</th><th>Source</th><th>Sheet changes</th><th></th></tr></thead><tbody>${rows || "<tr><td colspan='6'>No results yet.</td></tr>"}</tbody></table>`;
    const form = $("upg-filters"), msg = $("upg-msg");
    for (const [id, val] of Object.entries(filters)) $(id).value = val;
    const active = id => id === serial && form.isConnected && $("modal").open;
    const fail = error => {
      msg.textContent = error;
      msg.classList.add("bad");
    };
    const stale = "Inputs changed. Search again before applying.";
    const cancel = $("upg-cancel");
    const stopSearching = () => {
      serial++;                    // any answer still in flight is now superseded
      search?.abort();
      search = null;
      if (cancel) cancel.hidden = true;
    };
    if (cancel) cancel.onclick = () => {
      stopSearching();
      msg.classList.remove("bad");
      msg.textContent = "Search cancelled. Nothing was applied.";
      document.querySelectorAll("[data-apply]").forEach(btn => btn.disabled = true);
    };
    form.oninput = () => {
      stopSearching();             // changed filters free the server worker too
      if (a) fail(stale);
      else msg.textContent = "Choose filters and search.";
      document.querySelectorAll("[data-apply]").forEach(btn => btn.disabled = true);
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      stopSearching(); // drop any in-flight search before claiming the next serial
      const id = ++serial, start = snapshot();
      const controller = new AbortController();
      search = controller;
      if (cancel) cancel.hidden = false;
      msg.classList.remove("bad");
      msg.textContent = "Searching…";
      document.querySelectorAll("[data-apply]").forEach(btn => btn.disabled = true);
      try {
        const q = { draft: withStash(d), source: $("upg-source").value, limit: +$("upg-limit").value || 10 };
        if ($("upg-slot").value) q.slots = [$("upg-slot").value];
        if ($("upg-budget").value !== "") q.budget = +$("upg-budget").value;
        if ($("upg-prices").value.trim()) q.prices = JSON.parse($("upg-prices").value);
        const answer = await post("upgrades", q, controller.signal);
        if (search === controller) search = null;
        if (cancel) cancel.hidden = true;
        if (!active(id)) return;
        if (answer.error) throw Error(answer.error);
        if (start !== snapshot()) return fail(stale);
        render(answer, start, Object.fromEntries(Array.from(form.elements).filter(el => el.id).map(el => [el.id, el.value])));
      } catch (err) {
        if (search === controller) search = null;
        if (cancel) cancel.hidden = true;
        if (active(id)) fail(err.message);
      }
    };
    document.querySelectorAll("[data-apply]").forEach((btn) => {
      btn.onclick = async () => {
        const rec = a.recommendations[+btn.dataset.apply];
        if (!rec || signature !== snapshot()) return fail(stale);
        const next = structuredClone(d);
        const restricted = d.ownership ? d.ownership !== "unrestricted" : !!d.inventory;
        if (rec.source === "catalog" && restricted) {
          if (!confirm(`${rec.item} requires Unrestricted ownership. Switch this build and apply?`)) return;
          next.ownership = "unrestricted";
        }
        next.equipment[rec.slot] = rec.exact;
        const id = ++serial;
        try {
          const check = await post("inspect", withStash(next));
          const revision = withStash(d).stashRevision;
          if (revision !== undefined && revision !== (await lib.loadStash())?.revision) {
            if (active(id)) fail(stale);
            return;
          }
          if (!active(id)) return;
          if (signature !== snapshot()) return fail(stale);
          if (check.error) throw Error(check.error);
          const r = check.result;
          const score = unroundedDps(check) ?? r.damageExact;
          if (!r.feasible || !Number.isFinite(score) || Math.abs(score - rec.after) > 0.005001)
            return fail("This upgrade no longer reproduces the predicted result. Search again.");
          commit(validateDraft(next));
          $("modal").close();
          status(`Applied ${rec.item} to ${slotNames[rec.slot]}. Undo restores the previous exact gear.`);
        } catch (err) { if (active(id)) fail(err.message); }
      };
    });
  };
  open("Upgrades", "");
  render(null);
}

async function showStash() {
  if (!runewordCache) {
    try { runewordCache = await post("runewords", {}); } catch { runewordCache = []; }
  }
  try {
    await syncStash();
  } catch (e) {
    status("The stored stash could not be re-read: " + e.message, true);
  }
  let charmCatalog = null;
  try {
    charmCatalog = await charmCatalogData();
  } catch (e) {
    status("Charm bases could not be read: " + e.message, true);
  }
  // Broadcast updates must not advance the revision of an already-open editor.
  let draftStash = structuredClone(stashDoc);
  let editorRevision = stashRevision;
  // A backup is reviewed before it replaces anything. The difference is computed
  // against what is stored *now*, not against what this editor loaded, because
  // another tab may have saved in the meantime; the reviewed revision is what the
  // confirmation is bound to.
  let pendingRestore = null;
  const bindingsFor = async (ids) => {
    if (ids.length === 0) return [];
    const hits = [];
    for (const rec of await lib.list()) {
      const draft = rec.document.draft;
      const where = [];
      for (const [slot, eq] of Object.entries(draft.equipment ?? {})) {
        if (eq?.copyId && ids.includes(eq.copyId)) where.push(`${slotNames[slot] ?? slot}: ${eq.id}`);
      }
      for (const [slot, eq] of Object.entries(draft.mercenary?.gear ?? {})) {
        if (eq?.copyId && ids.includes(eq.copyId)) where.push(`hireling ${slotNames[slot] ?? slot}: ${eq.id}`);
      }
      for (const p of draft.charms?.placements ?? []) {
        if (ids.includes(p.copyId)) where.push(`charm board at ${p.x},${p.y}`);
      }
      if (where.length) hits.push({ name: displayName(rec), where });
    }
    return hits;
  };
  const shown = (v) => (v === undefined ? "none" : JSON.stringify(v));
  const copyLabel = (c) => `${c.name} (${c.id})${c.base ? ` · ${c.base}` : ""}`;
  const restoreHtml = () => {
    if (!pendingRestore) return "";
    const { diff } = pendingRestore;
    const lines = [
      `<li>Copies: ${diff.copyCount.from} → ${diff.copyCount.to}${diff.copyCount.from === diff.copyCount.to ? " — the same total, so read the names below: an equal count can still be a different item" : ""}</li>`,
      ...diff.removed.map((c) => `<li>Removed: <strong>${esc(copyLabel(c))}</strong>${c.rolls ? " · rolls " + esc(JSON.stringify(c.rolls)) : ""}</li>`),
      ...diff.added.map((c) => `<li>Added: <strong>${esc(copyLabel(c))}</strong>${c.rolls ? " · rolls " + esc(JSON.stringify(c.rolls)) : ""}</li>`),
      ...diff.changed.map((c) => `<li>Changed: <strong>${esc(copyLabel(c))}</strong> — ${esc(c.fields.map((f) => `${f}: ${shown(c.from[f])} → ${shown(c.to[f])}`).join(", "))}</li>`),
      ...diff.runes.map((r) => `<li>Loose ${esc(r.rune)}: ${r.from} → ${r.to}</li>`),
      ...diff.bases.map((b) => `<li>${esc(b.code)} · ${b.sockets} sockets: ${b.from} → ${b.to}</li>`),
    ];
    return `<section id="restore-review">
      <h3>${diff.identical ? "This backup matches the stash you have" : "What this backup would change"}</h3>
      <p class="hint">Compared against revision ${pendingRestore.revision} of the stored stash. Nothing has been written.</p>
      <ul>${lines.slice(0, 24).join("")}</ul>
      ${lines.length > 24 ? `<p class="hint">${lines.length - 24} more change(s) not listed.</p>` : ""}
      ${pendingRestore.bindings.length
        ? `<p class="bad">Saved builds that point at a copy this backup removes or changes: ${esc(pendingRestore.bindings.map((b) => `${b.name} (${b.where.join("; ")})`).join(", "))}. They keep their ranks and stay otherwise untouched, but that copy will no longer be theirs to wear.</p>`
        : `<p class="hint">No saved build points at a copy this backup removes or changes.</p>`}
      <div class="actions"><button id="restore-cancel">Cancel, keep editing</button><button id="restore-confirm" class="gold">${diff.identical ? "Confirm the identical backup" : "Replace the stash with this backup"}</button></div>
    </section>`;
  };
  const gearItems = [];
  const seen = new Set();
  for (const slot of slots) for (const g of cat.gear[slot] ?? []) {
    const key = g.id + "|" + g.base;
    if (!seen.has(key)) { seen.add(key); gearItems.push({ ...g, slot }); }
  }
  const runeFillers = (cat.fillers ?? []).filter((f) => /^r\d\d$/.test(f.code));
  const render = () => {
    const q = ($("stash-q")?.value ?? "").toLowerCase();
    const copies = draftStash.copies.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.base ?? "").toLowerCase().includes(q));
    $("content").innerHTML = `
    <p class="hint">One shared stash for this browser origin. Builds in <strong>Shared stash</strong> mode search only these copies and loose stock. A build's private inventory is separate. Installed fillers belong to their copy and never count as loose runes.</p>
    <p id="stash-msg" role="status"></p>
    ${restoreHtml()}
    <label>Search copies<input id="stash-q" type="search" value="${esc(q)}" placeholder="Name or base"></label>
    <div id="stash-copies">${copies.map((c) => `<div class="library-row"><div><strong>${esc(c.name)}</strong> <small>${charmCatalog && c.kind === "charm" ? esc(charmCopyText(charmCatalog, c)) : esc(c.kind)}${c.base ? " · " + esc(c.base) : ""}${c.fillers?.length ? " · " + esc(c.fillers.map((f) => f ?? "empty").join(", ")) : ""}${c.rolls ? " · rolls " + esc(JSON.stringify(c.rolls)) : ""}</small></div>
      <div class="actions"><button data-edit-copy="${esc(c.id)}">Edit copy</button><button data-remove="${esc(c.id)}">Remove</button></div></div>`).join("") || "<p>No copies match.</p>"}</div>
    ${charmCatalog ? `<form id="add-charm"><label>Add charm copy<select id="add-charm-sel">${charmCatalog.charms.map((c) => `<option value="${esc(c.name)}|${esc(c.code)}">${esc(c.name)} · ${esc(c.code)}</option>`).join("")}${charmCatalog.bases.map((b) => `<option value="${esc(b.name)}|${esc(b.code)}">${esc(b.name)} · ${esc(b.code)} (${b.width}×${b.height})</option>`).join("")}</select></label><button>Add</button></form>` : ""}
    <form id="add-item"><label>Add item copy<select id="add-item-sel">${gearItems.map((g) => `<option value="${esc(g.id)}|${esc(g.base)}">${esc(g.name)} · ${esc(g.label)}</option>`).join("")}</select></label><button>Add</button></form>
    <form id="add-word"><label>Finished runeword<select id="add-word-sel">${runewordCache.map((w) => `<option value="${esc(w.name)}">${esc(w.name)} · ${esc(w.runes.join(" + "))}</option>`).join("")}</select></label><label>Base<input id="add-word-base" placeholder="e.g. qui" required></label><button>Add</button></form>
    <form id="add-base"><label>Base code<input id="add-base-code" placeholder="e.g. qui" required></label><label>Sockets<input id="add-base-sockets" type="number" min="1" max="6" value="4" required></label><label>Count (0 removes)<input id="add-base-count" type="number" min="0" value="1" required></label><button>Add</button></form>
    <fieldset><legend>Loose runes</legend>${runeFillers.map((f) => `<label>${esc(f.name)}<input data-rune="${esc(f.code)}" type="number" min="0" value="${draftStash.runes[f.name] ?? 0}"></label>`).join("")}</fieldset>
    <fieldset><legend>Socketed bases</legend>${draftStash.bases.map((b) => `<p>${esc(b.code)} · ${b.sockets} sockets · ×${b.count}</p>`).join("") || "<p>None.</p>"}</fieldset>
    <form id="craft-check"><label>Check craft<select id="craft-word">${runewordCache.map((w) => `<option value="${esc(w.name)}">${esc(w.name)} · ${esc(w.runes.join(" + "))}</option>`).join("")}</select></label><button>Preview</button></form>
    <p id="craft-result"></p>
    <div class="actions sticky"><button id="stash-export">Export backup</button><label class="import">Restore backup<input id="stash-file" type="file" accept="application/json,.json" hidden></label><button id="stash-save" class="gold">Save stash</button></div>`;
    $("stash-q").oninput = e => {
      const caret = e.target.selectionStart;
      render();
      $("stash-q").focus();
      $("stash-q").setSelectionRange(caret, caret);
    };
    $("add-charm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const [name, code] = $("add-charm-sel").value.split("|");
      try {
        draftStash = addCopy(draftStash, { kind: "charm", name, code });
        render();
        $("stash-msg").textContent = "Charm copy added. Save stash to keep it.";
      } catch (err) { $("stash-msg").textContent = err.message; }
    });
    $("stash-copies").onclick = async (e) => {
      const editId = e.target.closest("button")?.dataset.editCopy;
      if (editId) {
        const copy = draftStash.copies.find(c => c.id === editId);
        if (copy.kind === "charm") {
          if (!charmCatalog) { $("stash-msg").textContent = "Charm bases are unavailable, so properties cannot be checked."; return; }
          charmCopyEditor(charmCatalog, copy, (patch) => {
            $("title").textContent = "Shared stash";
            let note = "";
            if (patch) {
              try {
                draftStash = updateCopy(draftStash, editId, patch);
                note = "Copy updated. Save stash to keep your changes.";
              } catch (err) { note = err.message; }
            }
            render();
            if (note) $("stash-msg").textContent = note;
          });
          return;
        }
        const row = gearItems.find(g => g.name === copy.name && (!copy.base || g.base === copy.base));
        if (!row) {
          $("stash-msg").textContent = "Select a character with the required class and level to edit this item.";
          return;
        }
        await itemDetail(row.slot, { ...copy, id: row.id, base: row.base }, {
          editCopy(entry) {
            if (entry) draftStash = updateCopy(draftStash, editId, { rolls: entry.rolls, fillers: entry.fillers });
            $("title").textContent = "Shared stash";
            render();
            if (entry) $("stash-msg").textContent = "Copy updated. Save stash to keep your changes.";
          },
        });
        return;
      }
      const id = e.target.closest("button")?.dataset.remove;
      if (!id || !confirm("Remove this copy from the shared stash? Builds using it keep their exact snapshot.")) return;
      try { draftStash = removeCopy(draftStash, id); render(); } catch (err) { $("stash-msg").textContent = err.message; }
    };
    $("add-item").onsubmit = (e) => {
      e.preventDefault();
      const [id, base] = $("add-item-sel").value.split("|");
      const g = gearItems.find((x) => x.id === id && x.base === base);
      if (!g) return;
      try {
        draftStash = addCopy(draftStash, { kind: g.kind === "runeword" ? "runeword" : "item", name: g.name, base });
        render();
      } catch (err) { $("stash-msg").textContent = err.message; }
    };
    $("add-word").onsubmit = (e) => {
      e.preventDefault();
      try {
        draftStash = addCopy(draftStash, { kind: "runeword", name: $("add-word-sel").value, base: $("add-word-base").value.trim() });
        render();
      } catch (err) { $("stash-msg").textContent = err.message; }
    };
    $("add-base").onsubmit = (e) => {
      e.preventDefault();
      try {
        draftStash = setBaseCount(draftStash, $("add-base-code").value.trim(), +$("add-base-sockets").value, +$("add-base-count").value);
        render();
      } catch (err) { $("stash-msg").textContent = err.message; }
    };
    document.querySelectorAll("[data-rune]").forEach((input) => {
      input.onchange = () => {
        craftId++; craftResult.textContent = "";
        const f = runeFillers.find((x) => x.code === input.dataset.rune);
        try { draftStash = setRuneCount(draftStash, f.name, Math.max(0, Math.trunc(+input.value))); } catch (err) { $("stash-msg").textContent = err.message; }
      };
    });
    const craftResult = $("craft-result");
    let craftId = 0;
    $("craft-word").onchange = () => { craftId++; craftResult.textContent = ""; };
    $("craft-check").onsubmit = async (e) => {
      e.preventDefault();
      const w = runewordCache.find((x) => x.name === $("craft-word").value);
      if (!w) return;
      const id = ++craftId;
      try {
        const a = await post("craft-preview", { ...d, stash: draftStash, word: w.id });
        if (id !== craftId) return;
        const missing = a.missing.map(m => `${m.count}× ${m.name}`);
        if (!a.base) missing.push(`a compatible ${w.runes.length}-socket base`);
        craftResult.textContent = a.owned ? `A finished ${w.name} is available. No ingredients needed.`
          : missing.length ? "Missing: " + missing.join(", ") + "."
          : `Craftable on ${a.base} with ${w.runes.join(" + ")}.`;
      } catch (err) { if (id === craftId) craftResult.textContent = err.message; }
    };
    $("stash-export").onclick = () => {
      download("horadric-stash.json", JSON.stringify(serializeStash(draftStash)));
    };
    $("stash-file").onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = ""; // the same file has to be selectable again after a cancel
      if (!file) return;
      try {
        const incoming = importStash(await file.text());
        const base = (await syncStash()) ?? stashDoc;
        const diff = stashDiff(base, incoming);
        pendingRestore = {
          incoming,
          revision: stashRevision,
          diff,
          bindings: await bindingsFor([...diff.removed, ...diff.changed.map((c) => c.from)].map((c) => c.id)),
        };
        render();
      } catch (err) {
        pendingRestore = null;
        render();
        $("stash-msg").textContent = "Restore failed, stash unchanged: " + err.message;
      }
    };
    if (pendingRestore) {
      $("restore-cancel").onclick = () => {
        pendingRestore = null;
        render();
        $("stash-msg").textContent = "Restore cancelled. Nothing was written and your unsaved edits are still here.";
      };
      $("restore-confirm").onclick = async () => {
        $("restore-confirm").disabled = true;
        try {
          // Written against the revision this preview was computed from, so a
          // stash that moved in another tab fails here instead of being replaced.
          const saved = await persistStash(pendingRestore.incoming, pendingRestore.revision);
          editorRevision = saved.revision;
          draftStash = structuredClone(saved);
          pendingRestore = null;
          if (d.ownership === "stash" || d.charms) refresh();
          render();
          $("stash-msg").textContent = `Backup restored (revision ${saved.revision}). Saved builds were not rewritten.`;
        } catch (err) {
          pendingRestore = null;
          await syncStash().catch(() => {});
          draftStash = structuredClone(stashDoc);
          editorRevision = stashRevision;
          render();
          $("stash-msg").textContent = "Restore failed, stash unchanged: " + err.message
            + (err instanceof ConflictError
              ? " The stored stash is not the one this preview compared against, so choose the backup again for fresh differences."
              : "");
        }
      };
    }
    $("stash-save").onclick = async () => {
      try {
        editorRevision = (await persistStash(draftStash, editorRevision)).revision;
        $("stash-msg").textContent = `Saved (revision ${stashRevision}).`;
        if (d.ownership === "stash" || d.charms) refresh();
      } catch (err) {
        $("stash-msg").textContent = "Save failed, stash unchanged: " + err.message;
      }
    };
  };
  open("Shared stash", "");
  render();
}

async function init() {
  lib = new Library(indexedDBBackend());
  try {
    const stored = await lib.loadStash();
    if (stored) {
      stashDoc = validateStash(stored);
      stashRevision = stored.revision ?? 1;
      stashLoaded = true;
    } else {
      try { await persistStash(emptyStash(), 0); }
      catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        // Two tabs opened a fresh library together. Adopt the winning write.
        stashDoc = validateStash(await lib.loadStash());
        stashRevision = stashDoc.revision;
        stashLoaded = true;
      }
    }
  } catch (e) {
    status("Shared stash could not be loaded: " + e.message, true);
  }
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel("horadric-engine");
    channel.onmessage = async (e) => {
      if (e.data?.type === "stash" && e.data.revision > stashRevision) {
        try {
          const fresh = await lib.loadStash();
          if (fresh && fresh.revision > stashRevision) {
            stashDoc = validateStash(fresh);
            stashRevision = fresh.revision;
            if (d.ownership === "stash" || d.charms) refresh();
          }
        } catch { /* keep local snapshot; next save reports the conflict */ }
        return;
      }
      if (e.data?.type !== "saved" || e.data.id !== activeRecord?.id || e.data.revision <= activeRecord.revision) return;
      // Never adopt a remote revision over unsaved local edits.
      if (conflictState || saveFailed || saveTimer || saveState !== "Saved") return;
      const source = activeRecord, local = d;
      const fresh = await lib.load(e.data.id);
      if (source !== activeRecord || local !== d || saveState !== "Saved") return;
      if (fresh && fresh.revision === e.data.revision) {
        activeRecord = fresh;
        d = validateDraft(fresh.document.draft);
        refresh(true);
      }
    };
  }
  let active = null;
  try {
    active = await lib.loadActive();
    if (active) {
      d = expandLegacyEquipment(validateDraft(active.document.draft));
      activeRecord = active;
    }
  } catch (e) {
    if (active) {
      // Preserve the source record: export it before anything replaces it.
      open(
        "Saved build needs recovery",
        `<p class="bad">The saved build could not be read: ${esc(e.message)}</p>
        <p>Nothing was overwritten. Export the original record, then start a new build if needed.</p>
        <div class="actions sticky"><button id="recover-export">Export original</button><button class="gold" id="recover-new">Start new build</button></div>`,
      );
      $("recover-export").onclick = () => exportRecord(active);
      $("recover-new").onclick = async () => {
        $("modal").close();
        activeRecord = await lib.create(newRecord("", starterDraft()));
        selected = "";
        refresh(true);
      };
    } else {
      status("Saved build could not be read: " + e.message + " Start a new build to continue.", true);
    }
    refresh(true);
    return;
  }
  if (!activeRecord) {
    activeRecord = await lib.create(newRecord("", starterDraft()));
    await lib.activate(activeRecord.id);
    if (!(await lib.seeded())) await lib.markSeeded();
  }
  selected = d.skill || "";
  setSaveState("Saved");
  refresh(true);
  consumeShareFragment();
}
// A link opened while the planner is already loaded only fires hashchange, so
// the same review has to run from there too. The fragment is consumed whether
// or not it decodes: it should not be offered again on the next reload.
function consumeShareFragment() {
  if (!location.hash.startsWith("#share=")) return;
  const fragment = location.hash;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    reviewShared(decodeShare(fragment), "a shared link");
  } catch (e) {
    status("Shared link could not be opened: " + e.message, true);
  }
}
addEventListener("hashchange", consumeShareFragment);
$("optimize").onclick = optimize;
$("undo").onclick = undoStep;
$("redo").onclick = redoStep;
$("reset").onclick = () => { void newBuild(); };
$("builds").onclick = () => { void showLibrary(); };
$("compare").onclick = () => { void compareBuilds(); };
$("upgrades").onclick = () => { void showUpgrades(); };
$("share").onclick = () => { void showShare(); };
$("close").onclick = () => $("modal").close();
$("modal").onclose = () => {
  preview = null;
  cancelD2s();
  // A dismissed dialog has no place to show an answer, so its search is over:
  // abort the request, which terminates the planner worker holding the slot.
  if (charmSearch) {
    stopCharmSearch();
    status("Charm search canceled.");
  }
};
$("settings").onchange = (e) => {
  const { id, value } = e.target;
  if (id === "class") {
    if (!confirm("Changing class clears equipment and skill choices. Continue?")) {
      e.target.value = d.class;
      return;
    }
    selected = "";
    commit(blank(value), { reload: true });
  } else if (id === "primary") {
    selected = value;
    commit({ ...d, skill: value });
  } else if (id === "difficulty" && d.target) {
    commit({ ...d, difficulty: value, target: { ...d.target, difficulty: value } });
  } else if (id === "level") {
    commit({ ...d, level: Math.max(1, Math.min(99, Math.trunc(+value))) }, { reload: true });
  } else {
    commit({ ...d, [id]: value });
  }
};
$("editor").onchange = (e) => {
  if (e.target.tagName === "INPUT") rank(e.target.id, +e.target.value);
};
document.querySelector("main").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const a = b.dataset;
  if (a.view) {
    $("columns").dataset.view = a.view;
    document
      .querySelectorAll("[data-view]:is(button)")
      .forEach((el) => el.setAttribute("aria-pressed", String(el === b)));
  }
  if (a.slot) {
    if (search) {
      stop();
      status("Search canceled.");
    }
    picker(a.slot);
  }
  if (a.lock) {
    commit({
      ...d,
      locks: d.locks.includes(a.lock) ? d.locks.filter((x) => x !== a.lock) : [...d.locks, a.lock],
    });
  }
  if (a.tab) choose(cat.skills.find((x) => x.tab === a.tab).id);
  if (a.skill || a.jump) {
    if (a.jump) document.querySelector('button[data-view="skills"]').click();
    choose(a.skill || a.jump);
  }
  if (a.step) rank(a.field, +$(a.field).value + Number(a.step));
  if (b.id === "make") {
    commit({ ...d, skill: selected });
  }
  if (b.id === "options") {
    if (search) {
      stop();
      status("Search canceled.");
    }
    options();
  }
  if (b.id === "stash") {
    if (search) {
      stop();
      status("Search canceled.");
    }
    void showStash();
  }
  if (b.id === "target") {
    if (search) {
      stop();
      status("Search canceled.");
    }
    void showTarget();
  }
  if (b.id === "charms") {
    if (search) {
      stop();
      status("Search canceled.");
    }
    void showCharms();
  }
  if (b.id === "mercenary") {
    if (search) {
      stop();
      status("Search canceled.");
    }
    void showMercenary();
  }
});
document.querySelector('[data-view="skills"]').setAttribute("aria-pressed", "true");
void init();

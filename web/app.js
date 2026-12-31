import { icon, glyph } from "./art.js";
import {
  MAX_HISTORY, displayName, expandLegacyEquipment, importDocument, isUntitled,
  newRecord, serializeDocument, validateDraft,
} from "./builddoc.js";
import { ConflictError, Library, indexedDBBackend } from "./library.js";
import { buildComparison } from "./compare.js";
import { validateEdits } from "./itemedit.js";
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
let cat,
  tab,
  selected = d.skill,
  version = 0,
  timer,
  search,
  preview,
  result,
  reservation,
  conflict,
  manualError;
let lib,
  activeRecord = null,
  histories = new Map(),
  saveTimer,
  saveTail = Promise.resolve(),
  saveState = "Saved",
  conflictState = null,
  saveFailed = false,
  channel;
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
const total = () => d.level - 1 + (d.questsDone ? { normal: 4, nightmare: 8, hell: 12 }[d.difficulty] : 0);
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
    const saved = await lib.saveActive(rec, expected);
    if (activeRecord?.id !== id) return true;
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
    <button id="options">Settings</button>`;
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
    const a = await post("skill-preview", { ...d, previewSkill: id });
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
function pointSummary() {
  const balance = total() - sum(d.ranks);
  $("priorities").innerHTML = Object.entries(d.keep)
    .map(([id, n]) => `<button data-jump="${esc(id)}">◆ ${esc(showName(id))} ≥ ${n}</button>`)
    .join("");
  $("focus").textContent = showName(d.skill) || "Select a primary";
  $("budget").textContent = balance + " free · " + (reservation?.reserved ?? "—") + " reserved";
  $("spent").textContent = sum(d.ranks) + " / " + total() + " spent";
}
function sheet() {
  pointSummary();
  $("damage").textContent = fmt(value(result)) + (d.objective === "hit" ? " per hit" : " DPS");
  $("stats").innerHTML =
    `<div class="readout"><small>${d.objective === "hit" ? "Average damage per hit" : "Expected DPS"}</small><strong>${fmt(value(result))}</strong><span>${esc(showName(d.skill))} ${result ? " · Rank " + result.skillLevel : ""}</span></div>` +
    (result?.throughput
      ? `<p>${result.throughput.frames} frames · Next threshold ${result.throughput.nextBreakpoint ?? "—"}%<br>${esc(result.throughput.source)}</p>`
      : "") +
    (result?.trace
      ? `<h3>Damage breakdown</h3>
      <table><thead><tr><th>Element</th><th>Range</th><th>Resistance</th><th>Expected</th></tr></thead><tbody>
      ${Object.entries(result.trace.elements).map(([e, t]) => `<tr><th>${esc(e)}</th><td>${fmt(t.min)}–${fmt(t.max)}</td><td>${fmt(t.resBefore)} → ${fmt(t.resAfter)}${t.pierce ? ` (pierce ${fmt(t.pierce)})` : ""}${t.immune ? " · immune" : ""}</td><td>${fmt(t.expected)}</td></tr>`).join("")}
      </tbody></table>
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
  $("stats").setAttribute("aria-busy", "true");
  timer = setTimeout(async () => {
    try {
      const a = await post("inspect", d);
      if (v !== version) return;
      result = a.result;
      reservation = a.reservation;
      conflict = a.conflict;
      manualError = a.error;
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
      const a = await post("equipment-preview", { ...next, previous: Object.values(source.equipment).map(x => x.id) });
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
  const results = cat.gear[slot];
  function details(y) {
    return `<p>${esc(y.label)} · Level ${y.level} · ${y.strength} Str · ${y.dexterity} Dex · ${d.roll} roll</p>
    <p class="mods">${esc(y.stats.join(" · "))}</p>${y.runes ? `<p>${esc(y.runes.join(" + "))}</p>` : ""}`;
  }
  function select(y) {
    // Re-equipping the item already worn must keep its rolls and per-socket
    // fillers unless the picker filler control is changed.
    const currentEq = x === y ? d.equipment[slot] : undefined;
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
async function itemDetail(slot, eq, { readOnly = false, equipped, context } = {}) {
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
    ${readOnly ? "" : `<div class="actions sticky"><button id="detail-reset">Reset rolls</button><button class="gold" id="detail-equip">Equip</button></div>`}`,
  );
  if (readOnly) return;
  const candidate = () => {
    const entry = { id: eq.id, base: eq.base };
    if (detail.sockets) entry.fillers = [...edits.fillers];
    if (Object.keys(edits.rolls).length) entry.rolls = { ...edits.rolls };
    return { ...d, equipment: { ...d.equipment, [slot]: entry } };
  };
  const preview = equipmentPreview($("detail-equip"), $("detail-delta"), candidate, () => validateEdits(detail, edits));
  $("item-fields").oninput = (e) => {
    if (e.target.dataset.roll) edits.rolls[e.target.dataset.roll] = e.target.valueAsNumber;
    if (e.target.dataset.socket !== undefined) edits.fillers[+e.target.dataset.socket] = e.target.value || null;
    void preview();
  };
  $("detail-reset").onclick = openDetailAgain;
  function openDetailAgain() { void itemDetail(slot, { ...eq, rolls: {}, fillers: edits.fillers }); }
  void preview();
}
function options() {
  const advanced = ["enemyResist", "constraints", "extraStats", "inventory", "timing"];
  open(
    "Build settings",
    `<form id="form"><div class="pair">
    <label>Item rolls<select id="roll">${choices(["min", "avg", "max"], d.roll)}</select></label>
    <label>Spare points<select id="spare">${choices(["vitality", "strength", "dexterity", "energy"], d.spareStats)}</select></label>
    <label>Monster<input id="monster" placeholder="Average enemy" value="${esc(d.monster)}"></label>
    <label>Enemy type<select id="versus">${choices(["", "demon", "undead"], d.versus)}</select></label>
    <label><input type="checkbox" id="quests" ${d.questsDone ? "checked" : ""}> Quest rewards</label>
    <label><input type="checkbox" id="sunder" ${d.sundered ? "checked" : ""}> Sundered</label>
    </div><p>Minimum sheet values</p><div class="pair">${["life", "fcr", "ias", "fireRes", "coldRes", "lightRes", "poisonRes"].map((k) => `<label>${labels[k] || title(k)}<input type="number" id="min-${k}" value="${esc(d.constraints[k])}"></label>`).join("")}</div>
    <details><summary>Advanced inputs · JSON</summary>${advanced
      .filter((k) => k !== "constraints")
      .map(
        (k, i) =>
          `<label>${title(k)}<textarea id="json-${k}" placeholder="${esc(['{"all":0}', '{"item_allskills":1}', '{"items":["Magefist"]}', '{"stat":"ias","breakpoints":[{"minimum":0,"frames":25}]}'][i])}">${esc(JSON.stringify(d[k]))}</textarea></label>`,
      )
      .join(
        "",
      )}<p>Include equipped items in inventory. For IAS timing lock both hands, including empty slots.</p></details>
    <p class="bad" id="problem"></p><button class="gold">Save settings</button></form>`,
  );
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
    next.questsDone = $("quests").checked;
    next.roll = $("roll").value;
    next.spareStats = $("spare").value;
    $("modal").close();
    commit(next, { reload: true });
  };
}
function compare(a) {
  preview = a;
  const r = a.result;
  const row = (k, b, c) =>
    `<tr><th>${esc(k)}</th><td>${esc(b ?? "—")}</td><td>${esc(c ?? "—")}</td><td>${typeof b === "number" && typeof c === "number" && c !== b ? (c > b ? "+" : "") + fmt(c - b) : ""}</td></tr>`;
  const gearText = (eq, k) => {
    const x = eq[k];
    if (!x) return "Empty";
    return (
      (item(k, x)?.name || x.id) +
      " · " +
      (item(k, x)?.label || x.base) +
      (x.filler
        ? " · " +
          (item(k, x)?.sockets || 1) +
          "× " +
          (cat.fillers.find((f) => f.code === x.filler)?.name || x.filler)
        : "")
    );
  };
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
  $("apply").onclick = () => {
    if (preview !== a || a.status !== "ready") return;
    $("modal").close();
    commit(a.next);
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
    const a = await post("optimize", d, control.signal);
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
    <form id="charimport"><label>Character URL<input id="char-url" placeholder="d2r-reimagined.com/characters/…" aria-label="Character URL or id"></label><button>Import character</button></form>
    <p id="char-report" aria-live="polite"></p>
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
  if (eq.rolls) text += " · rolls " + Object.entries(eq.rolls).map(([k, v]) => `${k}=${v}`).join(", ");
  return text;
};
function withAssumptions(draft, source) {
  const copy = structuredClone(draft);
  for (const k of ["difficulty", "monster", "enemyResist", "sundered", "versus", "objective"]) {
    if (source[k] === undefined) delete copy[k];
    else copy[k] = structuredClone(source[k]);
  }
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
        const answer = await post("inspect", draft);
        return { draft, result: answer.result ?? null, error: answer.error ?? answer.conflict ?? null };
      } catch (e) {
        return { draft, result: null, error: e.message };
      }
    };
    const [sideA, sideB] = await Promise.all([inspectSide(drafts.a), inspectSide(drafts.b)]);
    if (!current()) return;
    const { rows, errors } = buildComparison(sideA, sideB, {
      diffOnly,
      gearLabels: Object.fromEntries(slots.map((s) => [s, gearLabelFor(s)])),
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
async function init() {
  lib = new Library(indexedDBBackend());
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel("horadric-engine");
    channel.onmessage = async (e) => {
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
}
$("optimize").onclick = optimize;
$("undo").onclick = undoStep;
$("redo").onclick = redoStep;
$("reset").onclick = () => { void newBuild(); };
$("builds").onclick = () => { void showLibrary(); };
$("compare").onclick = () => { void compareBuilds(); };
$("close").onclick = () => $("modal").close();
$("modal").onclose = () => {
  preview = null;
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
});
document.querySelector('[data-view="skills"]').setAttribute("aria-pressed", "true");
void init();

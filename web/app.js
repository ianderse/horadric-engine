import { icon, glyph } from "./art.js";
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
let d = {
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
};
let cat,
  tab,
  selected = d.skill,
  version = 0,
  timer,
  search,
  preview,
  undo,
  result,
  reservation,
  conflict,
  manualError;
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
  <div class="prereqs">${s.requires.length ? "Requires " + s.requires.map((id) => `<button data-jump="${esc(id)}" class="${d.ranks[id] ? "" : "bad"}">${esc(showName(id))}</button>`).join(" · ") : "No prerequisites"}${s.unlock > d.level ? " · Unlocks at level " + s.unlock : ""}</div>`;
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
  $("undo").disabled = !undo;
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
  const map = field === "rank" ? d.ranks : d.keep;
  const value = Math.min(skill(selected).max, Math.max(0, Math.trunc(n)));
  if (value) map[selected] = value;
  else delete map[selected];
  $(field).value = value;
  refresh(false, true);
}
function open(title, html) {
  $("title").textContent = title;
  $("content").innerHTML = html;
  $("modal").showModal();
  $("content").scrollTop = 0;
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
  let serial = 0;
  function select(y) {
    $("current").innerHTML =
      `<div class="line"><strong>${esc(y?.name || "Empty")}</strong><button id="remove">Remove</button></div>` +
      (y
        ? details(y) +
          (y.sockets
            ? `<label>All ${y.sockets} sockets<select id="filler"><option value="">Leave empty</option>${cat.fillers.map((f) => `<option value="${esc(f.code)}" ${x === y && d.equipment[slot]?.filler === f.code ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>`
            : "") +
          '<p id="delta"></p><button class="gold" id="equip">Equip</button>'
        : "");
    $("remove").onclick = () => {
      delete d.equipment[slot];
      $("modal").close();
      refresh();
    };
    if (!y) return;
    const choice = () => ({
      id: y.id,
      base: y.base,
      ...($("filler")?.value ? { filler: $("filler").value } : {}),
    });
    $("equip").onclick = () => {
      d.equipment[slot] = choice();
      $("modal").close();
      refresh();
    };
    async function delta() {
      const id = ++serial,
        el = $("delta");
      if (!result) return;
      try {
        const a = await post("inspect", { ...d, equipment: { ...d.equipment, [slot]: choice() } });
        if (id !== serial || !el.isConnected) return;
        if (!a.result) {
          el.textContent = a.error;
          return;
        }
        const signed = (n) => (n > 0 ? "+" : "") + fmt(n);
        const changes = Object.entries(a.result.sheet).filter(([k, v]) => v !== result.sheet[k]);
        el.textContent =
          [
            ...a.result.unmet,
            ...(value(a.result) !== value(result)
              ? [(d.objective === "hit" ? "Per hit " : "DPS ") + signed(value(a.result) - value(result))]
              : []),
            ...changes.map(([k, v]) => (labels[k] || title(k)) + " " + signed(v - result.sheet[k])),
          ].join(" · ") || "No change to the sheet.";
      } catch (e) {
        el.textContent = e.message;
      }
    }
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
        $("equip").focus();
      }
    };
  }
  select(x);
  filter();
  $("query").oninput = filter;
  $("query").focus();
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
    d = next;
    refresh(true);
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
    undo = structuredClone(d);
    d = a.next;
    $("modal").close();
    refresh();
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
$("optimize").onclick = optimize;
$("undo").onclick = () => {
  if (undo) {
    d = undo;
    undo = null;
    selected = d.skill;
    refresh(true);
  }
};
$("reset").onclick = () => {
  if (confirm("Start an empty build? You can undo this.")) {
    undo = structuredClone(d);
    d = blank(d.class);
    selected = "";
    refresh(true);
  }
};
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
    undo = structuredClone(d);
    d = blank(value);
    selected = "";
  } else if (id === "primary") {
    d.skill = value;
    selected = value;
  } else if (id === "level") d.level = Math.max(1, Math.min(99, Math.trunc(+value)));
  else d[id] = value;
  refresh(id === "class" || id === "level");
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
    d.locks = d.locks.includes(a.lock) ? d.locks.filter((x) => x !== a.lock) : [...d.locks, a.lock];
    refresh();
  }
  if (a.tab) choose(cat.skills.find((x) => x.tab === a.tab).id);
  if (a.skill || a.jump) {
    if (a.jump) document.querySelector('button[data-view="skills"]').click();
    choose(a.skill || a.jump);
  }
  if (a.step) rank(a.field, +$(a.field).value + Number(a.step));
  if (b.id === "make") {
    d.skill = selected;
    refresh();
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
refresh(true);

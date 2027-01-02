import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { chromium } from "playwright-core";

let browser, server, url;
before(async () => {
  server = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  for await (const line of createInterface({ input: server.stdout })) {
    url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url) break;
  }
  assert.ok(url);
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
});
let server2, url2;
/** A second planner on its own port, standing in for another player's machine. */
async function secondPlanner() {
  if (url2) return url2;
  server2 = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  for await (const line of createInterface({ input: server2.stdout })) {
    url2 = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url2) break;
  }
  assert.ok(url2, "a second planner should start");
  return url2;
}

after(async () => {
  server?.kill();
  server2?.kill();
  await browser?.close();
});

// A page load has to score the active build from a cold planner process,
// which is slower than any later round trip: readiness waits after a load or
// reload get their own budget rather than the 5 s action default.
const LOAD_BUDGET = 25000;

async function session(t, mobile = false) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
  const errors = [];
  ctx.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  ctx.setDefaultTimeout(5000);
  const p = await ctx.newPage();
  await p.goto(url);
  // The first score needs the planner process cold-started and the default
  // build scored, which is slower than every later round trip: the readiness
  // wait gets its own budget instead of the 5 s action default.
  await p.locator("#damage").filter({ hasText: "212.9" }).waitFor({ timeout: LOAD_BUDGET });
  return p;
}

async function upload(p, doc) {
  await p.setInputFiles("#import-file", {
    name: "build.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)),
  });
  await p.locator("#modal").waitFor({ state: "hidden" });
}
async function install(p, overrides) {
  await p.click("#builds");
  await upload(p, { format: "horadric-build", version: 2, name: "Fixture", draft: {
    class: "Sorceress", level: 80, difficulty: "normal", questsDone: true, spareStats: "vitality",
    objective: "hit", roll: "avg", skill: "Fire Ball", ranks: { "Fire Ball": 1, "Fire Bolt": 1 },
    equipment: {}, locks: [], ...overrides,
  } });
  await p.locator("#columns:not([inert])").waitFor();
}

test("a stale tab can export its edits and recover via Save as before importing", async t => {
  const p = await session(t);
  const edit = async (page, rank, state) => {
    await page.fill("#rank", String(rank));
    await page.press("#rank", "Tab");
    await page.locator("#savestate").filter({ hasText: state }).waitFor();
  };
  await edit(p, 13, "Saved");
  const other = await p.context().newPage();
  await other.goto(url);
  await other.waitForSelector("#rank");
  await edit(other, 14, "Saved");
  await edit(p, 15, "Save conflict");
  await p.click("#builds");
  const file = p.waitForEvent("download");
  await p.click(".active [data-export]");
  const doc = JSON.parse(await readFile(await (await file).path(), "utf8"));
  assert.equal(doc.draft.ranks["Fire Ball"], 15);
  doc.draft.ranks["Fire Ball"] = 9;
  await upload(p, doc);
  assert.equal(await p.inputValue("#rank"), "15");
  await p.click("#builds");
  assert.equal(await p.locator(".library-row").count(), 1);
  await p.fill("#saveas input", "Recovered");
  await p.click("#saveas button");
  await p.waitForSelector("#modal", { state: "hidden" });
  await p.reload();
  assert.equal(await p.inputValue("#rank"), "15");
  await p.click("#builds");
  await p.click("[data-open]:enabled");
  await p.waitForSelector("#modal", { state: "hidden" });
  await p.waitForSelector("#columns:not([inert])");
  assert.equal(await p.inputValue("#rank"), "14");
});

for (const mobile of [false, true]) test(`equipment and comparison dialogs at ${mobile ? "phone" : "desktop"} width`, async t => {
  const p = await session(t, mobile);
  const click = selector => mobile ? p.tap(selector) : p.click(selector);
  if (mobile) await click('button[data-view="gear"]');
  const armor = { id: "unique:Spirit Forge", base: "xng", fillers: ["r09", null] };
  await install(p, { equipment: { armor }, inventory: { items: ["Spirit Forge"], runes: ["Ort"] } });
  await click("[data-slot=armor]");
  await click("#details");
  await p.selectOption('[data-socket="1"]', "r09");
  await p.locator("#detail-delta").filter({ hasText: "Insufficient inventory" }).waitFor();
  assert.ok(await p.isDisabled("#detail-equip"));
  await click("#close");
  await click("[data-slot=armor]");
  await p.selectOption("#filler", "r07");
  await p.locator("#delta").filter({ hasText: "Insufficient inventory" }).waitFor();
  assert.ok(await p.isDisabled("#equip"));
  await click("#close");
  await install(p, {});
  for (const [slot, name] of [["armor", "Sigon's Shelter"], ["helm", "Sigon's Visor"], ["armor", "Spirit Forge"]]) {
    await click(`[data-slot=${slot}]`);
    await p.fill("#query", name);
    await click(".match");
    await click("#details");
    if (name === "Spirit Forge") {
      await p.locator("#detail-delta").filter({ hasText: /Lost Sigon.*2 pieces/ }).waitFor();
      await click("#close");
    } else await click("#detail-equip");
  }
  const ring1 = { id: "unique:Ring of Engagement", base: "rin" };
  for (const roll of ["min", "max"]) await install(p, { equipment: { ring1 }, roll });
  await click("#compare");
  await click("#cmp-diff");
  await click("#cmp-diff");
  await click('[data-cmp-side=b][data-cmp-detail=ring1]');
  const life = p.locator('[data-roll="2:hp"]');
  assert.equal(await life.inputValue(), "10");
  assert.ok(await life.isDisabled());
});

const buildDoc = (name, overrides = {}) => ({
  format: "horadric-build", version: 2, name,
  draft: {
    class: "Sorceress", level: 30, difficulty: "normal", questsDone: true,
    spareStats: "vitality", roll: "avg", objective: "hit", constraints: {},
    skill: "Fire Ball", ranks: { "Fire Ball": 1, "Fire Bolt": 1 },
    equipment: {}, locks: [], ...overrides,
  },
});

test("stale shared stash editor cannot overwrite another tab's saved resources", async t => {
  const a = await session(t);
  const b = await a.context().newPage();
  await b.goto(url);
  await b.locator("#damage").waitFor();
  await a.click("#stash");
  await b.click("#stash");
  await a.fill('[data-rune="r09"]', "2");
  await a.click("#stash-save");
  // Top-level tests in one file share the process, so the tab that must lose the
  // race still gets a fair budget: the assertion is the conflict, not the clock.
  await a.locator("#stash-msg").filter({ hasText: /Saved/ }).waitFor({ timeout: 20000 });
  await b.fill('[data-rune="r12"]', "2");
  await b.click("#stash-save");
  await b.locator("#stash-msg").filter({ hasText: /Save failed/ }).waitFor({ timeout: 20000 });
  await b.reload();
  await b.click("#stash");
  assert.equal(await b.inputValue('[data-rune="r09"]'), "2");
  assert.equal(await b.inputValue('[data-rune="r12"]'), "0");
});

test("shared stash optimization applies and reloads without persisting its request snapshot", async t => {
  const p = await session(t);
  await p.click("#stash");
  await p.selectOption("#add-item-sel", "unique:Magefist|tgl");
  await p.click("#add-item button");
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: /Saved/ }).waitFor();
  await p.click("#close");
  await p.click("#builds");
  await upload(p, buildDoc("Stash build", { ownership: "stash" }));
  await p.click("#optimize");
  await p.locator("#apply").waitFor({ state: "visible", timeout: 30000 });
  await p.click("#apply");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  const before = await p.locator('[data-slot="gloves"]').getAttribute("aria-label");
  assert.match(before, /Magefist/);
  await p.reload();
  await p.locator('[data-slot="gloves"][aria-label*="Magefist"]').waitFor();
  assert.match(await p.locator('[data-slot="gloves"]').getAttribute("aria-label"), /Magefist/);
  assert.equal(await p.locator("#savestate").innerText(), "Saved");
});

test("target comparison normalizes full encounter assumptions and preserves both sources", async t => {
  const p = await session(t);
  const aTarget = { kind: "average", difficulty: "normal", enemyResist: { all: 50 } };
  const bTarget = { kind: "average", difficulty: "normal", enemyResist: { all: 0 } };
  await p.click("#builds");
  await upload(p, buildDoc("High resistance", { target: aTarget }));
  await p.click("#builds");
  await upload(p, buildDoc("No resistance", { target: bTarget }));
  await p.click("#compare");
  await p.locator("#cmp-body").filter({ hasText: "Average damage per hit" }).waitFor();
  const sourceIds = await p.evaluate(() => [document.querySelector("#cmp-a").value, document.querySelector("#cmp-b").value]);
  const saved = await p.evaluate(async ids => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    return Promise.all(ids.map(id => lib.load(id)));
  }, sourceIds);
  assert.match(await p.locator("#cmp-body").innerText(), /Assumptions differ/);
  await p.selectOption("#cmp-mode", "a");
  await p.locator("#cmp-body").filter({ hasText: "Average damage per hit" }).waitFor();
  assert.doesNotMatch(await p.locator("#cmp-body").innerText(), /Assumptions differ/);
  const after = await p.evaluate(async ids => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    return Promise.all(ids.map(id => lib.load(id)));
  }, sourceIds);
  assert.deepEqual(after.map(x => [x.id, x.revision, x.document.draft.target]), saved.map(x => [x.id, x.revision, x.document.draft.target]));
});

test("FCR and recovery what-if controls update their own tiers without changing the build", async t => {
  const p = await session(t, true);
  const timing = { stat: "fcr", source: "test profile", breakpoints: [{ minimum: 0, frames: 13 }, { minimum: 105, frames: 8 }] };
  const recovery = { source: "test recovery", breakpoints: [{ minimum: 0, frames: 10 }, { minimum: 20, frames: 8 }] };
  await p.click("#builds");
  await upload(p, buildDoc("Measured profile", { timing, recovery }));
  await p.locator('[data-view="sheet"]').click();
  // Import closes the dialog before /inspect repaints the sheet. Wait for
  // the final controls so that repaint cannot replace the edited inputs.
  await p.locator('#stats:not([aria-busy="true"])').waitFor({ state: "attached" });
  await p.fill("#whatif-fcr", "105");
  await p.fill("#whatif-fhr", "20");
  await p.locator("#whatif-fcr-out").filter({ hasText: "105% → 8 frames" }).waitFor();
  await p.locator("#whatif-fhr-out").filter({ hasText: "20% → 8 frames" }).waitFor();
  assert.equal(await p.locator("#savestate").innerText(), "Saved");
  await p.click("#builds");
  await p.locator("#modal").waitFor({ state: "visible" });
  const stored = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return new Library(indexedDBBackend()).loadActive();
  });
  assert.deepEqual(stored.document.draft.timing, timing);
  assert.deepEqual(stored.document.draft.recovery, recovery);
});

test("DPS upgrade endpoint returns finite measured gains", async t => {
  const p = await session(t);
  const response = await p.evaluate(async () => fetch("/upgrades", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ draft: {
      class: "Sorceress", level: 30, difficulty: "normal", questsDone: true,
      spareStats: "vitality", roll: "avg", objective: "dps", constraints: {},
      skill: "Fire Ball", ranks: { "Fire Ball": 12, "Fire Bolt": 6 }, keep: {},
      equipment: {}, locks: [], extraStats: { item_fastercastrate: 100 },
      timing: { stat: "fcr", breakpoints: [{ minimum: 0, frames: 13 }, { minimum: 100, frames: 12 }, { minimum: 120, frames: 11 }] },
      inventory: { items: ["Magefist"] },
    }, slots: ["gloves"], source: "owned" }),
  }).then(r => r.json()));
  assert.equal(response.error, undefined);
  assert.ok(Number.isFinite(response.before));
  assert.ok(response.recommendations.length > 0);
  for (const rec of response.recommendations) {
    assert.ok(Number.isFinite(rec.after));
    assert.ok(Number.isFinite(rec.gain));
    assert.ok(Number.isFinite(rec.percent));
  }
});


test("recovery-only profile remains editable and a stronger FHR floor is preserved", async t => {
  const p = await session(t, true);
  const recovery = { source: "measured recovery", breakpoints: [{ minimum: 0, frames: 12 }, { minimum: 20, frames: 10 }, { minimum: 60, frames: 8 }] };
  await p.click("#builds");
  await upload(p, buildDoc("Recovery only", {
    recovery,
    constraints: { fhr: 50 },
    extraStats: { item_fastergethitrate: 50 },
  }));
  await p.locator('[data-view="sheet"]').click();
  await p.locator("#whatif-fhr").waitFor();
  assert.equal(await p.locator("#whatif-fcr").count(), 0);
  await p.fill("#whatif-fhr", "20");
  await p.locator("#whatif-fhr-out").filter({ hasText: "20% → 10 frames" }).waitFor();
  await p.locator('[data-set-tier="fhr"]').waitFor({ state: "visible" });
  await p.click('[data-set-tier="fhr"]');
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  const saved = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return new Library(indexedDBBackend()).loadActive();
  });
  assert.equal(saved.document.draft.constraints.fhr, 60);
  assert.deepEqual(saved.document.draft.recovery, recovery);
  assert.equal(saved.document.draft.timing, undefined);
});


test("owned DPS upgrade UI searches, prices, applies and reloads exact equipment", async t => {
  const p = await session(t);
  await p.click("#builds");
  await upload(p, buildDoc("DPS upgrade", {
    objective: "dps",
    ranks: { "Fire Ball": 12, "Fire Bolt": 6 }, keep: {},
    extraStats: { item_fastercastrate: 100 },
    timing: { stat: "fcr", source: "test profile", breakpoints: [{ minimum: 0, frames: 13 }, { minimum: 100, frames: 12 }, { minimum: 120, frames: 11 }] },
    ownership: "private", inventory: { items: ["Magefist"] },
  }));
  await p.click("#upgrades");
  await p.selectOption("#upg-source", "owned");
  await p.selectOption("#upg-slot", "gloves");
  await p.fill("#upg-prices", '{"Magefist":5}');
  await p.fill("#upg-budget", "5");
  await p.locator("#upg-search").click();
  await p.locator("tr").filter({ hasText: "Magefist" }).waitFor({ state: "visible", timeout: 30000 });
  const row = p.locator("tr").filter({ hasText: "Magefist" });
  assert.match(await row.innerText(), /owned.*5/i);
  await row.locator("[data-apply]").click();
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  assert.match(await p.locator('[data-slot="gloves"]').getAttribute("aria-label"), /Magefist/);
  await p.reload();
  await p.waitForFunction(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const active = await new Library(indexedDBBackend()).loadActive();
    return active?.document?.draft?.equipment?.gloves?.id?.includes("Magefist");
  });
  assert.match(await p.locator('[data-slot="gloves"]').getAttribute("aria-label"), /Magefist/);
});

test("stash editing preserves a ring roll and checks actual Lore ingredients", async t => {
  const p = await session(t);
  await install(p, {});
  await p.click("#stash");
  await p.selectOption("#add-item-sel", "unique:Ring of Engagement|rin");
  await p.click("#add-item button");
  await p.click("[data-edit-copy]");
  await p.fill('[data-roll="2:hp"]', "10");
  await p.click("#detail-equip");
  await p.locator("#stash-copies").filter({ hasText: '"2:hp":10' }).waitFor();
  await p.fill('[data-rune="r09"]', "1");
  await p.fill('[data-rune="r12"]', "1");
  await p.selectOption("#craft-word", "Lore");
  await p.click("#craft-check button");
  await p.locator("#craft-result").filter({ hasText: "compatible 2-socket base" }).waitFor();
  await p.fill("#add-base-code", "cap");
  await p.fill("#add-base-sockets", "2");
  await p.click("#add-base button");
  await p.selectOption("#craft-word", "Lore");
  await p.click("#craft-check button");
  await p.locator("#craft-result").filter({ hasText: "Craftable on cap" }).waitFor();
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: /Saved/ }).waitFor();
  await p.reload();
  await p.click("#stash");
  await p.locator("#stash-copies").filter({ hasText: '"2:hp":10' }).waitFor();
  assert.equal(await p.inputValue('[data-rune="r09"]'), "1");
});

test("a changed stash blocks Apply even before a notification arrives", async t => {
  const p = await session(t);
  await p.click("#builds");
  await upload(p, buildDoc("Stale search", { ownership: "stash" }));
  await p.click("#optimize");
  await p.locator("#apply").waitFor({ timeout: 30000 });
  await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    const current = await lib.loadStash();
    await lib.saveStash({ ...current, runes: { Ort: 1 } }, current.revision);
  });
  await p.click("#apply");
  await p.locator("#status").filter({ hasText: "shared stash changed" }).waitFor();
  const saved = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return new Library(indexedDBBackend()).loadActive();
  });
  assert.equal(saved.document.draft.ranks["Fire Ball"], 1);
});

for (const mobile of [false, true]) test(`charm copies, board editing and search honesty at ${mobile ? "phone" : "desktop"} width`, async t => {
  const p = await session(t, mobile);
  const click = (s) => (mobile ? p.tap(s) : p.click(s));
  const cell = (x, y) => `[data-cell="${x},${y}"]`;
  await install(p);
  await p.waitForFunction(() => !document.getElementById("damage").textContent.includes("—"));
  const baseline = await p.textContent("#damage");
  assert.match(baseline, /^\d/);

  // Two owned copies: one real table charm, one plain base with declared values.
  await click("#stash");
  await p.selectOption("#add-charm-sel", "Gheed's Fortune|cm3");
  await click("#add-charm button");
  await p.selectOption("#add-charm-sel", "Large Charm|cm2");
  await click("#add-charm button");
  // A second copy of the same base, so identity rather than the base decides what is placed.
  await p.selectOption("#add-charm-sel", "Grand Charm|cm3");
  await click("#add-charm button");
  const [gheed, large, grand] = await p.$$eval("#stash-copies button[data-edit-copy]", (b) => b.map((x) => x.dataset.editCopy));
  assert.ok(gheed && large && grand && gheed !== grand);

  // Rolls are checked against the table range before they can be saved.
  await p.click(`#stash-copies button[data-edit-copy="${gheed}"]`);
  await p.fill('input[data-prop="1:mag%"]', "80");
  await click("#charm-copy-save");
  await p.locator("#charm-copy-msg").filter({ hasText: "between 50 and 75" }).waitFor();
  await p.fill('input[data-prop="1:mag%"]', "75");
  await click("#charm-copy-save");
  await p.locator("#stash-msg").filter({ hasText: "Save stash to keep" }).waitFor();
  await p.locator("#stash-copies").filter({ hasText: "1:mag%\":75" }).waitFor();

  // A charm with no table counterpart carries the player's own values, labelled as such.
  await p.click(`#stash-copies button[data-edit-copy="${large}"]`);
  await p.locator("#charm-declared").waitFor();
  await click("#charm-add-declared");
  await p.fill('#charm-declared input[data-stat="0"]', "strength");
  await p.fill('#charm-declared input[data-min="0"]', "20");
  await p.fill('#charm-declared input[data-max="0"]', "20");
  await click("#charm-copy-save");
  await p.locator("#stash-copies").filter({ hasText: "declared properties" }).waitFor();
  await click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: "Saved (revision" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.reload();
  await p.locator("#damage").filter({ hasText: baseline }).waitFor({ timeout: LOAD_BUDGET });
  await click("#stash");
  await p.locator("#stash-copies").filter({ hasText: "Gheed's Fortune" }).waitFor();
  await p.locator("#stash-copies").filter({ hasText: "1:mag%\":75" }).waitFor();

  // The board itself: footprints, collisions, reservations, locks, moves.
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  assert.equal(await p.locator("#charm-grid [role='row']").count(), 8);
  assert.equal(await p.locator('#charm-grid [role="row"]:first-child button').count(), 10);
  await p.locator("#charm-report").filter({ hasText: "No charm activation region" }).waitFor();

  // The same operations without a pointer: arrows walk the board, Enter places, Delete removes.
  await p.selectOption("#charm-pick", grand);
  await p.locator(cell(0, 0)).focus();
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.locator(cell(2, 3)).filter({ hasText: "│" }).waitFor();
  await p.locator(`[data-cell="2,3"][aria-label*="Grand"]`).waitFor();
  await p.locator(cell(2, 1)).focus();
  await p.keyboard.press("Delete");
  await p.locator("#charm-list").filter({ hasText: "No placements yet." }).waitFor();

  await p.selectOption("#charm-pick", gheed);
  await click(cell(2, 5));
  // The footprint spans three cells; the tail cells belong to the same charm.
  await p.locator(cell(2, 7)).filter({ hasText: "│" }).waitFor();
  await p.locator(`[data-cell="2,7"][aria-label*="Gheed"]`).waitFor();
  await p.locator(`[data-cell="3,5"]`).filter({ hasText: "" }).first().waitFor();
  assert.match(await p.getAttribute("[data-cell=\"2,6\"]", "aria-label"), /Gheed/);
  assert.match(await p.getAttribute("[data-cell=\"3,6\"]", "aria-label"), /empty/);
  await p.selectOption("#charm-pick", large);
  await click(cell(2, 6));
  await p.locator("#charm-msg").filter({ hasText: /occupies 2,6/ }).waitFor();
  await click(cell(2, 7));
  await p.locator("#charm-msg").filter({ hasText: "would leave the 10×8 board" }).waitFor();

  await p.check("#charm-reserve");
  await click(cell(0, 0));
  await p.locator(cell(0, 0)).filter({ hasText: "▨" }).waitFor();
  await p.uncheck("#charm-reserve");
  await p.selectOption("#charm-pick", large);
  await click(cell(0, 0));
  await p.locator("#charm-msg").filter({ hasText: "is reserved" }).waitFor();
  await p.check("#charm-reserve");
  await click(cell(0, 0));
  await p.locator(`[data-cell="0,0"][aria-label*="empty"]`).waitFor();
  await p.uncheck("#charm-reserve");

  await p.locator(`#charm-list button[data-lock="${gheed}"]`).waitFor();
  await click(`#charm-list button[data-lock="${gheed}"]`);
  await p.locator(`#charm-list button[data-lock="${gheed}"][aria-pressed="true"]`).waitFor();
  await p.selectOption("#charm-pick", large);
  await click(cell(0, 4));
  await p.locator(`#charm-list button[data-move="${large}"]`).waitFor();
  await click(`#charm-list button[data-move="${large}"]`);
  await click(cell(0, 7));
  await p.locator("#charm-msg").filter({ hasText: "would leave the 10×8 board" }).waitFor();
  await click(cell(0, 3));
  await p.locator("#charm-list").filter({ hasText: "0,3" }).waitFor();
  await p.locator("#charm-list").filter({ hasText: "2,5" }).waitFor();
  await p.selectOption("#charm-pick", grand);
  await click(cell(5, 0));
  await p.locator(cell(5, 2)).filter({ hasText: "│" }).waitFor();

  // A manual layout applies even while nothing can be scored, and scoring is
  // untouched because no activation region is verified for this revision.
  await click("#charm-apply");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#status").filter({ hasText: "Charm layout applied" }).waitFor();
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  // The saved build records the exact values that were accepted for each charm.
  const savedCharms = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return (await new Library(indexedDBBackend()).loadActive())?.document?.draft?.charms;
  });
  assert.equal(savedCharms.placements.length, 3);
  assert.ok(savedCharms.placements.every((p) => p.snapshot?.code === p.code));
  assert.deepEqual(savedCharms.placements.find((p) => p.copyId === gheed).snapshot.mods, [
    { stat: "item_magicbonus", min: 75, max: 75 },
    { stat: "item_goldbonus", min: 100, max: 200 },
    { stat: "item_reducedprices", min: 5, max: 10 },
  ]);
  // Undo and redo restore the whole board change, nothing else.
  await click("#undo");
  await p.locator("#columns:not([inert])").waitFor();
  await click("#charms");
  await p.locator("#charm-list").filter({ hasText: "No placements yet." }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await click("#redo");
  await p.locator("#columns:not([inert])").waitFor();
  await click("#charms");
  await p.locator("#charm-list").filter({ hasText: "values accepted at apply" }).waitFor();
  await p.locator("#charm-list").filter({ hasText: "locked" }).waitFor();

  // Nothing is scorable at this data revision, so the search must say that
  // rather than imply it compared boards — and the player's board stays applicable.
  await click("#charm-search");
  await p.locator("#content").filter({ hasText: "Searching would prove nothing yet" }).waitFor();
  assert.ok(await p.isEnabled("#charm-apply"));
  assert.match(await p.locator("#charm-search").textContent(), /Search better layout/);
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });

  // The accepted board and its values survive a reload, and still score nothing.
  await p.reload();
  await p.locator("#damage").filter({ hasText: baseline }).waitFor({ timeout: LOAD_BUDGET });
  await click("#charms");
  await p.locator("#charm-list").filter({ hasText: "values accepted at apply" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
  assert.equal(await p.textContent("#damage"), baseline);

  // If the shared stash moves underneath the board, Apply refuses and the board is untouched.
  await click("#charms");
  await p.locator("#charm-list").filter({ hasText: "values accepted at apply" }).waitFor();
  await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    const current = await lib.loadStash();
    await lib.saveStash({ ...current, runes: { Ort: 1 } }, current.revision);
  });
  await click("#charm-apply");
  await p.locator("#charm-msg").filter({ hasText: "shared stash changed" }).waitFor();
  assert.equal((await p.locator("#charm-list .library-row").count()), 3);
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });

  // Selling an owned copy keeps the build's accepted board and values, and names
  // the loss instead of quietly dropping the charm.
  await p.on("dialog", (d) => d.accept());
  await click("#stash");
  await p.click(`#stash-copies button[data-remove="${grand}"]`);
  await p.locator("#stash-copies").filter({ hasText: "Grand Charm" }).waitFor({ state: "hidden" });
  await click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: "Saved (revision" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await click("#charms");
  await p.locator("#charm-list").filter({ hasText: "no longer in the stash" }).waitFor();
  await p.locator("#charm-report").filter({ hasText: "no longer in the stash" }).waitFor();
  assert.equal(await p.locator("#charm-list .library-row").count(), 3);
  await p.locator("#charm-list").filter({ hasText: "values accepted at apply" }).waitFor();
});

for (const mobile of [false, true]) test(`hireling gear is staged, verified, undone and reloaded at ${mobile ? "phone" : "desktop"} width`, async t => {
  const p = await session(t, mobile);
  const click = (s) => (mobile ? p.tap(s) : p.click(s));
  const sheetText = async () => await p.locator("#sheet").textContent();

  // A level 80 hero, so the stash picker lists the high-level uniques the hireling will wear.
  await p.click("#builds");
  await upload(p, buildDoc("Hireling build", { ownership: "stash", level: 80 }));
  await p.locator("#columns:not([inert])").waitFor();
  await p.waitForFunction(() => !document.getElementById("damage").textContent.includes("—"));
  const baseline = await p.textContent("#damage");
  assert.match(baseline, /^\d/);

  // Two copies of one axe, a helm with an editable roll, and an orb: a sorceress
  // item the tables reserve to her class, so the hireling must be told no.
  await p.click("#stash");
  for (const code of ["unique:The Gnasher|hax", "unique:The Gnasher|hax", "unique:Tarnhelm|skp", "unique:The Oculus|oba"]) {
    await p.selectOption("#add-item-sel", code);
    await click("#add-item button");
  }
  await p.locator("#stash-copies .library-row").filter({ hasText: "Tarnhelm" }).locator("[data-edit-copy]").click();
  await p.fill('[data-roll="2:mag%"]', "50");
  await click("#detail-equip");
  await p.locator("#stash-copies").filter({ hasText: '"2:mag%":50' }).waitFor();
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: /Saved/ }).waitFor();
  await p.click("#close");

  await click("#mercenary");
  await p.locator("#merc-body").filter({ hasText: "Attributes at level" }).waitFor();
  await p.locator("#merc-body").getByText("What the tables say").waitFor();

  // An item type reserved to one hero class is offered with its reason and cannot be chosen.
  await click('[data-act="choose"][data-slot="weapon"]');
  await p.fill("#merc-query", "Oculus");
  const orb = p.locator("#merc-matches [data-row]").filter({ hasText: "The Oculus" }).first();
  await orb.waitFor();
  assert.match(await orb.textContent(), /reserved to Sorceress/);
  assert.ok(await orb.locator('button[data-act="pick"]').isDisabled());

  // Copies of the same item are distinct choices, and a copy the hero wears is unavailable.
  await p.fill("#merc-query", "Gnasher");
  await p.locator("#merc-matches [data-row]").filter({ hasText: "copy 2" }).first().locator('button[data-act="pick"]').click();
  await p.locator("#merc-props").waitFor();
  await click("#merc-keep");
  await p.locator('#merc-body fieldset[data-slot="weapon"]').filter({ hasText: "The Gnasher" }).waitFor();
  await p.locator('#merc-body fieldset[data-slot="weapon"]').filter({ hasText: "copy 2" }).waitFor();

  // A staged roll cannot silently change the owned copy.
  await click('[data-act="choose"][data-slot="helm"]');
  await p.fill("#merc-query", "Tarnhelm");
  await p.locator("#merc-matches [data-row]").first().locator('button[data-act="pick"]').click();
  await p.locator("#merc-props").waitFor();
  assert.equal(await p.inputValue('input[data-roll="2:mag%"]'), "50");
  await p.fill('input[data-roll="2:mag%"]', "49");
  await click("#merc-keep");
  await p.locator('#merc-body fieldset[data-slot="helm"]').filter({ hasText: "2:mag% 49" }).waitFor();
  await click("#merc-hire");
  await p.locator("#merc-msg").filter({ hasText: "copy or rolls" }).waitFor();
  assert.equal(await p.locator("#modal").evaluate(m => m.open), true);
  await click('[data-act="edit"][data-slot="helm"]');
  await p.fill('input[data-roll="2:mag%"]', "50");
  await click("#merc-keep");
  await p.locator('#merc-body fieldset[data-slot="helm"]').filter({ hasText: "2:mag% 50" }).waitFor();

  // Nothing is committed until Hire.
  assert.equal(await p.textContent("#damage"), baseline);
  assert.doesNotMatch(await sheetText(), /Carrying: Weapon The Gnasher/);
  await click("#merc-hire");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  await p.locator("#sheet").filter({ hasText: "Carrying: Weapon The Gnasher" }).waitFor({ state: "attached" });
  // The copy is named the way the stash editor names it, not by its uuid.
  assert.match(await sheetText(), /The Gnasher \(owned copy 2\)/);
  // Tarnhelm's +1 to all skills and the axe's damage belong to the hireling only.
  assert.equal(await p.textContent("#damage"), baseline);
  assert.match(await sheetText(), /hero-affecting auras|No hero-affecting auras/);

  await p.reload();
  await p.locator("#sheet").filter({ hasText: "Carrying: Weapon The Gnasher" }).waitFor({ state: "attached" });
  assert.equal(await p.textContent("#damage"), baseline);
  assert.equal(await p.locator("#savestate").innerText(), "Saved");
  // The dialog reopens on the saved values, not on defaults.
  await click("#mercenary");
  await p.locator('#merc-body fieldset[data-slot="helm"]').filter({ hasText: "2:mag% 50" }).waitFor();
  await click("#close");
  await p.locator("#modal").waitFor({ state: "hidden" });

  // The hireling's copy is not also available to the hero.
  if (mobile) await click('button[data-view="gear"]');
  await click('[data-slot="weapon"]');
  await p.fill("#query", "Gnasher");
  await p.locator(".match").filter({ hasText: "Owned #2" }).first().click();
  await p.locator("#delta").filter({ hasText: /Invalid item or base for weapon|Insufficient inventory/ }).waitFor();
  assert.ok(await p.isDisabled("#equip"));
  await click("#close");

  // The effect comparison is a read-only question, and Undo takes the whole decision back.
  await click("#mercenary");
  await p.locator("#merc-body").filter({ hasText: "The Gnasher" }).waitFor();
  await click("#merc-preview");
  await p.locator("#merc-preview-out").filter({ hasText: "with hireling effects" }).waitFor();
  assert.match(await p.textContent("#merc-preview-out"), /not changed by this comparison/);
  assert.equal(await p.textContent("#damage"), baseline);
  assert.equal(await p.locator("#savestate").innerText(), "Saved", "a comparison must not mark the build dirty");

  // Changing variant reviews the staged gear against the new hireling and refuses to commit it.
  await p.selectOption("#merc-variant", "Barbarian|2hs-Normal|5|1");
  await p.locator('#merc-body fieldset[data-slot="weapon"]').filter({ hasText: "requires a two-handed weapon" }).waitFor();
  await click("#merc-hire");
  await p.locator("#merc-msg").filter({ hasText: "requires a two-handed weapon" }).waitFor();
  assert.ok(await p.locator("#modal").evaluate((m) => m.open), "an illegal outfit cannot be committed");
  // Back to the hireling the gear was chosen for; closing discards the unstaged detour.
  await p.selectOption("#merc-variant", "Barbarian|1hs-Hell|5|3");
  const weaponRow = p.locator('#merc-body fieldset[data-slot="weapon"]');
  await weaponRow.filter({ hasText: "one-handed weapon required" }).waitFor();
  await p.waitForFunction(() => !document.querySelector('#merc-body fieldset[data-slot="weapon"]').textContent.includes("requires a two-handed weapon"));
  assert.match(await weaponRow.textContent(), /The Gnasher/);
  await click("#close");
  await p.locator("#modal").waitFor({ state: "hidden" });
  assert.equal(await p.textContent("#damage"), baseline);
  assert.match(await sheetText(), /Mercenary · Barbarian 1hs-Hell · level 75/);

  // The same hireling's effects can be switched off, and the sheet says so.
  await click("#mercenary");
  await p.locator("#merc-body").filter({ hasText: "The Gnasher" }).waitFor();
  await p.locator("#merc-effects").setChecked(false);
  await click("#merc-hire");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.waitForFunction(() => document.getElementById("sheet").textContent.includes("Effects switched off"));
  assert.equal(await p.textContent("#damage"), baseline);

  // Dismissing removes the hireling; one Undo brings the whole decision back.
  await click("#mercenary");
  await p.locator("#merc-body").filter({ hasText: "The Gnasher" }).waitFor();
  assert.equal(await p.isChecked("#merc-effects"), false, "the saved switch state reopens as it was saved");
  await p.on("dialog", (d) => d.accept());
  await click("#merc-dismiss");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.waitForFunction(() => !document.getElementById("sheet").textContent.includes("Carrying: Weapon The Gnasher"));
  // One Undo restores the whole hireling decision, gear and rolls intact.
  await click("#undo");
  await p.locator("#sheet").filter({ hasText: "Carrying: Weapon The Gnasher" }).waitFor({ state: "attached" });
  await p.waitForFunction(() => document.getElementById("sheet").textContent.includes("Helm Tarnhelm"));
  assert.equal(await p.textContent("#damage"), baseline);
});

// The exchange, end to end: one planner projects a build, another opens it in
// its own browser profile on its own port, with an empty library. Opening must
// not write anything, keeping must be explicit, and forking must be independent.
test("a shared build opens read-only on another machine, then keeps and forks on request", async t => {
  const { decodeShare } = await import("../web/share.js");
  const sender = await session(t);
  await install(sender, {
    equipment: {
      armor: { id: "unique:Spirit Forge", base: "xng", fillers: ["r09", null], copyId: "sender-copy-1" },
      ring1: { id: "unique:Ring of Engagement", base: "rin" },
    },
    charms: {
      grid: { width: 10, height: 8 },
      placements: [
        { copyId: "sender-charm-1", code: "cm1", x: 0, y: 0, snapshot: { code: "cm1", mods: [{ stat: "allskills", min: 1, max: 1 }] } },
        { copyId: "sender-charm-2", code: "cm1", x: 1, y: 0 },
      ],
    },
    mercenary: {
      variant: "Desert Mercenary|Def-Normal|2|1", level: 43,
      // A roll override has to be a property the item can actually roll: every
      // property on The Gnasher is fixed, so the engine refuses it (and used to
      // swallow it silently). Tarnhelm's magic find is a range.
      gear: { helm: { id: "unique:Tarnhelm", base: "skp", copyId: "sender-merc-copy", rolls: { "2:mag%": 50 } } },
    },
  });
  const senderOut = [];
  sender.on("request", (r) => senderOut.push(r.url()));
  await sender.click("#share");
  await sender.fill("#share-label", "Sent build");
  await sender.click("#share-form button");
  const disclosure = await sender.textContent("#content");
  assert.match(disclosure, /2 placed charms/);
  assert.match(disclosure, /hireling Desert Mercenary\|Def-Normal\|2\|1 at level 43 with 1 item/);
  assert.match(disclosure, /document-local references/);
  const link = await sender.textContent("#share-link");
  await sender.click("#share-download");
  const code = link.split("#share=")[1];
  // Generating a link and a file is a local act: nothing left this machine.
  assert.ok(senderOut.every((u) => u.startsWith(url)), `sharing must not upload, saw: ${senderOut.filter((u) => !u.startsWith(url)).join(", ")}`);
  // What actually leaves the machine, decoded by a third party.
  const wire = JSON.stringify(decodeShare(code));
  for (const sentinel of ["sender-copy-1", "sender-charm-1", "sender-charm-2", "sender-merc-copy", "stashRevision", "ownership", "price", "stockId"]) {
    assert.ok(!wire.includes(sentinel), `the shared document must not carry ${sentinel}`);
  }
  const arrived = decodeShare(code);
  const placements = arrived.draft.charms.placements;
  assert.deepEqual(placements.map((p) => [p.copyId, p.x, p.y]), [["share-ref-1", 0, 0], ["share-ref-2", 1, 0]]);
  assert.equal(placements[0].snapshot.mods[0].max, 1, "the one charm that carried accepted values still does");
  assert.equal(arrived.draft.mercenary.gear.helm.rolls["2:mag%"], 50, "the hireling keeps its roll");
  assert.equal(arrived.dataRevision, "f47a440");
  // Every charm identity that arrives is a throwaway reference, so the receiver
  // cannot even name a copy the sender owned.
  assert.deepEqual([...new Set(JSON.stringify(arrived).match(/"copyId":"[^"]+"/g) ?? [])].sort(),
    ['"copyId":"share-ref-1"', '"copyId":"share-ref-2"']);

  const receiver = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const sheetText = async () => await rp.locator("#sheet").textContent();
  const disclosures = async () => {
    await rp.click("#share");
    await rp.locator("#share-form").waitFor();
    const text = await rp.textContent("#content");
    await rp.click("#close");
    await rp.locator("#modal").waitFor({ state: "hidden" });
    return text;
  };
  const errors = [], outbound = [];
  receiver.on("page", (page) => {
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => outbound.push(r.url()));
  });
  receiver.setDefaultTimeout(8000);
  const rp = await receiver.newPage();
  const other = (await secondPlanner()).replace("http://", "");
  await rp.goto(await secondPlanner());
  await rp.locator("#damage").filter({ hasText: "212.9" }).waitFor();
  const libraryCount = async () => {
    await rp.click("#builds");
    await rp.locator("#library-list").waitFor();
    const n = await rp.locator("#library-list .library-row").count();
    await rp.click("#close");
    await rp.locator("#modal").waitFor({ state: "hidden" });
    return n;
  };
  const keptCount = async () => {
    await rp.click("#share");
    await rp.locator("#shared-list").waitFor();
    const n = await rp.locator("#shared-list [data-shared-open]").count();
    const empty = (await rp.textContent("#shared-list")).includes("Nothing kept yet");
    await rp.click("#close");
    await rp.locator("#modal").waitFor({ state: "hidden" });
    return { n, empty };
  };
  const buildsBefore = await libraryCount();
  assert.deepEqual(await keptCount(), { n: 0, empty: true }, "an empty collection to begin with");

  // Opening the link: a review, not an import.
  await rp.goto(await secondPlanner() + "#share=" + code);
  await rp.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor();
  const reviewed = await rp.textContent("#rcv-out");
  const reviewedNumber = reviewed.match(/([\d.]+) average damage/)?.[1];
  assert.ok(reviewedNumber, `the review should show a locally computed figure, saw: ${reviewed}`);
  // Compare against the receiver's own active build, scored on the same tables.
  await rp.click("#rcv-compare");
  await rp.locator("#rcv-cmp").filter({ hasText: "Both columns were computed on this machine" }).waitFor();
  const cmp = await rp.textContent("#rcv-cmp");
  assert.ok(cmp.includes(reviewedNumber), "the received column is the figure just recomputed here");
  assert.match(cmp, /Fire Ball|unset/);
  assert.match(cmp, /damage per hit for the received build|No damage delta/);
  assert.match(await rp.textContent("#content"), /2 placed charms on a 10×8 board, 1 with accepted values/);
  assert.match(await rp.textContent("#content"), /Hireling: Desert Mercenary\|Def-Normal\|2\|1 · level 43/);
  assert.match(await rp.textContent("#content"), /sender f47a440/);
  await rp.click("#rcv-close");
  await rp.locator("#modal").waitFor({ state: "hidden" });
  assert.equal(await libraryCount(), buildsBefore, "opening a link created no build");
  assert.deepEqual(await keptCount(), { n: 0, empty: true }, "opening a link kept nothing");
  assert.ok(!rp.url().includes("#share="), "the consumed fragment leaves the address bar");
  await rp.reload();
  await rp.locator("#damage").filter({ hasText: "212.9" }).waitFor();
  assert.deepEqual(await keptCount(), { n: 0, empty: true }, "a reload still shows nothing kept");
  assert.equal(await libraryCount(), buildsBefore, "and no extra draft");
  assert.ok(outbound.every((u) => u.startsWith(url2)), `the receiver only ever asked its own planner, saw: ${outbound.filter((u) => !u.startsWith(url2)).join(", ")}`);
  assert.ok(outbound.some((u) => u.includes(other)), "and it did talk to a planner");

  // Keeping is explicit, and a double click is one entry.
  await rp.goto(await secondPlanner() + "#share=" + code);
  await rp.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor();
  await rp.fill("#rcv-label", "From a friend");
  await rp.fill("#rcv-tags", "comet, ladder");
  await rp.dblclick("#rcv-keep");
  await rp.locator("#rcv-out").filter({ hasText: /Kept as “From a friend”/ }).waitFor();
  assert.equal(await rp.locator("#shared-list").count(), 0);
  await rp.click("#rcv-close");
  await rp.locator("#modal").waitFor({ state: "hidden" });
  const kept = await keptCount();
  assert.equal(kept.n, 1, "two clicks on Keep leave exactly one entry");
  const listText = await (async () => {
    await rp.click("#share");
    await rp.locator("#shared-list").waitFor();
    const text = await rp.textContent("#shared-list");
    await rp.click("#close");
    await rp.locator("#modal").waitFor({ state: "hidden" });
    return text;
  })();
  assert.match(listText, /From a friend/);
  assert.match(listText, /#comet #ladder/, "tags come back with the entry");

  // Fork: an unrestricted editable build that no longer needs the received copy.
  await rp.click("#share");
  await rp.locator("#shared-list [data-shared-fork]").click();
  await rp.locator("#modal").waitFor({ state: "hidden" });
  await rp.locator("#columns:not([inert])").waitFor();
  // The fork scores exactly what the read-only review promised.
  await rp.locator("#damage").filter({ hasText: reviewedNumber }).waitFor();
  const forked = await rp.textContent("#damage");
  assert.match(await sheetText(), /Mercenary · Desert Mercenary/);
  // The fork still carries both charm placements and the hireling's item: the
  // share projection is what a fork starts from, and it does not lose geometry.
  const onFork = await disclosures();
  assert.match(onFork, /2 placed charms on a 10×8 board \(1 with accepted values\)/);
  assert.match(onFork, /hireling Desert Mercenary\|Def-Normal\|2\|1 at level 43 with 1 item/);
  assert.equal(await rp.locator("#savestate").innerText(), "Saved");
  assert.equal(await libraryCount(), buildsBefore + 1);

  // Deleting the received copy leaves the fork alone.
  await rp.on("dialog", (d) => d.accept());
  await rp.click("#share");
  await rp.locator("#shared-list [data-shared-delete]").click();
  await rp.locator("#shared-list").filter({ hasText: "Nothing kept yet" }).waitFor();
  await rp.click("#close");
  await rp.reload();
  await rp.waitForFunction(() => document.getElementById("sheet").textContent.includes("Mercenary · Desert Mercenary")
    && /\d/.test(document.getElementById("damage").textContent));
  assert.equal(await rp.textContent("#damage"), forked, "the fork survived its source being deleted");
  assert.equal(await libraryCount(), buildsBefore + 1);
  assert.ok(outbound.every((u) => u.startsWith(url2)), "still no request left the receiver's machine");
  await receiver.close();
  assert.deepEqual(errors, []);
});

// The adversarial half of the review: prose that must stay text, a preview that
// is replaced while its evaluation is still in flight, and storage that refuses
// the first write.
test("a received copy stays inert text, drops a superseded preview and survives a failed write", async t => {
  const { encodeShare, projectForShare } = await import("../web/share.js");
  const base = {
    class: "Sorceress", level: 55, difficulty: "nightmare", questsDone: true, spareStats: "vitality",
    roll: "avg", objective: "hit", constraints: {}, skill: "Fire Ball",
    equipment: { ring1: { id: "unique:Ring of Engagement", base: "rin" } }, locks: [],
    ranks: { "Fire Ball": 10, "Fire Bolt": 1 }, keep: {},
  };
  const code = (draft, label) => encodeShare(projectForShare(draft, { label, dataRevision: "deadbeef" }));
  // The superseded document names a hireling this planner's tables do not know,
  // so its answer is visually distinct from the newer one's.
  const staleCode = code({ ...base, mercenary: { variant: "Not A Hireling|1", level: 9 } }, "Superseded link");
  const freshCode = code({ ...base, level: 70 }, "<img src=x onerror=alert(1)>");

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  ctx.on("page", (page) => page.on("pageerror", (e) => errors.push(e.message)));
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  await p.route("**/inspect", async (route) => { await new Promise((r) => setTimeout(r, 400)); await route.continue(); });
  await p.goto(url);
  await p.locator("#damage").filter({ hasText: "212.9" }).waitFor();
  await p.evaluate(() => {
    window.__out = [];
    new MutationObserver(() => {
      const o = document.getElementById("rcv-out");
      if (o) window.__out.push(o.textContent.trim());
    }).observe(document.getElementById("modal"), { childList: true, subtree: true, characterData: true });
  });

  // Two links in quick succession: the first preview is still being evaluated
  // when the second replaces it, so only the token guard can keep its answer off
  // the screen.
  await p.goto(url + "#share=" + staleCode);
  await new Promise((r) => setTimeout(r, 120));
  await p.goto(url + "#share=" + freshCode);
  await p.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor();
  const body = await p.textContent("#content");
  assert.match(body, /level 70 · nightmare/, "the newest review is what stands");
  assert.ok(!(await p.inputValue("#rcv-label")).includes("Superseded"), "the superseded label is not on screen");
  assert.equal(await p.inputValue("#rcv-label"), "<img src=x onerror=alert(1)>", "the label arrives verbatim as data");
  assert.equal(await p.locator("#content img").count(), 0, "and is never turned into an element");
  assert.match(body, /sender deadbeef · this planner f47a440 — different tables/, "changed tables are disclosed");
  const painted = await p.evaluate(() => window.__out);
  assert.ok(painted.some((t) => t.includes("computed here")), "the newer answer did arrive");
  assert.ok(!painted.some((t) => t.includes("cannot score it")),
    `a superseded preview must never paint, saw: ${JSON.stringify(painted)}`);

  // A refused write is reported, and the retry leaves exactly one entry.
  await p.evaluate(() => {
    const proto = IDBObjectStore.prototype, put = proto.put;
    proto.put = function (...args) {
      if (this.name === "shared") { proto.put = put; throw new Error("simulated storage failure"); }
      return put.apply(this, args);
    };
  });
  await p.click("#rcv-keep");
  await p.locator("#rcv-out").filter({ hasText: /Could not keep it: .*Nothing was half-written/ }).waitFor();
  await p.click("#rcv-keep");
  await p.locator("#rcv-out").filter({ hasText: /^Kept as / }).waitFor();
  await p.click("#rcv-close");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.click("#share");
  await p.locator("#shared-list").waitFor();
  assert.equal(await p.locator("#shared-list [data-shared-open]").count(), 1, "one refused write plus one retry is one entry");
  assert.match(await p.textContent("#shared-list"), /<img src=x onerror=alert\(1\)>/);
  assert.equal(await p.locator("#shared-list img").count(), 0, "the kept label stays text in the list too");
  await p.click("#close");
  await p.locator("#modal").waitFor({ state: "hidden" });

  // Forking refuses to run while the active build cannot be saved, then works.
  const rows = async () => {
    await p.click("#builds");
    await p.locator("#library-list").waitFor();
    const n = await p.locator("#library-list .library-row").count();
    await p.click("#close");
    await p.locator("#modal").waitFor({ state: "hidden" });
    return n;
  };
  const before = await rows();
  // Held until the fork has been refused: the retry has to find storage healthy,
  // otherwise the refusal would prove nothing about the pending save.
  await p.evaluate(() => {
    const proto = IDBObjectStore.prototype, put = proto.put;
    window.__unpatchBuilds = () => { proto.put = put; };
    proto.put = function (...args) {
      if (this.name === "builds") throw new Error("simulated storage failure");
      return put.apply(this, args);
    };
  });
  await p.fill("#rank", "11");
  await p.press("#rank", "Tab");
  await p.waitForFunction(() => /fail|conflict/i.test(document.getElementById("savestate").textContent));
  await p.click("#share");
  await p.locator("#shared-list [data-shared-open]").click();
  await p.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor();
  await p.click("#rcv-fork");
  await p.locator("#status").filter({ hasText: "could not be saved, so the fork was not created" }).waitFor();
  await p.click("#rcv-close");
  await p.locator("#modal").waitFor({ state: "hidden" });
  assert.equal(await rows(), before, "no half-built fork was written");
  await p.evaluate(() => window.__unpatchBuilds());
  await p.click("#share");
  await p.locator("#shared-list [data-shared-open]").click();
  await p.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor();
  await p.click("#rcv-fork");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#columns:not([inert])").waitFor();
  assert.equal(await rows(), before + 1, "once the save works, the fork is an ordinary build");
  assert.equal(await p.locator("#savestate").innerText(), "Saved");
  await ctx.close();
  // The injected IndexedDB failures are thrown inside the transaction's own
  // event handler, so the page reports them once each; nothing else may throw.
  assert.ok(errors.every((e) => e.includes("simulated storage failure")), `unexpected page errors: ${JSON.stringify(errors)}`);
});

// A restore is the one action that can silently discard rolled copies, so it
// has to say which identities it replaces, name the builds that point at them,
// fail rather than guess when another tab moved, and be recognisably a no-op
// when the backup is already what you have.
test("a stash backup is reviewed by identity and revision before it replaces anything", async t => {
  const p = await session(t);
  await install(p, {
    ownership: "stash",
    equipment: {
      weapon: { id: "runeword:Lore", base: "cap", copyId: "lore-1" },
      ring1: { id: "unique:Ring of Engagement", base: "rin", copyId: "ring-1" },
    },
  });
  const doc = (copies, runes = { Ort: 1 }) => ({
    format: "horadric-stash", version: 1, revision: 1, updatedAt: Date.now(),
    copies, runes, bases: [{ code: "crs", sockets: 4, count: 1 }],
  });
  const ring = (id, hp) => ({ id, kind: "item", name: "Ring of Engagement", base: "rin", rolls: { "2:hp": hp } });
  const lore = [{ id: "lore-1", kind: "runeword", name: "Lore", base: "cap" }];
  const seed = doc([ring("ring-1", 10), ...lore]);
  const swapped = doc([ring("ring-3", 18), ...lore]);
  // A roll outside what the local tables can roll is refused on the way in.
  const illegal = doc([ring("ring-1", 33), ...lore]);
  const stashState = () => p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const s = await new Library(indexedDBBackend()).loadStash();
    const active = await new Library(indexedDBBackend()).loadActive();
    return {
      revision: s?.revision ?? 0,
      copies: (s?.copies ?? []).map((c) => [c.id, c.rolls?.["2:hp"] ?? null]),
      ranks: active?.document?.draft?.ranks ?? null,
    };
  });
  await p.click("#stash");
  await p.locator("#stash-copies").waitFor();

  await p.setInputFiles("#stash-file", { name: "seed.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(seed)) });
  let review = await p.textContent("#restore-review");
  assert.match(review, /Copies: 0 → 2/);
  assert.match(review, /Added: Ring of Engagement \(ring-1\) · rin/);
  assert.match(review, /Added: Lore \(lore-1\) · cap/);
  assert.match(review, /No saved build points at a copy/);
  await p.click("#restore-confirm");
  await p.locator("#stash-msg").filter({ hasText: /Backup restored \(revision \d+\)/ }).waitFor();
  assert.equal((await stashState()).copies.length, 2);
  const revisionAfterSeed = (await stashState()).revision;

  // Same total, different copy: the count cannot tell this story, the names can.
  await p.setInputFiles("#stash-file", { name: "swap.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(swapped)) });
  review = await p.textContent("#restore-review");
  assert.match(review, /Copies: 2 → 2 — the same total/);
  assert.match(review, /Removed: Ring of Engagement \(ring-1\) · rin · rolls \{"2:hp":10\}/);
  assert.match(review, /Added: Ring of Engagement \(ring-3\) · rin · rolls \{"2:hp":18\}/);
  assert.match(review, /Saved builds that point at a copy[\s\S]*Fixture[\s\S]*Left ring: unique:Ring of Engagement/);
  await p.click("#restore-cancel");
  await p.locator("#restore-review").waitFor({ state: "detached" });
  assert.match(await p.textContent("#stash-msg"), /Restore cancelled\. Nothing was written/);
  assert.deepEqual((await stashState()).copies, [["ring-1", 10], ["lore-1", null]], "cancelling left the rolled copy alone");

  await p.setInputFiles("#stash-file", { name: "swap.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(swapped)) });
  // An out-of-range roll is refused on the way in, without replacing anything.
  await p.setInputFiles("#stash-file", { name: "illegal.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(illegal)) });
  await p.locator("#restore-review").waitFor();
  await p.click("#restore-confirm");
  await p.locator("#stash-msg").filter({ hasText: /Restore failed, stash unchanged/ }).waitFor();
  assert.match(await p.textContent("#stash-msg"), /Roll override "2:hp" must be between 10 and 20/);
  assert.ok(!(await p.textContent("#stash-msg")).includes("not the one this preview compared against"),
    "a rejected backup is not reported as a revision conflict");
  await p.setInputFiles("#stash-file", { name: "swap.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(swapped)) });
  await p.click("#restore-confirm");
  await p.locator("#stash-msg").filter({ hasText: /Saved builds were not rewritten/ }).waitFor();
  const afterSwap = await stashState();
  assert.deepEqual(afterSwap.copies, [["ring-3", 18], ["lore-1", null]], "the reviewed identities are what landed, in the backup's own order");
  assert.notEqual(afterSwap.revision, revisionAfterSeed);

  // Confirming an identical backup twice must be identifiable and inert.
  const ranksBefore = afterSwap.ranks;
  await p.setInputFiles("#stash-file", { name: "swap.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(swapped)) });
  review = await p.textContent("#restore-review");
  assert.match(review, /This backup matches the stash you have/);
  assert.match(review, /Confirm the identical backup/);
  await p.click("#restore-confirm");
  await p.locator("#stash-msg").filter({ hasText: /Backup restored \(revision \d+\)/ }).waitFor();
  const repeated = await stashState();
  assert.deepEqual(repeated.copies, afterSwap.copies, "a repeated restore keeps every copy id and quantity");
  assert.deepEqual(repeated.ranks, ranksBefore, "and rewrites no saved build");

  // A stash that moved in another tab invalidates the preview it was compared
  // against: the confirmation fails and a fresh comparison is demanded.
  await p.setInputFiles("#stash-file", { name: "seed.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(seed)) });
  const reviewedRevision = (await p.textContent("#restore-review")).match(/revision (\d+)/)[1];
  const other = await p.context().newPage();
  await other.goto(url);
  // This profile's active build is the fixture, not the starter, so readiness is
  // "the planner recalculated", not a particular damage number.
  await other.locator("#columns:not([inert])").waitFor({ timeout: 20000 });
  await other.click("#stash");
  await other.locator("#stash-copies").waitFor();
  await other.fill('[data-rune="r09"]', "4");
  await other.click("#stash-save");
  await other.locator("#stash-msg").filter({ hasText: /Saved \(revision/ }).waitFor();
  await p.click("#restore-confirm");
  await p.locator("#stash-msg").filter({ hasText: /Restore failed, stash unchanged/ }).waitFor();
  assert.match(await p.textContent("#stash-msg"), /choose the backup again for fresh differences/);
  await p.locator("#restore-review").waitFor({ state: "detached" });
  assert.equal((await p.textContent("#restore-review").catch(() => "")), "");
  assert.equal((await stashState()).revision, Number(reviewedRevision) + 1, "the other tab's save survived untouched");
});

const ranksOf = (p) => p.evaluate(async () => {
  const { Library, indexedDBBackend } = await import("/library.js");
  return (await new Library(indexedDBBackend()).loadActive())?.document?.draft?.ranks ?? null;
});

// A row that only says "+7.6%" hides the two things a player would regret after
// Apply: the set bonus that goes away and the timing tier that changes.
test("an upgrade row discloses both items, the set bonus it loses and the tier it crosses", async t => {
  const p = await session(t);
  await install(p, {
    objective: "dps", keep: {},
    ranks: { "Fire Ball": 12, "Fire Bolt": 6 },
    extraStats: { item_fastercastrate: 100 },
    timing: { stat: "fcr", source: "test tiers", breakpoints: [{ minimum: 0, frames: 9 }, { minimum: 105, frames: 8 }] },
    equipment: { gloves: { id: "set:Iratha's Cuff", base: "tgl" }, amulet: { id: "set:Iratha's Collar", base: "amu" } },
  });
  await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 });
  const ranksBefore = await ranksOf(p);
  // The profile's 100 sits one point under the 105 tier; Magefist adds 20 more.
  await p.waitForFunction(() => /Current 100% → 9 frames/.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 20000 });
  await p.click("#upgrades");
  await p.selectOption("#upg-slot", "gloves");
  await p.fill("#upg-prices", '{"Magefist":5}');
  await p.fill("#upg-budget", "5");
  await p.locator("#upg-search").click();
  const row = p.locator("tr").filter({ hasText: "Magefist" });
  await row.waitFor({ timeout: 40000 });
  assert.ok(await p.locator("#upg-cancel").isHidden(), "a finished search hides its cancel control");
  await row.locator("details summary").click();
  const text = await row.innerText();
  assert.match(text, /Wearing now: Iratha's Cuff · tgl/, "the item being replaced is named with its base");
  assert.match(text, /Would wear: Magefist · tgl/, "the proposed item is named, not just its id");
  assert.match(text, /Lost [^\n]*Iratha's Finery \(2 pieces\)/, "the 2-piece bonus this swap breaks is named");
  assert.match(text, /Timing 9 → 8 frames per cast/, "and so is the tier it crosses");
  assert.match(text, /Score \d[\d,.]* → \d[\d,.]* at objective dps/, "both scores are shown");
  assert.match(text, /costs 5/, "with the price the player typed");
  const budgetBefore = await p.textContent("#budget");
  const spentBefore = await p.textContent("#spent");
  await row.locator("[data-apply]").click();
  await p.locator("#modal").waitFor({ state: "hidden" });
  assert.match(await p.getAttribute('[data-slot="gloves"]', "aria-label"), /Magefist/);
  assert.deepEqual(await ranksOf(p), ranksBefore, "an accepted swap rewrites no skill rank");
  // The draft's own allocations are untouched; only the consequences for wearing
  // the new item move, and they move where the player can see them.
  assert.notEqual(await p.textContent("#budget"), budgetBefore, "the reserved-point readout reports the swap's consequence");
  assert.match(budgetBefore, /2 reserved/, "the set gloves were holding two points back");
  assert.match(await p.textContent("#budget"), /— reserved/, "Magefist asks for nothing, and the sheet says so");
  assert.equal(await p.textContent("#spent"), spentBefore, "no skill point is spent");
  const allocations = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    const draft = (await lib.loadActive())?.document?.draft;
    return { spareStats: draft.spareStats, stats: draft.stats, keep: draft.keep };
  });
  assert.deepEqual(allocations, { spareStats: "vitality", stats: undefined, keep: {} },
    "the hard point allocation in the draft is exactly what it was");
  await p.waitForFunction(() => /Current 120% → 8 frames/.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 20000 });
});

// The search can take a minute; stopping it has to be immediate, and an answer
// that arrives afterwards must be unable to touch the build. The response is held
// inside the page, so its arrival is a fact the test controls rather than a race.
test("a cancelled upgrade search cannot apply, and gives its capacity back", async t => {
  const p = await session(t);
  await install(p, { objective: "dps", keep: {}, extraStats: { item_fastercastrate: 100 } });
  await p.addInitScript(() => {
    const real = window.fetch.bind(window);
    window.__holdNext = false;
    window.fetch = (input, init) => {
      if (!String(input).endsWith("/upgrades") || !window.__holdNext) return real(input, init);
      window.__holdNext = false;
      return new Promise((resolve) => { window.__release = resolve; }).then(() => real(input, init));
    };
  });
  await p.reload();
  await p.locator("#columns:not([inert])").waitFor({ timeout: 20000 });
  await p.click("#upgrades");
  await p.selectOption("#upg-slot", "gloves");
  await p.click("#upg-search");
  await p.locator("tr").filter({ hasText: "Magefist" }).first().waitFor({ timeout: 40000 });
  assert.ok(await p.locator("[data-apply]").first().isEnabled(), "a finished result is applicable");
  const rows = await p.locator("[data-apply]").count();

  await p.evaluate(() => { window.__holdNext = true; });
  await p.click("#upg-search");
  await p.locator("#upg-msg").filter({ hasText: "Searching…" }).waitFor();
  await p.locator("#upg-cancel").waitFor();
  assert.equal(await p.locator("[data-apply]:not([disabled])").count(), 0, "the old rows stop being applicable");
  await p.click("#upg-cancel");
  await p.locator("#upg-msg").filter({ hasText: /Search cancelled\. Nothing was applied/ }).waitFor();
  assert.match(await p.textContent("#savestate"), /Saved/, "no build edit was recorded");
  assert.ok(await p.locator("#undo").isDisabled(), "and nothing entered the undo history");

  await p.evaluate(() => window.__release()); // the superseded answer lands now
  await p.waitForFunction(() => !document.querySelector("#upg-msg")?.textContent?.includes("Searching"), null, { timeout: 20000 });
  assert.match(await p.textContent("#upg-msg"), /Search cancelled/, "it did not speak over the cancellation");
  assert.equal(await p.locator("[data-apply]:not([disabled])").count(), 0, "nor made the old rows applicable again");
  assert.equal(await p.locator("[data-apply]").count(), rows, "and it rendered no rows of its own");

  // The aborted search handed its capacity back: a retry runs and is applicable.
  await p.click("#upg-search");
  // Wait for the retry's own rows, not the still-visible superseded ones.
  await p.waitForFunction(() => [...document.querySelectorAll("[data-apply]")].some((b) => !b.disabled), null, { timeout: 40000 });
  assert.ok(!/Search busy/.test(await p.textContent("#upg-msg")), "a retry gets results, not a busy answer");
});

// Buying is a different promise from wearing: the row has to say what a craft of
// the same word would still need, and switching ownership must be a choice.
test("a catalog swap states the craft shortfall and asks before changing ownership", async t => {
  const p = await session(t);
  await install(p, { objective: "dps", keep: {}, ownership: "stash" });
  await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 });
  await p.click("#upgrades");
  await p.selectOption("#upg-slot", "helm");
  await p.click("#upg-search");
  const row = p.locator("tr").filter({ has: p.locator("[data-apply]") }).first();
  await row.waitFor({ timeout: 60000 });
  const note = await p.textContent("#content");
  assert.match(note, /Crafts this search could not run[\s\S]*?\d+× [A-Za-z ]+Rune/, "the shortfall names runes and counts");
  assert.match(note, /with \d+ sockets/, "and the socketed base a craft would need");

  await row.locator("details summary").click();
  assert.match(await row.innerText(), /Would wear: [^·]+ · \w{3}/, "the proposed exact item is named");
  const before = await p.getAttribute('[data-slot="helm"]', "aria-label");
  let asked = "";
  const questioned = p.waitForEvent("dialog").then(async (dialog) => { asked = dialog.message(); await dialog.dismiss(); });
  await row.locator("[data-apply]").click();
  await questioned;
  assert.match(asked, /Unrestricted ownership/, "buying requires an explicit ownership change");
  assert.equal(await p.getAttribute('[data-slot="helm"]', "aria-label"), before, "declining it applies nothing");
  assert.match(await p.textContent("#savestate"), /Saved/);
});

// The sheet's totals are a summary; the chain is the argument behind them. Every
// step the engine took has to appear in the order it took it, and every step it
// could not take has to appear too.
test("the sheet lays out each element's resistance chain and drops it when it stops being true", async t => {
  const p = await session(t);
  await install(p, { keep: {}, target: { kind: "average", enemyResist: { fire: 100 }, sundered: true } });
  await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 });
  await p.click("#trace-detail > summary");
  await p.locator("#trace-out h4").first().waitFor({ timeout: 20000 });
  const chain = await p.textContent("#trace-out");
  assert.match(chain, /Average enemy · normal · sundered/, "the chain says which encounter it describes");
  assert.match(chain, /Fire[^]*Start 10/, "the difficulty base is named");
  assert.match(chain, /Override 10 → 100/, "then the override the player typed");
  assert.match(chain, /Sunder 100 → 95/, "then sunder taking the immunity down to 95");
  assert.match(chain, /Fire[^]*expected [\d,.]+ per hit/, "and the component damage that results");
  assert.match(chain, /Not modeled: No pois damage component/, "an element with no component says so");
  const sheetTotal = (await p.textContent("#stats")).match(/Reconciles to ([\d,.]+)/)[1];
  assert.match(chain, new RegExp(`chains reconcile to ${sheetTotal.replace(/[.,]/g, (c) => "\\" + c)} per hit`),
    "the chains reconcile to the same total the table shows");

  // Remove the sunder and the fire component is immune: the planner states that
  // instead of scoring it, and must not keep the old chain on screen.
  await p.click("#target");
  await p.locator("#t-sundered").setChecked(false);
  await p.locator("#target-form button.gold").click();
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.waitForFunction(() => /no direct damage/i.test(document.querySelector("#status")?.textContent ?? ""), null, { timeout: 20000 });
  assert.equal(await p.locator("#trace-detail").count(), 0, "no chain is offered for a build with nothing to trace");
  assert.match(await p.textContent("#status"), /no direct damage/i, "the immunity is stated where the planner reports problems");

  // Undo brings the traceable state, and a fresh chain, back.
  await p.click("#undo");
  await p.locator("#trace-detail").waitFor({ timeout: 20000 });
  await p.click("#trace-detail > summary");
  await p.locator("#trace-out h4").first().waitFor({ timeout: 20000 });
  assert.match(await p.textContent("#trace-out"), /Sunder 100 → 95/);
});

// The summary line changes width as damage grows — "69.7" then "100.6" — and a
// re-render that reflows it moves the button under the player's thumb. Five up,
// five down, same screen point every time, at both widths and both scorings.
test("rank steppers stay exactly where they are while damage crosses a width boundary", async t => {
  for (const mobile of [false, true]) {
    const p = await session(t, mobile);
    if (!mobile) await p.setViewportSize({ width: 1440, height: 900 });
    await p.evaluate(() => window.scrollTo(0, 140));
    for (const objective of ["hit", "dps"]) {
      if (objective === "dps") {
        await p.selectOption("#objective", "dps");
        await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 });
      }
      const plus = p.locator('button[data-step="1"][data-field="rank"]');
      const minus = p.locator('button[data-step="-1"][data-field="rank"]');
      const settled = (rank) => p.waitForFunction(
        (want) => document.querySelector("#rank")?.value === String(want)
          && !document.querySelector('#stats[aria-busy="true"]')
          && document.querySelector("#savestate")?.textContent?.trim() === "Saved",
        rank, { timeout: 20000 },
      );
      await p.fill("#rank", "8");
      await settled(8);
      await plus.scrollIntoViewIfNeeded();
      const upRect = await plus.boundingBox();
      const downRect = await minus.boundingBox();
      const scroll = await p.evaluate(() => window.scrollY);
      const upAt = [upRect.x + upRect.width / 2, upRect.y + upRect.height / 2];
      const downAt = [downRect.x + downRect.width / 2, downRect.y + downRect.height / 2];
      const shown = [];
      // Each click has to survive the whole round trip: rank changes, the autosave
      // settles, and only then is the sheet's final layout comparable.
      for (let step = 9; step <= 13; step++) {
        await p.mouse.click(...upAt);
        await settled(step);
        shown.push((await p.textContent("#damage")).trim());
        assert.deepEqual(await plus.boundingBox(), upRect, `+ stayed put at ${step} (${objective}, ${mobile ? "phone" : "desktop"})`);
        assert.deepEqual(await minus.boundingBox(), downRect, `− stayed put at ${step} (${objective})`);
        assert.equal(await p.evaluate(() => window.scrollY), scroll, "and the page did not shift under the controls");
      }
      for (let step = 12; step >= 8; step--) {
        await p.mouse.click(...downAt);
        await settled(step);
        shown.push((await p.textContent("#damage")).trim());
        assert.deepEqual(await plus.boundingBox(), upRect, `+ stayed put coming back to ${step} (${objective})`);
      }
      assert.equal(await p.inputValue("#rank"), "8", "five up and five down lands where it started");
      assert.ok(new Set(shown.map((s) => s.length)).size > 1,
        `the readout really changed width during the run: ${shown.join(" · ")}`);
    }
  }
});

// A what-if preview is allowed to lie about nothing: it must say which tier the
// built-in estimate puts a value in, how much that is worth at equal damage, and
// when there is nowhere further to go — without touching the build.
test("the built-in estimate previews 104 then 105 FCR as nine then eight frames, worth 12.5%", async t => {
  const p = await session(t);
  // Frame counts belong to the DPS scoring, so the preview appears there.
  await p.selectOption("#objective", "dps");
  await p.locator("#whatif-fcr").waitFor({ timeout: 20000 });
  const undoBefore = await p.locator("#undo").isDisabled();
  await p.fill("#whatif-fcr", "104");
  assert.match(await p.textContent("#whatif-fcr-out"), /^104% → 9 frames · next 105%/);
  await p.fill("#whatif-fcr", "105");
  const crossed = await p.textContent("#whatif-fcr-out");
  assert.match(crossed, /^105% → 8 frames/, "the tier change itself");
  assert.match(crossed, /12\.5% more at equal damage/, "and what it is worth, stated as equal-damage");
  assert.match(await p.textContent("#stats"), /unverified/i, "the estimate's own provenance stays on screen");
  await p.fill("#whatif-fcr", "999");
  assert.match(await p.textContent("#whatif-fcr-out"), /→ 7 frames \(last tier\)/, "and the terminal tier says so");
  assert.match(await p.textContent("#savestate"), /Saved/, "nothing was saved by previewing");
  assert.equal(await p.locator("#undo").isDisabled(), undoBefore, "and nothing entered the undo history");
});

// A threshold the player no longer measures has to be removable on its own, and a
// profile that stops making sense must name the row and leave the saved one alone.
test("a timing row is removable, and an invalid first row is refused by number", async t => {
  const p = await session(t);
  await install(p, {
    keep: {},
    timing: { stat: "fcr", source: "test tiers", breakpoints: [{ minimum: 0, frames: 10 }, { minimum: 105, frames: 9 }, { minimum: 120, frames: 8 }] },
  });
  await p.waitForFunction(() => /Current 0% → 10 frames · next 105%/.test(document.querySelector("#stats")?.textContent ?? ""), null, { timeout: 20000 });
  await p.click("#edit-timing");
  await p.locator("#tm-rows tr").first().locator("[data-drop]").click();
  assert.equal(await p.locator("#tm-rows tr").count(), 2, "one row is gone, the others stay");
  assert.match(await p.textContent("#tm-msg"), /Row removed/, "and the dialog says the saved profile is still intact");
  await p.click("#tm-save");
  await p.locator("#tm-msg").filter({ hasText: /Attack row 1 needs a whole-number threshold of zero/ }).waitFor();
  assert.ok(await p.locator("#tm-rows tr").first().evaluate((tr) => tr.classList.contains("bad")), "the offending row is marked");
  assert.ok(await p.locator("#modal").evaluate((m) => m.open), "the dialog keeps the edit instead of swallowing it");
  await p.click("#tm-cancel");
  await p.locator("#modal").waitFor({ state: "hidden" });
  assert.match(await p.textContent("#stats"), /Current 0% → 10 frames/, "the saved profile still says three tiers");

  await p.click("#edit-timing");
  await p.locator("#tm-rows tr").nth(2).locator("[data-drop]").click();
  await p.click("#tm-save");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.fill("#whatif-fcr", "999");
  assert.match(await p.textContent("#whatif-fcr-out"), /→ 9 frames \(last tier\)/, "the removed terminal tier is no longer offered");
});

// A table change can leave a build naming a monster that now matches several
// rows, or none. The planner must stop and ask, in the editor, without quietly
// scoring whichever row it happened to find first.
test("a stored monster reference that no longer means one thing offers the choices", async t => {
  const p = await session(t);
  await install(p, { keep: {}, monster: "Skeleton" });
  await p.waitForFunction(() => /ambigu/i.test(document.querySelector("#status")?.textContent ?? ""), null, { timeout: 20000 });
  await p.click("#options");
  assert.equal(await p.inputValue("#monster"), "Skeleton", "the build keeps the text it carried");
  await p.click("#close");
  assert.match(await p.textContent("#damage"), /^—/, "and is not scored against a guess");
  await p.click("#target");
  await p.locator("#t-diagnose").filter({ hasText: /"Skeleton" matches \d+ monsters/ }).waitFor({ timeout: 20000 });
  const choices = p.locator("#t-diagnose [data-resolve-id]");
  assert.ok(await choices.count() >= 2, "the duplicated name offers distinct choices");
  const ids = await choices.evaluateAll((bs) => bs.map((b) => b.dataset.resolveId));
  assert.equal(new Set(ids).size, ids.length, "no choice is a duplicate row");
  const picked = (await choices.first().innerText()).split("·")[0].trim();
  await choices.first().click();
  await p.locator("#t-preview").filter({ hasText: picked }).waitFor({ timeout: 20000 });
  await p.locator("#target-form button.gold").click();
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 });


  // An id the tables no longer contain is named as dead, not replaced.
  await install(p, { keep: {}, monsterId: "no_such_monster_id" });
  await p.click("#target");
  await p.locator("#t-diagnose").filter({ hasText: /"no_such_monster_id" is not a monster in the current tables/ }).waitFor({ timeout: 20000 });
  assert.equal(await p.locator("#t-diagnose [data-resolve-id]").count(), 0, "a dead id offers no fake repair");
  assert.match(await p.textContent("#damage"), /^—/, "and scores nothing against a vanished id");
});

// Quest points move with difficulty. A build that fit at Hell can overshoot the
// pool at Normal: the ranks are the player's work, so they stay, and the numbers
// that would imply an illegal build go away until it is fixed or undone.
test("a difficulty change that outspends the pool reports the deficit and keeps the ranks", async t => {
  const p = await session(t);
  await install(p, {
    keep: {}, level: 90, difficulty: "hell",
    ranks: { Blaze: 1, "Fire Bolt": 20, "Fire Ball": 20, "Fire Wall": 20, Meteor: 20, Inferno: 19 },
  });
  const ready = await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 }).catch(() => null);
  assert.ok(ready, "the build calculates while the points fit: " + (await p.textContent("#status")) + " | " + (await p.textContent("#stats")).slice(0, 220));
  assert.match(await p.textContent("#spent"), /100 \/ 101 spent/, "the ranks fit the Hell pool");
  await p.click("#target");
  await p.selectOption("#t-difficulty", "normal");
  await p.locator("#target-form button.gold").click();
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#stats p.bad").filter({ hasText: /93 skill points, but 100 are spent: 7 too many/ }).waitFor({ timeout: 20000 });
  assert.match(await p.textContent("#stats"), /ranks are kept exactly as they were/);
  assert.match(await p.textContent("#damage"), /^—/, "no stale result is left on screen");
  assert.match(await p.textContent("#status"), /7 too many/, "and the banner is where the planner reports problems");
  assert.deepEqual(await ranksOf(p), { Blaze: 1, "Fire Bolt": 20, "Fire Ball": 20, "Fire Wall": 20, Meteor: 20, Inferno: 19 }, "nothing trimmed the ranks to fit");
  await p.click("#undo");
  await p.waitForFunction(() => !document.querySelector("#damage")?.textContent?.includes("—"), null, { timeout: 20000 });
  assert.equal(await p.locator("#stats p.bad").count(), 0, "Undo clears the deficit");
  assert.match(await p.textContent("#spent"), /100 \/ 101 spent/);
});

// Recovery frames cost the player nothing in damage, so a comparison has to show
// the tier difference on its own terms instead of hiding it behind equal DPS.
test("a recovery-only difference names its tier change while damage stays equal", async t => {
  const p = await session(t);
  const recovery = { breakpoints: [{ minimum: 0, frames: 8 }, { minimum: 63, frames: 5 }], source: "measured" };
  await p.click("#builds");
  await upload(p, buildDoc("Slow recovery", { keep: {}, recovery }));
  await p.click("#builds");
  await upload(p, buildDoc("Fast recovery", { keep: {}, recovery, extraStats: { item_fastergethitrate: 63 } }));
  await p.click("#compare");
  await p.locator("#cmp-body").filter({ hasText: "Recovery frames" }).waitFor({ timeout: 40000 });
  // A and B default to the newest pairs; name the sides so the tiers mean something.
  const options = await p.locator("#cmp-a option").evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
  await p.selectOption("#cmp-a", options.find(([, t]) => /Slow recovery/.test(t))[0]);
  await p.selectOption("#cmp-b", options.find(([, t]) => /Fast recovery/.test(t))[0]);
  await p.locator("#cmp-body").filter({ hasText: "Recovery frames" }).waitFor({ timeout: 40000 });
  const cells = (label) => p.locator("#cmp-body tr").filter({ hasText: label }).first()
    .evaluate((tr) => [...tr.children].map((c) => c.textContent.trim()));
  const frames = await cells("Recovery frames");
  assert.deepEqual([frames[1], frames[2]], ["8", "5"], "the measured FHR tiers are identified: " + frames.join(" | "));
  const threshold = await cells("FHR tier threshold (%)");
  assert.deepEqual([threshold[1], threshold[2]], ["0", "63"], "and the threshold each side sits above");
  const dps = await cells("Expected DPS");
  assert.equal(dps[1], dps[2], "outgoing DPS is the same on both sides: " + dps.join(" | "));
});

// A received build that fights a different monster is not a stronger build. The
// saved-build comparison already refuses to print a delta for that; the review
// compared only skill, objective and difficulty, so it happily reported a damage
// gain that came entirely from the target.
test("a received build differing only in its enemy override gets no damage delta", async t => {
  const { encodeShare, projectForShare } = await import("../web/share.js");
  const p = await session(t);
  await install(p, { level: 55, difficulty: "nightmare", ranks: { "Fire Ball": 10, "Fire Bolt": 1 } });
  const shared = {
    class: "Sorceress", level: 55, difficulty: "nightmare", questsDone: true, spareStats: "vitality",
    roll: "avg", objective: "hit", constraints: {}, skill: "Fire Ball", ranks: { "Fire Ball": 10, "Fire Bolt": 1 }, keep: {}, locks: [],
  };
  const link = (extra, label) => encodeShare(projectForShare({ ...shared, ...extra }, { label, dataRevision: "f47a440" }));

  await p.goto(url + "#share=" + link({ target: { kind: "average", difficulty: "nightmare", enemyResist: { fire: 50 } } }, "Fire-resistant monster"));
  await p.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor({ timeout: 20000 })
    .catch(async () => { throw Error("the received draft was never scored here: " + await p.textContent("#content")); });
  await p.click("#rcv-compare");
  const box = p.locator("#rcv-cmp");
  await box.filter({ hasText: "No damage delta" }).waitFor({ timeout: 20000 });
  const refused = await box.innerText();
  assert.doesNotMatch(refused, /damage per hit for the received build/, refused);
  await p.click("#rcv-close");

  // Control: the same comparison does report a delta when only the gear differs,
  // so the guard is a rule about assumptions and not a permanently hidden number.
  await p.goto(url + "#share=" + link({ equipment: { ring1: { id: "unique:Ring of Engagement", base: "rin" } } }, "One more ring"));
  await p.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor({ timeout: 20000 })
    .catch(async () => { throw Error("the control review was never scored here: " + await p.textContent("#content")); });
  await p.click("#rcv-compare");
  await box.filter({ hasText: /damage per hit for the received build/ }).waitFor({ timeout: 20000 });
  assert.match(await box.innerText(), /under these assumptions/);
});

test("a received build differing only in quest credit gets no damage delta and names the reason", async t => {
  const { encodeShare, projectForShare } = await import("../web/share.js");
  const p = await session(t);
  await install(p, { level: 55, difficulty: "nightmare", ranks: { "Fire Ball": 10, "Fire Bolt": 1 } });
  const shared = {
    class: "Sorceress", level: 55, difficulty: "nightmare", questsDone: true, spareStats: "vitality",
    roll: "avg", objective: "hit", constraints: {}, skill: "Fire Ball", ranks: { "Fire Ball": 10, "Fire Bolt": 1 }, keep: {}, locks: [],
  };
  const link = encodeShare(projectForShare({ ...shared, questsDone: false }, { label: "No quest credit", dataRevision: "f47a440" }));
  await p.goto(url + "#share=" + link);
  await p.locator("#rcv-out").filter({ hasText: "average damage per hit, computed here" }).waitFor({ timeout: 20000 })
    .catch(async () => { throw Error("the received draft was never scored here: " + await p.textContent("#content")); });
  await p.click("#rcv-compare");
  const box = p.locator("#rcv-cmp");
  await box.filter({ hasText: "No damage delta" }).waitFor({ timeout: 20000 });
  const text = await box.innerText();
  assert.doesNotMatch(text, /damage per hit for the received build/, text);
  assert.match(text, /Quest rewards/, "the table names both quest-credit assumptions");
  assert.match(text, /No quest rewards \(legacy\)/, text);
  assert.match(text, /Quest rewards through nightmare \(legacy\)/, text);
  assert.match(text, /quest rewards or the encounter/, "the no-delta reason names quest credit");
});

// The board a search displays and the board Apply commits have to be the same
// thing. Live charm optimisation stays gated by the unverified activation region,
// so the search answer is intercepted to prove the pairing: the improved layout
// on screen is what must land in the build, not the board it was measured from.
test("changing a search minimum invalidates the displayed proposal", async t => {
  const p = await session(t);
  await p.route("**/charms", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    const layout = { ...structuredClone(body.draft.charms), placements: [{ copyId: "charm-fake", code: "cm1", x: 3, y: 2 }] };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ layout, before: body.draft.charms, improved: true, stalled: false, score: 12, beforeScore: 10, work: 2, visited: 2, truncated: false, added: ["charm-fake"], moved: [], removed: [], minimums: [], unscorable: 0, objective: "average damage per hit" }) });
  });
  await p.route("**/charm-apply", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ layout: body.layout, replay: { feasible: true }, charms: { counted: [], excluded: [] } }) });
  });
  await p.click("#charms");
  await p.click("#charm-search");
  await p.locator("#content").filter({ hasText: "Proposed layout" }).waitFor({ timeout: 20000 });
  // Tighten the minimum after the proposal was measured: the proposal no
  // longer satisfies the search's own constraints and must be withdrawn.
  await p.fill("#charm-min-count", "2");
  await p.waitForFunction(() => !document.getElementById("content")?.textContent.includes("Proposed layout"));
  // Apply now commits the arranged board (empty), never the stale proposal.
  await p.click("#charm-apply");
  await p.locator("#modal").waitFor({ state: "hidden", timeout: 20000 });
  let stored = null;
  for (let i = 0; i < 20 && stored === null; i++) {
    await new Promise((r) => setTimeout(r, 250));
    stored = await p.evaluate(async () => {
      const { Library, indexedDBBackend } = await import("/library.js");
      return (await new Library(indexedDBBackend()).loadActive())?.document?.draft?.charms ?? null;
    });
  }
  assert.deepEqual(stored?.placements ?? [], [], "Apply committed the arranged board, not the superseded proposal");
});

for (const restore of [false, true]) test(`changing minimums during Apply withdraws the proposal (restore minimum: ${restore})`, async t => {
  const p = await session(t);
  await p.route("**/charms", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    const layout = { ...structuredClone(body.draft.charms), placements: [{ copyId: "charm-fake", code: "cm1", x: 3, y: 2 }] };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ layout, before: body.draft.charms, improved: true, stalled: false, score: 12, beforeScore: 10, work: 2, visited: 2, truncated: false, added: ["charm-fake"], moved: [], removed: [], minimums: [], unscorable: 0, objective: "average damage per hit" }) });
  });
  let release;
  const held = new Promise((r) => { release = r; });
  await p.route("**/charm-apply", async (route) => {
    await held;
    const body = JSON.parse(route.request().postData() ?? "{}");
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ layout: body.layout, replay: { feasible: true }, charms: { counted: [], excluded: [] } }) });
  });
  await p.click("#charms");
  await p.click("#charm-search");
  await p.locator("#content").filter({ hasText: "Proposed layout" }).waitFor({ timeout: 20000 });
  await p.click("#charm-apply");
  await p.locator("#charm-msg").filter({ hasText: "Replaying the layout" }).waitFor();
  // Withdraw the proposal mid-flight by changing the search constraints.
  await p.fill("#charm-min-count", "2");
  if (restore) await p.fill("#charm-min-count", "0");
  release();
  await p.locator("#charm-msg").filter({ hasText: "changed while applying" }).waitFor();
  assert.equal(await p.locator("#modal").evaluate(m => m.open), true, "the dialog stays open; nothing was committed");
});

test("an improved charm result applies the layout it displayed", async t => {
  const p = await session(t);
  // Opening the charm dialog synchronises the shared stash, which is what the
  // apply step re-checks, so nothing has to be seeded here.
  await p.route("**/charms", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    const before = body.draft.charms;
    const layout = { ...structuredClone(before), placements: [{ copyId: "charm-fake", code: "cm1", x: 3, y: 2 }] };
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ layout, before, improved: true, stalled: false, score: 12, beforeScore: 10, work: 2, visited: 2, truncated: false, added: ["charm-fake"], moved: [], removed: [], minimums: [], unscorable: 0, objective: "average damage per hit" }),
    });
  });
  // The replay endpoint echoes back exactly what the page asked to apply, which is
  // what the build then stores: the assertion below can only pass if the proposal
  // was sent.
  let feasible = false;
  await p.route("**/charm-apply", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ layout: body.layout, replay: { feasible }, charms: { counted: [], excluded: [] } }) });
  });
  await p.click("#charms");
  await p.click("#charm-search");
  await p.locator("#content").filter({ hasText: "Proposed layout" }).waitFor({ timeout: 20000 })
    .catch(async () => { throw Error("no proposal was displayed: " + await p.textContent("#content") + " | " + await p.textContent("#charm-msg")); });
  assert.match(await p.textContent("#content"), /1 added/, "the summary names what the proposal changes");
  await p.click("#charm-apply");
  await p.locator("#charm-msg").filter({ hasText: "failed the build requirements" }).waitFor();
  assert.equal(await p.locator("#modal").evaluate(m => m.open), true);
  feasible = true;
  await p.click("#charm-apply");
  await p.locator("#modal").waitFor({ state: "hidden", timeout: 20000 });
  // The save is written after the dialog closes, so give it a moment to land.
  let stored = null;
  for (let i = 0; i < 20 && !(stored?.placements ?? []).length; i++) {
    await new Promise((r) => setTimeout(r, 250));
    stored = await p.evaluate(async () => {
      const { Library, indexedDBBackend } = await import("/library.js");
      return (await new Library(indexedDBBackend()).loadActive())?.document?.draft?.charms ?? null;
    });
  }
  assert.deepEqual(stored?.placements?.map((c) => [c.copyId, c.x, c.y]), [["charm-fake", 3, 2]],
    "the displayed layout was committed, not the board it was measured from; status said: " + await p.textContent("#status"));
});

// Cancellation of a charm search has to leave everything it never committed
// alone: the staged board, the undo history and the saved draft. The /charms
// answer is held by the test and released only after the interruption, so the
// search is genuinely pending when it is cancelled, and the late answer is
// exactly the one that must not become applicable.
test("cancelling a charm search leaves the board, history and saved draft untouched", async t => {
  const p = await session(t);
  await install(p);
  await p.click("#stash");
  await p.selectOption("#add-charm-sel", "Large Charm|cm2");
  await p.click("#add-charm button");
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: "Saved (revision" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });

  const savedDocument = async () => p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return JSON.stringify((await new Library(indexedDBBackend()).loadActive())?.document);
  });
  const before = await savedDocument();
  const undoDisabled = await p.isDisabled("#undo");

  const { promise: entered, resolve: enteredResolve } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  await p.route("**/charms", async (route) => {
    enteredResolve();
    await held;
    try {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({
        layout: { grid: { width: 10, height: 8 }, placements: [{ copyId: "late", code: "cm2", x: 4, y: 4 }] },
        before: { grid: { width: 10, height: 8 }, placements: [] },
        improved: true, stalled: false, score: 99, beforeScore: 10, work: 3, visited: 3,
        truncated: false, minimums: [], unscorable: 0, objective: "average damage per hit",
      }) });
    } catch { /* the request was cancelled; there is nothing to deliver */ }
  });
  await p.click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  await p.click("#charm-search");
  await entered;
  await p.locator("#charm-msg").filter({ hasText: "Searching layouts…" }).waitFor();
  await p.click("#charm-search");
  await p.locator("#charm-msg").filter({ hasText: "Search canceled. The board is unchanged." }).waitFor();
  release();
  await p.locator("#charm-search").filter({ hasText: "Search better layout" }).waitFor();
  assert.doesNotMatch(await p.textContent("#content"), /Proposed layout/, "a cancelled search's late answer is not a proposal");
  assert.equal(await p.isDisabled("#undo"), undoDisabled, "cancellation creates no undo history");
  assert.equal(await savedDocument(), before, "cancellation does not modify the persisted draft");
});

// Closing the dialog mid-search must free the planner worker, not leave it
// running for a dialog that is gone. The abort itself is observed through the
// failed request, which is the only thing that can free the worker slot.
test("closing the charms dialog cancels the running search", async t => {
  const p = await session(t);
  await install(p);
  const { promise: aborted, resolve: abortedResolve } = Promise.withResolvers();
  p.on("requestfailed", (req) => { if (req.url().endsWith("/charms") && req.failure()?.errorText === "net::ERR_ABORTED") abortedResolve(); });
  const { promise: entered, resolve: enteredResolve } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  await p.route("**/charms", async (route) => {
    enteredResolve();
    await held;
    try { await route.fulfill({ contentType: "application/json", body: JSON.stringify({ layout: { grid: { width: 10, height: 8 }, placements: [] }, before: { grid: { width: 10, height: 8 }, placements: [] }, improved: false, stalled: "unverified activation region", score: 10, beforeScore: 10, work: 1, visited: 1, truncated: false, minimums: [], unscorable: 0, objective: "average damage per hit" }) }); }
    catch { /* aborted */ }
  });
  await p.click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  await p.click("#charm-search");
  await entered;
  await p.locator("#charm-msg").filter({ hasText: "Searching layouts…" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#status").filter({ hasText: "Charm search canceled." }).waitFor();
  await aborted;
  release();
  await p.click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  assert.doesNotMatch(await p.textContent("#content"), /Proposed layout/);
});

// An edit during a pending search ends it: the answer was measured against a
// board that no longer exists, so Apply must commit the arranged board and
// never the superseded proposal.
test("editing the charm board during a search cancels it and the late answer cannot apply", async t => {
  const p = await session(t);
  await install(p);
  await p.click("#stash");
  await p.selectOption("#add-charm-sel", "Large Charm|cm2");
  await p.click("#add-charm button");
  const [large] = await p.$$eval("#stash-copies button[data-edit-copy]", (b) => b.map((x) => x.dataset.editCopy));
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: "Saved (revision" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });

  const { promise: entered, resolve: enteredResolve } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  await p.route("**/charms", async (route) => {
    enteredResolve();
    await held;
    try {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({
        layout: { grid: { width: 10, height: 8 }, placements: [{ copyId: "late", code: "cm2", x: 4, y: 4 }] },
        before: { grid: { width: 10, height: 8 }, placements: [] },
        improved: true, stalled: false, score: 99, beforeScore: 10, work: 3, visited: 3,
        truncated: false, minimums: [], unscorable: 0, objective: "average damage per hit",
      }) });
    } catch { /* aborted by the board edit */ }
  });
  await p.click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  await p.selectOption("#charm-pick", large);
  await p.click("#charm-search");
  await entered;
  await p.locator("#charm-msg").filter({ hasText: "Searching layouts…" }).waitFor();
  await p.click('[data-cell="2,3"]');
  await p.locator("#charm-list").filter({ hasText: "Large Charm" }).waitFor();
  await p.locator("#charm-search").filter({ hasText: "Search better layout" }).waitFor();
  release();
  assert.doesNotMatch(await p.textContent("#content"), /Proposed layout/, "the answer measured before the edit is not shown");
  await p.click("#charm-apply");
  await p.locator("#modal").waitFor({ state: "hidden" });
  await p.locator("#status").filter({ hasText: "Charm layout applied" }).waitFor();
  // The save is written after the dialog closes, so poll for it to land.
  let saved = null;
  for (let i = 0; i < 20 && !(saved?.placements ?? []).length; i++) {
    await new Promise((r) => setTimeout(r, 250));
    saved = await p.evaluate(async () => {
      const { Library, indexedDBBackend } = await import("/library.js");
      return (await new Library(indexedDBBackend()).loadActive())?.document?.draft?.charms;
    });
  }
  assert.deepEqual(saved?.placements?.map((c) => [c.copyId, c.x, c.y]), [[large, 2, 3]],
    "Apply committed the arranged board, not the superseded proposal at 4,4");
});

// After a cancellation, the next search must be measured against the latest
// board and the latest stock — including a copy removed while the dialog was
// closed. The first request is held so the cancellation is real; later ones
// answer immediately and are recorded for inspection.
test("a search after cancellation uses the latest board and stock", async t => {
  const p = await session(t);
  await install(p);
  await p.click("#stash");
  await p.selectOption("#add-charm-sel", "Large Charm|cm2");
  await p.click("#add-charm button");
  await p.selectOption("#add-charm-sel", "Small Charm|cm1");
  await p.click("#add-charm button");
  const [large, small] = await p.$$eval("#stash-copies button[data-edit-copy]", (b) => b.map((x) => x.dataset.editCopy));
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: "Saved (revision" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });

  const bodies = [];
  const { promise: entered, resolve: enteredResolve } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  await p.route("**/charms", async (route) => {
    bodies.push(JSON.parse(route.request().postData() ?? "{}"));
    if (bodies.length === 1) {
      enteredResolve();
      await held;
      try { await route.fulfill({ contentType: "application/json", body: "{}" }); } catch { /* cancelled */ }
    } else {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({
        layout: { grid: { width: 10, height: 8 }, placements: [{ copyId: large, code: "cm2", x: 1, y: 1 }] },
        before: { grid: { width: 10, height: 8 }, placements: [{ copyId: large, code: "cm2", x: 1, y: 1 }] },
        improved: false, stalled: "unverified activation region", score: 10, beforeScore: 10, work: 1, visited: 1,
        truncated: false, minimums: [], unscorable: 0, objective: "average damage per hit",
      }) });
    }
  });
  await p.click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  await p.click("#charm-search");
  await entered;
  await p.locator("#charm-msg").filter({ hasText: "Searching layouts…" }).waitFor();
  await p.click("#charm-search");
  await p.locator("#charm-msg").filter({ hasText: "Search canceled." }).waitFor();
  release();

  // Arrange the board and commit it, then take the Small copy out of the stash.
  await p.selectOption("#charm-pick", large);
  await p.click('[data-cell="1,1"]');
  await p.locator("#charm-list").filter({ hasText: "Large Charm" }).waitFor();
  await p.click("#charm-apply");
  await p.locator("#modal").waitFor({ state: "hidden" });
  p.on("dialog", (d) => d.accept());
  await p.click("#stash");
  await p.click(`#stash-copies button[data-remove="${small}"]`);
  await p.click("#stash-save");
  await p.locator("#stash-msg").filter({ hasText: "Saved (revision" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });

  await p.click("#charms");
  await p.locator("#charm-grid [role='row']").first().waitFor();
  await p.click("#charm-search");
  await p.locator("#content").filter({ hasText: "Searching would prove nothing yet" }).waitFor();
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[1].draft.charms.placements.map((c) => [c.copyId, c.x, c.y]), [[large, 1, 1]],
    "the new search was measured against the committed board");
  assert.ok(!bodies[1].draft.stash.copies.some((c) => c.id === small), "the new search used the current stock");
});

// The offline picker refuses before reading anything it cannot handle, and
// never sends or stores the bytes. Fixtures are built from published,
// binary-verified format constants only (signature, version 105, 833-byte
// header, gf/if/JM markers) — they exercise structural checks, not decoding.
for (const mobile of [false, true]) test(`offline save picker refuses safely at ${mobile ? "phone" : "desktop"} width`, async t => {
  const p = await session(t, mobile);
  const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];
  const checksumOf = (b) => {
    let sum = 0;
    for (let i = 0; i < b.length; i++) { sum = (((sum << 1) | (sum >>> 31)) >>> 0) + (i >= 12 && i < 16 ? 0 : b[i]); sum >>>= 0; }
    return sum;
  };
  const buildSave = ({ version = 105, signature = 0xaa55aa55, declared, itemCount = 0 } = {}) => {
    // Stat id 0 (9 zero bits), value 100 (10 bits), 0x1FF terminator (9 ones),
    // LSB-first: bytes 0x00, 0x64, 0xF8, 0x0F.
    const stats = new Uint8Array([0x00, 0x64, 0xf8, 0x0f]);
    const body = new Uint8Array(833 + 2 + stats.length + 2 + 30 + 4);
    body.set(u32(signature), 0);
    body.set(u32(version), 4);
    body.set(u32(declared ?? body.length), 8);
    // The verified Woo! quest section lives inside the fixed header.
    body.set([0x57, 0x6f, 0x6f, 0x21], 403);
    body.set([6, 0, 0, 0, 0x2a, 0x01], 407);
    body.set([0x57, 0x53], 701);
    body.set([0x67, 0x66], 833);
    body.set(stats, 835);
    body.set([0x69, 0x66], 835 + stats.length);
    body.set([0x4a, 0x4d], 835 + stats.length + 32);
    body.set([itemCount & 255, (itemCount >> 8) & 255], 835 + stats.length + 34);
    body.set(u32(checksumOf(body)), 12);
    return body;
  };
  // Wait for this selection's own refusal text, not the generic prefix a
  // previous selection may already have left in the report.
  const pick = async (name, buffer, expected) => {
    await p.setInputFiles("#d2s-file", { name, mimeType: "application/octet-stream", buffer: Buffer.from(buffer) });
    await p.locator("#d2s-report").filter({ hasText: expected }).waitFor({ timeout: 10000 });
  };
  await install(p);
  const before = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    return JSON.stringify({ active: (await lib.loadActive())?.document, stash: await lib.loadStash() });
  });
  const leaked = [];
  p.on("request", (req) => { const body = req.postData(); if (body && body.includes("SENTINEL-NAME")) leaked.push(req.url()); });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();

  // Oversized: refused from file.size alone, before any read.
  await pick("huge.d2s", new Uint8Array(4 * 1024 * 1024 + 1), "exceeds the 4194304 byte limit");
  // Empty and malformed inputs get specific reasons, not guesses.
  await pick("empty.d2s", new Uint8Array(0), "the file is empty");
  await pick("bad-sig.d2s", buildSave({ signature: 0x4d4a0000 }), "signature is 0x4d4a0000, expected 0xaa55aa55");
  await pick("v97.d2s", buildSave({ version: 97 }), "Unsupported save version 97");
  // A structurally valid save decodes: the profile is verified, so the
  // review screen appears instead of a refusal. Planning is not
  // requested, so no request carries the decoded record either.
  const valid = buildSave();
  valid.set([...Buffer.from("SENTINEL-NAME")], 0x12b);
  valid.set(u32(checksumOf(valid)), 12);
  await pick("valid.d2s", valid, "profile f47a440");
  // A replaced selection is decided by the newest file, not the stale one.
  await p.setInputFiles("#d2s-file", { name: "first.d2s", mimeType: "application/octet-stream", buffer: Buffer.from(buildSave({ signature: 1 })) });
  await p.setInputFiles("#d2s-file", { name: "second.d2s", mimeType: "application/octet-stream", buffer: Buffer.from(buildSave({ version: 98 })) });
  await p.locator("#d2s-report").filter({ hasText: "Unsupported save version 98" }).waitFor({ timeout: 10000 });
  assert.deepEqual(leaked, [], "no request carried the save bytes");
  const after = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    return JSON.stringify({ active: (await lib.loadActive())?.document, stash: await lib.loadStash() });
  });
  assert.equal(after, before, "refused imports leave the active build and stash unchanged");
  await p.keyboard.press("Escape");
  await p.locator("#modal").waitFor({ state: "hidden" });
});

test("a real save reviews, plans and imports a build at desktop and phone widths", async t => {
  const { existsSync } = await import("node:fs");
  const fixture = new URL("../test/fixtures/d2s/real/TC02-TestABC.d2s", import.meta.url);
  if (!existsSync(fixture)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  for (const mobile of [false, true]) {
    const p = await session(t, mobile);
    await p.click("#builds");
    await p.locator("#d2s-file").waitFor();
    const { readFile } = await import("node:fs/promises");
    await p.setInputFiles("#d2s-file", { name: "TC02-TestABC.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
    // The review screen names the character before anything is written.
    await p.locator("#d2s-report").filter({ hasText: "TestABC" }).waitFor({ timeout: 10000 });
    await p.locator("#d2s-plan").click();
    await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
    await p.locator("#d2s-confirm").click();
    await p.locator("#modal").waitFor({ state: "hidden" });
    await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
  }
});

test("review selections reach the server: primary skill, weapon set, level-99 projection", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC55-FrozenOrbHydra.d2s", import.meta.url);
  if (!existsSync(fixture)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  const posts = [];
  p.on("request", (req) => {
    if (req.url().endsWith("/offline-import")) posts.push(JSON.parse(req.postData()));
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC55-FrozenOrbHydra.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "FrozenOrbHydra" }).waitFor({ timeout: 10000 });
  await p.selectOption("#d2s-skill", "36");
  await p.selectOption("#d2s-weapon-set", "1");
  await p.locator("#d2s-projection").check();
  await p.locator("#d2s-plan").click();
  await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
  assert.ok(posts.length >= 1, "expected an offline-import request");
  assert.equal(posts[0].primarySkill, "36", "primary skill selection must reach the server");
  assert.equal(posts[0].selectedWeaponSet, 1, "alternate weapon set must reach the server");
  assert.equal(posts[0].level99Projection, true, "level-99 projection must reach the server");
  await p.locator("#d2s-confirm").click();
  await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
});

test("a delayed import response cannot replace a newer selection", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const laura = new URL("../test/fixtures/d2s/real/TC79-Laura.d2s", import.meta.url);
  const stra = new URL("../test/fixtures/d2s/real/TC71-StraFoHdin.d2s", import.meta.url);
  if (!existsSync(laura) || !existsSync(stra)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held = false;
  await p.route("**/offline-import", async (route) => {
    if (!held) { held = true; await gate; }
    await route.continue();
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC79-Laura.d2s", mimeType: "application/octet-stream", buffer: await readFile(laura) });
  await p.locator("#d2s-report").filter({ hasText: "Laura" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  // Laura's plan request is now held. Select a different character.
  await p.setInputFiles("#d2s-file", { name: "TC71-StraFoHdin.d2s", mimeType: "application/octet-stream", buffer: await readFile(stra) });
  await p.locator("#d2s-report").filter({ hasText: "StraFoHdin" }).waitFor({ timeout: 10000 });
  release();
  await p.waitForTimeout(1500);
  const text = await p.locator("#d2s-report").textContent();
  assert.ok(text.includes("StraFoHdin"), "newer selection must win");
  assert.ok(!text.includes("Laura"), "stale Laura response must not replace the review");
  await p.route("**/offline-import", (route) => route.continue());
});

test("a delayed import response cannot overwrite a rejected file", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const laura = new URL("../test/fixtures/d2s/real/TC79-Laura.d2s", import.meta.url);
  if (!existsSync(laura)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held = false;
  await p.route("**/offline-import", async (route) => {
    if (!held) { held = true; await gate; }
    await route.continue();
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC79-Laura.d2s", mimeType: "application/octet-stream", buffer: await readFile(laura) });
  await p.locator("#d2s-report").filter({ hasText: "Laura" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  // Laura's plan request is held. Select an empty file: the refusal
  // must win, and Laura's late response must not replace it.
  await p.setInputFiles("#d2s-file", { name: "empty.d2s", mimeType: "application/octet-stream", buffer: Buffer.alloc(0) });
  await p.locator("#d2s-report").filter({ hasText: "empty" }).waitFor({ timeout: 10000 });
  release();
  await p.waitForTimeout(1500);
  const text = await p.locator("#d2s-report").textContent();
  assert.ok(text.includes("empty"), "the refusal must remain visible");
  assert.ok(!text.includes("Review import"), "stale plan must not render the confirmation screen");
  await p.route("**/offline-import", (route) => route.continue());
});

test("transfer history survives a no-selection re-import", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const first = new URL("../test/fixtures/d2s/real/TC56-VikingBarbie.d2s", import.meta.url);
  const second = new URL("../test/fixtures/d2s/real/TC72-VikingBarbie.d2s", import.meta.url);
  if (!existsSync(first) || !existsSync(second)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  const importSave = async (fixture, pickFirstCandidate) => {
    await p.click("#builds");
    await p.locator("#d2s-file").waitFor();
    await p.setInputFiles("#d2s-file", { name: fixture.pathname.split("/").pop(), mimeType: "application/octet-stream", buffer: await readFile(fixture) });
    await p.locator("#d2s-report").filter({ hasText: "VikingBarbie" }).waitFor({ timeout: 10000 });
    await p.locator("#d2s-projection").check();
    await p.locator("#d2s-plan").click();
    await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
    if (pickFirstCandidate) await p.locator(".d2s-stash").nth(2).check(); // Nightwing's Veil: a candidate checkedCopy accepts
    await p.locator("#d2s-confirm").click();
    await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
  };
  await importSave(first, true);
  await importSave(second, false);
  // Third import: select the originally transferred possession again.
  // The re-plan must report it as already imported, not transfer it.
  let replan;
  p.on("response", async (res) => {
    if (res.url().endsWith("/offline-import") && res.request().postDataJSON()?.stashSelection?.length) {
      replan = await res.json();
    }
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC56-VikingBarbie.d2s", mimeType: "application/octet-stream", buffer: await readFile(first) });
  await p.locator("#d2s-report").filter({ hasText: "VikingBarbie" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-projection").check();
  await p.locator("#d2s-plan").click();
  await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
  await p.locator(".d2s-stash").nth(2).check();
  await p.locator("#d2s-confirm").click();
  await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
  assert.ok(replan, "expected a re-plan with the transfer selection");
  assert.ok(replan.plan.report.omissions.some((o) => o.includes("already imported")), "history must survive the no-selection import");
  assert.equal(replan.plan.stashAdditions.length, 0, "no duplicate transfer");
});

test("identical transferred copies are remembered as a multiset", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC55-FrozenOrbHydra.d2s", import.meta.url);
  if (!existsSync(fixture)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  const importSave = async (pickIndices) => {
    await p.click("#builds");
    await p.locator("#d2s-file").waitFor();
    await p.setInputFiles("#d2s-file", { name: "TC55-FrozenOrbHydra.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
    await p.locator("#d2s-report").filter({ hasText: "FrozenOrbHydra" }).waitFor({ timeout: 10000 });
    await p.locator("#d2s-projection").check();
    await p.locator("#d2s-plan").click();
    await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
    for (const i of pickIndices) await p.locator(".d2s-stash").nth(i).check();
    await p.locator("#d2s-confirm").click();
    await p.locator("#status").filter({ hasText: /Imported|already imported/ }).waitFor({ timeout: 10000 });
  };
  // Transfer two identical Guillaume's Face copies (candidate indices 1 and 2).
  await importSave([1, 2]);
  // Re-import without selections: history must be preserved.
  await importSave([]);
  // Reselect the same two: both must be reported as already imported.
  let replan;
  p.on("response", async (res) => {
    if (res.url().endsWith("/offline-import") && res.request().postDataJSON()?.stashSelection?.length) {
      replan = await res.json();
    }
  });
  await importSave([1, 2]);
  assert.ok(replan, "expected a re-plan with the transfer selection");
  const already = replan.plan.report.omissions.filter((o) => o.includes("already imported"));
  assert.equal(already.length, 2, "both identical copies must be remembered");
  assert.equal(replan.plan.stashAdditions.length, 0, "no duplicate transfer");
});

test("a genuinely new third identical copy imports after two are held", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC55-FrozenOrbHydra.d2s", import.meta.url);
  if (!existsSync(fixture)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  const importSave = async (pickIndices) => {
    await p.evaluate(() => document.querySelector("#modal")?.close?.());
    await p.click("#builds");
    await p.locator("#d2s-file").waitFor();
    await p.setInputFiles("#d2s-file", { name: "TC55-FrozenOrbHydra.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
    await p.locator("#d2s-report").filter({ hasText: "FrozenOrbHydra" }).waitFor({ timeout: 10000 });
    await p.locator("#d2s-projection").check();
    await p.locator("#d2s-plan").click();
    await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
    for (const i of pickIndices) await p.locator(".d2s-stash").nth(i).check();
    const before = await p.locator("#status").textContent();
    await p.locator("#d2s-confirm").click();
    await p.waitForFunction((prev) => document.querySelector("#status")?.textContent !== prev, before, { timeout: 10000 });
  };
  const stashCopies = () => p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const stash = await new Library(indexedDBBackend()).loadStash();
    return (stash?.copies ?? []).filter((c) => c.name === "Guillaume's Face");
  });
  // Transfer two identical copies (candidate indices 1 and 2).
  await importSave([1, 2]);
  assert.equal((await stashCopies()).length, 2, "two copies held");
  // Re-import without selections, then reselect both: still two.
  await importSave([]);
  await importSave([1, 2]);
  assert.equal((await stashCopies()).length, 2, "reselection must not duplicate");
  // A genuinely new third copy (index 5) must import: its id must
  // not collide with the held copies after pool reordering.
  await importSave([5]);
  assert.equal((await stashCopies()).length, 3, "the third copy imports with a fresh id");
});

test("a delayed HTTP error cannot overwrite a newer selection", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const laura = new URL("../test/fixtures/d2s/real/TC79-Laura.d2s", import.meta.url);
  const stra = new URL("../test/fixtures/d2s/real/TC71-StraFoHdin.d2s", import.meta.url);
  if (!existsSync(laura) || !existsSync(stra)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held = false;
  await p.route("**/offline-import", async (route) => {
    if (!held) { held = true; await gate; await route.fulfill({ status: 500, body: JSON.stringify({ error: "stale failure" }) }); return; }
    await route.continue();
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC79-Laura.d2s", mimeType: "application/octet-stream", buffer: await readFile(laura) });
  await p.locator("#d2s-report").filter({ hasText: "Laura" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  await p.setInputFiles("#d2s-file", { name: "TC71-StraFoHdin.d2s", mimeType: "application/octet-stream", buffer: await readFile(stra) });
  await p.locator("#d2s-report").filter({ hasText: "StraFoHdin" }).waitFor({ timeout: 10000 });
  release();
  await p.waitForTimeout(1500);
  const text = await p.locator("#d2s-report").textContent();
  assert.ok(text.includes("StraFoHdin"), "newer selection must win");
  assert.ok(!text.includes("stale failure"), "delayed error must not replace the newer review");
  await p.route("**/offline-import", (route) => route.continue());
});

test("a superseded read failure cannot replace the current save verdict", async t => {
  const p = await session(t);
  await p.click("#builds");
  await p.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if (this.name !== "pending.d2s") return read.call(this);
      return new Promise((_, reject) => { window.rejectRead = () => reject(new Error("read failed")); });
    };
  });
  const pick = (name, size) => p.setInputFiles("#d2s-file", { name, mimeType: "application/octet-stream", buffer: Buffer.alloc(size) });
  await pick("pending.d2s", 16);
  await p.waitForFunction(() => !!window.rejectRead);
  await pick("empty.d2s", 0);
  const report = p.locator("#d2s-report");
  await report.filter({ hasText: "the file is empty" }).waitFor();
  await p.evaluate(() => window.rejectRead());
  assert.match(await report.textContent(), /the file is empty/);
});

test("an explicit quest reward makes twelve hard points legal at level 12, unresolved stays unscored", async t => {
  const p = await session(t);
  await install(p, {
    level: 12, difficulty: "normal", questsDone: false,
    ranks: { "Fire Bolt": 11, "Fire Ball": 1 },
    questRewards: { mode: "explicit", earned: { normal: ["skill-1"] } },
  });
  await p.locator("#spent").filter({ hasText: "12 / 12" }).waitFor();
  await p.locator("#damage").filter({ hasText: /\d/ }).waitFor();
  // Same draft as unresolved: the planner refuses to score it.
  await p.click("#options");
  await p.locator('input[name="qmode"][value="unresolved"]').check();
  await p.click('#form button.gold');
  await p.locator("#status").filter({ hasText: /unresolved/i }).waitFor({ timeout: 10000 });
  // An unresolved draft asserts no budget at all: the point summary stops
  // publishing the eleven-point total it computed a moment ago.
  await p.locator("#spent").filter({ hasText: "budget not chosen" }).waitFor();
  await p.locator("#spent.bad").waitFor({ state: "detached" });
  // The kept draft stays unscored across a reload with the same explanation.
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  await p.reload();
  await p.locator("#spent").filter({ hasText: "budget not chosen" }).waitFor({ timeout: LOAD_BUDGET });
  await p.locator("#status").filter({ hasText: /unresolved/i }).waitFor({ timeout: LOAD_BUDGET });
  await p.locator("#budget").filter({ hasText: "quest rewards unresolved" }).waitFor();
  await p.locator("#damage").filter({ hasText: "— per hit" }).waitFor();
});

test("quest settings model explicit rewards per difficulty and preserve them on save and reload", async t => {
  const p = await session(t);
  await install(p, { level: 12, difficulty: "normal", questsDone: false, ranks: { "Fire Bolt": 11, "Fire Ball": 1 } });
  // Twelve hard points against an eleven-point budget is shown as overspent.
  await p.locator("#spent").filter({ hasText: "12 / 11 spent" }).waitFor();
  await p.locator("#spent.bad").waitFor();
  await p.click("#options");
  await p.locator('input[name="qmode"][value="explicit"]').check();
  await p.locator('.q-earned[data-tier="normal"][data-id="skill-1"]').check();
  await p.click('#form button.gold');
  await p.locator("#spent").filter({ hasText: "12 / 12" }).waitFor();
  // The settings edit is only durable once the debounced save has written:
  // reloading before that would test the previous revision, not the choice.
  await p.locator("#savestate").filter({ hasText: "Saved" }).waitFor();
  await p.reload();
  await p.locator("#damage").filter({ hasText: /\d/ }).waitFor({ timeout: LOAD_BUDGET });
  await p.locator("#spent").filter({ hasText: "12 / 12" }).waitFor();
});

test("choosing the legacy-credit assumption re-plans the review before anything is written", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC02-TestABC.d2s", import.meta.url);
  if (!existsSync(fixture)) { console.log("skipped: run `npm run fetch-fixtures` to install real saves"); return; }
  const p = await session(t);
  const plans = [];
  p.on("request", (req) => { if (req.url().endsWith("/offline-import")) plans.push(JSON.parse(req.postData())); });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC02-TestABC.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "TestABC" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  const report = p.locator("#d2s-report");
  // The default review states the save proves nothing.
  await report.filter({ hasText: "No quest reward is attested" }).waitFor({ timeout: 10000 });
  await p.locator('input[name="d2s-assumption"][value="legacy-all"]').check();
  // The numbers follow the assumption: the same panel now names the chosen
  // disclosed assumption instead of the no-credit budget.
  await report.filter({ hasText: /disclosed assumption you chose/ }).waitFor({ timeout: 10000 });
  assert.deepEqual(plans.map(q => q.questAssumption), ["none", "legacy-all"], "changing the assumption re-plans on the server");
  await p.locator('input[name="d2s-assumption"][value="unresolved"]').check();
  await report.filter({ hasText: /left unresolved by choice/ }).waitFor({ timeout: 10000 });
  await p.locator('input[name="d2s-assumption"][value="legacy-all"]').check();
  await report.filter({ hasText: /disclosed assumption you chose/ }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-confirm").click();
  await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
  // The committed build carries the assumption that was displayed.
  const stored = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return (await new Library(indexedDBBackend()).loadActive())?.document.draft;
  });
  assert.equal(stored.questsDone, true, "the imported draft keeps the chosen assumption");
});

for (const mobile of [false, true]) test(`quest review shows decoded states and an assumption choice at ${mobile ? "phone" : "desktop"} width`, async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC02-TestABC.d2s", import.meta.url);
  if (!existsSync(fixture)) { console.log("skipped: run `npm run fetch-fixtures` to install real saves"); return; }
  const p = await session(t, mobile);
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC02-TestABC.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "Den of Evil" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  await p.locator("#d2s-report").filter({ hasText: "Quest credit assumption" }).waitFor({ timeout: 10000 });
  await p.locator('input[name="d2s-assumption"][value="legacy-all"]').check();
  await p.locator("#d2s-confirm").click();
  await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
});

test("an unprojected level-100 save gets its own reason, not a rendering failure", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC56-VikingBarbie.d2s", import.meta.url);
  if (!existsSync(fixture)) { console.log("skipped: run `npm run fetch-fixtures` to install real saves"); return; }
  const p = await session(t);
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC56-VikingBarbie.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "level 100" }).waitFor({ timeout: 10000 });
  // Deliberately do not tick the projection: the review must explain the
  // level limit and offer no quest-credit choice for a build it cannot make.
  await p.locator("#d2s-plan").click();
  const report = p.locator("#d2s-report");
  await report.filter({ hasText: /level-99 planner limit/ }).waitFor({ timeout: 10000 });
  assert.match(await report.textContent(), /No build was created/);
  assert.doesNotMatch(await report.textContent(), /Cannot read properties|undefined/, "the review must not touch an absent draft");
  assert.equal(await p.locator('input[name="d2s-assumption"]').count(), 0, "no credit choice without a draft");
});

test("partial credit ticked in the review is the credit the build is planned with", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC02-TestABC.d2s", import.meta.url);
  if (!existsSync(fixture)) { console.log("skipped: run `npm run fetch-fixtures` to install real saves"); return; }
  const p = await session(t);
  const plans = [];
  p.on("request", (req) => { if (req.url().endsWith("/offline-import")) plans.push(JSON.parse(req.postData()).questAssumption); });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC02-TestABC.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "TestABC" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  const report = p.locator("#d2s-report");
  // The fresh level-42 Barbarian reconciles exactly with no credit.
  await report.filter({ hasText: /match the projected budget exactly/ }).waitFor({ timeout: 10000 });
  await p.locator('input[name="d2s-assumption"][value="explicit"]').check();
  await p.locator('.d2s-earned[data-tier="normal"][data-id="skill-1"]').check();
  await report.filter({ hasText: /reward profile you chose \(normal:skill-1\)/ }).waitFor({ timeout: 10000 });
  // Projected skill budget follows the one earned point: 41 + 1.
  await report.locator("table tbody tr").filter({ hasText: "Skill" }).filter({ hasText: "42" }).waitFor();
  // Choosing "explicit" with nothing ticked is itself a choice (no credit),
  // then the ticked point re-plans: the server saw exactly these profiles.
  assert.deepEqual(plans, ["none", "{}", '{"normal":["skill-1"]}'], "the ticked credit is what the server planned");
  await p.locator("#d2s-confirm").click();
  await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
  const stored = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    return (await new Library(indexedDBBackend()).loadActive())?.document.draft;
  });
  assert.deepEqual(stored.questRewards, { mode: "explicit", earned: { normal: ["skill-1"] } });
  assert.equal(stored.questsDone, false);
});

test("a failed assumption re-plan cannot overwrite a newer character selection", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const laura = new URL("../test/fixtures/d2s/real/TC79-Laura.d2s", import.meta.url);
  const stra = new URL("../test/fixtures/d2s/real/TC71-StraFoHdin.d2s", import.meta.url);
  if (!existsSync(laura) || !existsSync(stra)) {
    console.log("skipped: run `npm run fetch-fixtures` to install real saves");
    return;
  }
  const p = await session(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let seen = 0;
  await p.route("**/offline-import", async (route) => {
    seen += 1;
    if (seen === 2) { await gate; return route.abort(); } // the assumption re-plan dies
    await route.continue();
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC79-Laura.d2s", mimeType: "application/octet-stream", buffer: await readFile(laura) });
  await p.locator("#d2s-report").filter({ hasText: "Laura" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-plan").click();
  await p.locator('input[name="d2s-assumption"][value="legacy-all"]').waitFor({ timeout: 10000 });
  await p.locator('input[name="d2s-assumption"][value="legacy-all"]').check();
  // Laura's assumption request is in flight. Pick a different character.
  await p.setInputFiles("#d2s-file", { name: "TC71-StraFoHdin.d2s", mimeType: "application/octet-stream", buffer: await readFile(stra) });
  await p.locator("#d2s-report").filter({ hasText: "StraFoHdin" }).waitFor({ timeout: 10000 });
  release();
  await p.waitForTimeout(1200);
  const text = await p.locator("#d2s-report").textContent();
  assert.ok(text.includes("StraFoHdin"), "the newer selection must survive the stale failure");
  assert.doesNotMatch(text, /Failed to fetch|net::ERR/, "a lost answer may not surface as the new character's error");
  await p.route("**/offline-import", (route) => route.continue());
});

test("cancelling a review cannot commit a build that is still being planned", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC56-VikingBarbie.d2s", import.meta.url);
  if (!existsSync(fixture)) { console.log("skipped: run `npm run fetch-fixtures` to install real saves"); return; }
  const p = await session(t);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let seen = 0;
  await p.route("**/offline-import", async (route) => {
    seen += 1;
    if (seen > 1) await gate; // the Create build request hangs
    await route.continue();
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC56-VikingBarbie.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "VikingBarbie" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-projection").check();
  await p.locator("#d2s-plan").click();
  await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
  await p.locator(".d2s-stash").nth(2).check(); // Nightwing's Veil
  await p.locator("#d2s-confirm").click();
  await p.waitForTimeout(300);            // the request is in flight
  await p.locator("#d2s-cancel").click();
  await p.locator("#d2s-report").filter({ hasText: "Import cancelled." }).waitFor();
  release();
  await p.waitForTimeout(1500);
  assert.match(await p.locator("#d2s-report").textContent(), /Import cancelled\./, "cancel must not be overwritten");
  const state = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    return { names: (await lib.list()).map((r) => r.name), stashCopies: (await lib.loadStash())?.copies.length ?? 0 };
  });
  assert.ok(!state.names.includes("VikingBarbie"), `cancelled import must write no build: ${JSON.stringify(state.names)}`);
  assert.equal(state.stashCopies, 0, "and no stash transfer");
  await p.route("**/offline-import", (route) => route.continue());
});

test("a transfer ticked while the review is replanning stays ticked", async t => {
  const { existsSync } = await import("node:fs");
  const { readFile } = await import("node:fs/promises");
  const fixture = new URL("../test/fixtures/d2s/real/TC56-VikingBarbie.d2s", import.meta.url);
  if (!existsSync(fixture)) { console.log("skipped: run `npm run fetch-fixtures` to install real saves"); return; }
  const p = await session(t);
  const plans = [];
  p.on("request", (req) => {
    if (!req.url().endsWith("/offline-import")) return;
    const body = JSON.parse(req.postData());
    plans.push({ assumption: body.questAssumption, stash: (body.stashSelection ?? []).length });
  });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let seen = 0;
  await p.route("**/offline-import", async (route) => {
    seen += 1;
    if (seen === 2) await gate; // the assumption re-plan hangs
    await route.continue();
  });
  await p.click("#builds");
  await p.locator("#d2s-file").waitFor();
  await p.setInputFiles("#d2s-file", { name: "TC56-VikingBarbie.d2s", mimeType: "application/octet-stream", buffer: await readFile(fixture) });
  await p.locator("#d2s-report").filter({ hasText: "VikingBarbie" }).waitFor({ timeout: 10000 });
  await p.locator("#d2s-projection").check();
  await p.locator("#d2s-plan").click();
  await p.locator("#d2s-confirm").waitFor({ timeout: 10000 });
  await p.locator('input[name="d2s-assumption"][value="legacy-all"]').check();
  // The re-plan is in flight; choose a transfer while waiting.
  await p.locator(".d2s-stash").nth(2).check(); // Nightwing's Veil
  const chosen = await p.locator(".d2s-stash").nth(2).getAttribute("data-key");
  release();
  await p.locator("#d2s-report").filter({ hasText: /legacy credit/ }).waitFor({ timeout: 10000 });
  const checkedKeys = await p.$$eval(".d2s-stash", (els) => els.filter((e) => e.checked).map((e) => e.dataset.key));
  assert.deepEqual(checkedKeys, [chosen], "the answer must not restore an older transfer snapshot");
  await p.locator("#d2s-confirm").click();
  await p.locator("#status").filter({ hasText: "Imported" }).waitFor({ timeout: 10000 });
  const stored = await p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    const rec = await lib.loadActive();
    return { name: rec?.name, stash: (await lib.loadStash())?.copies.map((c) => c.name) ?? null, raw: JSON.stringify(await lib.backend.get("stash", "stash"))?.slice(0, 120) };
  });
  assert.equal(stored.stash.length, 1, "the ticked transfer is committed with the build");
  assert.deepEqual(plans.at(-1), { assumption: "legacy-all", stash: 1 }, "the committed plan carried both");
});

async function openTransferReview(t) {
  const { existsSync, readFileSync } = await import("node:fs");
  const name = "TC56-VikingBarbie.d2s";
  const fixture = new URL("../test/fixtures/d2s/real/" + name, import.meta.url);
  if (!existsSync(fixture)) { t.skip("run npm run fetch-fixtures"); return; }
  const p = await session(t);
  await p.click("#builds");
  await p.setInputFiles("#d2s-file", { name, mimeType: "application/octet-stream", buffer: readFileSync(fixture) });
  await p.check("#d2s-projection");
  await p.click("#d2s-plan");
  const copy = p.locator(".d2s-stash").nth(2);
  await copy.check();
  return { p, copy };
}

async function importState(p) {
  return p.evaluate(async () => {
    const { Library, indexedDBBackend } = await import("/library.js");
    const lib = new Library(indexedDBBackend());
    return {
      builds: (await lib.list()).map(r => r.id).sort(),
      active: (await lib.loadActive())?.id,
      copies: (await lib.loadStash())?.copies.map(c => c.id) ?? [],
      history: JSON.parse(localStorage.getItem("d2s-transferred:VikingBarbie") ?? "[]"),
    };
  });
}

test("clearing the last transfer after quest replanning creates only the build", async t => {
  const review = await openTransferReview(t);
  if (!review) return;
  const { p, copy } = review;
  const before = await importState(p);
  await p.check('input[name="d2s-assumption"][value="legacy-all"]');
  await p.locator("#d2s-report").filter({ hasText: "disclosed assumption you chose" }).waitFor();
  assert.ok(await copy.isChecked());
  await copy.uncheck();
  await p.click("#d2s-confirm");
  await p.locator("#modal").waitFor({ state: "hidden" });
  const after = await importState(p);
  assert.equal(after.builds.length, before.builds.length + 1);
  assert.deepEqual(after.copies, before.copies);
  assert.deepEqual(after.history, before.history);
});

for (const dismissal of ["Escape", "close button"]) test(dismissal + " discards a pending offline transfer", async t => {
  const review = await openTransferReview(t);
  if (!review) return;
  const { p } = review;
  const before = await importState(p);
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  await p.route("**/offline-import", async route => {
    const response = await route.fetch();
    held.resolve();
    await release.promise;
    await route.fulfill({ response });
  });
  await p.click("#d2s-confirm");
  await held.promise;
  if (dismissal === "Escape") await p.keyboard.press("Escape");
  else await p.click("#close");
  await p.locator("#modal").waitFor({ state: "hidden" });
  const finished = p.waitForEvent("requestfinished", r => r.url().endsWith("/offline-import"));
  release.resolve();
  await finished;
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(await importState(p), before);
});

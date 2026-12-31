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
after(async () => {
  server?.kill();
  await browser?.close();
});

async function session(t, mobile = false) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
  const errors = [];
  ctx.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  t.after(async () => { await ctx.close(); assert.deepEqual(errors, []); });
  ctx.setDefaultTimeout(5000);
  const p = await ctx.newPage();
  await p.goto(url);
  await p.locator("#damage").filter({ hasText: "212.9" }).waitFor();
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
  await a.locator("#stash-msg").filter({ hasText: /Saved/ }).waitFor();
  await b.fill('[data-rune="r12"]', "2");
  await b.click("#stash-save");
  await b.locator("#stash-msg").filter({ hasText: /Save failed/ }).waitFor();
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
  await p.locator("#upg-filters button").click();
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
  await p.locator("#damage").filter({ hasText: baseline }).waitFor();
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
  await p.locator("#damage").filter({ hasText: baseline }).waitFor();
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

  // Exact rolls are edited here, on the hireling's own item.
  await click('[data-act="choose"][data-slot="helm"]');
  await p.fill("#merc-query", "Tarnhelm");
  await p.locator("#merc-matches [data-row]").first().locator('button[data-act="pick"]').click();
  await p.locator("#merc-props").waitFor();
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

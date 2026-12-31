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

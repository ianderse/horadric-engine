import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

test("planner isolates local requests and verifies previews before acceptance", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message)
    .trim()
    .match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const input = {
    class: "Sorceress",
    level: 30,
    difficulty: "normal",
    skill: "Fire Ball",
    roll: "avg",
    spareStats: "vitality",
    objective: "hit",
    questsDone: true,
    constraints: {},
    equipment: { gloves: { id: "unique:Magefist", base: "tgl" } },
    locks: ["gloves"],
    ranks: { "Fire Bolt": 1, "Fire Ball": 5 },
    keep: { Warmth: 3, Teleport: 1 },
  };
  const call = (url: string, body: unknown, origin = root) =>
    fetch(root + url, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin },
      body: JSON.stringify(body),
    });
  assert.equal((await call("/inspect", input, "https://example.invalid")).status, 403);
  assert.equal((await call("/inspect", { ...input, level: 0 })).status, 400);
  const running = call("/optimize", input);
  const manual = await (await call("/inspect", input)).json();
  assert.equal(manual.reservation.reserved, 7);
  assert.equal(manual.result.skillPoints["Fire Ball"], 5);
  const preview = await (await running).json();
  assert.equal(preview.status, "ready", preview.error);
  assert.equal(preview.next.ranks.Teleport, 1);
  assert.deepEqual(preview.next.equipment.gloves, input.equipment.gloves);
  assert.deepEqual((await (await call("/inspect", preview.next)).json()).result, preview.result);
  assert.equal((await (await call("/optimize", preview.next)).json()).status, "unchanged");
  const unmet = await (
    await call("/optimize", { ...input, inventory: { items: ["Magefist"] }, constraints: { life: 99999 } })
  ).json();
  assert.equal(unmet.status, "unmet");
  assert.match(unmet.result.unmet.join(), /life/);

  const inspect = async (changes: Record<string, unknown>) =>
    (await call("/inspect", { ...input, ...changes })).json();
  const target = { kind: "average", difficulty: "hell" };
  const clean = await inspect({});
  const nested = await inspect({ target, enemyResist: { all: 90 }, monster: "unknown" });
  assert.equal(nested.target.difficulty, "normal");
  assert.equal(nested.result.damageExact, clean.result.damageExact);
  assert.ok((await inspect({ ownership: "private" })).error);
  assert.equal((await inspect({ ownership: "unrestricted", inventory: {} })).result.damageExact, clean.result.damageExact);
  const timing = { stat: "ias", breakpoints: [{ minimum: 0, frames: 9 }],
    context: { class: "Sorceress", skill: "Fire Ball", weapon: "empty", offhand: "empty" } };
  assert.equal((await inspect({ timing, objective: "dps" })).result.throughput.frames, 9);
  const stale = { ...timing, context: { ...timing.context, weapon: "old" } };
  assert.match((await inspect({ timing: stale, objective: "dps" })).error, /different weapon/);
  assert.equal((await inspect({ timing: stale })).result.damageExact, clean.result.damageExact);

  const stash = { copies: [{ id: "glove", name: "Magefist", kind: "item", base: "tgl" }] };
  const owned = { ...input, ownership: "stash", stash, stashRevision: 8,
    equipment: { gloves: { ...input.equipment.gloves, copyId: "glove" } } };
  assert.equal((await call("/validate-stash", stash)).status, 200);
  assert.equal((await call("/validate-stash", { copies: [{ ...stash.copies[0], base: "rin" }] })).status, 400);
  const applied = await (await call("/optimize", owned)).json();
  assert.equal(applied.status, "ready", applied.error);
  assert.equal(applied.stashRevision, 8);
  assert.equal(applied.next.equipment.gloves.copyId, "glove");
  assert.ok(!("stash" in applied.next) && !("stashRevision" in applied.next));
  assert.deepEqual((await inspect({ ...applied.next, stash })).result, applied.result);
});

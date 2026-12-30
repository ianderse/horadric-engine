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
  assert.equal(preview.status, "ready");
  assert.equal(preview.next.ranks.Teleport, 1);
  assert.deepEqual(preview.next.equipment.gloves, input.equipment.gloves);
  assert.deepEqual((await (await call("/inspect", preview.next)).json()).result, preview.result);
  assert.equal((await (await call("/optimize", preview.next)).json()).status, "unchanged");
  const unmet = await (
    await call("/optimize", { ...input, inventory: { items: ["Magefist"] }, constraints: { life: 99999 } })
  ).json();
  assert.equal(unmet.status, "unmet");
  assert.match(unmet.result.unmet.join(), /life/);
});

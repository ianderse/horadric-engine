import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

test("MCP evaluate_build accepts per-socket fillers and roll overrides", async () => {
  const child = spawn("node", ["dist/server.mjs"], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let nextId = 1;
  lines.on("line", (line) => {
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method: string, params: Record<string, unknown>): Promise<Record<string, any>> => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  try {
    const init = await send("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.equal(init.error, undefined);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    const res = await send("tools/call", {
      name: "evaluate_build",
      arguments: {
        class: "Sorceress", level: 80, skill: "Fire Ball",
        skillPoints: { "Fire Ball": 1, "Fire Bolt": 1 },
        exactGear: {
          ring1: { id: "unique:Ring of Engagement", base: "rin", rolls: { "2:hp": 20 } },
          armor: { id: "unique:Spirit Forge", base: "xng", fillers: ["r08", null] },
        },
      },
    });
    assert.equal(res.error, undefined);
    assert.equal(res.result?.isError, undefined);
    const payload = JSON.parse(res.result.content[0].text);
    assert.deepEqual(payload.gear.find((g: { slot: string }) => g.slot === "ring1").exact.rolls, { "2:hp": 20 });
    assert.deepEqual(payload.gear.find((g: { slot: string }) => g.slot === "armor").exact.fillers, ["r08", null]);
  } finally {
    child.kill();
  }
});

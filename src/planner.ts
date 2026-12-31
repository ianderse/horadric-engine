import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { z } from "zod";
import { Service } from "./service.ts";
import { catalog } from "./catalog.ts";
import { num, parseClass } from "./data.ts";
import { SLOTS, type Request, type Equipment } from "./optimize.ts";
import { mapCharacter, parseCharacterId } from "./character-import.ts";

const name = z.string().trim().min(1).max(150);
const numbers = z.record(name, z.number().finite());
const character = z.object({
  class: name,
  level: z.number().int().min(1).max(99),
  roll: z.enum(["min", "avg", "max"]),
});
const draft = character
  .extend({
    skill: name,
    difficulty: z.enum(["normal", "nightmare", "hell"]),
    questsDone: z.boolean(),
    spareStats: z.enum(["strength", "dexterity", "energy", "vitality"]),
    monster: name.optional(),
    enemyResist: numbers.optional(),
    sundered: z.boolean().optional(),
    versus: z.enum(["demon", "undead"]).optional(),
    objective: z.enum(["hit", "dps"]),
    constraints: numbers,
    extraStats: numbers.optional(),
    timing: z
      .object({
        stat: z.enum(["ias", "fcr"]),
        hitsPerCycle: z.number().optional(),
        hitChance: z.number().optional(),
        breakpoints: z.array(z.object({ minimum: z.number(), frames: z.number() })).max(100),
      })
      .optional(),
    inventory: z
      .object({
        items: z.array(name).optional(),
        runes: z.array(name).optional(),
        bases: z.array(z.object({ code: name, sockets: z.number().int() })).optional(),
        runewords: z.array(z.object({ base: name, name })).optional(),
      })
      .strict()
      .optional(),
    ranks: numbers,
    keep: numbers,
    locks: z.array(z.enum(SLOTS)).max(10),
    equipment: z.partialRecord(z.enum(SLOTS), z.object({
      id: name, base: name, filler: name.optional(),
      fillers: z.array(z.string().nullable()).max(6).optional(),
      rolls: z.record(z.string(), z.number().int()).optional(),
    })),
  })
  .strict();
type Draft = z.infer<typeof draft>;
const service = new Service();
function inspect(input: Draft) {
  const { equipment, ranks, locks, keep, ...settings } = input;
  const request: Request = { ...settings, exactGear: equipment, skillPoints: ranks, trace: true };
  try {
    return { result: service.evaluate(request) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
function optimize(input: Draft) {
  const { equipment, ranks, locks, keep, ...settings } = input;
  const exactGear: Equipment = {},
    locked: Request["locked"] = {};
  for (const slot of locks) {
    if (equipment[slot]) exactGear[slot] = equipment[slot];
    else locked[slot] = "empty";
  }
  const request = { ...settings, minimumSkillPoints: keep, exactGear, locked };
  const cls = service.optimizer.prepare(request).cls;
  const { points } = service.optimizer.reservation(request);
  const current = inspect(input).result;
  const eligible =
    current?.feasible &&
    Object.entries(points).every(
      ([k, n]) => current.skillPoints[service.data.skillName(service.data.skill(k)!)] >= n,
    );
  const found = service.optimize({ ...request, restarts: settings.inventory ? 1 : 2 });
  const next = {
    ...input,
    ranks: Object.fromEntries(
      Object.entries(found.skillPoints).map(([name, n]) => [service.data.findSkill(name, cls).skill!, n]),
    ),
    equipment: Object.fromEntries(found.gear.filter((g) => g.exact).map((g) => [g.slot, g.exact!])),
  };
  const replay = inspect(next);
  if (!replay.result) throw new Error(replay.error);
  const signature = (r: typeof current) =>
    JSON.stringify([
      r?.averageDamagePerHit,
      r?.throughput,
      r?.sheet,
      r?.skillPoints,
      r?.feasible,
      r?.gear.map((g) => g.exact),
    ]);
  if (signature(found) !== signature(replay.result))
    throw new Error("The preview could not be reproduced. Your draft is unchanged.");
  const value = (r: typeof found | NonNullable<typeof current>) =>
    r.throughput?.expectedDps ?? r.averageDamagePerHit;
  if (eligible && (!found.feasible || value(current) >= value(found))) return { status: "unchanged" };
  return { status: found.feasible ? "ready" : "unmet", result: replay.result, next };
}

if (!isMainThread) {
  try {
    parentPort!.postMessage(optimize(workerData));
  } catch (e) {
    parentPort!.postMessage({ error: (e as Error).message });
  }
} else {
  const port = Number(process.env.PORT || 4180);
  let host: string;
  const assets = new Map([
    ["/", ["index.html", "text/html"]],
    ["/style.css", ["style.css", "text/css"]],
    ["/app.js", ["app.js", "text/javascript"]],
    ["/art.js", ["art.js", "text/javascript"]],
    ["/builddoc.js", ["builddoc.js", "text/javascript"]],
    ["/library.js", ["library.js", "text/javascript"]],
    ["/compare.js", ["compare.js", "text/javascript"]],
    ["/itemedit.js", ["itemedit.js", "text/javascript"]],
  ]);
  let active = 0;
  const server = createServer(async (req, res) => {
    const send = (body: unknown, code = 200) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    };
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; object-src 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== "http://" + host))
      return send({ error: "Invalid origin" }, 403);
    const path = req.url!,
      asset = assets.get(path);
    try {
      if (req.method === "GET" && asset) {
        const body = readFileSync(new URL("../web/" + asset[0], import.meta.url));
        res.writeHead(200, { "Content-Type": asset[1] + "; charset=utf-8" }).end(body);
        return;
      }
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
        return send({ error: "Unknown route" }, 404);
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 65536) return send({ error: "Draft too large" }, 413);
      }
      const data = JSON.parse(raw);
      if (path === "/skill-detail") {
        const q = z.object({ class: name, skill: name }).parse(data);
        return send(service.skillDetail(q.class, q.skill));
      }
      if (path === "/skill-preview") {
        const { previewSkill, ...draftInput } = data;
        const input = draft.parse(draftInput);
        const skillRow = service.data.findSkill(previewSkill, parseClass(input.class));
        const cap = Math.max(0, Math.min(num(skillRow.maxlvl, 20), input.level - num(skillRow.reqlevel, 1) + 1));
        const spent = Object.values(input.ranks).reduce((a, b) => a + b, 0);
        const total = input.level - 1 + (input.questsDone ? { normal: 4, nightmare: 8, hell: 12 }[input.difficulty] : 0);
        const hard = input.ranks[skillRow.skill!] ?? 0;
        const missingPrereq = [skillRow.reqskill1, skillRow.reqskill2, skillRow.reqskill3].filter(Boolean)
          .find((n) => !(input.ranks[service.data.skill(n)!.skill!] ?? 0));
        const blocker = !input.skill
          ? "Choose a primary skill first."
          : num(skillRow.reqlevel, 1) > input.level
            ? `${service.data.skillName(skillRow)} unlocks at level ${skillRow.reqlevel}.`
            : hard >= cap
              ? `${service.data.skillName(skillRow)} is capped at ${cap} hard points at level ${input.level}.`
              : missingPrereq
                ? `${service.data.skillName(skillRow)} requires a hard point in ${service.data.skillName(service.data.skill(missingPrereq)!)}.`
                : spent >= total
                  ? "No skill points remain."
                  : undefined;
        if (blocker) return send({ blocker, freeBefore: total - spent, freeAfter: total - spent });
        const next = { ...input, ranks: { ...input.ranks, [skillRow.skill!]: hard + 1 } };
        const before = inspect(input), after = inspect(next);
        const delta = (r: typeof before.result) => r?.damageExact ?? r?.averageDamagePerHit ?? null;
        const bDmg = delta(before.result), aDmg = delta(after.result);
        return send({
          skill: skillRow.skill!, freeBefore: total - spent, freeAfter: total - spent - 1,
          before: before.result, after: after.result,
          beforeError: before.error ?? null, afterError: after.error ?? null,
          delta: bDmg !== null && aDmg !== null ? { perHit: aDmg - bDmg, pct: bDmg > 0 ? ((aDmg - bDmg) / bDmg) * 100 : null } : null,
        });
      }
      if (path === "/character-import") {
        const id = parseCharacterId(data?.url ?? data?.id);
        if (!id) return send({ error: "Enter a d2r-reimagined.com character URL or a 32-character character id." }, 400);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        let payload: unknown;
        try {
          const res = await fetch(`https://api.d2r-reimagined.com/characters/${id}/details`, {
            headers: { accept: "application/json" }, signal: controller.signal,
          });
          if (res.status === 404) return send({ error: "That character is private, deleted, or does not exist." }, 404);
          if (!res.ok) return send({ error: `Character lookup failed (HTTP ${res.status}).` }, 502);
          payload = await res.json();
        } catch (e) {
          return send({ error: e instanceof Error && e.name === "AbortError" ? "Character lookup timed out." : "Could not reach the character API." }, 504);
        } finally { clearTimeout(timer); }
        try {
          const { name: buildName, draft: imported, report } = mapCharacter(service.data, service.items, payload);
          return send({ name: buildName, draft: imported, report });
        } catch (e) {
          return send({ error: "The character data has an unexpected shape and could not be imported." }, 502);
        }
      }
      if (path === "/item-detail") {
        const q = z.object({
          id: name, base: name, slot: name.optional(),
          class: name, level: z.number().int().min(1).max(99),
          roll: z.enum(["min", "avg", "max"]),
          rolls: z.record(z.string(), z.number().int()).optional(),
          equipped: z.partialRecord(z.enum(SLOTS), z.object({ id: name, base: name })).optional(),
        }).parse(data);
        return send(service.itemDetail(q));
      }
      if (path === "/catalog") {
        const q = character.parse(data);
        return send(catalog(service, q.class, q.level, q.roll));
      }
      if (path === "/equipment-preview") {
        const { previous, ...input } = draft.extend({
          skill: z.union([name, z.literal("")]),
          previous: z.array(name).max(SLOTS.length),
        }).parse(data);
        service.optimizer.validateEquipment(input.class, input.level, input.roll, input.equipment, input.inventory);
        const changes = service.setChanges(previous, Object.values(input.equipment).map(eq => eq.id));
        return send({ changes, ...(input.skill ? inspect(input) : { error: "Choose a primary skill to calculate damage." }) });
      }
      const input = draft.parse(data);
      if (path === "/inspect") {
        const manual = inspect(input);
        try {
          return send({
            ...manual,
            reservation: service.optimizer.reservation({ ...input, minimumSkillPoints: input.keep }),
          });
        } catch (e) {
          return send({ ...manual, conflict: (e as Error).message });
        }
      }
      if (path !== "/optimize") return send({ error: "Unknown route" }, 404);
      if (active >= 2) return send({ error: "Search busy. Try again shortly." }, 429);
      const worker = new Worker(new URL(import.meta.url), { workerData: input });
      active++;
      const timer = setTimeout(() => {
        send({ error: "Search timed out." }, 504);
        void worker.terminate();
      }, 60000);
      res.once("close", () => {
        void worker.terminate();
      });
      worker.once("exit", () => {
        active--;
        clearTimeout(timer);
      });
      worker.once("error", (e) => send({ error: String(e) }, 500));
      worker.once("message", (body) => send(body));
    } catch (e) {
      send(
        {
          error:
            e instanceof z.ZodError
              ? e.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
              : (e as Error).message,
        },
        400,
      );
    }
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing planner port.");
    host = `127.0.0.1:${address.port}`;
    console.log("Horadric Engine • http://" + host);
  });
}

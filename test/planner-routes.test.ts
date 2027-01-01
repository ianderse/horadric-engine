import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

// Two diagnosis routes the sheet asks for on demand: what a stored monster
// reference still means, and how each element's resistance was reached. Both
// must describe the tables this planner process loaded, never a guess.
test("/target-resolve gives a verdict instead of a guess, and /resistance-trace matches the inspected build", { timeout: 40000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const call = async (route: string, body: unknown) => {
    const res = await fetch(root + route, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: root },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const draft = {
    class: "Sorceress", level: 30, difficulty: "normal", skill: "Fire Ball", roll: "avg",
    spareStats: "vitality", objective: "hit", questsDone: true, constraints: {},
    equipment: { gloves: { id: "unique:Magefist", base: "tgl" } }, locks: [],
    ranks: { "Fire Bolt": 1, "Fire Ball": 5 }, keep: {},
  };

  // A duplicated legacy name is a question, not a coin flip.
  const dup = await call("/target-resolve", { monster: "Skeleton" });
  assert.equal(dup.status, 200);
  assert.equal(dup.body.status, "ambiguous", "duplicate localized names exist at this table revision");
  assert.equal(dup.body.query, "Skeleton", "the raw text the player saved is retained");
  assert.ok(dup.body.matches.length > 1);
  assert.ok(new Set(dup.body.matches.map((m: { id: string }) => m.id)).size === dup.body.matches.length,
    "the choices are distinct rows");

  // A reference the tables no longer have is named as missing.
  const gone = await call("/target-resolve", { monsterId: "no_such_monster_id" });
  assert.equal(gone.body.status, "missing");
  assert.equal(gone.body.monsterId, "no_such_monster_id");

  // An exact id resolves and carries the per-difficulty resistances to show.
  const chosen = await call("/target-resolve", { monsterId: dup.body.matches[0].id });
  assert.equal(chosen.body.status, "resolved");
  assert.equal(chosen.body.monster.id, dup.body.matches[0].id);
  for (const difficulty of ["normal", "nightmare", "hell"]) {
    assert.equal(typeof chosen.body.monster.resists[difficulty].fire, "number", `${difficulty} resistances`);
  }

  const target = { kind: "average", enemyResist: { fire: 100 } };
  const trace = await call("/resistance-trace", { ...draft, target });
  assert.equal(trace.status, 200);
  const fire = trace.body.elements.fire;
  assert.equal(fire.immune, true);
  assert.equal(fire.expected, 0, "the immune component's zero contribution is stated");
  assert.ok(fire.steps.some((s: { kind: string }) => s.kind === "override"), "the override the player typed is a step");
  assert.equal(fire.steps.at(-1).kind, "expected");
  assert.equal(trace.body.elements.pois.steps.at(-1).supported, false,
    "an element with no damage component says so instead of showing nothing");
  assert.match(trace.body.elements.pois.steps.at(-1).reason, /No pois damage component/);

  // Where the sheet can produce numbers at all, the chain must describe exactly
  // that build. A fully immune target has no damage to total, and the inspection
  // says so rather than inventing one.
  const blocked = await call("/inspect", { ...draft, target });
  assert.match(blocked.body.error, /no direct damage/, "an immune target is stated, not scored");
  const live = { kind: "average", enemyResist: { fire: 40 } };
  const inspected = await (await call("/inspect", { ...draft, target: live })).body;
  const traced = await call("/resistance-trace", { ...draft, target: live });
  assert.equal(inspected.result.trace.elements.fire.resBefore, traced.body.elements.fire.resBefore,
    "the chain describes the build the sheet is showing");
  assert.equal(inspected.result.trace.elements.fire.expected, traced.body.elements.fire.expected);
  assert.equal(traced.body.elements.fire.immune, false);

  // An unusable draft is an error, never a half-chain presented as a result.
  assert.equal((await call("/resistance-trace", { ...draft, level: 0 })).status, 400);
});

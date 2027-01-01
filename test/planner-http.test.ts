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

test("charm routes report table evidence, capture accepted values and replay them", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const call = (url: string, body: unknown) =>
    fetch(root + url, { method: "POST", headers: { "Content-Type": "application/json", origin: root }, body: JSON.stringify(body) });
  const json = async (url: string, body: unknown) => {
    const r = await call(url, body);
    return { status: r.status, body: await r.json() };
  };
  const stash = {
    format: "horadric-stash", version: 1, revision: 3, updatedAt: new Date().toISOString(),
    copies: [
      { id: "grand-1", kind: "charm", name: "Gheed's Fortune", code: "cm3", rolls: { "1:mag%": 75 } },
      { id: "grand-2", kind: "charm", name: "Grand Charm", code: "cm3", mods: [{ stat: "strength", min: 20, max: 20 }] },
    ],
    runes: {}, bases: [],
  };
  const layout = { grid: { width: 10, height: 8 }, placements: [{ copyId: "grand-1", code: "cm3", x: 2, y: 5, locked: true }, { copyId: "grand-2", code: "cm3", x: 0, y: 3 }] };
  const draft = {
    class: "Sorceress", level: 30, difficulty: "normal", skill: "Fire Ball", roll: "avg", spareStats: "vitality",
    objective: "hit", questsDone: true, constraints: {}, keep: {}, equipment: {}, locks: [],
    ranks: { "Fire Bolt": 1, "Fire Ball": 5 }, stash, charms: layout,
  };

  const catalog = await json("/charm-catalog", {});
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.revision, "f47a440");
  assert.deepEqual(catalog.body.grid, { width: 10, height: 8 });
  const footprint = (code: string) => catalog.body.bases.find((b: { code: string }) => b.code === code);
  assert.deepEqual([footprint("cm1").width, footprint("cm1").height], [1, 1]);
  assert.deepEqual([footprint("cm2").width, footprint("cm2").height], [1, 2]);
  assert.deepEqual([footprint("cm3").width, footprint("cm3").height], [1, 3]);
  assert.equal(catalog.body.activation.verified, false);

  // A staged layout is explained, with the reason for every omission.
  const report = await json("/charm-report", draft);
  assert.equal(report.status, 200);
  assert.deepEqual(report.body.report.excluded.map((e: { copyId: string }) => e.copyId), ["grand-1", "grand-2"]);
  assert.match(report.body.report.excluded[0].reason, /activation region/);

  // Nothing is scorable at this revision, so the search says so instead of
  // spending its budget proving that every legal board ties.
  const search = await json("/charms", { draft });
  assert.equal(search.status, 200);
  assert.equal(search.body.stalled, "unverified activation region");
  assert.equal(search.body.improved, false);
  assert.equal(search.body.truncated, false);
  assert.equal(search.body.limits.owned, 2);
  assert.deepEqual(search.body.layout, draft.charms);
  assert.equal(search.body.evidence.revision, "f47a440");

  // Applying captures the accepted values, including the copy's own bound roll.
  const applied = await json("/charm-apply", { draft, layout });
  assert.equal(applied.status, 200);
  const first = applied.body.layout.placements[0];
  assert.equal(first.snapshot.code, "cm3");
  assert.deepEqual(first.snapshot.mods.find((m: { stat: string }) => m.stat === "item_magicbonus"), { stat: "item_magicbonus", min: 75, max: 75 });
  // A plain charm's own declared values are recorded exactly as they were used.
  assert.deepEqual(applied.body.layout.placements[1].snapshot.mods, [{ stat: "strength", min: 20, max: 20 }]);
  // The replay is the same number the preview measured, not a fresh guess.
  const preview = await json("/inspect", { ...draft, charms: applied.body.layout });
  assert.equal(preview.body.result.averageDamagePerHit, applied.body.replay.averageDamagePerHit);

  // A layout the copy no longer matches is refused rather than quietly dropped.
  const forged = { ...layout, placements: [{ ...layout.placements[0], code: "cm1" }, layout.placements[1]] };
  assert.equal((await json("/charm-apply", { draft, layout: forged })).status, 400);
  // A copy that is not owned at all never contributes, and says so.
  const unowned = await json("/charm-report", {
    ...draft,
    stash: { ...stash, copies: [stash.copies[1]] },
    charms: { ...layout, placements: [layout.placements[1]] },
  });
  assert.match(unowned.body.report.excluded[0].reason, /activation region/);
  assert.equal(unowned.body.report.counted.length, 0);

  // A replay the engine cannot evaluate is a refusal, not an accepted layout.
  const unmeasurable = await json("/charm-apply", {
    draft: { ...draft, objective: "dps", timing: { stat: "ias", hitsPerCycle: 1, hitChance: 1, breakpoints: [] } },
    layout,
  });
  assert.equal(unmeasurable.status, 400);
  assert.match(unmeasurable.body.error, /IAS|measured/i);
});

test("hireling routes report evidence, per-slot verdicts and copy conflicts", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const json = async (url: string, body: unknown) => {
    const r = await fetch(root + url, { method: "POST", headers: { "Content-Type": "application/json", origin: root }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const stash = {
    format: "horadric-stash", version: 1, revision: 2, updatedAt: new Date().toISOString(),
    copies: [
      { id: "gnasher-a", kind: "item", name: "The Gnasher", base: "hax" },
      { id: "gnasher-b", kind: "item", name: "The Gnasher", base: "hax" },
      { id: "arreat", kind: "item", name: "Arreat's Face", base: "baa" },
    ],
    runes: { Ort: 1 }, bases: [],
  };
  const variant = "Desert Mercenary|Def-Normal|2|1";
  const draft = {
    class: "Sorceress", level: 30, difficulty: "normal", skill: "Fire Ball", roll: "avg", spareStats: "vitality",
    objective: "hit", questsDone: true, constraints: {}, ranks: { "Fire Bolt": 1, "Fire Ball": 5 }, keep: { Warmth: 3 },
    locks: [], ownership: "stash" as const, stash, stashRevision: 2,
    equipment: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "gnasher-a" } },
  };

  const prof = await json("/mercenary-profile", { draft, variant, level: 43 });
  assert.equal(prof.status, 200);
  assert.match(prof.body.revision, /^[0-9a-f]{7}$/);
  assert.ok(prof.body.evidence.rules.some((r: { verified: boolean; rule: string }) => r.verified && /strength/.test(r.rule)));
  assert.ok(prof.body.evidence.rules.some((r: { verified: boolean; rule: string }) => !r.verified && /aura stacking/.test(r.rule)));
  assert.ok(prof.body.evidence.classRestrictedTypes.some((r: { type: string; heroClass: string }) => r.type === "phlm" && r.heroClass === "Barbarian"));
  // Twelve levels after L31 add 12 × 14/8 strength and 12 × 12/8 dexterity.
  assert.deepEqual(prof.body.hireling, { str: 117, dex: 91 });

  // Options are listed per base, and a reserved item type carries its reason.
  const pelt = prof.body.slots.helm.bases.find((b: { type: string }) => b.type === "pelt");
  assert.ok(pelt, "pelt bases are listed so the answer is visible rather than silent");
  assert.equal(pelt.ok, false);
  assert.match(pelt.reasons.join(" "), /reserved to Druid/);
  // A class-reserved named item never reaches the offer list at all.
  assert.equal(prof.body.slots.helm.items.some((i: { name: string }) => i.name === "Arreat's Face"), false);
  // Runewords are offered with bases the hireling could actually craft them on.
  const insight = prof.body.slots.weapon.items.find((i: { name: string }) => i.name === "Insight");
  assert.ok(insight && insight.bases.length > 0 && insight.runes.length === 4);

  // Owned copies are listed with a verdict; the one the hero wears is unavailable.
  const owned = Object.fromEntries(prof.body.slots.weapon.owned.map((c: { copyId: string }) => [c.copyId, c]));
  assert.deepEqual(Object.keys(owned).sort(), ["gnasher-a", "gnasher-b"]);
  assert.equal(owned["gnasher-a"].ok, false);
  assert.match(owned["gnasher-a"].reasons.join(" "), /hero's weapon slot already holds this copy/);
  assert.equal(owned["gnasher-b"].ok, true, owned["gnasher-b"].reasons.join(" "));

  const reserved = await json("/mercenary-check", { draft, variant, level: 43, slot: "helm", entry: { id: "unique:Arreat's Face", base: "baa" } });
  assert.equal(reserved.status, 200);
  assert.equal(reserved.body.ok, false);
  assert.match(reserved.body.reasons.join(" "), /reserved to Barbarian/);
  assert.equal(reserved.body.restricted.heroClass, "Barbarian");

  // Editing rolls is not gated by the hero's level: a hireling may out-level the hero.
  const rolls = await json("/mercenary-check", {
    draft: { ...draft, level: 24 }, variant, level: 80, slot: "weapon", entry: { id: "unique:Doombringer", base: "7b7" },
  });
  assert.equal(rolls.body.ok, true, rolls.body.reasons.join(" "));
  assert.ok(rolls.body.detail.props.some((p: { editable: boolean }) => p.editable));

  // A variant whose rows only allow one-handed weapons says so about a hand axe.
  const family = await json("/mercenary-check", {
    draft, variant: "Barbarian|2hs-Normal|5|1", level: 30, slot: "weapon", entry: { id: "unique:The Gnasher", base: "hax" },
  });
  assert.match(family.body.reasons.join(" "), /requires a two-handed weapon/);

  // A hero-facing effect says who grants it, and a duplicate is held back by name.
  const free = { ...draft, ownership: undefined, stash: undefined, stashRevision: undefined, equipment: {} };
  const might = "Desert Mercenary|Might-Nightmare|2|2";
  const ring = { ring1: { id: "unique:Ring of Engagement", base: "rin" } };
  const held = await json("/mercenary-profile", { draft: { ...free, equipment: ring }, variant: might, level: 25 });
  assert.deepEqual(held.body.effects.held.map((e: { skill: string }) => e.skill), ["Might"]);
  assert.equal(held.body.effects.held[0].recipient, "hero");
  assert.match(held.body.effects.held[0].source, /Desert Mercenary skill/);
  assert.ok(held.body.effects.held[0].level >= 1);
  assert.match(held.body.effects.held[0].decision, /hero already grants this aura from Ring of Engagement/);
  assert.deepEqual(held.body.effects.applied, []);
  const applied = await json("/mercenary-profile", { draft: free, variant: might, level: 25 });
  assert.deepEqual(applied.body.effects.applied.map((e: { skill: string }) => e.skill), ["Might"]);
  assert.match(applied.body.effects.applied[0].decision, /only source/);

  // Evaluation follows the same rule, so a changing hero aura source cannot double-apply.
  const heldInspect = await json("/inspect", { ...free, equipment: ring, mercenary: { variant: might, level: 25, gear: {}, effectsEnabled: true } });
  assert.deepEqual(heldInspect.body.mercenary.aurasSuppressed, ["Might"]);
  assert.deepEqual(heldInspect.body.mercenary.aurasApplied, []);
  const off = await json("/inspect", { ...free, mercenary: { variant: might, level: 25, gear: {}, effectsEnabled: false } });
  assert.deepEqual(off.body.mercenary.aurasApplied, []);
  const on = await json("/inspect", { ...free, mercenary: { variant: might, level: 25, gear: {}, effectsEnabled: true } });
  assert.deepEqual(on.body.mercenary.aurasApplied.map((a: { skill: string }) => a.skill), ["Might"]);
  // Might is weapon damage, so this spell build scores the same with or without it:
  // the decision is reported, and the figure only moves where the aura applies.
  assert.equal(on.body.result.averageDamagePerHit, off.body.result.averageDamagePerHit);
  assert.equal(off.body.mercenary.effectsEnabled, false);

  // Profile checks and actual evaluations must reserve the same loose sockets.
  const gear = { armor: { id: "unique:Spirit Forge", base: "xng", copyId: "forge", fillers: ["r09", null] } };
  for (const Ort of [1, 2]) {
    const wearing = {
      ...draft, level: 90, equipment: { helm: { id: "runeword:Lore", base: "cap" } },
      mercenary: { variant, level: 55, gear },
      stash: { ...stash, copies: [{ id: "forge", kind: "item", name: "Spirit Forge", base: "xng", fillers: [null, null] }],
        runes: { Ort, Sol: 1 }, bases: [{ code: "cap", sockets: 2, count: 1 }] },
    };
    const profile = await json("/mercenary-profile", { draft: wearing, ...wearing.mercenary });
    const inspected = await json("/inspect", wearing);
    assert.equal(profile.status, 200);
    if (Ort === 1) {
      assert.match(profile.body.equipmentError, /Invalid item or base for helm/);
      assert.equal(inspected.body.error, profile.body.equipmentError);
    } else {
      assert.equal(profile.body.equipmentError, undefined);
      assert.equal(inspected.body.result.feasible, true);
    }
  }
  const youngerHero = await json("/inspect", { ...free, level: 30,
    mercenary: { variant, level: 55, gear: { armor: { id: "unique:Spirit Forge", base: "xng" } } } });
  assert.equal(youngerHero.body.result.feasible, true);

  // The same copy cannot be hired away from the hero; a second copy can.
  const conflict = await json("/inspect", {
    ...draft, mercenary: { variant, level: 43, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "gnasher-a" } }, effectsEnabled: true },
  });
  assert.match(conflict.body.error, /Invalid item or base for weapon/);
  assert.equal(conflict.body.result, undefined, "a refused evaluation reports no damage figure");
  const split = await json("/inspect", {
    ...draft, mercenary: { variant, level: 43, gear: { weapon: { id: "unique:The Gnasher", base: "hax", copyId: "gnasher-b" } }, effectsEnabled: true },
  });
  assert.equal(split.status, 200);
  assert.equal(split.body.error, undefined, split.body.error);
  assert.deepEqual(split.body.mercenary.gear, [{ slot: "weapon", name: "The Gnasher", base: "Hand Axe [N]", copyId: "gnasher-b" }]);
  assert.match(JSON.stringify(split.body.mercenary.skills), /Defiance/);
});

test("an aborted charm search terminates its worker and releases the search slot", { timeout: 30000 }, async (t) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "src/planner.ts"], {
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const [message] = await once(child.stdout, "data");
  const root = String(message).trim().match(/http:\/\/127\.0\.0\.1:\d+/)![0];
  const port = Number(new URL(root).port);
  const draft = {
    class: "Sorceress", level: 30, difficulty: "normal", skill: "Fire Ball", roll: "avg",
    spareStats: "vitality", objective: "hit", questsDone: true, constraints: {}, equipment: {}, locks: [],
    ranks: { "Fire Bolt": 1, "Fire Ball": 5 }, keep: {},
  };
  const call = (url: string, body: unknown) =>
    fetch(root + url, { method: "POST", headers: { "Content-Type": "application/json", origin: root }, body: JSON.stringify(body) });
  // A charm search is a real running job, not an instant reply: it holds one of
  // the planner's two worker slots for its whole lifetime, so a third search
  // started at the same time is refused.
  const crowded = await Promise.all([0, 1, 2].map(async () => (await call("/charms", { draft })).status));
  assert.deepEqual(crowded.sort((a, b) => a - b), [200, 200, 429], "two in-flight charm searches fill the pool");

  // Destroying the socket mid-search is what a cancelled fetch does: the
  // planner must terminate the worker, not wait for it to finish, so both slots
  // are free for two fresh searches immediately afterwards. If the close
  // handler did not terminate the workers, they would still be loading the
  // game data (~300 ms) and both fresh searches would be refused.
  // Write the whole request, then kill the socket the moment the bytes are on
  // the wire — exactly what a cancelled fetch does — and report only once the
  // destroy is done, so the following request can observe the freed slot.
  // Abort the way the browser does: the request is fully sent, the worker
  // is spawned and loading, then the fetch is cancelled.
  const abortOne = async () => {
    const control = new AbortController();
    const pending = fetch(root + "/charms", { method: "POST", headers: { "Content-Type": "application/json", origin: root }, body: JSON.stringify({ draft }), signal: control.signal }).catch(() => {});
    await new Promise((r) => setTimeout(r, 60));
    control.abort();
    await pending;
  };
  // Self-calibrating discrimination: a normal search takes T to load the
  // game data and run. An unterminated aborted worker would free its slot
  // only after that same work, so recovery would take ~T. A terminated
  // worker exits in milliseconds, so recovery is a small fraction of T.
  // Busy probes are refused instantly, so recovery is sampled densely.
  // Workers exit only through the response-close terminate path, so drain
  // the crowded searches first.
  for (let i = 0; i < 50 && (await call("/charms", { draft })).status !== 200; i++) { /* drain */ }
  const started = Date.now();
  assert.equal((await call("/charms", { draft })).status, 200);
  const normalMs = Date.now() - started;
  // Recovery is measured by two independent samplers, each refiring
  // immediately whenever a probe is refused. A probe that is accepted
  // takes T to answer, so waiting for completions would measure the
  // probe, not the slot; dispatch into a free slot is what matters.
  // Both samplers being accepted within 40 ms of the abort proves both
  // aborted workers were terminated; an unterminated worker would hold
  // its slot for the rest of its ~T load.
  const sampleSlot = async (t0: number) => {
    for (;;) {
      const dispatched = Date.now();
      if ((await call("/charms", { draft })).status === 200) return dispatched - t0;
      if (dispatched - t0 > normalMs) return null;
    }
  };
  await Promise.all([abortOne(), abortOne()]);
  const t0 = Date.now();
  const [first, second] = await Promise.all([sampleSlot(t0), sampleSlot(t0)]);
  assert.ok(first !== null && second !== null && Math.max(first, second) < 40, `aborted searches release their slots by terminating the workers (slots accepted at ${first} ms and ${second} ms after abort, normal search ${normalMs} ms)`);

  // Repeated aborts do not accumulate a leak: capacity returns promptly each
  // time, under the same bound.
  for (let i = 0; i < 4; i++) {
    await abortOne();
    const at = Date.now();
    const usable = await sampleSlot(at);
    assert.ok(usable !== null && usable < 40, `search after abort ${i}`);
  }
});

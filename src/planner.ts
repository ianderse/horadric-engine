import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { z } from "zod";
import { Service } from "./service.ts";
import { catalog } from "./catalog.ts";
import { DATA_REVISION, num, parseClass } from "./data.ts";
import { SLOTS, type Request, type Equipment, type SlotName } from "./optimize.ts";
import { mapCharacter, parseCharacterId } from "./character-import.ts";
import { decodedCharacterToNormalized, type DecodedCharacterRecord } from "./d2s-mapper.ts";
import { planImport } from "./offline-import.ts";
import { stashToInventory } from "./inventory.ts";
import {
  charmContributions, charmEvidence, heroGrid, searchCharms, validateLayout,
  type CharmCopy, type CharmEvidence, type CharmLayout, type CharmMod, type ContributionReport,
} from "./charms.ts";
import { isModeledStat } from "./sim.ts";
import { legacyCredit, QUEST_DIFFICULTIES, resolveRewards, skillPointBudget, type QuestRewardEarning } from "./quest-rewards.ts";
import {
  mercenaryAttributes, mercenaryAuraMods, mercenaryEligibility, mercenaryEvidence, mercenarySkills,
  mercenaryVariants, validateMercenaryGear, weaponFamily,
} from "./mercenary.ts";
import { applyRolls } from "./exact.ts";
import type { Mod } from "./items.ts";

const name = z.string().trim().min(1).max(150);
const numbers = z.record(name, z.number().finite());
const character = z.object({
  class: name,
  level: z.number().int().min(1).max(99),
  roll: z.enum(["min", "avg", "max"]),
});
/** One exact item: identity, per-socket fillers, per-copy rolls and, when the
 *  owner keeps distinct copies, the copy id. Used by hero and hireling gear. */
const exactEntry = z.object({
  id: name, base: name, filler: name.optional(),
  fillers: z.array(z.string().nullable()).max(6).optional(),
  rolls: z.record(z.string(), z.number().int()).optional(),
  copyId: name.optional(),
});
const draftFields = character
  .extend({
    skill: name,
    difficulty: z.enum(["normal", "nightmare", "hell"]),
    questsDone: z.boolean(),
    /** Explicit quest-reward profile. Mode `explicit` lists claimed reward
     *  ids per difficulty; mode `unresolved` keeps the draft unscored until
     *  the player chooses an assumption. Either mode requires the legacy
     *  `questsDone` switch to be false. */
    questRewards: z.object({
      mode: z.enum(["explicit", "unresolved"]),
      earned: z.object({
        normal: z.array(name).max(7),
        nightmare: z.array(name).max(7),
        hell: z.array(name).max(7),
      }).partial().strict().optional(),
      note: z.string().max(300).optional(),
    }).strict().optional(),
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
        context: z.object({ class: name.optional(), skill: name.optional(), weapon: name.optional(), offhand: name.optional() }).optional(),
        source: z.string().max(150).optional(),
      })
      .optional(),
    inventory: z
      .object({
        items: z.array(name).optional(),
        copies: z.array(exactEntry.pick({ id: true, base: true, fillers: true, rolls: true })
          .extend({ name, kind: z.enum(["item", "runeword"]) }).strict()).max(10000).optional(),
        runes: z.array(name).optional(),
        bases: z.array(z.object({ code: name, sockets: z.number().int() })).optional(),
        runewords: z.array(z.object({ base: name, name })).optional(),
      })
      .strict()
      .optional(),
    ranks: numbers,
    keep: numbers,
    locks: z.array(z.enum(SLOTS)).max(10),
    equipment: z.partialRecord(z.enum(SLOTS), exactEntry),
    ownership: z.enum(["unrestricted", "private", "stash"]).optional(),
    stashRevision: z.number().int().min(0).optional(),
    stash: z
      .object({
        copies: z.array(z.object({ id: name, kind: z.enum(["item", "runeword", "charm"]), name, base: name.optional(), code: name.optional(), mods: z.array(z.object({ stat: name, param: z.string().optional(), min: z.number(), max: z.number() })).optional(), rolls: z.record(z.string(), z.number().int()).optional(), fillers: z.array(z.string().nullable()).max(6).optional() }).passthrough()),
        runes: z.record(name, z.number().int().min(0)).optional(),
        bases: z.array(z.object({ code: name, sockets: z.number().int().min(1), count: z.number().int().min(0) })).optional(),
      })
      .passthrough()
      .optional(),
    monsterId: name.optional(),
    target: z.object({ kind: z.enum(["average", "monster"]), id: name.optional(), difficulty: z.enum(["normal", "nightmare", "hell"]).optional(), enemyResist: numbers.optional(), versus: z.enum(["demon", "undead"]).optional(), sundered: z.boolean().optional() }).optional(),
    recovery: z.object({ breakpoints: z.array(z.object({ minimum: z.number(), frames: z.number() })).max(100), source: z.string().optional() }).optional(),
    charms: z.object({
      grid: z.object({ width: z.number().int().min(1), height: z.number().int().min(1) }),
      placements: z.array(z.object({
        copyId: name, code: name, x: z.number().int().min(0), y: z.number().int().min(0),
        locked: z.boolean().optional(),
        snapshot: z.object({ code: name, mods: z.array(z.object({ stat: name, param: z.string().optional(), min: z.number(), max: z.number() })).optional() }).optional(),
      })).max(80),
      reserved: z.array(z.array(z.number().int().min(0)).length(2)).optional(),
      verified: z.boolean().optional(),
    }).optional(),
    mercenary: z.object({ variant: name, level: z.number().int().min(1).max(99), difficulty: z.enum(["normal", "nightmare", "hell"]).optional(), gear: z.partialRecord(z.enum(["weapon", "helm", "armor"]), exactEntry).optional(), effectsEnabled: z.boolean().optional() }).optional(),
  })
  .strict();
// The planner's difficulty selector controls both quest points and combat.
// Normalize stale preset snapshots before sending a complete encounter to the engine.
const draft = draftFields.transform(input => {
  if (input.target) input.target.difficulty = input.difficulty;
  return input;
}).refine(input => !input.questRewards || input.questsDone === false, {
  message: "Quest reward modes conflict: a quest reward profile cannot be combined with questsDone set to true. Set questsDone to false, or remove the profile for the legacy tier credit.",
  path: ["questRewards"],
});
type Draft = z.infer<typeof draft>;
const service = new Service();
const safe = <T>(fn: () => T): T | { error: string } => { try { return fn(); } catch (e) { return { error: (e as Error).message }; } };
// Wall-clock bound for one interactive charm layout search; the work limit in
// the engine still decides the order, so a stopped search stays reproducible.
const CHARM_SEARCH_MS = 4000;
/** Resolve the effective inventory: shared-stash mode converts the stash
 *  snapshot; private mode uses the draft's own inventory; unrestricted keeps
 *  legacy behavior. An empty stash is a real restriction (no gear). */
function resolveInventory(input: Draft) {
  if (input.ownership === "stash") {
    if (!input.stash) return {};
    return stashToInventory(input.stash, service.items, (n) => service.optimizer.runeNumber(n));
  }
  if (input.ownership === "unrestricted") return undefined;
  if (input.ownership === "private") return input.inventory ?? {};
  return input.inventory;
}
// The planner retains a measured profile when toggling back to per-hit mode.
// Only pass it into the scoring engine when the objective uses it.
function scoringTiming(input: Draft) {
  if (input.objective !== "dps") return undefined;
  const timing = input.timing;
  if (timing?.stat === "ias" && (!timing.context?.weapon || !timing.context.offhand))
    throw new Error("Confirm the measured IAS profile for both current hands before using DPS.");
  return timing;
}
/** Local evidence for charm geometry and eligibility (revision-labelled). */
const charmEvidenceFor = (): CharmEvidence => charmEvidence(service.data, DATA_REVISION);
/** Owned charm copies with their properties resolved. A copy naming a catalog
 *  charm (Annihilus, a sunder charm…) takes its mods from the tables with the
 *  copy's own roll overrides; a plain charm carries player-declared values,
 *  disclosed as declared and never presented as table data. */
function charmCopies(input: Draft): (CharmCopy & { declared: boolean })[] {
  const evidence = charmEvidenceFor();
  return (input.stash?.copies ?? [])
    .filter((c) => c.kind === "charm")
    .map((c) => {
      const code = c.code ?? c.name;
      const item = charmItems(evidence).find((i) => i.name.toLowerCase() === c.name.trim().toLowerCase());
      if (item) {
        const rolls = (c as { rolls?: Record<string, number> }).rolls;
        return { id: c.id, code, name: item.name, mods: rolls ? applyRolls(item.mods, rolls) : item.mods.map((m) => ({ ...m })), declared: false };
      }
      return { id: c.id, code, name: c.name, mods: (c as { mods?: CharmMod[] }).mods, declared: true };
    });
}
function charmItems(evidence: CharmEvidence) {
  return service.items.all.filter((i) => i.base?.code && evidence.footprints.has(i.base.code));
}
/** Validate the layout and resolve contributions. Illegal geometry is a hard
 *  error; an unowned or changed copy is disclosed and contributes nothing. */
function resolveCharms(input: Draft): { mods?: Mod[]; report?: ContributionReport; error?: string } {
  if (!input.charms) return {};
  const layout = charmLayout(input);
  const evidence = charmEvidenceFor();
  const copies = charmCopies(input);
  const owned = new Map(copies.map((c) => [c.id, c]));
  const check = validateLayout(layout, evidence, owned);
  if (!check.ok) return { error: "Charm layout is illegal: " + check.errors.join(" ") };
  const report = charmContributions(layout, copies, isModeledStat, evidence, {
    check,
    manualStats: Object.keys(input.extraStats ?? {}).map((k) => k.split(":")[0]!),
    names: new Map(copies.map((c) => [c.id, c.name ?? c.code])),
    declared: new Set(copies.filter((c) => c.declared).map((c) => c.id)),
  });
  return { mods: report.mods.length ? report.mods : undefined, report };
}
function charmLayout(input: Draft): CharmLayout {
  const charms = input.charms!;
  return {
    grid: charms.grid,
    placements: charms.placements,
    ...(charms.reserved ? { reserved: charms.reserved as [number, number][] } : {}),
    ...(charms.verified !== undefined ? { verified: charms.verified } : {}),
  };
}
/** The engine request a draft implies: exact gear as worn copies, ranks as skill
 *  points, charms and hireling resolved against the current stash. Shared by the
 *  inspection route and the on-demand resistance trace so the two can never
 *  describe different builds. */
/** The engine-shaped reward profile a draft implies, or the reason the draft
 *  must not be scored. Every scoring surface routes through here: a draft with
 *  no chosen assumption can never be scored under a silently picked one, and
 *  the planner-only `mode` and private `note` fields never reach the engine. */
function questProfile(input: Draft): { fields: { questRewards?: { earned: QuestRewardEarning } } } | { error: string } {
  if (input.questRewards?.mode === "unresolved") {
    return {
      error: "Quest rewards are unresolved: the save does not prove which rewards were claimed. Choose a disclosed assumption (no quest credit, full legacy credit, or an explicit earned-reward profile) before scoring.",
    };
  }
  return {
    fields: input.questRewards?.mode === "explicit"
      ? { questRewards: { earned: input.questRewards.earned ?? {} } }
      : {},
  };
}

function engineRequest(input: Draft): { request: Request; mercenaryInfo?: Record<string, unknown>; charmReport?: unknown } | { error: string } {
  const profile = questProfile(input);
  if ("error" in profile) return { error: profile.error };
  const { equipment, ranks, locks, keep, stash: _stash, ownership: _ownership, questRewards: _questRewards, ...settings } = input;
  const charms = resolveCharms(input);
  if (charms.error) return { error: charms.error };
  const resolved = resolveMercenary(input);
  if ("error" in resolved) return resolved;
  const { info: mercenaryInfo, auras: mercenaryAuras } = resolved;
  const request: Request = {
    ...settings, ...profile.fields,
    timing: scoringTiming(input), inventory: resolveInventory(input), exactGear: equipment, skillPoints: ranks, trace: true,
    ...(charms.mods ? { charmMods: charms.mods } : {}),
    ...(input.mercenary ? { mercenary: input.mercenary } : {}),
    ...(mercenaryAuras ? { mercenaryAuras } : {}),
  };
  return {
    request,
    ...(mercenaryInfo ? { mercenaryInfo } : {}),
    ...(charms.report ? { charmReport: charms.report } : {}),
  };
}
function inspect(input: Draft) {
  const built = engineRequest(input);
  if ("error" in built) return built;
  const { request, mercenaryInfo, charmReport } = built;
  try {
    return {
      result: service.evaluate(request),
      ...(mercenaryInfo ? { mercenary: mercenaryInfo } : {}),
      ...(charmReport ? { charms: charmReport } : {}),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
/** Validate hireling gear and resolve hero-affecting auras (applied once;
 *  hero gear wins a duplicate aura). Returns an error for illegal gear. */
function resolveMercenary(input: Draft): { info?: Record<string, unknown>; auras?: Mod[] } | { error: string } {
  if (!input.mercenary) return {};
  const variant = mercenaryVariants(service.data).find((v) => v.id === input.mercenary!.variant);
  if (!variant) return { error: `Unknown hireling variant "${input.mercenary.variant}".` };
  const gearErrors = validateMercenaryGear(service.data, service.items, variant, input.mercenary.level, input.mercenary.gear ?? {});
  if (gearErrors.length) return { error: "Mercenary gear is illegal: " + gearErrors.join(" ") };
  const { mods, skills } = mercenaryAuraMods(service.data, variant, input.mercenary.level);
  const heroAuras = new Set<string>();
  for (const eq of Object.values(input.equipment)) {
    const item = service.items.all.find((i) => i.id === eq.id);
    for (const m of item?.mods ?? []) if (m.stat === "item_aura" && m.param) heroAuras.add(m.param);
  }
  const suppressed = mods.filter((m) => heroAuras.has(m.param!)).map((m) => m.param!);
  const auras = input.mercenary.effectsEnabled === false ? [] : mods.filter((m) => !heroAuras.has(m.param!));
  return {
    auras,
    info: {
      variant: variant.id, hireling: variant.hireling, subtype: variant.subtype,
      level: input.mercenary.level, skills, aurasApplied: auras.map((m) => ({ skill: m.param, level: m.max })),
      aurasSuppressed: suppressed, effectsEnabled: input.mercenary.effectsEnabled !== false,
      gear: Object.entries(input.mercenary.gear ?? {}).filter(([, e]) => e).map(([slot, e]) => ({
        slot, name: service.items.byId(e!.id)?.name ?? e!.id, base: service.data.baseName(e!.base), ...(e!.copyId ? { copyId: e!.copyId } : {}),
      })),
    },
  };
}

/** Everything the editor needs to stage one hireling decision: what the tables
 *  justify, what the hireling can actually wear at this level, which owned
 *  copies fit, and the stacking decision for each hero-facing effect. */
type MercStaged = NonNullable<NonNullable<Draft["mercenary"]>["gear"]>;
function mercenaryProfile(input: { draft: Draft; variant: string; level: number; gear?: MercStaged }) {
  const evidence = mercenaryEvidence(service.data, DATA_REVISION);
  const variant = mercenaryVariants(service.data).find((v) => v.id === input.variant);
  if (!variant) throw new Error(`Unknown hireling variant "${input.variant}".`);
  const level = input.level;
  const hireling = mercenaryAttributes(service.data, variant, level);
  const heroAuraSource = new Map<string, string>();
  for (const [slot, eq] of Object.entries(input.draft.equipment)) {
    const item = service.items.all.find((i) => i.id === eq.id);
    for (const m of item?.mods ?? []) if (m.stat === "item_aura" && m.param) heroAuraSource.set(m.param, `${item!.name} in the ${slot} slot`);
  }
  const { mods, skills } = mercenaryAuraMods(service.data, variant, level);
  const effectsOn = input.draft.mercenary?.effectsEnabled !== false;
  const applied: Record<string, unknown>[] = [], held: Record<string, unknown>[] = [];
  for (const m of mods) {
    const skill = m.param!, base = { skill, level: m.max, recipient: "hero", source: `${variant.hireling} skill` };
    const from = heroAuraSource.get(skill);
    if (from) held.push({ ...base, decision: `held back: the hero already grants this aura from ${from}` });
    else if (!effectsOn) held.push({ ...base, decision: "held back: hireling effects are switched off" });
    else applied.push({ ...base, decision: "applied once, the only source of this aura" });
  }
  const unmodeled = skills.filter((s) => s.aura && !mods.some((m) => m.param === s.name))
    .map((s) => ({ skill: s.name, level: s.level, recipient: "hero", source: `${variant.hireling} skill`, decision: "Sim does not model this aura, so it is listed but not scored" }));
  // Owned copies that fit these slots, with the same verdict as the catalog.
  const copyItem = (name: string) => service.items.all.filter((i) => i.name.toLowerCase() === name.trim().toLowerCase());
  const slots: Record<string, Record<string, unknown>> = {};
  for (const slot of ["weapon", "helm", "armor"] as const) {
    const owned: Record<string, unknown>[] = [], items: Record<string, unknown>[] = [];
    let blocked = 0;
    // Bases and named items come from the tables, not from the hero's catalog,
    // so the hireling's options are neither narrowed by the hero's class and
    // skill nor inflated into one entry per item/base pair.
    const baseRows = [...service.data.bases.values()].filter((b) => b.code && service.items.slotOf(b) === slot);
    const verdictOf = new Map<string, ReturnType<typeof mercenaryEligibility>>();
    const bases = baseRows.map((b) => {
      const v = mercenaryEligibility(service.data, service.items, variant, level, slot, { base: b.code! });
      verdictOf.set(b.code!, v);
      return {
        base: b.code, name: service.data.baseName(b.code), type: b.type ?? "",
        twoHanded: b["2handed"] === "1", sockets: num(b.gemsockets),
        requires: v.requirements, hireling: v.hireling, ok: v.ok,
        ...(v.ok ? {} : { reasons: v.reasons }),
      };
    }).sort((x, y) => (x.ok === y.ok ? String(x.name).localeCompare(String(y.name)) : x.ok ? -1 : 1));
    for (const it of service.items.all) {
      if (it.kind === "runeword") {
        // A runeword has no base of its own, so it belongs to whichever slot its
        // legal base types live in; a word with no fitting base here is not an
        // option here rather than a blocked one.
        const n = it.runes?.length ?? 0;
        const on = baseRows.filter((b) => verdictOf.get(b.code!)!.ok && num(b.gemsockets) >= n && b.spawnable === "1" && service.items.fits(it, b));
        if (!on.length) continue;
        items.push({
          id: it.id, name: it.name, kind: it.kind, level: it.levelReq,
          runes: it.runes!.map(service.runeName), bases: on.slice(0, 8).map((b) => b.code),
        });
        continue;
      }
      if (it.slot !== slot) continue;
      const verdict = mercenaryEligibility(service.data, service.items, variant, level, slot, { id: it.id, base: it.base?.code ?? "" });
      if (!verdict.ok) { blocked++; continue; }
      items.push({ id: it.id, name: it.name, kind: it.kind, base: it.base?.code, level: verdict.requirements.level });
    }
    for (const c of input.draft.stash?.copies ?? []) {
      if (c.kind === "charm") continue;
      const matches = copyItem(c.name);
      if (matches.length !== 1) continue;
      const item = matches[0];
      const base = c.base ?? item.base?.code;
      const baseRow = base ? service.data.bases.get(base) : undefined;
      if (!base || !baseRow || service.items.slotOf(baseRow) !== slot) continue;
      const entry = { id: item.id, base };
      const verdict = mercenaryEligibility(service.data, service.items, variant, level, slot, entry);
      const wornBy = Object.entries(input.draft.equipment).find(([, eq]) => eq?.copyId === c.id)?.[0];
      owned.push({
        copyId: c.id, ...entry, name: item.name, label: service.data.baseName(base), owned: true,
        ...(c.rolls ? { rolls: c.rolls } : {}), ...(c.fillers ? { fillers: c.fillers } : {}),
        ...(wornBy ? { wornIn: wornBy } : {}),
        ok: verdict.ok && !wornBy,
        reasons: wornBy ? [...verdict.reasons, `The hero's ${wornBy} slot already holds this copy, so the hireling cannot hold it too.`] : verdict.reasons,
      });
    }
    const staged = input.gear?.[slot];
    const stagedVerdict = staged ? mercenaryEligibility(service.data, service.items, variant, level, slot, staged) : undefined;
    slots[slot] = {
      ...(slot === "weapon" ? { family: weaponFamily(variant) } : {}),
      bases, items, owned, blocked,
      ...(staged && stagedVerdict ? { staged: {
        ...staged,
        name: service.items.byId(staged.id)?.name ?? staged.id,
        label: service.data.baseName(staged.base),
        ok: stagedVerdict.ok,
        reasons: stagedVerdict.reasons,
      } } : {}),
    };
  }
  let equipmentError: string | undefined;
  if (input.gear && Object.keys(input.gear).length) {
    try {
      const d = input.draft;
      service.optimizer.validateEquipment(d.class, d.level, d.roll, d.equipment, resolveInventory(d),
        { variant: variant.id, level, gear: input.gear });
    } catch (err) {
      equipmentError = err instanceof Error ? err.message : String(err);
    }
  }
  return {
    revision: DATA_REVISION, evidence, variant, level, hireling, equipmentError,
    levels: { min: variant.levels[0] ?? 1, max: variant.levels[variant.levels.length - 1] ?? 99 },
    // Stones the engine would accept for this build, plus anything a copy already
    // carries, so an existing filler always has its name shown rather than a code.
    fillers: (() => {
      // Loose runes are counted by name in a stash document, sockets hold codes,
      // so both spellings count as "already in play" for the editor's list.
      const keys = [...Object.keys(input.draft.stash?.runes ?? {}),
        ...(input.draft.stash?.copies ?? []).flatMap((c) => c.fillers ?? [])].filter(Boolean) as string[];
      const byName = new Map([...service.data.gems].map(([code, row]) => [row.name, code]));
      const mentioned = new Set(keys.map((k) => byName.get(k) ?? k));
      return [...service.data.gems.values()]
        .filter((g) => g.code && (num(service.data.bases.get(g.code)?.levelreq) <= level || mentioned.has(g.code)))
        .map((g) => ({ code: g.code, name: service.runeName(g.code!) }));
    })(),
    skills, effects: { applied, held, unmodeled, effectsEnabled: effectsOn }, slots,
  };
}

/** Verdict for one staged hireling item, plus the roll and socket editing
 *  surface for it. The hero-side detail call knows nothing about hirelings, so
 *  a failure there is reported separately instead of becoming a verdict. */
function mercenaryCheck(input: {
  draft: Draft; variant: string; level: number; slot: "weapon" | "helm" | "armor";
  entry: z.infer<typeof exactEntry>;
}) {
  const variant = mercenaryVariants(service.data).find((v) => v.id === input.variant);
  if (!variant) throw new Error(`Unknown hireling variant "${input.variant}".`);
  const verdict = mercenaryEligibility(service.data, service.items, variant, input.level, input.slot, input.entry);
  let detail: unknown = null, detailError: string | undefined;
  try {
    // The editing surface (property ranges, socket count) is level-independent,
    // and a hireling routinely out-levels the hero, so the hero's own level must
    // not gate it. Whether the hireling may carry the item is the verdict above.
    detail = service.itemDetail({
      id: input.entry.id, base: input.entry.base, slot: input.slot,
      class: input.draft.class, level: 99, roll: input.draft.roll,
      ...(input.entry.rolls ? { rolls: input.entry.rolls } : {}),
    });
  } catch (e) {
    detailError = (e as Error).message;
  }
  return {
    ok: verdict.ok, reasons: verdict.reasons, requires: verdict.requirements,
    hireling: verdict.hireling, restricted: verdict.restricted ?? null, detail, ...(detailError ? { detailError } : {}),
  };
}

function optimize(input: Draft) {
  const profile = questProfile(input);
  if ("error" in profile) throw new Error(profile.error);
  const { equipment, ranks, locks, keep, stash: _stash, ownership: _ownership, questRewards: _questRewards, ...settings } = input;
  settings.inventory = resolveInventory(input);
  const charms = resolveCharms(input);
  if (charms.error) throw new Error(charms.error);
  const resolved = resolveMercenary(input);
  if ("error" in resolved) throw new Error(resolved.error);
  const exactGear: Equipment = {},
    locked: Request["locked"] = {};
  for (const slot of locks) {
    if (equipment[slot]) exactGear[slot] = equipment[slot];
    else locked[slot] = "empty";
  }
  const request = { ...settings, ...profile.fields, timing: scoringTiming(input), ...(charms.mods ? { charmMods: charms.mods } : {}), minimumSkillPoints: keep, exactGear, locked, ...(resolved.auras ? { mercenaryAuras: resolved.auras } : {}) };
  const cls = service.optimizer.prepare(request).cls;
  const { points } = service.optimizer.reservation(request);
  const currentInspect = inspect(input);
  const current = "result" in currentInspect ? currentInspect.result : undefined;
  const eligible =
    current?.feasible &&
    Object.entries(points).every(
      ([k, n]) => current.skillPoints[service.data.skillName(service.data.skill(k)!)] >= n,
    );
  const found = service.optimize({ ...request, restarts: settings.inventory ? 1 : 2 });
  // Request-only shared inventory is never part of a persisted build.
  const { stash, stashRevision, ...portable } = input;
  const next = {
    ...portable,
    ranks: Object.fromEntries(
      Object.entries(found.skillPoints).map(([name, n]) => [service.data.findSkill(name, cls).skill!, n]),
    ),
    equipment: Object.fromEntries(found.gear.filter((g) => g.exact).map((g) => [g.slot, g.exact!])),
  };
  const replay = inspect({ ...next, stash, stashRevision });
  if (!("result" in replay)) throw new Error(replay.error);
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
  if (eligible && (!found.feasible || value(current) >= value(found))) return { status: "unchanged", stashRevision: input.stashRevision };
  return { status: found.feasible ? "ready" : "unmet", result: replay.result, next, stashRevision: input.stashRevision };
}

function charms(input: { draft: Draft; minimums?: { code: string; count: number }[] }) {
  const { draft, minimums } = input;
  const profile = questProfile(draft);
  if ("error" in profile) throw new Error(profile.error);
  const resolved = resolveMercenary(draft);
  if ("error" in resolved) throw new Error(resolved.error);
  const current = resolveCharms(draft);
  if (current.error) throw new Error(current.error);
  const { equipment, ranks, stash: _stash, ownership: _ownership, questRewards: _questRewards, ...settings } = draft;
  const evidence = charmEvidenceFor();
  const copies = charmCopies(draft);
  const start: CharmLayout = draft.charms
    ? charmLayout(draft)
    : { grid: heroGrid(service.data), placements: [] };
  const objective = draft.objective === "dps" ? "expected DPS" : "average damage per hit";
  let unscorable = 0;
  // Layouts that change nothing about the applied properties cannot change the
  // number either, so one evaluation covers all of them.
  const measured = new Map<string, number>();
  const score = (layout: CharmLayout) => {
    const report = charmContributions(layout, copies, isModeledStat, evidence, {
      manualStats: Object.keys(draft.extraStats ?? {}).map((k) => k.split(":")[0]!),
      declared: new Set(copies.filter((c) => c.declared).map((c) => c.id)),
    });
    const key = JSON.stringify(report.mods);
    const known = measured.get(key);
    if (known !== undefined) return known;
    let value: number;
    try {
      const r = service.evaluate({
        ...settings, ...profile.fields, timing: scoringTiming(draft), inventory: resolveInventory(draft), exactGear: equipment,
        skillPoints: ranks, ...(resolved.auras ? { mercenaryAuras: resolved.auras } : {}),
        ...(report.mods.length ? { charmMods: report.mods } : {}),
      });
      // A layout that breaks the build's own minimum sheet values is not a better
      // build, it is an illegal one: it scores as nothing, exactly like a layout
      // the engine refuses to evaluate, so it can never win the search.
      if (r.feasible === false) {
        unscorable++;
        value = Number.NEGATIVE_INFINITY;
      } else {
        value = draft.objective === "dps" ? (r.throughput?.expectedDps ?? r.averageDamagePerHit) : r.averageDamagePerHit;
      }
    } catch {
      unscorable++;
      value = Number.NEGATIVE_INFINITY;
    }
    if (measured.size > 512) measured.clear();
    measured.set(key, value);
    return value;
  };
  // With no measured activation region, or no charm the tables describe, every
  // layout scores the same: evaluate once and say why searching proves nothing.
  const stalled = !evidence.activation.verified ? "unverified activation region"
    : copies.some((c) => evidence.footprints.has(c.code)) ? null : "no owned charm base in the tables";
  let beforeScore = 0;
  const unchanged = () => ({
    layout: start, score: beforeScore, before: start, beforeScore, work: 1, visited: 1, truncated: false,
    minimums: (minimums ?? []).map((m) => {
      const placed = start.placements.filter((p) => p.code === m.code).length;
      return { ...m, placed, met: placed >= m.count };
    }),
    improved: false,
  });
  if (stalled) beforeScore = score(start);
  const out = stalled
    ? unchanged()
    : searchCharms(start, copies, evidence, score, { minimums, deadline: Date.now() + CHARM_SEARCH_MS });
  return {
    ...out, objective, unscorable, ...(stalled ? { stalled } : {}),
    limits: { cells: start.grid.width * start.grid.height, owned: copies.length, placed: start.placements.length },
    evidence: { revision: evidence.revision, activation: evidence.activation, sources: evidence.sources },
    token: { stashRevision: draft.stashRevision },
  };
}
/** Accept one layout: revalidate against the current tables and stash, capture
 *  each placement's exact snapshot, then replay it through independent
 *  evaluation so the player commits only what was actually measured. */
function charmApply(input: { draft: Draft; layout: Draft["charms"] }) {
  const candidate = { ...input.draft, charms: input.layout };
  const check = resolveCharms(candidate);
  if (check.error) throw new Error(check.error);
  const owned = new Map(charmCopies(candidate).map((c) => [c.id, c]));
  const layout = charmLayout(candidate);
  const withSnapshots: CharmLayout = {
    ...layout,
    placements: layout.placements.map((p) => {
      const copy = owned.get(p.copyId);
      if (!copy) return p;
      const mods = copy.mods?.map((m) => ({ stat: m.stat, ...(m.param ? { param: m.param } : {}), min: m.min, max: m.max }));
      return { ...p, snapshot: { code: copy.code, ...(mods?.length ? { mods } : {}) } };
    }),
  };
  const replayDraft = { ...input.draft, charms: withSnapshots };
  const replay = inspect(replayDraft);
  if (!("result" in replay)) throw new Error("error" in replay ? replay.error : "Replay unavailable.");
  const report = resolveCharms(replayDraft);
  return { layout: withSnapshots, replay: replay.result, charms: report.report, dataRevision: DATA_REVISION };
}

function upgrades(input: { draft: Draft; slots?: SlotName[]; prices?: Record<string, number>; budget?: number; limit?: number; source?: "owned" | "craft" | "catalog" | "all" }) {
  const { draft, slots, prices, budget, limit, source } = input;
  const profile = questProfile(draft);
  if ("error" in profile) throw new Error(profile.error);
  const { equipment, ranks, locks, stash: _stash, ownership: _ownership, questRewards: _questRewards, ...settings } = draft;
  const resolved = resolveMercenary(draft);
  if ("error" in resolved) throw new Error(resolved.error);
  const charms = resolveCharms(draft);
  if (charms.error) throw new Error(charms.error);
  const request = {
    ...settings, ...profile.fields, timing: scoringTiming(draft), inventory: resolveInventory(draft), exactGear: equipment,
    ...(charms.mods ? { charmMods: charms.mods } : {}), mercenaryAuras: resolved.auras,
    skillPoints: ranks, locks,
    upgradeOptions: { slots, prices, budget, limit, source },
  };
  const token = { stashRevision: draft.stashRevision };
  return { token, ...service.upgradesExact(request) };
}

if (!isMainThread) {
  try {
    const { mode, input } = workerData as { mode: string; input: unknown };
    parentPort!.postMessage(
      mode === "upgrades" ? upgrades(input as never)
        : mode === "charms" ? charms(input as never)
        : mode === "charm-apply" ? charmApply(input as never)
        : optimize(input as Draft),
    );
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
    ["/stash.js", ["stash.js", "text/javascript"]],
    ["/share.js", ["share.js", "text/javascript"]],
    ["/offline-import.js", ["offline-import.js", "text/javascript"]],
    ["/d2s.js", ["d2s.js", "text/javascript"]],
    ["/d2s-items.js", ["d2s-items.js", "text/javascript"]],
    ["/d2s-encode.js", ["d2s-encode.js", "text/javascript"]],
    ["/item-layout.js", ["item-layout.js", "text/javascript"]],
    ["/id-maps.js", ["id-maps.js", "text/javascript"]],
    ["/d2s-worker.js", ["d2s-worker.js", "text/javascript"]],
    ["/quests.js", ["quests.js", "text/javascript"]],
    ["/quest-rewards.js", ["quest-rewards.js", "text/javascript"]],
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
      let raw = "", bytes = 0;
      req.setEncoding("utf8");
      for await (const chunk of req) {
        // Two 256 KiB documents plus request metadata and filters.
        bytes += Buffer.byteLength(chunk);
        if (bytes > 576 * 1024) return send({ error: "Draft too large" }, 413);
        raw += chunk;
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
        const profile = questProfile(input);
        if ("error" in profile) return send({ error: profile.error }, 400);
        const spent = Object.values(input.ranks).reduce((a, b) => a + b, 0);
        // The same central accounting as every other scoring surface: an
        // explicit profile resolves through the reward table, the legacy
        // switch through the tier quanta, both in quest-rewards.ts.
        const total = skillPointBudget(input.level, profile.fields.questRewards
          ? resolveRewards(profile.fields.questRewards.earned)
          : legacyCredit(input.questsDone ? QUEST_DIFFICULTIES.indexOf(input.difficulty) + 1 : 0));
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
        const delta = (r: { damageExact?: number; averageDamagePerHit?: number } | undefined) => r?.damageExact ?? r?.averageDamagePerHit ?? null;
        const bDmg = delta("result" in before ? before.result : undefined), aDmg = delta("result" in after ? after.result : undefined);
        return send({
          skill: skillRow.skill!, freeBefore: total - spent, freeAfter: total - spent - 1,
          before: "result" in before ? before.result : undefined, after: "result" in after ? after.result : undefined,
          beforeError: "error" in before ? before.error : null, afterError: "error" in after ? after.error : null,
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
      if (path === "/offline-import") {
        // Map a decoded save (from the browser worker) into an import
        // plan. The raw decode stays in the browser; only the decoded
        // record crosses the wire, and the catalog mapping happens here.
        try {
          const decoded = data?.decoded as DecodedCharacterRecord | undefined;
          if (!decoded || typeof decoded !== "object") return send({ error: "No decoded save was supplied." }, 400);
          const { record, omissions } = decodedCharacterToNormalized(service.data, decoded);
          const primarySkill = typeof data?.primarySkill === "string" && data.primarySkill
            ? service.data.skill(data.primarySkill)?.skill ?? data.primarySkill
            : undefined;
          const previousPool = Array.isArray(data?.previousPool) ? data.previousPool : undefined;
          // A full three-difficulty profile is well over a hundred
          // characters, so the text is length-checked and refused rather
          // than truncated: a cut profile would silently mean less credit
          // than the player chose. Its contents are validated by the mapper.
          // A structured profile is refused too: treating it as absent would
          // import a no-credit build under the assumption the client chose.
          const rawAssumption = data?.questAssumption;
          if (rawAssumption !== undefined && typeof rawAssumption !== "string") {
            return send({ error: "questAssumption must be text: \"none\", \"legacy-all\", \"unresolved\" or a JSON reward profile." }, 400);
          }
          const questAssumption = typeof rawAssumption === "string" && rawAssumption ? rawAssumption : undefined;
          if (questAssumption !== undefined && questAssumption.length > 4000) {
            return send({ error: "The chosen quest reward profile is too long to be a reward profile." }, 400);
          }
          const plan = planImport(service.items, record, {
            primarySkill,
            selectedWeaponSet: data?.selectedWeaponSet === 1 ? 1 : 0,
            level99Projection: data?.level99Projection === true,
            questAssumption,
            stashSelection: Array.isArray(data?.stashSelection) ? data.stashSelection : undefined,
            previousPool,
          });
          plan.report.omissions.push(...omissions);
          // Return only the possessions actually transferred to the
          // stash. Persisting the whole pool would wrongly suppress
          // items the player left unselected on a later re-import.
          return send({ plan, transferred: plan.transferred });
        } catch (e) {
          return send({ error: e instanceof Error ? e.message : "The decoded save could not be mapped." }, 502);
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
      if (path === "/mercenaries") {
        return send(mercenaryVariants(service.data).map((v) => ({ id: v.id, hireling: v.hireling, subtype: v.subtype, act: v.act, difficulty: v.difficulty, levels: v.levels, skills: v.skills })));
      }
      if (path === "/mercenary-profile") {
        const q = z.object({
          draft,
          variant: name,
          level: z.number().int().min(1).max(99),
          gear: z.partialRecord(z.enum(["weapon", "helm", "armor"]), exactEntry).optional(),
        }).parse(data);
        return send(mercenaryProfile(q));
      }
      if (path === "/mercenary-check") {
        const q = z.object({
          draft,
          variant: name,
          level: z.number().int().min(1).max(99),
          slot: z.enum(["weapon", "helm", "armor"]),
          entry: exactEntry,
        }).parse(data);
        return send(mercenaryCheck(q));
      }
      if (path === "/charm-catalog") {
        const evidence = charmEvidenceFor();
        return send({
          revision: evidence.revision, grid: evidence.grid, activation: evidence.activation, sources: evidence.sources,
          bases: [...evidence.footprints.values()],
          charms: charmItems(evidence).map((it) => ({
            id: it.id, name: it.name, kind: it.kind, code: it.base!.code!, levelReq: it.levelReq,
            stats: service.items.lines(it.mods),
            mods: it.mods.map((m) => ({ stat: m.stat, ...(m.param ? { param: m.param } : {}), min: m.min, max: m.max })),
            props: service.itemDetail({ id: it.id, base: it.base!.code!, class: "Sorceress", level: 99, roll: "avg" }).props,
            modeled: it.mods.map((m) => isModeledStat(m.stat)),
            ...(it.notes.length ? { notes: [...new Set(it.notes)] } : {}),
          })),
        });
      }
      if (path === "/charm-report") {
        // Validate and explain a staged layout without evaluating damage.
        const input = draft.parse(data);
        const charms = resolveCharms(input);
        if (charms.error) return send({ error: charms.error }, 400);
        return send({ report: charms.report ?? null, evidence: charmEvidenceFor().activation, revision: DATA_REVISION });
      }
      if (path === "/charm-apply") {
        const q = z.object({ draft: draft, layout: draftFields.shape.charms.unwrap() }).parse(data);
        return send(charmApply(q));
      }
      if (path === "/target-resolve") {
        // A legacy build's monster reference: say whether it still means one
        // thing, several, or nothing, without scoring a guess.
        const q = z.object({ monsterId: name.optional(), monster: z.string().max(120).optional() }).parse(data);
        return send(service.resolveMonster(q));
      }
      if (path === "/validate-stash") {
        const stash = draftFields.shape.stash.unwrap().parse(data);
        stashToInventory(stash, service.items, n => service.optimizer.runeNumber(n));
        return send({ valid: true });
      }
      if (path === "/craft-preview") {
        const { word, ...input } = draftFields.extend({ skill: z.string(), word: name }).parse(data);
        const item = service.items.all.find(i => i.runes && i.id === word);
        if (!item) throw new Error("Unknown runeword.");
        const shared = input.ownership === "stash";
        const stock = service.optimizer.validateEquipment(input.class, input.level, input.roll,
          shared ? input.equipment : {}, resolveInventory({ ...input, ownership: "stash" }),
          shared ? input.mercenary : undefined)!;
        const availability = stock.craftShortage(item, service.items);
        return send({ ...availability, missing: availability.missing.map(m => ({ ...m, name: service.runeName(m.code) })) });
      }
      if (path === "/runewords") {
        return send(service.items.all.filter((i) => i.kind === "runeword").map((i) => ({ name: i.name, runes: i.runes!.map(service.runeName), id: i.id })));
      }
      if (path === "/monsters") {
        const q = z.object({ difficulty: z.enum(["normal", "nightmare", "hell"]), query: z.string().max(150).optional(), limit: z.number().int().min(1).max(200).optional() }).parse(data);
        return send(service.monsterList(q.difficulty, q.query, q.limit ?? 50));
      }
      if (path === "/target-preview") {
        const q = z.object({ target: z.object({ kind: z.enum(["average", "monster"]), id: name.optional(), difficulty: z.enum(["normal", "nightmare", "hell"]).optional(), enemyResist: numbers.optional(), versus: z.enum(["demon", "undead"]).optional(), sundered: z.boolean().optional() }), difficulty: z.enum(["normal", "nightmare", "hell"]) }).parse(data);
        return send(service.targetPreview({ ...q.target, difficulty: q.difficulty }, q.difficulty));
      }
      if (path === "/catalog") {
        const q = character.parse(data);
        return send(catalog(service, q.class, q.level, q.roll));
      }
      if (path === "/equipment-preview") {
        const { previous, ...input } = draftFields.extend({
          skill: z.union([name, z.literal("")]),
          previous: z.array(name).max(SLOTS.length),
        }).parse(data);
        if (input.target) input.target.difficulty = input.difficulty;
        service.optimizer.validateEquipment(input.class, input.level, input.roll, input.equipment, resolveInventory(input), input.mercenary);
        const changes = service.setChanges(previous, Object.values(input.equipment).map(eq => eq.id));
        return send({ changes, ...(input.skill ? inspect(input) : { error: "Choose a primary skill to calculate damage." }) });
      }
      if (path === "/charms") {
        const q = z.object({
          draft: draft,
          minimums: z.array(z.object({ code: name, count: z.number().int().min(0).max(80) })).max(8).optional(),
        }).parse(data);
        if (active >= 2) return send({ error: "Search busy. Try again shortly." }, 429);
        const worker = new Worker(new URL(import.meta.url), { workerData: { mode: "charms", input: q } });
        active++;
        const timer = setTimeout(() => { send({ error: "Charm search timed out." }, 504); void worker.terminate(); }, 60000);
        res.once("close", () => { void worker.terminate(); });
        worker.once("exit", () => { active--; clearTimeout(timer); });
        worker.once("error", (e) => send({ error: String(e) }, 500));
        worker.once("message", (body) => send(body));
        return;
      }
      if (path === "/upgrades") {
        const q = z.object({
          draft: draft,
          slots: z.array(z.enum(SLOTS)).max(10).optional(),
          prices: z.record(name, z.number().min(0)).optional(),
          budget: z.number().min(0).optional(),
          limit: z.number().int().min(1).max(50).optional(),
          source: z.enum(["owned", "craft", "catalog", "all"]).optional(),
        }).parse(data);
        if (active >= 2) return send({ error: "Search busy. Try again shortly." }, 429);
        const worker = new Worker(new URL(import.meta.url), { workerData: { mode: "upgrades", input: q } });
        active++;
        const timer = setTimeout(() => { send({ error: "Upgrade search timed out." }, 504); void worker.terminate(); }, 60000);
        res.once("close", () => { void worker.terminate(); });
        worker.once("exit", () => { active--; clearTimeout(timer); });
        worker.once("error", (e) => send({ error: String(e) }, 500));
        worker.once("message", (body) => {
          // Set thresholds are named here, from the tables this planner actually
          // loaded, so a row can say which bonus a swap breaks rather than only
          // that a number moved.
          if (Array.isArray(body?.recommendations)) {
            const worn = Object.fromEntries(Object.entries(q.draft.equipment ?? {}).map(([s, e]) => [s, (e as { id?: string })?.id]));
            for (const rec of body.recommendations as Record<string, any>[]) {
              const after = SLOTS.map((s) => (s === rec.slot ? rec.exact?.id : worn[s])).filter(Boolean) as string[];
              const before = SLOTS.map((s) => worn[s]).filter(Boolean) as string[];
              const changes = service.setChanges(before, after);
              if (changes.length) rec.setChanges = changes;
            }
          }
          send(body);
          void worker.terminate(); // the reply is out: hand the capacity back at once
        });
        return;
      }
      const input = draft.parse(data);
      if (path === "/resistance-trace") {
        // Only asked for when the player opens the breakdown: it re-runs the
        // simulation to order the steps the sheet's totals came from.
        const built = engineRequest(input);
        if ("error" in built) return send(built, 400);
        const chain = safe(() => service.resistanceBreakdown(built.request));
        return "error" in chain ? send(chain, 400) : send(chain);
      }
      if (path === "/inspect") {
        const manual = inspect(input);
        const target = input.target;
        const targetInfo = target ? safe(() => service.targetPreview(target, input.difficulty)) : undefined;
        try {
          const profile = questProfile(input);
          const reservation = "error" in profile ? undefined
            : service.optimizer.reservation({ ...input, ...profile.fields, minimumSkillPoints: input.keep });
          return send({
            ...manual, ...(targetInfo ? { target: targetInfo } : {}),
            ...(reservation ? { reservation } : {}),
          });
        } catch (e) {
          return send({ ...manual, ...(targetInfo ? { target: targetInfo } : {}), conflict: (e as Error).message });
        }
      }
      if (path !== "/optimize") return send({ error: "Unknown route" }, 404);
      if (active >= 2) return send({ error: "Search busy. Try again shortly." }, 429);
      const worker = new Worker(new URL(import.meta.url), { workerData: { mode: "optimize", input } });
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

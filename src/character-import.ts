/** Import a public d2r-reimagined.com character into a planner draft.
 *  Mapping is table-driven only: unique/set by `*ID`, skills by `*Id`,
 *  runewords by socketed rune sequence, socket fillers by code. Anything
 *  without a table identity is reported, never guessed. */
import { z } from "zod";
import { Data, type Row } from "./data.ts";
import { legacyCredit, skillPointBudget } from "./quest-rewards.ts";
import type { Items } from "./items.ts";

export function parseCharacterId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  const m = /^(?:https?:\/\/)?(?:www\.)?d2r-reimagined\.com\/characters\/([0-9a-fA-F-]{32,36})\/?(?:[?#].*)?$/.exec(text)
    ?? /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[0-9a-fA-F]{32})$/.exec(text);
  if (!m) return null;
  const hex = m[1].replaceAll("-", "");
  return /^[0-9a-f]{32}$/.test(hex) ? hex : null;
}

const apiItemSchema: z.ZodType<any> = z.lazy(() => z.object({
  flags: z.object({ names: z.array(z.string()).optional() }).optional(),
  position: z.object({ bodyLocation: z.string().optional() }).optional(),
  codeText: z.string().optional(), baseName: z.string().optional(), quality: z.string().optional(),
  qualityData: z.object({ fileIndex: z.number().optional() }).optional(),
  sockets: z.array(apiItemSchema).optional(),
}).passthrough());
export type ApiItem = z.infer<typeof apiItemSchema>;

const detailsSchema = z.object({
  character: z.object({ name: z.string().optional(), class: z.string().optional(), level: z.number().optional() }).passthrough(),
  save: z.object({
    character: z.object({ weaponSwitch: z.unknown().optional() }).passthrough().optional(),
    skills: z.object({ entries: z.array(z.object({ id: z.union([z.number(), z.string()]).optional(), points: z.number().optional() })).optional() }).optional(),
    items: z.object({ entries: z.array(apiItemSchema).optional() }).optional(),
    mercenaryItems: z.object({ entries: z.array(z.unknown()).optional() }).optional(),
  }).passthrough(),
}).passthrough();
type DetailsPayload = z.infer<typeof detailsSchema>;

export function parseDetailsPayload(payload: unknown): DetailsPayload | null {
  const parsed = detailsSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

export interface ImportReport {
  name: string; class: string; level: number; levelCapped: boolean;
  imported: string[]; skipped: string[]; unmapped: string[];
}

export interface ImportedBuild {
  name: string;
  draft: Record<string, unknown>;
  report: ImportReport;
}

const BODY_SLOT: Record<string, string> = {
  Head: "helm", Neck: "amulet", Torso: "armor", RightArm: "weapon", LeftArm: "offhand",
  RightRing: "ring2", LeftRing: "ring1", Belt: "belt", Feet: "boots", Gloves: "gloves",
};
const SWITCH_SLOTS = new Set(["RightHand", "LeftHand"]);
const asInt = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0);

export function mapCharacter(data: Data, items: Items, payload: unknown): ImportedBuild {
  const parsed = parseDetailsPayload(payload);
  if (!parsed) throw new Error("Character payload has an unexpected shape.");
  const { character: ch, save } = parsed;
  const clsName = typeof ch.class === "string" ? ch.class : "";
  const rawLevel = asInt(ch.level);
  const level = Math.max(1, Math.min(99, rawLevel || 1));
  const report: ImportReport = {
    name: typeof ch.name === "string" && ch.name ? ch.name : "Imported character",
    class: clsName, level, levelCapped: rawLevel > 99,
    imported: [], skipped: [], unmapped: [],
  };

  // Skills by numeric *Id, points > 0 only.
  const skillById = new Map(data.table("skills").map((r) => [String(r["*Id"]), r]));
  const ranks: Record<string, number> = {};
  const skillRows: Row[] = [];
  for (const e of save.skills?.entries ?? []) {
    const row = skillById.get(String(e.id));
    if (!row) { report.skipped.push(`Skill id ${String(e.id)} has no local match.`); continue; }
    const points = asInt(e.points);
    if (points > 0) { ranks[row.skill!] = points; skillRows.push(row); }
  }
  // Primary: highest hard rank, excluding passives and auras.
  const primary = [...skillRows].sort((a, b) => (ranks[b.skill!] ?? 0) - (ranks[a.skill!] ?? 0))
    .find((r) => r.passive !== "1" && r.aura !== "1");
  // A level-100 save can hold more points than a level-99 draft allows.
  // Keep the primary at full rank and trim the largest other ranks first.
  // The draft below is normal-difficulty with legacy quest credit, so the
  // budget is exactly one tier of the central reward accounting.
  const budget = skillPointBudget(level, legacyCredit(1));
  const spent = () => Object.values(ranks).reduce((a, b) => a + b, 0);
  const originalSpent = spent();
  if (originalSpent > budget) {
    const trimmable = Object.keys(ranks).filter((k) => k !== primary?.skill).sort((a, b) => ranks[b] - ranks[a]);
    for (const k of trimmable) {
      while (spent() > budget && ranks[k] > 1) ranks[k]--;
      if (spent() <= budget) break;
    }
    report.skipped.push(`Skill points trimmed from ${originalSpent} to ${spent()} to fit level ${level} (primary kept at full rank).`);
  }

  const uniqueById = new Map(data.table("uniqueitems").map((r) => [String(r["*ID"]), r]));
  const setById = new Map(data.table("setitems").map((r) => [String(r["*ID"]), r]));
  const runewordBySeq = new Map<string, Row[]>();
  for (const r of data.table("runes")) {
    if (r.complete !== "1") continue;
    const seq = [1, 2, 3, 4, 5, 6].map((i) => r[`Rune${i}`]).filter(Boolean).join(",");
    runewordBySeq.set(seq, [...(runewordBySeq.get(seq) ?? []), r]);
  }
  const identify = (it: ApiItem): { id: string } | null => {
    if (it.flags?.names?.includes("Runeword")) {
      const seq = (it.sockets ?? []).map((s: ApiItem) => s.codeText).filter((c: string | undefined): c is string => !!c).join(",");
      const base = it.codeText ? data.bases.get(it.codeText) : undefined;
      const candidates = (runewordBySeq.get(seq) ?? []).filter((r) => {
        if (!base) return false;
        const types = data.baseTypes(base);
        const allowed = [1, 2, 3, 4, 5, 6].map((i) => r[`itype${i}`]).filter((t): t is string => !!t);
        const excluded = [1, 2, 3].map((i) => r[`etype${i}`]).filter((t): t is string => !!t);
        return allowed.some((t) => types.has(t)) && !excluded.some((t) => types.has(t));
      });
      if (candidates.length === 1) return { id: `runeword:${candidates[0].Name}` };
      report.skipped.push(`${it.baseName ?? it.codeText ?? "item"}: rune sequence ${candidates.length ? "matches multiple runewords" : "matches no runeword"}.`);
      return null;
    }
    if (it.quality === "Unique" && typeof it.qualityData?.fileIndex === "number") {
      const row = uniqueById.get(String(it.qualityData.fileIndex));
      if (row) return { id: `unique:${row.index}` };
    }
    if (it.quality === "Set" && typeof it.qualityData?.fileIndex === "number") {
      const row = setById.get(String(it.qualityData.fileIndex));
      if (row) return { id: `set:${row.index}` };
    }
    return null;
  };

  const equipment: Record<string, { id: string; base: string; fillers?: (string | null)[] }> = {};
  const inventoryItems: string[] = [];
  const inventoryRunes: string[] = [];
  for (const it of save.items?.entries ?? []) {
    const loc = it.position?.bodyLocation ?? "None";
    const label = `${it.baseName ?? it.codeText ?? "item"} (${it.quality ?? "unknown"})`;
    if (SWITCH_SLOTS.has(loc)) { report.skipped.push(`${label} in ${loc}: weapon-switch set is not imported.`); continue; }
    if (loc !== "None" && BODY_SLOT[loc]) {
      const found = identify(it);
      if (!found || !it.codeText) { report.skipped.push(`${label} in ${loc}: no table identity.`); continue; }
      const entry: { id: string; base: string; fillers?: (string | null)[] } = { id: found.id, base: it.codeText };
      // Fillers import only when the engine item has native sockets and the
      // counts agree; cube-socketed items carry no native socket count.
      const engineItem = items.all.find((x) => x.id === found.id);
      const nativeSockets = engineItem?.mods.filter((m) => m.stat === "item_numsockets").reduce((a, m) => a + m.max, 0) ?? 0;
      if (it.sockets?.length && found.id.startsWith("runeword:")) {
        report.skipped.push(`${label} in ${loc}: runeword sockets are fixed by the recipe.`);
      } else if (it.sockets?.length && nativeSockets === it.sockets.length) {
        entry.fillers = it.sockets.map((s: ApiItem) => s.codeText ?? null);
      } else if (it.sockets?.length) {
        report.skipped.push(`${label} in ${loc}: ${it.sockets.length} sockets in the save are not native to the item; socket contents not imported.`);
      }
      equipment[BODY_SLOT[loc]] = entry;
      report.imported.push(`${BODY_SLOT[loc]}: ${found.id}`);
      // Inventory mode requires equipped items to be listed as owned too,
      // with duplicates preserved (two identical rings are two copies).
      const wornName = items.all.find((x) => x.id === found.id)?.name;
      if (wornName) inventoryItems.push(wornName);
      continue;
    }
    // Stored holdings.
    if (it.quality === "Normal" && /^r\d\d$/.test(it.codeText ?? "")) {
      inventoryRunes.push(it.codeText!);
      report.imported.push(`inventory rune: ${it.codeText}`);
      continue;
    }
    const found = identify(it);
    const engineItem = found ? items.all.find((x) => x.id === found.id) : undefined;
    if (engineItem) {
      inventoryItems.push(engineItem.name);
      report.imported.push(`inventory: ${engineItem.name}`);
      continue;
    }
    if (found) report.skipped.push(`${label} in storage: ${found.id} is not in the planner's item tables.`);
    report.skipped.push(`${label} in storage: not imported (magic, rare, charm, or gem).`);
  }
  if (report.imported.length) report.imported.push("Item rolls are not imported; gear evaluates at the current roll mode.");
  report.unmapped.push("Attribute points (not in the parsed save).", "Difficulty (not in the parsed save).");
  if (save.mercenaryItems?.entries?.length)
    report.unmapped.push(`${save.mercenaryItems.entries.length} mercenary items (mercenaries are not modeled).`);
  if (save.character && "weaponSwitch" in save.character)
    report.unmapped.push(`Weapon switch state (${String(save.character.weaponSwitch)}) is not imported.`);
  if (!primary) report.unmapped.push("No non-passive, non-aura skill with points: primary skill left unset.");

  const draft: Record<string, unknown> = {
    class: clsName, level, difficulty: "normal", questsDone: true, spareStats: "vitality",
    roll: "avg", objective: "hit", constraints: {}, equipment,
    locks: [], ranks, keep: {},
    skill: primary?.skill ?? "",
  };
  if (inventoryItems.length || inventoryRunes.length)
    draft.inventory = { ...(inventoryItems.length ? { items: inventoryItems } : {}), ...(inventoryRunes.length ? { runes: inventoryRunes } : {}) };
  return { name: report.name, draft, report };
}

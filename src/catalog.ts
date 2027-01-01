import { CLASS_NAMES, DATA_REVISION, num, parseClass } from "./data.ts";
import { SLOTS, type Request } from "./optimize.ts";
import type { Service } from "./service.ts";

export function catalog(s: Service, character: string, level: number, roll: Request["roll"]) {
  const d = s.data,
    cls = parseClass(character);
  const descriptions = new Map(d.table("skilldesc").map((r) => [r.skilldesc?.toLowerCase(), r]));
  const skills = [...d.skills.values()]
    .filter((r) => r.charclass === cls)
    .map((r) => {
      const meta = descriptions.get(r.skilldesc?.toLowerCase()),
        tab = d.skillTab(r);
      return {
        id: r.skill!,
        name: d.skillName(r),
        tab: tab < 0 ? "Other" : d.tabName(tab).split(" (")[0],
        row: num(meta?.SkillRow),
        col: num(meta?.SkillColumn),
        unlock: num(r.reqlevel, 1),
        max: num(r.maxlvl, 20),
        requires: [r.reqskill1, r.reqskill2, r.reqskill3].filter(Boolean).map((n) => d.skill(n)?.skill ?? n),
        element: r.EType,
        passive: r.passive === "1",
      };
    });
  // Build all compatible bases without restricting the picker to the selected attack.
  const req = { class: cls, skill: skills[0].id, level: 99, roll };
  const candidates = s.optimizer.candidates(s.optimizer.prepare(req), req, undefined, true);
  const gear = Object.fromEntries(
    SLOTS.map((slot) => [
      slot,
      candidates[slot]
        .filter((c) => c.item && c.levelReq <= level)
        .map((c) => ({
          id: c.item!.id,
          base: c.base!.code,
          label: d.baseName(c.base!.code),
          name: c.name,
          kind: c.item!.kind,
          level: c.levelReq,
          strength: c.reqStr,
          dexterity: c.reqDex,
          sockets: c.sockets,
          stats: s.items.lines(c.item!.mods),
          runes: c.item!.runes?.map(s.runeName),
        })),
    ]),
  );
  const fillers = [...d.gems.values()]
    .filter((g) => g.code && num(d.bases.get(g.code)?.levelreq) <= level)
    .map((g) => ({ code: g.code, name: g.name }));
  // The revision travels with the catalog so the interface can tell a player
  // when a received build was written against different tables.
  return { classes: Object.values(CLASS_NAMES), skills, gear, fillers, revision: DATA_REVISION };
}

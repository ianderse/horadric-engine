import { num, type Data, type Row } from "./data.ts";
import type { Items } from "./items.ts";

const QUAL: Record<string, string> = { low: "low quality", nor: "normal", hiq: "superior", mag: "magic", set: "set", rar: "rare", uni: "unique", crf: "crafted", tmp: "tempered", eth: "ethereal", noe: "non-ethereal", nos: "no sockets", sock: "socketed", bas: "basic", exc: "exceptional", eli: "elite", usetype: "same item type", useitem: "the input item", upg: "upgradeable", nru: "not a runeword" };
/** Bulk bookkeeping recipes that would drown out everything else. */
export const isNoise = (r: Row) => /^(RUNE|ORB|GEM|KEY)?\s*(UN)?STACK|^GEMBAG|^KEYCHAIN|^CORRUPT ITEM (DUMMY|BRICK)/i.test(r.description ?? "");

export class Recipes {
  readonly d: Data; readonly all: Row[];
  constructor(d: Data, readonlyItems: Items) { this.d = d; this.items = readonlyItems; this.all = d.table("cubemain").filter((r) => r.enabled === "1"); }
  private items: Items;
  part(v: string | undefined): string {
    if (!v) return "";
    const [head, ...rest] = v.replace(/"/g, "").split(",").map((s) => s.trim());
    const t = this.d.itemTypes.get(head!);
    const name = QUAL[head!] ?? (this.d.bases.has(head!) ? this.d.baseName(head) : t ? `any ${t.ItemType}` : head!);
    const q = rest.filter((x) => QUAL[x]).map((x) => QUAL[x]);
    const kv = rest.filter((x) => x.includes("="));
    const qty = kv.find((x) => x.startsWith("qty="))?.slice(4), other = [...kv.filter((x) => !x.startsWith("qty=")), ...rest.filter((x) => !QUAL[x] && !x.includes("="))];
    return [qty && `${qty}x`, ...q, name, other.length && `(${other.join(", ")})`].filter(Boolean).join(" ");
  }
  show(r: Row) {
    const mods = [1, 2, 3, 4, 5].flatMap((i) => this.items.lines(this.items.mods(r[`mod ${i}`], r[`mod ${i} param`], r[`mod ${i} min`], r[`mod ${i} max`], [])));
    return {
      recipe: r.description, inputs: [1, 2, 3, 4, 5, 6, 7].map((i) => this.part(r[`input ${i}`])).filter(Boolean),
      outputs: [r.output, r["output b"], r["output c"]].map((x) => this.part(x)).filter(Boolean),
      ...(mods.length ? { adds: mods } : {}), ...(num(r["min diff"]) ? { minDifficulty: ["", "nightmare", "hell"][num(r["min diff"])] } : {}),
    };
  }
  search(query: string, limit: number, includeBulk = false) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = this.all.filter((r) => {
      if (!includeBulk && isNoise(r)) return false;
      const s = [r.description, ...[1, 2, 3, 4, 5, 6, 7].map((i) => this.part(r[`input ${i}`])), this.part(r.output), this.part(r["output b"])].join(" ").toLowerCase();
      return words.every((w) => s.includes(w));
    });
    return { total: hits.length, recipes: hits.slice(0, limit).map((r) => this.show(r)) };
  }
}

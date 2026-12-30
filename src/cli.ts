/** Quick terminal use: node dist/cli.mjs optimize '{"class":"Sorceress","level":85,"skill":"Fire Ball"}' */
import { Service } from "./service.ts";
const [cmd, json] = process.argv.slice(2);
const s = new Service(), a = JSON.parse(json ?? "{}");
const run: Record<string, () => unknown> = {
  upgrades: () => s.upgrades(a), optimize: () => s.optimize(a), evaluate: () => s.evaluate(a), items: () => s.searchItems(a),
  skill: () => (a.skill ? s.skill(a.class, a.skill, a.level ?? 20, a.skillPoints) : s.skills(a.class)), recipes: () => s.recipes.search(a.query, a.limit ?? 15, a.includeBulk), monster: () => s.monster(a.name, a.difficulty ?? "hell"),
};
if (!run[cmd ?? ""]) { console.error(`Commands: ${Object.keys(run).join(", ")}. The second argument is JSON.`); process.exit(1); }
console.log(JSON.stringify(run[cmd!]!(), null, 1));

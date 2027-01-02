# Horadric Engine

Build a Diablo II Reimagined character by hand and optimize around the skills and gear you want to keep. Horadric Engine reads the mod's own tables and runs locally as a browser planner, command-line tool or MCP server.

## Launch the planner

Use Node 24 or newer, npm and Git. From the repository root run

    npm ci
    npm run fetch-data
    npm run planner

Open [127.0.0.1:4180](http://127.0.0.1:4180/). The planner starts with an editable level 30 Sorceress. Choose **New build** for an empty character. Edits autosave to this browser's local storage (IndexedDB, scoped to the origin including port) and the last active draft is restored on reopen. The **Builds** menu names, duplicates, deletes, imports and exports builds; a JSON export is the portable backup, and imports are limited to 256 KiB. The server listens on loopback only.

If another tab saves first, choose **Builds → Save as** to keep your edits separately before switching or importing. Exporting the active row backs up the current editor draft even after a save conflict.

![Horadric Engine with equipment, the Fire skill tree and the character sheet](docs/planner.png)

1. Pick a primary damage skill. Select a skill in its tree to adjust **Hard points**. The sheet updates without spending any other points.
2. Set **Keep at least** on skills you want to preserve. For example, keep one Teleport and three Warmth with Fire Ball primary. Including Telekinesis and Fire Bolt, that reserves seven points. At level 30 in Normal with quest rewards, 26 points remain available to the optimizer.
3. Pick equipment and lock any slots you want to keep. Locking an empty offhand keeps it empty. Use **Settings** for minimum stats, target, roll policy, inventory and custom timing.
4. Choose **Optimize**. Compare changes to items, skills and stats before applying. Discard the proposal or undo an applied build. Editing during a search cancels the old result.

The joint search tries alternative point allocations on actual equipment. It is a bounded heuristic. It holds the primary and minimums, then can move **any other spent points**. Manual sockets support an independent filler per socket. Inventory mode leaves extra sockets empty. Local testing used mod revision `f47a440`.

## Ownership and upgrades

Choose **Ownership** separately for each build. **Unrestricted** searches the catalog. **Private inventory** uses the build’s own list in **Settings → Advanced inputs**. **Shared stash** uses the copies, loose runes and socketed bases saved under **Stash** in this browser. An empty restricted inventory supplies no gear.

Use **Edit copy** to record rolls and installed socket contents, then **Save stash**. Installed fillers stay with their item. Adding a rune to an empty socket in the build draws from the same pool as crafting a runeword. Previewing a craft leaves those counts unchanged. Export the stash separately from your builds. If another tab saves first, reopen the stash to load the latest revision before editing again.

**Upgrades** holds hard points and other slots fixed. Filter by owned items, possible crafts or catalog gear. Prices use an optional JSON map such as `{"Magefist":5}`. A budget excludes unpriced items. Applying a catalog suggestion to a restricted build requires confirming a switch to Unrestricted. Undo restores the previous gear and mode.

**Edit timing profiles** records the current class and skill. For measured IAS, confirm both hands when importing an older profile or changing weapons, then lock both slots for optimization, including any empty hand. Recovery thresholds affect the displayed recovery frames only.

## Importing an offline character

In **Builds**, choose **Import offline save** and select a Reimagined v105 `.d2s`. Review the skill and attribute budgets and select any stash transfers. The save stays on your computer. The browser sends the decoded record to the local planner. See [offline import compatibility](docs/offline-character-import.md).

Claimed quest rewards still need in-game verification. You can model individual rewards by difficulty, choose full or zero credit, or keep an unresolved draft without scoring. Only the checked stash copies are requested when you choose **Create build**.

## Importing a character from d2r-reimagined.com

In **Builds**, paste a character URL (or bare id) and choose **Import character**. The planner reads the public parsed save, shows an import report, and creates a new build on confirm. Class, level (capped at 99), hard skill ranks, equipped unique/set/runeword gear, and socket fillers are mapped by table identity; stored named items and runes become an inventory list. Rare/magic items, charms, mercenary gear, attribute points, difficulty, weapon-switch sets, and exact rolls are reported as not imported — never guessed. The website is only read, never written.

## Skill details

The skill editor shows the table description, unlock and rank limits, hard and effective ranks, prerequisite and synergy links in both directions, and a side-effect-free **Preview +1 point** that measures the current primary against a copy with one extra hard rank. The sheet shows a damage breakdown by element — pre-resistance ranges, resistance before and after pierce, critical expectation and flock multiplicity — reconciled to the displayed total. Descriptions and synergy percentages come only from the mod tables and the engine's modeled formulas; unmodeled references are flagged, not guessed. All fixtures are table-based estimates at mod revision `f47a440`, not in-game observations.

## Item details

Open **Details** from a slot picker to inspect an item: requirements, every property with its roll range, socket sources and set thresholds. Variable properties can be rolled per copy (for example, two Rings of Engagement with different life), and each native socket can hold its own filler or stay empty. Fixed values — damage ranges, procs, level-scaled effects and runeword recipes — stay read-only. Exact rolls and fillers persist in saves, export, Undo and locked optimization replay; in inventory mode, socket runes draw from the same pool as crafted runewords.

The planner checks whole-number rolls and shared inventory before enabling **Equip**, even when you have yet to choose a primary skill. Swap previews list set bonuses gained or lost.

## Comparing builds

Use **Compare** with at least two saved builds. Both snapshots are evaluated read-only through the ordinary inspection path; the active editor, history and saved records are never changed. Differences are shown B minus A: resistance and speed changes in percentage points, damage percentages from unrounded values. Damage deltas are withheld when the primary skill, objective, difficulty or target differ, and a failed side is explained instead of guessed. Shared assumptions temporarily apply one side's difficulty, target and objective to both evaluations; restoring saved assumptions returns to each build's own settings.

## CLI and MCP setup

The bundled CLI and MCP server need Node 20 or newer and Git. They run without installing dependencies. Fetch the tables once if you skipped the planner setup.

    npm run fetch-data

That downloads only the mod's tables (about 80 MB, not the 4 GB repo). Run it again whenever the mod updates.

Claude Code:

    claude mcp add d2rr -- node /full/path/to/horadric-engine/dist/server.mjs

Other MCP clients:

    { "mcpServers": { "d2rr": { "command": "node", "args": ["/full/path/to/horadric-engine/dist/server.mjs"] } } }

If the mod data lives elsewhere, set `D2RR_DATA` to that folder.

## Tools

| Tool | Answers |
|---|---|
| `optimize_build` | Best gear for a skill under level, resistance, cast rate, life or rune limits |
| `evaluate_build` | Damage and character sheet for gear you name |
| `recommend_upgrades` | Ranked one-slot swaps, gains, stat tradeoffs and optional costs |
| `search_items` | Uniques, sets and runewords by stat, slot, level, class, or runes you own |
| `skill_info` | Damage at a level, synergies and formulas |
| `search_recipes` | Horadric Cube recipes, with bulk stacking recipes hidden |
| `monster_info` | A monster's resistances |

Without an MCP client:

    node dist/cli.mjs optimize '{"class":"Assassin","level":59,"skill":"Blade Fury"}'

## Build legality

Omit `skillPoints` for automatic allocation. If you supply a plan, include the main skill and all prerequisites, even when gear grants bonus levels. Older requests with partial trees now return an error. For hypothetical skill damage at any rank use `skill_info` or the CLI `skill` command.

    node dist/cli.mjs evaluate '{"class":"Sorceress","level":12,"difficulty":"normal","skill":"Fire Ball","skillPoints":{"Fire Bolt":1,"Fire Ball":1},"gear":{}}'

This plan leaves 13 skill points unspent, or 9 with `"questsDone":false`. Both build tools assume four quest skill points per difficulty through the selected one (default Hell). Disabling quest rewards removes all modeled quest bonuses. Each skill can gain one hard point per character level starting at its unlock level, up to its table maximum.

Incompatible equipment choices return an error. Check `feasible` and `unmet` for attribute deficits and missed stat targets. Strength and dexterity include the entire loadout. The model cannot tell whether you can equip those items in sequence without temporary bonuses.

For joint search, pass `minimumSkillPoints` to `optimize_build` instead of an exact `skillPoints` map. Use an empty minimum map to allow all legal transfers.

    node dist/cli.mjs optimize '{"class":"Sorceress","level":30,"difficulty":"normal","skill":"Fire Ball","minimumSkillPoints":{"Teleport":1,"Warmth":3},"locked":{"gloves":"Magefist"},"restarts":2}'

For exact replay, map each equipped slot to its returned `exact` object in `exactGear` and pass the returned hard points as `skillPoints`. Each object identifies the item, base code and optional socket filler code. Omitting the filler leaves those sockets empty. In optimization, exact entries lock their slots.

## What the damage number means

Average damage of one hit or missile after enemy resistance. It includes skill levels, synergies, masteries, resistance pierce, critical and deadly strike, strength and dexterity bonuses, set bonuses, sockets and auras from gear.

When you don't name a target, enemies have the average resistance of killable, non-immune monsters at that difficulty.

Not included:

- Attack speed, cast rate, hit chance, crushing blow and open wounds. Set `ias` or `fcr` constraints for the breakpoints you want.
- Skill auras and buffs you cast yourself. Add their effect with `extraStats`.
- Charms, jewels, rare, crafted and corrupted items, mercenaries. Use `extraStats` for these too.
- Attack rate of summons. Raven results are one hit from the whole flock.
- Procs, and items with random skills or random property groups. Those carry a note.
- Sockets added by quest or cube. Only sockets listed on the item are filled.

Assumptions to check in game:

- The mod's plugin code is not public, so any rule changed there is invisible here. Compare a few results with the in-game skill screen.
- Vanilla rules are used where the tables are silent: quest rewards for each difficulty up to the one you're in, worth 10 resistance, 20 life, 4 skill points and 5 stat points apiece (`questsDone: false` removes them); a +3 cap on "any class" skills for their native class; and the order weapon damage bonuses are applied.

## Search quality

The optimizer is a heuristic search and takes around 6 to 9 seconds. Across five test builds, every seed finished within 2% of the best answer found by much longer runs. `thorough: true` also tries every pair of swaps, which takes longer.

## Development

    npm ci
    npm run build
    npm run typecheck
    npm test

Run `npm run test:browser` with Google Chrome installed for desktop and phone-width regression tests. The tests launch an isolated planner on a temporary loopback port and use fresh browser storage.

## Damage references

[Five replayable builds](test/reference.test.ts) use mod revision `f47a440`, level 80, minimum rolls and zero target resistance. The tests compare independent table arithmetic with source and bundled CLI output. Run `npm run build` after edits before testing the bundle.

| Skill | Displayed range before resistance | Expected average per hit |
|---|---|---|
| Fire Ball | 7–17 | 12.0 |
| Zeal | 10–20 | 23.0 including 50% deadly strike |
| Blade Fury | 10–24 | 17.9 |
| Raven | 13–19 per bird | 50.4 for three birds |
| Apocalypse | 96–120 | 108.0 |

All five await in-game verification. Compare the displayed range first. The average uses unrounded endpoints and includes pierce and critical effects. Record the client version, gear rolls, hard points, target, screenshot and any difference before changing a fixture.

## License

Horadric Engine is an independent fan project. The original code and documentation are available under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the bundled dependencies. Diablo II and Reimagined game data and assets belong to their respective owners. The setup script downloads mod tables separately from [D2R Reimagined](https://github.com/D2R-Reimagined/d2r-reimagined-mod).

## Damage per second

Use `"objective":"dps"` with either build tool to report expected damage per second and rank gear by that value. The default remains average damage per hit. Slot removal percentages always refer to damage per hit.

    node dist/cli.mjs evaluate '{"class":"Sorceress","level":80,"skill":"Fire Ball","objective":"dps","extraStats":{"item_fastercastrate":105}}'

Fire Ball uses the [standard D2R Sorceress FCR table](https://d2algebra.com/breakpoints/sorceress/). Lightning and Chain Lightning use the lightning table. These estimates assume 25 frames per second and one successful hit per cast. Both sets of thresholds match the [Reimagined breakpoint panel](https://github.com/D2R-Reimagined/d2r-reimagined-mod/blob/f47a4405c6d0c594809671a9044622c0277d0cd4/data/global/ui/layouts/breakpointspanelhd.json). Actual frame counts remain unverified in game.

For other direct hits, supply measured cycles for the exact setup. Example with illustrative IAS thresholds for a fixed weapon and empty offhand, assuming five hits attempted per sequence and 80% hit chance:

    node dist/cli.mjs evaluate '{"class":"Paladin","level":80,"skill":"Zeal","gear":{"weapon":"The Gnasher"},"objective":"dps","timing":{"stat":"ias","breakpoints":[{"minimum":0,"frames":30},{"minimum":20,"frames":25}],"hitsPerCycle":5,"hitChance":0.8}}'

Thresholds use total sheet IAS or FCR. Include cooldowns in the frame count. Use `locked` for both hands when optimizing IAS. The model holds timing inputs constant across candidate gear and assumes continuous attacks against one target. Summons, aura pulses and poison duration are unsupported.

## Optimize from a stash

An optional `inventory` restricts the whole loadout, including locks. Omit it for unrestricted search. An empty object means you have no gear. Repeat entries for duplicate copies.

    node dist/cli.mjs optimize '{"class":"Sorceress","level":80,"skill":"Fire Ball","inventory":{"items":["Magefist","The Stone of Jordan"],"runewords":[{"name":"Lore","base":"cap"}],"bases":[{"code":"crs","sockets":4}],"runes":["Tal","Thul","Ort","Amn"]},"restarts":0}'

Use exact unique or set names in `items`. List finished runewords separately with their base codes. For crafting, give each base's code from the mod weapon or armor table and its actual socket count. The optimizer spends finished copies first and shares loose runes across slots. Inspect `inventoryUsed` for owned items and proposed crafts. No inventory is saved or changed. Existing rolls use the requested roll setting and unused sockets stay empty.

## Find the next upgrade

Supply current `gear` to `recommend_upgrades` or the CLI. Each result changes one slot independently and uses the baseline hard points and target. For example, compare two glove choices with 100 FCR from other sources:

    node dist/cli.mjs upgrades '{"class":"Sorceress","level":80,"skill":"Fire Ball","gear":{},"objective":"dps","extraStats":{"item_fastercastrate":100},"slots":["gloves"],"inventory":{"items":["Burning Soul","Magefist"]}}'

Read `baseline` for the modeled build and `recommendations` for gains and changes to the sheet. The default limit is 10. Use `constraints` for minimum stats. With IAS timing the hands stay fixed. Inventory must include the current gear. Without an inventory the tool considers catalog items and representative runeword bases. It chooses socket fillers and reallocates attributes under the same rules as evaluation.

Optionally provide `"prices":{"Magefist":4,"Burning Soul":8},"budget":5` in your own units. Prices apply to item names across bases. A budget excludes unpriced swaps, even for owned items, so assign zero to free options. No market prices are inferred.

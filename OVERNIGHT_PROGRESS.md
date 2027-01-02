# Overnight planner roadmap — progress

Branch: `overnight/planner-roadmap` (planning artifacts committed as `ba6c5bb`).
Mod data revision: `f47a440` (local checkout `data/source`, tables only; not refreshed).

## Baseline (before any implementation)

- `openspec validate --all --strict`: 19 passed, 0 failed.
- `npm run typecheck`: clean.
- `npm test`: 92 passed, 0 failed.
- `npm run test:browser`: 3 passed, 0 failed.
- No `AGENTS.md`/`CLAUDE.md` present. Revision taken from README/test fixtures.

## Round 2 — four follow-up changes (this run)

Starting commit `4d8fa3a`. Data revision `f47a440`, verified against
`data/source` before use; nothing in `data/` was refreshed or committed.

### 1. complete-charm-management — implemented and verified

Engine and routes (present from the earlier round, now corrected and fully
wired to the browser):

- `src/charms.ts` — `charmEvidence` (grid, footprints, activation claim and
  sources, all revision-labelled), `validateLayout` (geometry, ownership,
  snapshot drift), `charmContributions` (counted / excluded / overlap with a
  provenance of `table` versus `declared`), `searchCharms` (deterministic,
  work-bounded, now also clock-bounded through `deadline`).
- `src/sim.ts` — exported `isModeledStat`: a stat can only contribute if the
  simulation actually reads it.
- `src/planner.ts` — `/charm-catalog`, `/charm-report`, `/charms` (worker),
  `/charm-apply` (revalidate → capture per-placement snapshot → replay through
  independent evaluation). Evaluation is memoised per distinct contribution
  set, and a search that cannot change the number (unverified activation
  region, or no owned charm base in the tables) answers immediately with
  `stalled` instead of burning its work budget.
- `web/app.js` — charm copy creation and property editing in the Stash dialog,
  plus a board editor: grid from the tables, whole-footprint place and move,
  reservations, locks, keyboard (arrows / Enter / Delete) and touch, live
  contributions panel, before-and-after search summary, Apply guarded by both
  the stash revision and an unchanged-board signature.
- `web/stash.js` — charm copies keep their table `code`; `updateCopy` clears an
  optional field on an explicit `null` patch while stored documents stay strict.

Evidence actually observed:

- Real tables: 7 charm bases (cm1 1×1, cm2 1×2, cm3 1×3, cs1/cs2 1×3,
  cm4/cm5 1×1), 22 catalog charms with real mods, hero grid 10×8.
- Activation region: `verified: false` at f47a440, note "No charm activation
  region, weight or uniqueness rule exists in the Reimagined tables, so no
  charm placement is scored." Nothing is counted, and a `verified: true` flag
  inside a document grants nothing.
- Sunder/splash stats (`item_pierce_*_immunity`, `splash`) are not read by Sim,
  so those charms are disclosed as unmodelled instead of scored.
- Browser, at 1440 and 390 px: created a table charm copy and bound one of its
  rolls inside the table range (an out-of-range value was refused by name),
  created a plain-base copy and gave it declared properties, saved, reloaded
  and found both intact; placed three copies (two sharing a base) with real
  footprints; overlap, off-board tail and reserved-cell placements were each
  refused with the offending cell named; locked, moved and removed copies;
  applied the board, confirmed the saved build stored each placement's exact
  accepted values, Undo and Redo restored the board, and a reload kept it. The
  damage readout was identical before and after, because nothing scores.
- Selling an owned copy afterwards left the build's board and accepted values
  in place and labelled the charm "no longer in the stash" in both the row and
  the contributions panel.
- `test/planner-http.test.ts`: catalog evidence and footprints, report reasons,
  snapshot capture (the bound 75% roll and a plain charm's declared values),
  replay equal to the preview, a forged base refused with 400, an unowned copy
  excluded, and a replay the engine cannot measure refused with 400.
- `test/charms.test.ts`: exhaustive-versus-bounded equality, minimums, locks,
  unchanged baseline, truncation, clock stop, ownership and drift cases.

One performance defect was found and fixed: with the old per-layout evaluation
and no clock bound, a `/charms` search over three real charms on the 10×8 board
took 44 s and still returned `truncated`. It now answers in milliseconds for the
current unscoreable data and is bounded to `CHARM_SEARCH_MS` (4 s) when scoring
is possible, reporting truncation honestly.

Verification after change 1:

```
npm run build                                   ok (dist/ regenerated and committed)
npm run typecheck                               clean
node --experimental-strip-types --test test/*.ts 153 passed, 0 failed
node --experimental-strip-types --test test/planner.browser.mjs 14 passed, 0 failed
openspec validate --all --strict                23 passed, 0 failed
git diff --check                                clean
```

Two full-suite runs during development showed one failure each; both were my own
in-progress assertions (an `/charms` call posted without its `{ draft }`
envelope, and the pre-fix Apply expectations). Ten subsequent full-suite runs,
including six with `npm run build` immediately before, were 153/153.

### 2. equip-mercenaries — implemented and verified

Engine and routes:

- `src/mercenary.ts` — variant registry read from the `hireling` table
  (hireling, subtype, act, difficulty, extrapolated level/attribute rows),
  `mercenaryEvidence` (slots, `recipients`, five rules each labelled
  `verified` with its source, and the item types reserved to one hero class
  read from `itemtypes.Class`), `mercenaryAttributes` (attributes at a level),
  `validateMercenaryGear` (per-slot family, level, strength, dexterity verdicts)
  and `mercenaryAuraMods` (the hireling's own aura as gear-shaped mods).
- `src/optimize.ts` — `reserveMercenary` takes the hireling's gear out of the
  shared `Stock` before the hero is served, honouring `copyId`, so one owned
  copy cannot be worn twice; the same reservation runs in `upgradesExact`.
- `src/planner.ts` — `/mercenary-catalog` (evidence and variants),
  `/mercenary-profile` (per-slot offers with per-base reasons, plus traced
  effects: skill, level, source, recipient, stacking decision),
  `/mercenary-check` (staged verdict without touching a draft) and `inspect`,
  which returns `mercenary` (hiring, attributes, per-slot verdicts, auras
  applied versus suppressed, effects flag), the hero sheet, and the effect
  ledger. Evaluation errors come back as `{ error }` with 200 by the existing
  `/inspect` convention.

Browser, at 1440 and 390 px (`test/planner.browser.mjs`, both widths green):
staged two copies of one axe, a helm with an editable roll and a
class-restricted helm; the restricted one was listed with
"reserved to Barbarian" and its Choose button disabled instead of being
silently dropped; the axe copy's `2:mag%` roll was edited inside its table
range and kept; hireling attributes and rule rows were read before Hire; the
hire committed; a reload kept the hireling, its copy ids and the edited roll;
the with/without comparison changed no damage and left `#savestate` at
"Saved"; switching the staged gear to a two-handed Barbarian variant made the
weapon row read "2hs-Normal variant requires a two-handed weapon" and Hire
refused to commit it; closing the dialog discarded that detour; the same
hireling's effects could then be switched off, the sheet reported it, and the
saved figure did not move; dismissing removed the hireling and one Undo
restored gear, roll and effects.

Copy identity and accounting:

- Hero and hireling asking for the same `copyId` is refused whichever side
  reserves first (`test/mercenary.test.ts`, both orders), while hero on copy 1
  with hireling on copy 2 is feasible.
- Two hireling runewords drawing from one loose rune set are refused; two sets
  are feasible (`test/mercenary.test.ts`, runes named through
  `svc.runeName`).
- `/equipment-preview` returns 400 "Invalid item or base for weapon" when the
  hero reaches for a copy the hireling already holds
  (`test/planner-http.test.ts`).
- `web/compare.js` gained a Hireling section (variant, level, effects, and the
  three slots compared by exact identity), asserted in `test/compare.test.ts`.

Evidence actually observed at f47a440:

- `hireling` rows carry no equipment-restriction column, so one-handed versus
  two-handed is inferred from the `*SubType` token (`1hs`, `2hs`) and labelled
  `verified: false`; `itemtypes.Class` reservations are applied to hirelings as
  a conservative choice, also labelled unverified.
- Only `Might` is modelled as a hireling aura. Variants whose aura is not in
  Sim's modelled stat set (e.g. `Defiance`) are listed in `unmodeled` and never
  scored. Might raises weapon damage only, so a Fire Ball build scores the same
  with the aura on or off; the decision is still reported
  (`test/planner-http.test.ts`).
- A hero-facing aura moves to the hero when the hireling's item stops granting
  it: hero with `unique:Ring of Engagement` suppresses the hireling's Might
  (`aurasSuppressed`) and the profile's decision names the ring; without the
  ring the hireling's aura is applied and raises damage
  (`test/planner-http.test.ts`).
- Hireling gear contributes no stats of its own to the hero: Tarnhelm (+1 to all
  skills) worn by the hireling leaves hero damage exactly at the unhired figure,
  and the same helm on the hero does raise it (positive control,
  `test/mercenary.test.ts`).

Verification after change 2:

```
npm run build                                    ok (dist/ regenerated and committed)
npm run typecheck                                0 errors
node --experimental-strip-types --test test/*.ts 162 passed, 0 failed
npm run test:browser                             16 passed, 0 failed
openspec validate --all --strict                 23 passed, 0 failed
git diff --check                                 clean
```

Open gap: the installed-filler sub-case of task 2.2 is verified at the shared
inventory layer and through copy transport, not with a dedicated
hireling-versus-hero socket fixture (see the note in that change's tasks.md).

### 3. repair-build-exchange — implemented and verified

Format (`web/share.js`, format version 2; `web/share.d.ts` regenerated):

- Charm placements are addressed by document-local references (`ref` →
  `share-ref-N`), never by a stored `copyId`, so two charms of one base stay two
  entries and no sender identity can resolve inside the receiver's stash.
- Private fields are refused, not filtered: `copyId`, `price`, `ownership`,
  `stashRevision`, `inventory` and any unknown key at payload, equipment, charm,
  placement, snapshot, mod and hireling depth produce a named error.
- Bounds: 8 KiB link, 256 KiB document, 80 charms, 40-character revision string;
  `shareSizes` reports json/file/link bytes and which side fits, and the
  sanitized file carries what the link cannot.
- Version 1 links still decode (`legacy: true`, a note saying the board carries
  no accepted values) and get sequential throwaway ids.
- `dataRevision` is the sender's own claim, kept verbatim as text and neutralised
  to `undefined` when it is not a string.

`src/catalog.ts` now returns `revision: DATA_REVISION` (`f47a440`) so the
interface can name both tables. `npm run build` bundles `src/server.ts` and
`src/cli.ts` only, so the tracked `dist/` bundles are byte-identical after this
change (verified: `git diff --stat dist/` empty).

Interface (`web/app.js`): one `reviewShared()` path for a link fragment, a pasted
link or code, a file and a previously kept entry; nothing writes to storage on
arrival — `lib.putNamed("shared", …)` before the preview is gone from both entry
points. The review recomputes on the local engine and drops a late answer when
its review has been closed or replaced (`received !== r || r.token !== token`).
A link opened in an already-loaded planner is consumed by a `hashchange`
listener, and the fragment is cleared whether or not it decodes. Keep (with
label and receiver-only tags), Fork, filter, preview and delete live in the
received list; `#shared-filter` is bound only when it exists. "Compare with your
active build" evaluates both drafts here and only prints a damage delta when
primary, objective and difficulty match, otherwise it says the figures are not
measuring the same thing.

Tests: `test/share.test.ts` is 11 tests (was 9), covering the round trip for two
charms plus exact hireling gear, reference validation (unknown, duplicate,
non-positive refs), refused private fields, hostile labels, a lying
`dataRevision`, refused sender tags, decode-order independence of the throwaway
ids, and both sides of both size limits. `test/planner.browser.mjs` is 18 tests,
two new:

- Two planner processes on two ports, receiver in a phone-width profile. The
  sender's disclosure named "2 placed charms on a 10×8 board (1 with accepted
  values)" and the hireling line; link and file were generated with no request
  leaving that page (all captured requests same-origin). A third-party decode of
  the link carried no sender copy id, no `ownership`, no `stashRevision`, and its
  only copy ids were `share-ref-1`/`share-ref-2`. Opening the link on the other
  port wrote nothing: library rows and the received list were identical before
  and after dismissal, the address bar lost the fragment, a reload still showed
  nothing kept, and every one of the receiver's requests went to its own origin.
  Double-clicking Keep left one entry with `#comet #ladder`; the fork scored
  exactly the reviewed figure, kept both charm placements and the hireling's item
  in its own disclosure, and survived deleting the received copy across a reload.
- The adversarial review: a label of `<img src=x onerror=alert(1)>` arrived as
  the input's value, produced no element in the review or in the kept list, and
  kept its literal text; "sender deadbeef · this planner f47a440 — different
  tables" was displayed; with `/inspect` held for 400 ms, opening a second link
  before the first answer arrived never painted the superseded answer (every
  observed `#rcv-out` text checked); a refused `shared`-store write reported
  "Could not keep it … Nothing was half-written" and the retry produced exactly
  one entry; while `builds` writes were failing, Fork refused with "your current
  edits could not be saved, so the fork was not created", wrote nothing, and
  succeeded once storage worked.

Verification at `f47a440`: `npm run build` ok; `npm run typecheck` 0 errors;
`node --experimental-strip-types --test test/*.test.ts` 169 passed;
`npm run test:browser` 18 passed (1440 and 390 px);
`openspec validate --all --strict` 23 passed; `git diff --check` clean.

Open gaps: the residuals listed at the end of
`openspec/changes/repair-build-exchange/tasks.md`. One flake was seen once —
`stale shared stash editor cannot overwrite another tab's saved resources`
timed out waiting for "Save failed" in a run where the new exchange test also
ran; every subsequent full run was 18/18, including two consecutive ones after
the last edit. Not fixed here because the cause is not visible in the code and
the failure did not reproduce on demand.

### 4. complete-planner-controls — implemented and verified

Restore review (1.1): `stashDiff(before, after)` (`web/stash.js`, typed in
`web/stash.d.ts`) compares runes, gems, base codes, runewords, charms and uniques
by identity and count, so two one-socket bases swapping places reads as a removal
and an addition instead of "no change", and it reports which installed copies and
which saved builds touch a changed resource (named by slot). `showStash` no longer
restores on selection: it re-reads the stored stash, shows the difference under
`#restore-review` with Cancel/Confirm, and binds confirmation to the revision that
was actually reviewed. Observed in the browser: cancelling left runes, gems and
build gear unchanged; a backup with an illegal roll was rejected on confirm *as an
engine rejection*, not misreported as "the stash changed elsewhere"; an identical
backup was confirmable and inert ("This backup matches the stash you have"); a
second tab saving in the meantime forced a fresh comparison instead of writing.
Node: `test/stash.test.ts` is 16 tests, four new, including the
malformed-final-entry refusal and the identity-versus-count separation.

Cancellation and both sides of a swap (1.2, 1.3): each search owns an
`AbortController`; Cancel and filter changes abort, retire the serial and clear the
list, and `/upgrades` terminates its worker after answering (`src/planner.ts`) so
capacity comes straight back. Cancellation was verified against a response held
open by a page-side `fetch` wrapper — a deliberate lie about arrival order, which
is the only way to prove a superseded answer cannot be applied: the held answer was
released after Cancel and never appeared, an immediate re-search with a different
filter won, and only the newer row was applicable. Recommendations now carry
`replaceExact`, `replaceName`, `fillers`, `framesBefore`, and runes from the word's
own recipe when bought; the route enriches each row with `setChanges` computed
against the planner's own loaded tables. Each row expands to "Wearing now / Would
wear / Set bonuses / Score at objective / Timing / price": observed on the 100 FCR
Magefist swap, naming the lost `Iratha's Finery (2 pieces)` bonus and `Timing 9 → 8
frames per cast (12.5% faster at equal damage)`. After applying it, the stored ranks
were identical, the draft's own allocation was untouched (`spareStats` still
vitality, no allocation field added, `keep` still empty) and the two points the set
gloves had been holding back were released in front of the player in the budget
readout (`2 reserved` → `— reserved`) instead of quietly. A new top-level
`shortages` list is derived from `Stock.craftShortage` *after* other slots and the
hireling have reserved their share, so it answers "what would this craft still
need" rather than "does the recipe exist"; the node test cross-checks its
arithmetic against the recipe and asserts the no-deficit case, and the browser
shows the shortfall for an unowned craft that asks before changing ownership.

Encounter controls (2.1, 2.2): `resolveMonster()` and
`Optimizer#duplicateMonsterNames()` (`src/optimize.ts`) plus `resistanceBreakdown()`
(`src/service.ts`) are exposed as `/target-resolve` and `/resistance-trace` over a
shared `engineRequest()` helper. The Target dialog's `#t-diagnose` keeps the
reference a build arrived with and refuses to score a guess: `"Skeleton" matches 3
monsters … Choose which one you meant`, one button per distinct id, the Options
field still holding the original text, `#damage` still `—`, and picking a row
making the build calculable; `no_such_monster_id` is named as absent with no fake
repair offered. A resolvable reference prints its per-difficulty base resistances.
Point deficits are handled before any request: `refresh()` compares spent ranks
against the difficulty's pool, withdraws the previous result and prints the deficit
— Hell 100/101 became "Normal … provides 93 skill points, but 100 are spent: 7 too
many", the stored ranks stayed identical, and Undo restored the calculation. The
sheet's `#trace-detail` lays out each element's chain (start, override, sunder,
expected, unmodelled sources) reconciled against the table total, and drops it when
a changed override makes the trace stop being true, returning after Undo.

Speed controls (3.1, 3.2): every timing row has its own Remove button; saving
revalidates, names the offending row and leaves the stored profile in force
(observed with the zero-threshold row deleted, then with the terminal row deleted so
the removed tier stops being offered). `tierAt` moved to `web/compare.js` and is
imported by the sheet so a comparison cannot disagree with the panel, and
`buildComparison` adds cast and recovery tier threshold/frame rows — verified
against two builds differing only by 63 % FHR: `Recovery frames 8 → 5`,
`FHR tier threshold (%) 0 → 63`, `Expected DPS` identical. The built-in estimate
(which labels itself "D2R Sorceress estimate, unverified in Reimagined") previews
104 % as 9 frames and 105 % as 8 with `12.5% more at equal damage`, says
"(last tier)" past the end of the table, saves nothing and enters no undo entry. For
stability the rank `+`/`−` buttons are clicked five times each at coordinates
captured once, in hit and DPS scoring, at 1440 × 900 and 390 × 844, with the button
rectangles and `window.scrollY` required to be unchanged after every settled click
and the damage string required to have changed width during the run — the layout
needed no change, it passed as written.

One pre-existing flake was fixed: `stale shared stash editor cannot overwrite
another tab's saved resources` timed out on its 5 s save-message waits because
top-level `test()` calls in one file run concurrently under `node:test` and the
suite is larger now. Only the two waits were raised to 20 s, with a comment; no
assertion was weakened.

Verification at `f47a440`: `npm run build` ok — `dist/cli.mjs` and `dist/server.mjs`
are rebuilt because the engine changes are reachable from `src/server.ts`
(`src/planner.ts` itself is not bundled); `npm run typecheck` 0 errors;
`node --experimental-strip-types --test test/*.test.ts` 186 passed (was 169);
`npm run test:browser` 29 passed (1440 × 900 and 390 × 844, was 18);
`openspec validate --all --strict` 23 passed; `git diff --check` clean.

Open gaps: the residuals at the end of
`openspec/changes/complete-planner-controls/tasks.md` — most notably that the
upgrade search's shortage list is not tested against a rune that exists in stock but
is consumed by a higher-scoring slot (that accounting is proven at the shared
inventory layer instead), that a row forecasts set and timing changes but not the
requirement reservation its item causes, and that Reimagined timing tables remain
unverified, so no score here depends on one.

## Independent review and first repair pass

The table below records the original overnight report. Its completion claims and task checkboxes do not establish acceptance. The changes remain open on this branch.

The first repair pass covers shared inventory identity and resource accounting, stale editor and Apply checks, autosave after optimization, upgrade scoring and replay, encounter comparison and measured timing. Build and typecheck passed against local data `f47a440`. The full suite passed 143 tests, Chrome passed 12 tests, and strict OpenSpec validation passed all 19 items. A separate hard-point check observed stable button positions during five increments and five decrements in both scoring modes at 1440 and 390 pixels wide.

Remaining work includes charm management, mercenary equipment, sharing and remaining planner controls. A shared build containing a placed charm still fails validation after projection. Offline decoding still needs a verified save fixture. Keep these changes open until their individual scenarios have been verified.

## Original overnight report

| # | Change | Status |
|---|---|---|
| 1 | planner-stash | done — `web/stash.js`, revision-checked `Library.saveStash`, `stashToInventory`, ownership modes, Stash dialog, craft preview |
| 2 | planner-character-import | **gated** — bounded read-only reader (`web/d2s.js`) + file picker + tests; no verified profile, so decoding is refused safely. Mapping/transfer tasks blocked on a consented verified fixture (see `docs/offline-character-import.md`) |
| 3 | planner-upgrades | done — `Optimizer.upgradesExact`, `/upgrades` worker, token-checked Apply, exact-key distinction in `compareUpgrades` |
| 4 | planner-targets | done — `monsterResistsById`/`monsterList`/`targetPreview`, `draft.target` honored by `prepare`, picker + presets |
| 5 | planner-breakpoints | done — shared `tierAt`/`validateBreakpoints`, FHR recovery profiles (display-only, no default curve), what-if preview, floor commit, IAS hand-context reconfirm |
| 6 | planner-charms | done — `src/charms.ts` grid/validation/effects/bounded search, `/charms` worker, placement dialog. Activation region and named-charm effects are **unverified** (no charm_weight/automagic/named charms in tables); layouts are flagged unverified |
| 7 | planner-mercenary | done — hireling variant registry, subtype/attribute gear validation, shared-stock reservation, aura mods via the gear-aura path (Might only; other auras reported unmodeled). Equipment restrictions beyond subtype tokens are not in the tables |
| 8 | planner-sharing | done — `web/share.js` allowlisted projection, base64url envelope (8 KiB link / 256 KiB doc), sanitized file fallback, received-build collection, fork |

## Evidence notes (from local tables at f47a440)

- Hero inventory grid is 10×8 for all eight classes; charm footprints
  Small 1×1, Large 1×2, Grand 1×3 from `misc`.
- No unique/set charms, no `charm_weight`, no charm automagic: named charm
  effects are not verifiable from the local tables.
- `hireling` table has levels/attributes/skills but no equipment-restriction
  columns; only Str/Dex. Aura skills carry `aurastatN`; Sim applies only
  damagepercent/resist aura stats, so only Might is hero-scored.
- No verified `.d2s` format evidence exists in the repo.

## Original overnight verification

- `npm run build`: ok.
- `npm run typecheck`: clean.
- `npm test`: 131 passed (was 92).
- `npm run test:browser`: 3 passed.
- `openspec validate --all --strict`: 19 passed.

## Independent review, round 2 — remediation (data `f47a440`)

An independent reviewer blocked *Mercenary equipment* and *Build exchange* and
asked for corrections to *Charm management*, having caught a factual error I had
introduced the previous night ("+5.6 damage per level" turned out to be a
difference between two difficulty settings). Every one of the six new findings
reproduced before I touched anything, and every one is fixed here.

The lesson the reviewer drew is the one worth keeping: *"the local model sometimes
writes tests that confirm its own incorrect assumptions instead of checking
against independent evidence."* That is exactly what happened to the hireling
numbers — `test/mercenary.test.ts` asserted `str: 533, dex: 448`, a pair no row of
`hireling.txt` has ever printed.

| Hireling (Act 2 defensive) | Table rows | Engine answered | Now |
|---|---|---|---|
| Level 31 | str 96, dex 73 | 365 / 304 | 96 / 73 |
| Level 55 | str 138, dex 109 | 701 / 592 | 138 / 109 |
| Level 43 (unsampled) | between those rows | 533 / 448 | 117 / 91 |

1. **Hireling attributes** were extrapolated from the group's lowest row using the
   table's `Str/Lvl` column as strength per level. That column is not per level
   (39 str over 22 levels reads 14 in the column), so attributes, requirement
   verdicts and offered levels were all unreliable. `mercenaryAttributes` now
   returns the sampled row at or below the level, interpolating between the two
   rows that bracket an unsampled level and flooring, so nothing is claimed as
   wearable that the table has not shown. Tests derive their expectations from
   rows read back through the loader, not from the function under test.
2. **Two row families were interleaved**: `hireling.json` holds `Version 0`
   (sampled to L75) and `Version 100` (to L80), and 21 of 51 groups carry both —
   Act 1's `Rogue Scout|Fire - Normal` advertised levels 3/25/36/49/67 for what is
   two three-level progressions, with 16 level collisions. A variant now carries
   the family it answers from.
3. **Illegal hireling equipment was accepted twice over**: Magefist named in the
   *helm* slot, and Magefist on a *Cap* base, both came back `feasible: true`, and
   `test/mercenary.test.ts` had a test named "…the engine will still reject the
   illegal pairing" that never called the engine. `mercenaryEligibility` and the
   engine now decide slot and base from the tables — the base's own slot, the
   item's slot, the fixed base, runeword fit and socket count — and the engine
   validates even when no shared stock was sent.
   Evidence: `Magefist is gloves gear, not helm gear`, `fixed to the tgl base`,
   `tgl is gloves gear`. One side effect: hireling gear is now validated like hero
   gear, so the sharing browser fixture had to stop overriding a *fixed* property
   on The Gnasher (always invalid, previously ignored).
4. **Socketed runes were double-spent.** A hireling's Spirit Forge named
   `fillers: ["r09", null]` and the fillers were resolved to nothing, so the Ort
   stayed in the pool and the hero crafted Lore with the rune the hireling was
   wearing. Hireling fillers now go through `resolveFillers` and are taken from
   stock before the hero is searched:

   | Stock | Hireling | Hero | Before | Now |
   |---|---|---|---|---|
   | 1×Ort, 1×Sol, Spirit Forge, 2-socket Cap | Spirit Forge socketed with Ort | craft Lore | feasible | **refused** |
   | 2×Ort, 1×Sol | Spirit Forge socketed with Ort | craft Lore | feasible | feasible |
   | 1×Ort, 1×Sol | Spirit Forge, nothing socketed | craft Lore | feasible | feasible |
   | 1×Ort, 1×Sol, two Caps | craft Lore | craft Lore | feasible | **refused** |
   | 1×Ort, 1×Sol | — | Spirit Forge socketed with Ort + Lore | refused | refused |
5. **Sharing leaked what the disclosure said it withheld** — two `timing` profiles
   (220 of 2 071 bytes, 24 breakpoint rows with `sourcePath` and `itemId`) plus a
   `recovery` profile, all read back by the decoder — the decoder accepted private
   fields it was told to refuse (`inventory`, `ownership`, `stashRevision`,
   `exactGear`), a charm mod's `param` was dropped so `cm4`/`cm5` came back
   unscoreable, `d.monster` was dropped, and both size limits were measured
   differently from the bytes written (the link gate could pass a build that then
   refused to encode). All fixed by one shared allowlist per artefact, named
   refusals, one byte measurement per artefact with a named
   `HOST_ALLOWANCE_BYTES = 64` reserve, and a disclosure panel that prints what
   *that* build leaves behind (`Not sent from this build: …`).
   Fixture link: 2 070 → 1 872 bytes, emitted keys exactly
   `["class","difficulty","level","objective","questPoints","questsDone","ranks","roll","skill","spareStats"]`.
   Version 1 decoding is now stricter than before, not looser.
   See `openspec/changes/repair-build-exchange/tasks.md`.
6. **The received-build comparison printed a damage delta for a target-only
   difference** ("Fireproof test" vs the same build with no override came back
   "+84 damage per hit" on that fixture) while the saved-build dialog refused the
   same pair. `versusHtml` now decides with the same helper as that dialog — class,
   skill, objective, normalized encounter assumptions, level, roll, quest points,
   and both sides actually scored here — and the refusal names what differs. The
   browser test proves both halves: an enemy-resistance-only difference prints no
   delta, a gear-only difference still does.
7. **Charm search reported one layout and Apply committed another** (`result.layout`
   on screen, `working` in the payload, and `/charm-apply` replays the draft — so
   either could become the build), a reserve toggle left a stale result live, and a
   layout that broke a sheet minimum could win the search because the cheap
   evaluation records `feasible: false` with a finite score instead of throwing.
   Apply now commits the proposal it displayed, refuses if the board moved from the
   `result.before` it was measured from, clears the result on a new search or a
   reserve toggle, and an infeasible evaluation scores as nothing.
   Verified with an intercepted `/charms` answer, because live charm optimisation
   cannot legally run while the activation region is unverified; the scoring branch
   itself is reviewed but not observable for the same reason.

Counts after remediation: node **195/195** (was 186), browser **31/31** (was 29),
typecheck 0 errors, `openspec validate --all --strict` 23/23, `dist/` rebuilt.
Per-finding records: `openspec/changes/equip-mercenaries/tasks.md`,
`openspec/changes/repair-build-exchange/tasks.md`,
`openspec/changes/complete-charm-management/tasks.md`.

## Follow-up fixes

- Exact hireling gear uses the hireling level. The profile and engine check the
  combined stock, preserving installed sockets and charging only newly added runes.
- Shared builds retain timing context and hit assumptions. Only width and height
  are exported from the charm grid.
- Hireling progression uses the active row and the [Diablo II Data File Guide](https://d2r-gimli.github.io/diabloiidatafileguide/)
  units for Hireling.txt. Attribute rates use eighths and skill rates use
  thirty-seconds. Expansion rows take priority where both families exist.
- Charm search rejects nonfinite scores even when a layout meets a missing count.
  Apply checks the proposed layout again on replay.
- The rank-stepper test waits for the current damage calculation before measuring.

Follow-up verification passed all 200 Node tests, 31 browser tests and 23 strict
OpenSpec checks. Type checking and bundle generation passed. The attribute
comparison matched all 99 selected hireling rows across 51 variants.

## Known limitations

- Offline `.d2s` decoding disabled until a verified profile exists (change 2).
- Charm activation remains unverified. Synthetic scoring tests cover search
  and intercepted responses cover applying a proposal in the browser.
- Mercenary gear validation covers item and base slot, the item's fixed base,
  runeword fit and socket count, subtype weapon family, level and Str/Dex read
  from the table's own sampled rows; hero aura coverage is limited to stats Sim
  already models.
- Below a variant's first row the planner uses the first listed values.
  Variants with only Classic rows are still offered for compatibility.
- Changes are not archived/synced; tasks marked complete, main specs
  untouched pending independent review.

## Round 3 — charm cancellation and offline character import (this run)

Branch: `overnight/charm-and-save-validation`, starting commit `f9c9e59`.
Data revision `f47a440` throughout; nothing in `data/` was refreshed or
committed. No changes archived or synced.

### Stage 1 — complete-charm-management, task 3.2 (done)

**Finding that changed the work.** The previous round recorded that at
f47a440 "nothing is scorable, so `/charms` answers immediately and there is
no running search to stop". Measured on the real planner, that is wrong:
every `/charms` request creates a worker that loads the game data first
(~330 ms), so a charm search is a real running job holding one of the
planner's two worker slots for its whole lifetime. Three concurrent
searches answer `[200, 200, 429]`. Cancellation therefore has something to
stop, and was exercised rather than assumed.

**Defects found and fixed (`web/app.js`).**

- The "Cancel search" button changed its label but its `onclick` was bound
  at render time to `runSearch`, so clicking it restarted the search
  instead of aborting it. The handler now dispatches on the live
  `charmSearch` state.
- Closing the Charms dialog (Escape, close button, any `$("modal").close()`)
  did not abort the in-flight search; the worker kept running for a dialog
  that was gone. `$("modal").onclose` now calls `stopCharmSearch()`.
- Board edits (place, move, delete, lock, reserve, list actions) did not
  abort a pending search; each now calls `stopCharmSearch()` before
  invalidating the proposal, mirroring the upgrades dialog's
  `stopSearching()`. Starting a new search supersedes any in-flight one.
- The module-level `charmSearch` slot also closes a latent crash: a late
  answer landing after dismissal previously wrote to a re-rendered dialog.

**Evidence (all against the real planner on isolated ports).**

- `test/planner-http.test.ts` — "an aborted charm search terminates its
  worker and releases the search slot": contention (`[200, 200, 429]`),
  socket-destroy aborts followed by a bounded wait-for-usable probe (the
  slot returns on worker `exit`, observed through the pool, never by a
  fixed sleep), and a four-round abort leak loop. 8/8 stable.
- `test/planner.browser.mjs` — four held-response tests (intercepted
  `/charms`, clearly marked as interception; the HTTP test above covers the
  real transport separately): Cancel leaves board, undo state and the
  persisted draft byte-identical; closing the dialog aborts the request
  (observed as `net::ERR_ABORTED`); a board edit cancels and Apply commits
  the arranged board, never the superseded proposal; a search after
  cancellation is measured against the committed board and the current
  stock after a copy was removed.
- `test/charms.test.ts` — two new oracle cases: bounded search matches
  exhaustive enumeration when some layouts are infeasible (nonfinite
  score) and reserved cells are never covered; an illegal starting layout
  is refused, not repaired. Nonfinite, infeasible, minimums, locks,
  multi-copy, unchanged baseline and expired budgets were already covered
  and still pass.

**Stage 1 gate.** `npm run build`, `npm run typecheck`, `npm test` (203
passed), `npm run test:browser` (three consecutive runs), `openspec
validate --all --strict`, `git diff --check`. Charm activation remains
unverified; the live search still answers `stalled`, and no activation
region, weight or uniqueness rule was invented to make any test pass.

### Stage 2 — planner-character-import (infrastructure done, decoding evidence-gated)

**Format investigation.** The existing `web/d2s.js` framing was invented:
a `"JM"` file signature, a section walk from byte 0x34 of 2-byte tags with
u32 sizes. Independent evidence replaced it:

- `tormod23/d2rr-toolkit` @ `e059a6c` (MIT), binary-verified against real
  D2R v105 (Reimagined) saves: signature `0xAA55AA55`, version 105,
  833-byte header (class 0x18, level 0x1B, name 0x12B), rotate-left
  checksum at 0x0C, `gf` stats bitstream (widths from ItemStatCost
  `CSvBits`), `if` + 30 skill bytes, `JM` + uint16 item lists, Huffman
  item codes at bit 53, 10-slot merc paperdoll.
- `GildyBoye/D2R-Reimagined-Save-Editor` @ `88f9faa` (no license file,
  not adopted): inline parser corroborates signature, version 105 and
  offsets. `krisives/d2s-format` @ `ab63360` (documentation only):
  general header facts. `D2R-Reimagined/d2r-reimagined-mod` @ `dbb9712`:
  data tables only, no save-format implementation.

`web/d2s.js` now validates only verified facts (signature, version 105,
declared size, checksum, 833-byte header, `gf`/`if`/`JM` markers, stats
widths, item-count bounds) and refuses everything else with a specific
reason. No resynchronization, no character data. `SUPPORTED_PROFILES`
stays empty; successful decoding stays disabled. `test/d2s.test.ts`
builds fixtures only from published constants.

**Picker hardening.** `web/app.js` checks `file.size` before reading,
inspects in a same-origin module worker (`web/d2s-worker.js`), terminates
superseded workers, drops stale verdicts, bounds inspection at 10 s and
cancels on dialog close. Browser tests at desktop and phone widths cover
oversized, empty, bad signature, unsupported version, the evidence gate,
replaced selections, and sentinel-based network/persistence leakage.

**Mapping and transaction.** `src/offline-import.ts` maps normalized
records (binary-independent) with no level clamping and no rank trimming:
level above 99 stays unresolved until an explicit projection is requested,
overspending stays visible, partial quest rewards map to `questsDone`
false with the discrepancy named, weapon sets/rolls/sockets are preserved,
unknowns become omissions. `web/offline-import.js` commits a reviewed
plan atomically (build + selected stash copies + meta receipt, deduplicated
by operation id). `test/offline-import.test.ts` covers all of it with
synthetic normalized records.

### Round 4 — independent-review fix pass (8 findings)

All eight reviewer findings reproduced and fixed; tasks 2.1/2.2 reopened
because their earlier evidence was premature (mapping only, not engine
acceptance).

1. **Engine acceptance.** Inventory runes are now translated from codes to
   names through the gems table, rolls are validated per key with
   `applyRolls`, and bases/fillers are checked. A regression test runs the
   mapped draft through `Service.evaluate` and `Stock`.
2. **Stash identity.** Selections name possessions by unique key
   (decoder key, else location+id+occurrence). Two identical copies
   transfer separately, socket fillers are carried, unknown items are
   refused, and stash ids follow the possession so a changed save does
   not duplicate a transfer.
3. **Quest budget.** Rewards carry actual skill points; the overspend
   budget follows the engine rule (quest points only when questsDone is
   true). Level-12/no-rewards now reports `{ spent: 12, budget: 11 }`.
4. **Worker leak.** Completed d2s workers are terminated; a new selection
   cancels before any early refusal, so stale verdicts cannot overwrite.
5. **Stale charm proposals.** Minimum changes stop the search, withdraw
   the proposal, and re-render (focus restored).
6. **Import transaction.** The active-build pointer lands in the same
   atomic transaction; concurrent confirmations share one attempt and
   racing RevisionConflicts resolve to the landed receipt.
7. **Cancellation test.** Rewritten with fetch aborts and independent
   refiring samplers: passes 5/5 with the terminate handler, fails 5/5
   without it (slots accepted at ~200 ms vs ~0 ms).
8. **Flaky picker test.** Waits on each selection's specific refusal text.

### Round 5 — integration fix pass (6 findings)

Each fix is verified through the real integration surface, not in
isolation (the pattern that produced the earlier misses):

1. **Inventory ownership.** Equipped gear (items, runewords, socket
   fillers as runes) is now listed in `draft.inventory`, so the full
   draft passes `Service.evaluate` with equipment and inventory together.
   Personal-inventory runewords are categorized as `runewords`, not
   ordinary items.
2. **Possession identity.** The key binds the cell to its content (id,
   base, rolls, sockets): a different item in the same cell is a new
   possession, never a silent overwrite; identical content stays
   deduped.
3. **Stash rolls.** Transfers validate rolls with `applyRolls`, exactly
   as equipped gear; a transferred copy then evaluates through
   `stashToInventory`.
4. **Cumulative quests.** Quest points sum across difficulties up to the
   current one (Nightmare 8, Hell 12), matching the engine's 4-per-tier
   budget.
5. **In-flight Apply.** Apply captures the minimums at start and refuses
   to commit if they changed while the replay was in flight.
6. **Stale read error.** The `arrayBuffer` exception path now checks the
   selection sequence before reporting.

Gate: build, typecheck, `npm test` 227, `npm run test:browser` 39,
`openspec validate --all --strict` 20, `git diff --check` clean.
Tasks 2.1/2.2 stay reopened: no verified decoder feeds real records.

**Still blocked (unchanged tasks 1.1, 1.2, 2.3, 3.1, 3.2):** enabling
a real profile needs a consented Reimagined `.d2s` checked against
independently recorded in-game values (class, level, hard ranks,
attributes, rewards, inventory locations, exact item values). Until then
there is no decoder, no review screen, and cancellation of a running
decode cannot be exercised (inspection is instant). The user must supply
that fixture; nothing was searched for in personal directories.

## Integration verification after c03597a

Private imports now carry exact copies through document validation, storage,
export and HTTP replay. Installed fillers remain on their copy when gear
changes. Shared transfers use the same validation. Transfer keys ignore roll
ordering. Quest credit counts distinct rewards in each applicable tier.
Browser checks cover superseded read failures and changing a minimum back
while an earlier charm Apply is still pending.

The final run passed build, typecheck, 230 Node tests, 41 browser tests,
20 strict OpenSpec checks and git diff --check. The first browser run exposed
a timing race in the FCR test. It now waits for the imported sheet to settle.
Tests used synthetic normalized records. Binary decoding and charm activation
remain disabled pending evidence. Cell and content matching cannot reliably
identify moved possessions across saves.

## 2027-01-01 integration results

This checkpoint supersedes earlier progress counts for the charm and offline import work.
On table revision `f47a440`, build and typecheck passed, all 265 unit tests
and 49 browser tests passed, and strict OpenSpec validation passed before
archiving. The browser suite exercised desktop and phone widths, real
fixture imports, superseded requests, no-selection imports and three
identical copies. The backup regression now checks the export timestamp
separately from the source timestamp.

Charm management and possession matching are complete within their
documented limits. Live charm activation is still unverified. Matching
uses container and cell for transfer IDs and accumulated per-copy history
for moves. A labeled pair of saves would improve evidence for ambiguous moves.

Offline character import remains active. Version 105 matches upstream
fixtures. Independent in-game confirmation, quest credit, exact roll
translation and Warlock skill offsets remain open.

## 2027-01-01 — offline-quest-rewards (this run)

Branch `overnight/offline-quest-rewards` from `ae9609b` on
`spec/offline-quest-rewards`. Table revision `f47a440`; upstream fixture
revision `e059a6c` (`tormod23/d2rr-toolkit`, MIT).

### Evidence (what is proven, what is not)

- **Structure (verified, 68/68 fixtures):** the `Woo!` quest section is
  298 bytes inside the 833-byte header at offset 403: 6-byte constant
  preamble (`06 00 00 00 2A 01`, length word 298), three 96-byte tier
  blocks of 48 little-endian uint16 words, followed by the `WS` waypoint
  tag at 701. Tier order corroborated: higher tiers stay all-zero below
  Hell progression and are populated only on Hell characters.
- **One state mapping (corroborated, not attested):** slot 1 = `0x0004` is
  Den of Evil started, not completed — TC01 → TC02 differs by exactly
  that byte and TC07 independently agrees. Value 0 = no recorded progress
  (all "None started" case notes have all-zero words).
- **Recorded balances (attested by upstream case authors):** `statpts`
  and `newskills` stored in the `gf` section match the in-game readings
  (TC01: 205/41, TC03: 55/11). Zero-credit level-12 characters (TC03,
  TC11) have 11 skill points — the budget regression case is a real save.
- **Not proven:** which word/bit means completed or reward-claimed, which
  quest each word is (beyond slot 1), and Reimagined quest reward
  identities/amounts. No table in the local profile or the Reimagined mod
  repository describes quest rewards. Therefore no save state is credited;
  unknown states are disclosed and require an explicit assumption. Tasks
  1.2 and 4.2 remain open.

### Implementation

- `web/quests.js` — bounded quest-section reader returning normalized
  states only (no raw word values leave the worker); wired into
  `decodeD2s`. `src/d2s-mapper.ts` and `src/offline-import.ts` carry
  typed `QuestObservation`s; only attested `claimed` states credit.
- `src/quest-rewards.ts` — single source of truth: a bounded 7-id
  vocabulary (4 skill points, 5 attributes, 20 life, 10 resistances per
  difficulty), legacy quanta reproduced exactly, `resolveRewards`
  rejects unknown ids, duplicates, and oversized tiers.
- `src/sim.ts` / `src/optimize.ts` — all quest credit flows through
  `questCreditOf`; explicit profiles replace legacy tier credit, never
  add to it. `src/planner.ts` draft schema, `/inspect` `/optimize`
  `/skill-preview` guards (unresolved stays unscored), MCP
  `questRewards` parameter, CLI inherits via `prepare()`.
- Browser: `web/quest-rewards.js` parity module, quest settings with
  legacy/explicit/unresolved modes, import review with per-difficulty
  state counts and an assumption choice (folded into the receipt
  identity via `questAssumption`), builddoc/share/compare carry the
  profile; shares drop private notes and refuse tampered payloads.
- Tests: `test/quest-rewards.test.ts` (engine), `test/quest-decode.test.ts`
  (synthetic + all 68 real fixtures), `test/quest-http.test.ts`,
  `test/quest-persistence.test.ts`, 4 new browser tests (explicit
  profile, unresolved, settings persistence, review at both widths).

### Independent review of `offline-quest-rewards` (remediation)

An independent reviewer on the code model audited `ae9609b..overnight/
offline-quest-rewards` verdict *fix-then-ship*. Its independent checks: a
base-vs-branch differential engine run in a detached worktree (identical
sheet, resistances, stat points, unspent skill points, gear and damage for
`questsDone` true/false at levels 12/24/60/99 — only timing fields
differed), byte forensics on the 68 fixtures (`Woo!` 403, preamble, length
298, `WS` 701 all 68/68; TC01→TC02 differs at exactly byte 415), and live
HTTP probes of every scoring route.

Findings fixed in this pass:

- **Major:** `/upgrades` and `/charms` spread the draft-shaped
  `questRewards` into the engine request, so an `unresolved` draft scored
  under a silently chosen zero-credit assumption (and could be applied from
  either panel). Both now route through one `questProfile` helper that
  refuses unresolved and maps only `explicit → { earned }`, matching
  `/inspect` and `/optimize`. The planner-only `mode` and private `note`
  fields can no longer reach a `Request` at all.
- `/inspect` published a scored `reservation` beside its own "not scored"
  refusal; it now publishes none, and the browser point summary shows
  "budget not chosen" instead of an eleven-point overspend.
- The import review's numbers now come from the chosen assumption:
  `mapNormalizedCharacter` consumes `options.questAssumption` (no credit,
  full legacy credit, unresolved, or an explicit profile validated by
  `resolveRewards`), so the reviewed budget/overspend is the committed one;
  the client-side draft patch is gone, the review re-plans when the
  assumption changes, and `"none"` still hashes to the empty receipt token
  so older receipts keep deduplicating.
- Two remaining legacy budget copies (`/skill-preview`, the public URL
  importer) now call `skillPointBudget`/`legacyCredit`; the dead
  `QUEST_POINT_TOTALS` export was deleted.
- `web/compare.js` keys explicit profiles through its own `stable()`, so
  equal credit in a different key order no longer suppresses a delta.
- Tests: the `"0x"` leak tripwire (unable to fire on a numeric leak) is
  replaced by a structural key allowlist over the reader's output; the
  no-op browser wait was replaced by an explicit overspend assertion; and
  the search path is now pinned — the automatic optimizer spends exactly 11
  hard points at level 12 with no credit and 13 with two earned skill
  rewards, and the reservation total follows the credit.

Reviewer's confirmations worth recording: legacy behavior is numerically
unchanged, no path credits an unknown or unverified state (a client-forged
`claimed`/`attested` observation credits nothing because the mapper
hardcodes empty rewards), and no test asserts on the implementation's own
output except the two intentional parity tests, themselves pinned by
literal quanta.

### Owner review of `offline-quest-rewards` (second remediation)

Owner reproduced five issues in `3b4b7f4`; all five are fixed here.

1. **Level-100 import crash.** The review panel read `plan.draft.difficulty`
   before handling an unresolved draft, so an unprojected level-100 save
   rendered "Cannot read properties of null". The report now carries its own
   `difficulty`, and no credit choice is offered when no draft exists.
   Browser case: `an unprojected level-100 save gets its own reason, not a
   rendering failure` (TC56-VikingBarbie).
2. **Silent truncation of valid profiles.** `/offline-import` sliced the
   assumption at 120 characters, so a legitimate three-difficulty profile
   (283 chars) became less credit than chosen, and unreadable or invalid
   profiles degraded to zero credit while still naming the receipt. The
   route now length-checks at 4000 and refuses; `readQuestAssumption`
   validates strictly (unknown difficulty, non-list, duplicate id, unknown
   id, malformed JSON) and returns "no build was created" instead. A
   review-side per-difficulty reward picker replaced text entry.
3. **Stale errors.** An assumption re-plan that failed after a newer
   character was selected overwrote the new preview; the failure path now
   checks the same request token as success. The panel also keeps its
   numbers with a "Replanning…" note instead of blanking, and the explicit
   row stays selected while the answer is in flight.
4. **Incomplete reconciliation (task 2.2).** `report.budgets` now accounts
   for both pools completely — hard ranks plus recorded unspent skill
   points, attributes above the class base from `charstats` plus recorded
   unallocated points — against the projected budget, with the difference
   explained; the review renders it as a table. Level-99 projection,
   conflicting balances and unresolved (no budget asserted) are covered by
   `the review reconciles both point pools against the loaded tables`.
5. **Noncanonical identities.** Reward order changed the receipt
   (`skill-1,skill-2` ≠ `skill-2,skill-1`). The receipt now hashes a
   canonical token (tiers by difficulty, ids by vocabulary), and
   `web/compare.js` canonicalizes the same credit so equal profiles no
   longer suppress a damage delta.

A defect found while testing the picker, not reported by the owner: after
an explicit profile was rendered, no assumption radio was marked checked
(the row is `explicit`, the submitted text is the profile), so committing
read `none` and imported without the chosen credit. The row now matches on
the radio value, and `partial credit ticked in the review is the credit the
build is planned with` asserts the stored document's profile.

### Owner review of `offline-quest-rewards` (third remediation)

Three more issues reproduced by the owner; all fixed.

1. **Cancelling could still commit.** Cancel replaced the panel text but
   retired nothing, so a Create build response that arrived after the click
   passed the same `mySeq !== d2sReviewSeq` check that guards rendering and
   reached `commitImport`, writing the build and its stash transfer. Cancel
   now advances both request tokens, which is exactly what the commit path
   re-checks before `commitImport`. A commit whose transaction had already
   started names the build it wrote in the status line instead of closing the
   dialog as if nothing happened — the write is one IndexedDB transaction, so
   there is nothing to partially un-write.
   Browser case: `cancelling a review cannot commit a build that is still
   being planned` (TC56, Nightwing's Veil ticked, response held, cancel,
   release: no build, no stash copy).
2. **A re-plan discarded a transfer tick.** The answer rebuilt the panel from
   the `stashSelection` snapshot its request carried, so a box ticked while
   the assumption re-plan was in flight reverted to unchecked. The rebuild
   follows the live selection now.
   Browser case: `a transfer ticked while the review is replanning stays
   ticked` — the box survives, the committed plan carries `stash: 1`, and the
   copy is in IndexedDB with the build.
3. **Unknown Warlock ranks counted as zero spent.** The decoder already says
   a class's skill offset is unverified (`skillsDecodable: false`) but that
   fact stopped at the mapper, so the reconciliation table printed
   `0 spent + 11 unspent = 11` and "match the projected budget exactly" for
   TC03. `NormalizedCharacter` now carries `skillsDecodable`, and
   `report.budgets.skill` is `null` for such a save: the row reads "not
   decoded … not reconcilable" and the explanation says the recorded unspent
   balance reports what is left, not what was spent. The attribute pool still
   reconciles from `charstats`. Tests: `undecodable skill ranks are never
   reconciled as zero spent` (values from the loaded table) and
   `a Warlock save reports its skill pool as unreconcilable` (real TC03 over
   HTTP).

Two intermittent failures surfaced while gating this pass, both in the save
path rather than in quest code:

- The debounced autosave writes the active pointer in its transaction, so a
  save scheduled for one build and still in flight when the player moved to
  another could steal the pointer from the build they switched to. `runSave`
  now persists a record that is no longer active without moving the pointer,
  and if the switch happened during the write it re-points to the build the
  player is actually on.
- `quest settings model explicit rewards per difficulty and preserve them on
  save and reload` reloaded the page before the 120 ms debounced save had
  written, so it asserted the previous revision; it waits for the saved state
  first now, like the other reload cases. Readiness waits after a load or
  reload also carry their own budget: a cold planner scores slower than the
  5 s action default, which is what made both symptoms intermittent.

Gates after the last edit: build and typecheck clean, 299 unit tests, 59
browser tests twice, `openspec validate --all --strict` 21/21, `git diff
--check` clean. `dist/` untouched — the changed sources are planner-side and
absent from both bundles.

## 2027-01-02 offline quest rewards archive

The three new Chrome regressions reproduced the prior behavior before the
fix. Clearing the last selection after replanning now creates the build
without transferring a copy. Escape and the dialog close button both
discard delayed confirmation responses. Tests check the active build,
library, stored copies and transfer history.

Build and typecheck passed. All 302 unit tests and 63 browser tests passed
on the local f47a440 tables. The main specs include partial quest credit
and the confirmed transfer behavior. Verification of claimed rewards
against independent in-game observations remains open in
`planner-character-import` tasks 5.1 and 5.2.

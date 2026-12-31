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

### 2. equip-mercenaries — in progress

### 3. repair-build-exchange — not started

### 4. complete-planner-controls — not started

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

## Known limitations

- Offline `.d2s` decoding disabled until a verified profile exists (change 2).
- Charm activation region unverified; charm effects limited to explicit
  owner-supplied mods whose stats Sim consumes.
- Mercenary gear validation covers subtype weapon family, level, Str/Dex
  only; hero aura coverage is limited to stats Sim already models.
- Changes are not archived/synced; tasks marked complete, main specs
  untouched pending independent review.

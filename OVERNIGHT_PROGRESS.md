# Overnight planner roadmap — progress

Branch: `overnight/planner-roadmap` (planning artifacts committed as `ba6c5bb`).
Mod data revision: `f47a440` (local checkout `data/source`, tables only; not refreshed).

## Baseline (before any implementation)

- `openspec validate --all --strict`: 19 passed, 0 failed.
- `npm run typecheck`: clean.
- `npm test`: 92 passed, 0 failed.
- `npm run test:browser`: 3 passed, 0 failed.
- No `AGENTS.md`/`CLAUDE.md` present. Revision taken from README/test fixtures.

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

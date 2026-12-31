# Design

## Context

The planner already has a saved-build library (IndexedDB), a versioned draft codec, exact equipment with per-socket fillers, and an inventory mode — the import only needs to produce a draft in that shape. The website is a SvelteKit app whose viewer loads `GET https://api.d2r-reimagined.com/characters/{id}/details` (verified 2026-12-30 against the example character): `{ character, save: { character, stats, skills: { entries: [{id, points}] }, items: { entries }, mercenaryItems } }`. Item identity is carried by `qualityData.fileIndex` (unique/set), `runewordId` plus socketed `sockets[].codeText` (runewords), and `position.bodyLocation` for worn slots. Local tables key uniques/sets by `*ID` and skills by `*Id`; runes.json has no numeric id, so runewords must be matched by rune sequence.

## Goals / Non-Goals

**Goals:**
- Paste URL/id → import report → confirm creates a new saved build, reusing the existing library write path.
- Exact gear fidelity for unique/set/runeword worn items and socket fillers; inventory fidelity for stored named items and runes.
- Every unmapped field is reported, never guessed.

**Non-Goals:**
- Local `.d2s` file parsing (separate change: `planner-character-import`).
- Mercenary gear, charms, attribute-point allocation, difficulty, weapon-switch second set, or rolled-stat reconstruction.
- Authentication, private characters, or any write to the website.
- Stash/shared-stash integration (separate change: `planner-stash`).

## Decisions

- **Server-side fetch.** The planner fetches the API from `src/planner.ts` (new `/character-import` route) instead of the browser: avoids CORS uncertainty, keeps one timeout/validation boundary, and matches the existing route pattern. The planner remains local-only; the fetch is read-only and public-only.
- **URL parsing in one place.** Accept full `d2r-reimagined.com/characters/<id>` URLs and bare ids, dashed or undashed, normalizing to 32 hex characters. Reject everything else before fetching. This parsing is pure and unit-tested.
- **Mapping is table-driven, never name-guessed.** Unique/set: `qualityData.fileIndex` → `*ID` in `uniqueitems.json`/`setitems.json` → engine id `unique:<index>`/`set:<index>` (the `index` field is the display name used as the id suffix). Skills: `*Id` → skill name. Runewords: match the socketed rune code sequence against runes table `Rune1..Rune6` (complete recipes only); the site's `runewordId` is recorded in the report only, since it has no local counterpart. Socket fillers come from `sockets[].codeText` in order (runes `rNN`, gems by code) — exact, no inference. Worn rare/magic items have no table identity and are skipped with a report entry.
- **Rolls are not reconstructed.** The payload's item `stats` carry rolled values but no source-property position, so mapping them back to roll overrides would be ambiguous. Imported unique/set items use the current roll mode; the report notes that rolls are not imported. This matches the engine's existing roll-mode semantics.
- **Primary skill heuristic.** Highest hard rank among imported skills that are not passive and not auras; ties break by tree order (first in catalog order). If none qualifies, `skill` is left empty and the report says so.
- **Inventory from stored items.** Non-equipped entries with table identity (unique/set/runeword) become inventory item names; stored Normal rune entries (`rNN` codeText) become inventory runes. Stored magic/rare/charm/gem entries are reported as not imported. The imported draft carries this inventory so `optimize` starts from the character's real holdings.
- **Report before commit.** The route returns the draft plus a report (imported/skipped/unmapped); the UI shows it and only calls the existing `lib.create` + `switchTo` on confirm, so cancel is free and a failed fetch creates nothing. Import follows the same save-failure guards as other build creation.
- **Fixture-based tests.** Record the example character's `/details` payload (trimmed to the fields the importer reads) as a test fixture; tests run offline against it. No live network in tests.

## Risks / Trade-offs

- **API shape drift.** The site's API is unofficial; field renames would break mapping. Mitigation: fixture tests catch local regressions; mapping code validates shapes and reports unmapped data instead of throwing on unexpected fields. A live smoke check against the example URL is part of acceptance, not CI.
- **Runeword ambiguity.** Two runewords sharing a rune sequence but differing by base type would be ambiguous; matching also checks the base code's item type against the recipe's allowed types, and reports the item as ambiguous rather than picking one.
- **Public-only.** Private characters are unreachable by design; the error message must say so plainly rather than implying a bug.
- **Roll-mode approximation.** Imported gear evaluates at the current roll mode, so the sheet may differ from the character's true rolls until the player edits them in item details — the report states this explicitly.

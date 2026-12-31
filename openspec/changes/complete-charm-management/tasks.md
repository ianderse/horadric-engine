# Tasks

## 1. Owned copies

- [x] 1.1 Add Stash charm creation, property editing and removal. Test two same-base copies, invalid properties, a failed save and versioned backup round trip.
- [x] 1.2 Resolve placement snapshots against local catalog and ownership. Test deleted copies, forged verification, base mismatch, oversized grids, repeated IDs and table drift.

## 2. Placement and scoring

- [x] 2.1 Add keyboard and touch selection, full-footprint movement, reservations and locks. Test edge, tail and overlap cases, Undo, Redo and reload.
- [x] 2.2 Document evidence by revision. Route supported effects and omissions through all evaluations and comparison. Verify no unproven activation, no double counting and an unchanged manual bonus.

## 3. Layout search

- [x] 3.1 Include unused stock in deterministic bounded search. Compare tiny test profiles against exhaustive enumeration, including minimums, locked placements and the unchanged baseline.
- [ ] 3.2 Show before and after layouts, score, visited count and truncation. Exercise cancellation, a removed copy before Apply, replay failure and accepted layout persistence through the real planner.
  Remaining: charm-search cancellation is unexercised. With revision f47a440 nothing is scorable, so `/charms` answers immediately and there is no running search to stop; the abort path (client `AbortController` plus server-side worker termination) is shared with the optimizer search, whose cancellation is covered by `test/planner.browser.mjs`. Everything else in this task is verified.

## 4. Acceptance

- [x] 4.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

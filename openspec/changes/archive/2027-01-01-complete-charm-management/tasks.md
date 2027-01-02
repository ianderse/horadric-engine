# Tasks

## 1. Owned copies

- [x] 1.1 Add Stash charm creation, property editing and removal. Test two same-base copies, invalid properties, a failed save and versioned backup round trip.
- [x] 1.2 Resolve placement snapshots against local catalog and ownership. Test deleted copies, forged verification, base mismatch, oversized grids, repeated IDs and table drift.

## 2. Placement and scoring

- [x] 2.1 Add keyboard and touch selection, full-footprint movement, reservations and locks. Test edge, tail and overlap cases, Undo, Redo and reload.
- [x] 2.2 Document evidence by revision. Route supported effects and omissions through all evaluations and comparison. Verify no unproven activation, no double counting and an unchanged manual bonus.

## 3. Layout search

- [x] 3.1 Include unused stock in deterministic bounded search. Compare tiny test profiles against exhaustive enumeration, including minimums, locked placements and the unchanged baseline.
- [x] 3.2 Show before and after layouts, score, visited count and truncation. Exercise cancellation, a removed copy before Apply, replay failure and accepted layout persistence through the real planner.
  Cancellation demonstrated on the real planner, not assumed: a `/charms` request holds one of the planner's two worker slots for its whole lifetime (~330 ms of worker startup measured), so three concurrent searches answer `[200, 200, 429]` and an aborted search's slot frees once its worker exits (`test/planner-http.test.ts`, 8/8 stable). In the browser the dialog now aborts the request on Cancel, on dialog dismissal and on every board edit (previously the Cancel label changed but the handler was bound at render time, so it restarted the search; and closing the dialog left the worker running). Held-response tests prove the board, undo history and persisted draft are unchanged, a late answer cannot become a proposal, Apply commits the arranged board rather than the superseded proposal, and a search after cancellation is measured against the latest board and stock (`test/planner.browser.mjs`). Charm activation stays unverified at f47a440; the live search still answers `stalled`, and active-board behaviour is covered by isolated synthetic geometry only.

## Reviewer findings (independent review, round 2) — reproduced and fixed

**Search reported one layout and Apply committed another.** The dialog's summary
prints `result.layout`, while Apply committed the separately tracked `working`
board — and both were handed to `/charm-apply`, which replays `draft.charms`
through the engine and returns *that* layout, so whichever of the two the draft
held became the build. Any edit between searching and applying (a placement, a
removal, a reserve toggle — none of which cleared `result`) silently changed what
Apply meant. Fixed by making the displayed thing the applied thing: `applyLayout`
commits the proposal it displayed (`result.improved ? result.layout : null`),
refuses when the staged board no longer matches the `result.before` it was
measured from ("The board changed after that search. Run it again…"), and
`result` is cleared when a new search starts and when a reserve cell is toggled,
since either makes the displayed answer stale. Evidence: browser test
`an improved charm result applies the layout it displayed`, which intercepts
`/charms` to return an improved layout differing from the staged board, then reads
the committed `draft.charms.placements` back out of IndexedDB — the placement that
lands is the one the summary named, at the proposal's coordinates.

**A layout that broke a sheet minimum could win the search.** A full evaluation
whose constraints were violated threw, and a throw scores as nothing, but the
cheap contribution evaluation the search leans on recorded a sheet-minimum
violation as `feasible: false` beside a normal finite score, so an illegal layout
with higher damage could be returned as the answer and presented as an
improvement. The score callback now treats an infeasible evaluation exactly like a
thrown one (`-Infinity`, counted under `unscorable`), so breaking a constraint can
never outscore obeying it.
Residual, stated plainly: that branch is unreachable from a test today, for the
same reason live improvement remains unverified under 3.2 — with revision f47a440 the live search returns the board
unchanged because the activation region is not verified. The rule is reviewed, not
observed; the `constraints` → `feasible` path it reads is the one the constraint
tests cover.

**"The layout you arrange is still yours to apply" on a result that could not be
improved** was not wrong — arranging charms is legal — but read as a promise that
Apply would change something. Apply stays available for hand-arranged boards and
no-op proposals, and the refusal above now names why a displayed proposal is no
longer applicable.

## 4. Acceptance

- [x] 4.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

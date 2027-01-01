# Tasks

## 1. Verified charm rules

- [x] 1.1 Record the supported revision, board dimensions, footprints, weight, activation and uniqueness evidence. Provide independent legal and rejected examples and mark unknown families unsupported.
- [x] 1.2 Add owned charm copies, board snapshots and a shared validator. Test collisions, edges, reservation, duplicate ownership and table drift.
- [x] 1.3 Implement keyboard and touch placement, locks and removal. Verify one-step edits and reload and document the active region.

## 2. Effects and search

- [x] 2.1 Apply supported effects through simulation and expose contributions. Test movement across the active boundary, unsupported properties and possible manual-stat duplication.
- [x] 2.2 Implement deterministic bounded worker search. Compare tiny boards to exhaustive test results and verify constraints, cancellation and visible truncation.
- [x] 2.3 Add preview, stale checks and replay. Verify a removed stash copy blocks Apply, a valid layout survives redo and reload, and comparison identifies changed charms.

## 3. Integration checks

- [x] 3.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.

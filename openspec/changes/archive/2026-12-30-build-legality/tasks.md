# Tasks

## 1. Skill legality

- [x] 1.1 Add regressions for the level 12 examples, rank boundaries, invalid counts and levels, wrong class, duplicate aliases, missing main skill and indirect prerequisites.
- [x] 1.2 Share cap and budget logic between automatic and explicit paths. Validate the complete allocation, guard prerequisite traversal and compute unspent points from actual spend.
- [x] 1.3 Test automatic plans at low levels and across difficulties with quests on and off. Check prerequisites, nonnegative balances and that bonuses cannot fund hard points.

## 2. Equipment and public interfaces

- [x] 2.1 Test locked and evaluated gear for class, level, slot, weapon and hand conflicts. Check the final winner and preserve attribute deficit and minimum-stat diagnostics.
- [x] 2.2 Expose questsDone on both MCP build tools. Update examples and README with valid allocations, migration guidance, quest assumptions and the aggregate equipment limitation.

## 3. Verification

- [x] 3.1 Record the mod revision, run npm test and npm run typecheck, then regenerate both tracked bundles with npm run build.
- [x] 3.2 Exercise both build operations through the bundled CLI and MCP stdio. Verify schema discovery, invalid Fire Ball errors, 13 versus 9 unspent points, and continued hypothetical skill lookup.

## Verification record

With mod data at `f47a4405c6d0c594809671a9044622c0277d0cd4`, all 17 tests passed. Type checking and both bundle builds succeeded. CLI and MCP stdio checks covered both build operations, quest switch discovery, rejection of 25 Fire Ball points at level 12, balances of 13 and 9, hypothetical rank 25 skill lookup, and rejection of Strafe with no weapon. In-game equip order remains unverified.

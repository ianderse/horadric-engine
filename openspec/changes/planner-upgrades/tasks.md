# Tasks

## 1. Exact search

- [ ] 1.1 Separate baseline pins from swap candidates. Add regression cases for a better same-base copy, mixed fillers, fixed IAS hands and unchanged other slots.
- [ ] 1.2 Return exact replay data, stable unrounded rankings and cost and inventory details. Test unknown prices, zero budget, zero damage, contested recipes and failing minimums.
- [ ] 1.3 Expose a cancellable planner worker operation. Verify parity with existing CLI and MCP examples and document search limits and pricing units.

## 2. Player decisions

- [ ] 2.1 Add accessible slot, source, price and limit filters. Exercise invalid inputs, empty results and catalog-only suggestions on desktop and phone.
- [ ] 2.2 Show side-by-side gains, lost stats, set progress and timing. Reproduce the 100 FCR glove example and verify unchanged hard points.
- [ ] 2.3 Recheck revisions and replay before Apply. Test delayed replies, inventory edits, cancellation, Undo and reload of exact replacement gear.

## 3. Integration checks

- [ ] 3.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.

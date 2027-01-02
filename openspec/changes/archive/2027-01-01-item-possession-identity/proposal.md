# Proposal

## Why

A `.d2s` item record carries no persistent unique id, so possession
identity between saves was keyed by inventory cell. Moving an item
between cells then looked like a loss plus a gain, and identical
copies could not be told apart. The import review needs to know
whether a possession survived a move, and the stash transfer needs to
name possessions without double-spending an ambiguous group.

## What Changes

- Cell identity uses the save format's Appendix A namespace
  (panel, location, equipped slot or grid position, parent for
  socketed children) instead of a bare coordinate or occurrence order.
- A fingerprint (item id, base, exact rolls, socket contents) is a
  hard constraint for identity; the cell is soft evidence only.
- Matching between two saves returns `exact`, `strong`, `ambiguous`
  (with the candidate set), `removed` or `added`. Ties are never
  resolved by coin flip.
- Planner-authored moves carry a ledger that always wins over
  inference; tests assert the matcher reproduces the ledger.

## Capabilities

### New Capabilities

- `item-possession-identity` covers possession matching across saves.

### Modified Capabilities

None.

## Impact

`src/possession.ts` (new) and `possessionKey` in
`src/offline-import.ts`. The local planner passes transfer history to the matcher.
Unit tests cover matching and stash IDs. Browser tests cover repeat
imports and the addition of identical copies.

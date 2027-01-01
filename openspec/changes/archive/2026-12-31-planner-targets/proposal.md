# Proposal

## Why

Choosing a monster by free text and entering resistance JSON makes it difficult to tell what an optimization assumes.

## What Changes

- Select a difficulty and resolve a monster by stable identity.
- Edit elemental overrides, enemy type and sunder, showing the resulting resistances.
- Save individual farming encounters and reuse their assumptions in comparisons.

## Capabilities

### New Capabilities

- `planner-targets` covers searchable opponents and reusable encounter settings.

### Modified Capabilities

None.

## Impact

Can ship independently. Reuse src/optimize.ts, src/sim.ts, web/compare.js and the versioned build codec. Keep existing monster strings readable.

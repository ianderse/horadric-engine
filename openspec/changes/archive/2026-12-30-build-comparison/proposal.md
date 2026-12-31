# Proposal

## Why

Players need to see whether a different build improves damage, what it gives up and whether both results use comparable assumptions.

## What Changes

- Select two saved builds, swap sides and focus on differences. Show gear, exact ranks, skill priorities, points, sheet stats, damage and timing.
- Show saved settings first. Offer a temporary common target and objective for a controlled comparison.
- Preserve the active editor, history and saved records throughout.

## Capabilities

### New Capabilities

- `build-comparison` covers read-only comparisons between two saved builds.

### Modified Capabilities

None.

## Impact

Depends on build-management. Reuse its library and draft codec, the ordinary evaluation path and the optimizer preview's presentation where appropriate. Keep comparison independent from accepting an optimization.

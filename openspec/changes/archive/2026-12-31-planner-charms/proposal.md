# Proposal

## Why

The current extraStats field cannot show whether the charms behind those bonuses fit, belong to the player or satisfy Reimagined rules.

## What Changes

- Add a grid for supported charm copies with visible placement and activation rules.
- Evaluate supported effects once, expose unmodeled effects and preserve reserved cells.
- Offer a bounded rearrangement and selection preview with locks and Undo.

## Capabilities

### New Capabilities

- `planner-charms` covers placing and optimizing owned charms.

### Modified Capabilities

None.

## Impact

Requires planner-stash. Extend src/items.ts, src/sim.ts, evaluation, saved drafts and browser views. Consume verified import records when available.

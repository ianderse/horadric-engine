# Proposal

## Why

Players need to compare sustained single-target damage when one loadout crosses a speed breakpoint and another hits harder.

## What Changes

Offer an opt-in DPS objective on both build tools, retaining per-hit results. Use documented D2R casting profiles for Fire Ball, Lightning and Chain Lightning and explicit player-supplied IAS or FCR profiles for other supported direct hits.

## Capabilities

### New Capabilities

- `damage-throughput` covers throughput estimates.

### Modified Capabilities

None.

## Impact

Implement throughput calculations, validation and optimizer scoring. Expose the options in MCP and document timing sources and assumptions. Test thresholds, invalid inputs, ranking and bundled transport behavior.

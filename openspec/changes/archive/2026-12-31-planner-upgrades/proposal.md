# Proposal

## Why

Players need a short list of worthwhile single swaps while preserving their chosen skills. Today the upgrade operation is available through the CLI and MCP.

## What Changes

- Search owned, craftable or catalog alternatives by slot and optional price ceiling.
- Explain damage, breakpoint, set and sheet changes for each legal replacement.
- Preview and apply a single reproducible change with Undo.

## Capabilities

### New Capabilities

- `planner-upgrades` covers ranked upgrades from the current planner draft.

### Modified Capabilities

None.

## Impact

Use planner-stash for owned copies. Extend src/upgrades.ts, src/optimize.ts and the loopback planner worker while preserving existing tool requests.

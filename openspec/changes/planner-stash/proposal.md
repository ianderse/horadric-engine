# Proposal

## Why

Players currently type inventory JSON to answer a simple question. What can I equip or craft with what I own?

## What Changes

- Search and manage individual unique and set items, finished runewords, socketed bases and rune counts.
- Preview craft shortages and switch between unrestricted and stash-backed builds.
- Back up, restore and revise the shared stash independently of build history.

## Capabilities

### New Capabilities

- `planner-stash` covers a shared local stash and per-build ownership limits.

### Modified Capabilities

None.

## Impact

Start here. Extend web/library.js, web/builddoc.js, src/inventory.ts and src/optimize.ts. Preserve existing CLI and MCP inventory inputs and private build snapshots.

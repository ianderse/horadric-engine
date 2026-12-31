# Proposal

## Why

A legal result can still be difficult to assess. Players need to see what a restore replaces, why a swap helps and how timing or an enemy changes the result.

## What Changes

- Complete the remaining restore, upgrade, encounter and speed controls on desktop and phone.
- Preserve the tested ownership, scoring and autosave behavior from 42d43a3.

## Capabilities

### New Capabilities

- `planner-stash` adds restore differences and conflict recovery.
- `planner-upgrades` adds cancelable search and exact swap disclosure.
- `planner-targets` adds combat trace and encounter repair.
- `planner-breakpoints` adds tier comparison and measured profile editing.

### Modified Capabilities

None in the archived baseline. These additions extend the same capability paths in the open roadmap. Keep the original requirements and merge each original delta before its follow-up.

## Impact

Implementation touches planner routes, worker cancellation, web/app.js, web/compare.js and browser tests. Validate against the branch containing the original roadmap and the first repair pass. This work requires no offline save decoder.

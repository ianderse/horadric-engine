# Proposal

## Why

Players need to know how much speed will actually shorten their next cast, attack or recovery animation.

## What Changes

- Show the current tier, next threshold, gap, timing source and projected effect.
- Provide a checked editor for measured profiles and a temporary speed preview.
- Make recovery timing independent of attack DPS and surface unavailable data.

## Capabilities

### New Capabilities

- `planner-breakpoints` covers interactive casting, attack and recovery thresholds.

### Modified Capabilities

None.

## Impact

Can ship independently. Share src/throughput.ts calculations across the sheet, comparison and upgrade previews. Preserve per-hit defaults and fixed-hand IAS limits.

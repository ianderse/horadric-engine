# Proposal

## Why

The hireling selector leaves players without an equipment workflow. A slot and a base alone cannot identify a particular rolled or socketed copy.

## What Changes

- Edit a companion loadout against its own eligibility rules and the hero’s stock.
- Preview conflicts, trace supported effects and compare without modifying the saved build.

## Capabilities

### New Capabilities

- `planner-mercenary` adds exact hireling loadouts and attributable hero effects.

### Modified Capabilities

None in the archived baseline. These additions extend the same capability paths in the open roadmap. Keep the original requirements and merge each original delta before its follow-up.

## Impact

Implementation touches src/mercenary.ts, src/optimize.ts, src/planner.ts and the planner editor and documents. Validate against the branch containing the original roadmap and the first repair pass. This work requires no offline save decoder.

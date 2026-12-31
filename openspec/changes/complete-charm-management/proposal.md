# Proposal

## Why

A player can open the charm grid but cannot create a charm in Stash. The engine also accepts placement claims that lack evidence for an active bonus.

## What Changes

- Create, edit and remove owned charms with stable identities and visible footprints.
- Reconcile layout, eligibility and contribution details across manual edits and bounded search.

## Capabilities

### New Capabilities

- `planner-charms` adds owned charm editing, evidence and reversible layout decisions.

### Modified Capabilities

None in the archived baseline. These additions extend the same capability paths in the open roadmap. Keep the original requirements and merge each original delta before its follow-up.

## Impact

Implementation touches web/stash.js, web/builddoc.js, web/app.js, src/charms.ts and planner evaluation. Validate against the branch containing the original roadmap and the first repair pass. This work requires no offline save decoder.

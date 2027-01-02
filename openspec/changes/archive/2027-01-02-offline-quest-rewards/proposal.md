# Proposal

## Why

A level 12 character with one claimed skill point can legally spend 12 points. The offline importer currently supplies empty reward lists, so the planner reports an overspend against 11. Enabling every quest bonus would also give the character unrelated attributes, life and resistances. Players need to see which rewards the save supports and which assumptions affect a result.

## What Changes

- Read evidenced quest reward states by difficulty from the local Reimagined v105 save. Distinguish claimed, unclaimed and unknown rewards.
- Show how each reward affects the available skill and attribute points. Preserve ranks and report discrepancies before creating a build.
- Support partial credit throughout evaluation, optimization, comparison and reload. Keep legacy full and zero quest settings available.
- Require independent in-game evidence before treating a mapping as verified. Keep unsupported states visible and require an explicit choice before scoring with assumptions.

## Capabilities

### New Capabilities

- `offline-quest-rewards` covers decoding, review and preservation of claimed rewards.

### Modified Capabilities

- `build-legality` extends point accounting to partial rewards and separates the effects of each reward.

## Impact

The browser worker, offline mapper, build validation, simulation, planner, saved documents and sharing boundary must agree on credit. Existing manual builds, CLI, MCP and public URL defaults remain compatible. This change supplies evidence for task 2.1 in `planner-character-import`. Exact item rolls, Warlock skill offsets, charm activation and save writing are outside scope.

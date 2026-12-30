# Proposal

## Why

Both the bundled CLI and MCP server reported 225.9 damage per hit and `feasible: true` for a level 12 Normal Sorceress with 25 hard points in Fire Ball and no Fire Bolt. That allocation exceeds the modeled budget and level cap and skips a prerequisite.

## What Changes

- **BREAKING** Reject illegal explicit skill allocations in evaluation and optimization with actionable errors. Keep hypothetical calculations available through skill lookup.
- Check automatic allocations against the same rules and report the actual unspent balance for both paths.
- Expose the existing quest reward switch through MCP.
- Enforce the existing equipment and attribute limits on returned builds, including locked gear. Preserve diagnostic results for unmet constraints.

## Capabilities

### New Capabilities

- `build-legality` defines when a build can be reported as feasible under the modeled rules.

### Modified Capabilities

None.

## Impact

Affects the shared optimizer, MCP input schemas, CLI and MCP results, examples, tests and bundled entry points. Clients supplying incomplete skill trees must include prerequisites or request automatic allocation. Damage formulas and search strategy stay unchanged.

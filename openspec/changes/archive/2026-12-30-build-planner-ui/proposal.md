# Proposal

## Why

A player should be able to experiment with a character by hand, then ask “How hard can I hit with Fire Ball if I keep Teleport and these gloves?” The engine currently accepts either an exact allocation or automatic allocation. Players need to reserve a few ranks while leaving other choices open.

## What Changes

- Add a local browser planner with character settings, ten equipment slots, class skill trees and a live character sheet. Manual editing works without an AI client.
- Let the player mark a primary damage skill, keep minimum ranks in other skills and lock gear. Optimize searches equipment and skills together.
- Preview every gear and rank change alongside damage, breakpoints, survivability and unmet targets. Support Apply, Discard and Undo.

### Example session

At level 30 in Normal, select Fire Ball as primary. Keep at least one point in Teleport and three in Warmth. Lock Magefist. The planner shows 33 points available with quest rewards. The minimum plan spends seven across Fire Ball, Fire Bolt, Teleport, Telekinesis and Warmth. The remaining 26 are available for optimization. Review the proposal before giving up any manually placed ranks.

## Capabilities

### New Capabilities

- `build-planner` covers manual drafting, constrained joint optimization and reversible comparisons.

### Modified Capabilities

None. Existing legality, throughput and inventory rules continue to apply.

## Impact

Add a browser UI and loopback service over the TypeScript engine. Extend shared optimizer inputs and equipment identity across CLI and MCP. No hosted service, game saves, account connection or game artwork is required.

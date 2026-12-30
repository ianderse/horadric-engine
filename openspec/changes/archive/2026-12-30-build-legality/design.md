# Design

## Context

Service.evaluate locks every slot and delegates to Optimizer.optimize. Explicit points currently bypass autoPoints' caps and prerequisite planning and leave the unspent counter at zero. The MCP target schema omits questsDone.

Mod revision f47a440 lists Fire Ball at reqlevel 12, maxlvl 25 and reqskill1 Fire Bolt in source/tables/skills.json. Fire Bolt starts at 1 and caps at 25. The per-level cap follows autoPoints. Quest rewards follow the README assumptions. Neither rule has been verified in the client here.

## Goals / Non-Goals

Keep both transports consistent and validate once per allocation outside the search loop. Leave skill_info, damage calculations, search tuning and exact in-game equip order outside this change.

## Decisions

- Put shared budget and cap calculations in the optimizer. Validate character level before planning. Resolve explicit keys to class skills and reject duplicate aliases before inserting into the map so entries cannot overwrite one another. Reject malformed counts and explain the first violation. Silently filling prerequisites would change the player's allocation.
- Check invested skills against prerequisite rows recursively, counting shared dependencies once. Report unresolved references or cycles as data errors. Guard automatic traversal before recursion and check the initial prerequisite spend before adding ranks. Validate either final plan and derive the balance from its sum.
- Keep structural equipment errors separate from recoverable search shortfalls. Recheck the winner against required slots and compatibility before returning it. Use Sim.run's existing aggregate attribute calculation and preserve unmet diagnostics. This allows users to see how close a build came.
- Add the optional boolean to the shared MCP target and update examples. Keep the engine authoritative because CLI callers bypass Zod. Use existing tool errors and CLI failure behavior.

## Risks / Trade-offs

- Previously accepted partial trees may fail. Document automatic allocation and skill_info as alternatives for exploratory queries.
- Aggregate attributes can include the item being equipped. Whether the client permits self-supporting or mutually dependent gear remains an open question. Document this limitation pending client evidence.
- Updated mod tables can change fixtures. Record the data revision with test results and investigate changed rows before revising expectations.

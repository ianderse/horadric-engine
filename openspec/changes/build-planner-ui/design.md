# Design

## Context

The TypeScript Service powers the CLI and MCP. It reads local mod tables through Node filesystem APIs. Service.skills returns formatted labels, and evaluate currently locks items by name and picks socket fillers automatically. Optimizer.autoPoints chooses a plan using a typical weapon and +5 skills before gear search. A UI that simply submits the current build would freeze all hard points or lose the player's utility choices.

## Goals / Non-Goals

Give the player a useful manual planner even if they never press Optimize. Keep the engine authoritative and make the proposed changes easy to inspect and reverse. Start with the item types and combat rules already modeled. Save imports, hosted accounts, multiplayer sharing and exact reproduction of the game interface are outside this first change.

## Decisions

### Interaction and layout

Use a character strip for class, level, difficulty, quest credit and target. Below it place an equipment layout with familiar slot positions beside a tabbed skill tree and a compact sheet. Keep the primary skill, available points, selected objective and Optimize button visible. On small screens switch between Equipment, Skills and Sheet with a persistent build summary. Use original text and icons.

Clicking a slot opens search with level and class filters, roll details, requirements, stat changes and an explicit Remove action. A separate lock preserves the exact item or empty slot. Each skill exposes plus, minus, direct rank input, Make primary and Keep at least controls. Show hard points and bonuses separately. Highlight dependencies on focus or tap. The budget summary distinguishes spent points from points reserved for optimization. A player can keep a skill they have not yet assigned.

Manual mode never spends a point implicitly. Let the user fix an incomplete draft, including after a level change. When an explicit primary and valid priorities exist, Optimize can complete a partial draft. Show an unavailable baseline instead of inventing a numerical delta. Warn before a class change clears incompatible selections.

### Local service and reproducible drafts

Serve the UI and a narrow JSON API on loopback only. Reuse Service for catalog, evaluation and search. Return structured skill IDs, tree positions where available, prerequisites, rank caps and gear identities from the loaded revision. Provide a readable list fallback when a tree position is missing. Bind to a single origin, restrict request sizes and accept no filesystem paths from the browser.

Keep stable item IDs, selected bases, sockets and roll policy in a serializable draft alongside priorities and constraints. Add an exact equipment path alongside existing name-based evaluation. Use one engine for preview and application. Validate selected bases, fillers and resource counts on the server. Run the CPU-bound search in a cancellable worker so manual editing stays responsive. Tag requests with the draft version. Drop responses for superseded drafts and cancel work on disconnect.

### Constrained skill and gear search

Add optional minimumSkillPoints to the shared optimizer, CLI and MCP. Keep skillPoints for exact plans. Normalize IDs and validate class, integer ranks, unlock levels and budget with the existing rules. Take the maximum required rank per skill across the primary, pins and recursive prerequisites. Report the required point total and path to a conflict before launching a search.

Use a separate joint search mode for the planner. Seed it with a legal manual baseline when available, the reserved plan and the existing allocation heuristic adapted to respect those floors. Alternate gear search and bounded point transfers evaluated on the actual equipped state. Include prerequisite costs and never remove a dependency from an invested skill. Refresh pruning when changed ranks alter relevant stats. Compare complete feasible pairs under the same objective, target and assumptions. Preserve the incumbent on a tie and return unmet constraints separately. A tiny exhaustive test fixture provides a check on the heuristic.

### Comparison

Show Current and Proposed values with signed deltas and a list of changed slots and ranks. Explain lost life, resistances, breakpoint changes and craft inputs alongside damage. Show the actual timing source for DPS. Verify the proposed exact draft by evaluating it again before enabling Apply. Apply replaces the draft in one operation and retains a prior snapshot for Undo. Discard closes the comparison without affecting manual edits.

## Risks / Trade-offs

- Name-only runewords and automatic sockets can silently change results on replay. Exact identities and round-trip tests come first.
- A joint search can be slow. Provide cancellation and an explicit running state. Measure realistic inventories and open catalog searches before choosing a search budget.
- Reimagined timing and in-game equip order remain partially verified. Keep the existing caveats visible in the sheet and comparison.

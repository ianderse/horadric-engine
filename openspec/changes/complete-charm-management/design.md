# Design

## Context

At f47a440 the inventory table supplies a 10×8 hero grid and misc supplies 1×1, 1×2 and 1×3 footprints. This establishes geometry only. The current picker consumes stash copies but the stash editor offers gear and runes. The placement and scoring paths can disagree on the meaning of a supplied code.

## Goals / Non-Goals

Provide a usable editor even with no verified active region. Leave undocumented activation, weight and uniqueness rules unresolved. Keep charm search separate from the gear and hard-point optimizer.

## Decisions

### Copy identity

Extend web/stash.js and its editor with explicit base and property fields. Store a copy ID and an exact snapshot for each accepted placement. Resolve by ID, check snapshot and base, then expand the footprint into a shared occupancy map for selection, collision and removal. Legacy references lacking evidence remain reviewable. Never rebind by position or display name.

### One contribution report

Use src/charms.ts to resolve the class grid and eligibility from a versioned local evidence profile. Ignore imported verification flags. Use the same per-copy report in inspection, skill previews, upgrades, optimization and comparison. Record exclusion reasons and warn on possible extraStats overlap. A stat table entry alone cannot establish a simulated effect.

### Search state

Capture the complete draft, staged board and stash revision. Seed with the current legal layout. Include unused copies and empty positions, prune collisions, enforce minimums and bound visited states. Rank unrounded feasible scores deterministically. Return counts and truncation, cancel the worker on dismissal, recheck storage and replay before one commit.

## Risks / Trade-offs

Without activation evidence the live grid may have no scoreable charms. Exercise active and inactive branches with isolated test rules, clearly separate them from real data and document the remaining evidence gap.

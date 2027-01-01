# Design

## Context

src/items.ts currently ignores charm_weight for simulation. The local mod checkout contains inventory, misc and item property tables. Existing extraStats has no placement, copy or activation semantics.

## Goals / Non-Goals

Model a documented subset of owned charms with verified active space and deterministic effects. Exclude arbitrary affix generation, cube storage optimization and speculative bonuses.

## Decisions

### Verify the board

Record table rows and independently observed placement and activation examples for the supported revision. Verify cell dimensions, footprint, uniqueness groups, weight capacity and eligibility independently. Do not assume vanilla dimensions or treat every inventory cell as active. If no rule can be established for a family, expose it as unsupported.

### Placement and effects

Store a grid profile, copy references with exact snapshots, integer anchors, locks and reserved cells. Derive occupancy from footprints on every edit. Provide select-and-place, keyboard move and touch controls. Compute activation centrally, then supply supported mods once before sheet and skill calculations. Keep manual extraStats visible separately. Expose itemized contributions and exclusions to comparison.

### Bounded search

Start with the legal current layout. Reserve locks and blocked cells first. Enumerate legal placements of remaining owned copies with deterministic ordering and an explicit work limit. Evaluate through the common engine with hero gear and hard points fixed. Report the best feasible layout found, work performed and truncation. Verify replay before one atomic Apply.

## Risks / Trade-offs

Combinatorial growth can freeze the editor. Use cancellable worker evaluation and retain a feasible baseline. A grid profile mismatch requires review before reactivation.

## Migration Plan

Older builds start without an active layout. Preserve legacy manual stats. Permit explicit linking of previously unresolved imported charms only after their copy and source mapping is verified.

# Design

## Context

src/upgrades.ts compares one slot at a time. It currently skips identical names and bases. Candidate generation in src/optimize.ts can still pin exact gear after locks are cleared. A planner request needs both exact baseline and independently replaceable candidates.

## Goals / Non-Goals

Find single-step improvements for the chosen primary using the current hard points. Exclude joint skill search, market feeds, inferred drop rates and automatic purchases.

## Decisions

### Candidate isolation

Add a planner worker operation using Service.upgrades. Resolve the exact baseline once. Release only the tested slot and its resource demand, generate alternatives without its exact pin, then validate complete replacements. Compare canonical exact values, base, fillers and copy identity. Re-evaluate each finalist with unchanged ranks, target, other slots, companion reservations when present and the existing attribute policy.

### Comparable results

Rank using unrounded objective gain with stable ties. Preserve current budget semantics, including unpriced exclusions and zero. Keep catalog wish-list results separate from attainable ones. Compute missing materials where known. Use exact replay payloads instead of parsing socket labels. Show before and after hit damage, applicable DPS, set losses, minimum margins and source assumptions. Explain unsupported timing and invalid baselines before search.

### Apply safety

Use the existing worker cancellation path and a token covering build, stash and search settings. Recheck identity and replay on Apply, commit a single edit and never mutate ownership. Keep preview, filters, price entry and dismissal outside Undo.

## Risks / Trade-offs

Bound candidate work with the existing result limit and timeouts. Report representative base searches honestly. Preserve price units supplied by the player.

## Migration Plan

Add optional exact fields to tool results. Retain legacy gear-name calls. No persisted recommendations or mandatory new build fields.

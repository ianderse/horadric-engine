# Design

## Context

src/optimize.ts resolves monster queries using several fallbacks and combines typical values, monster data and overrides. src/sim.ts handles immunity, sunder and reductions. Comparison currently copies individual target fields.

## Goals / Non-Goals

One named encounter at a time, including average enemy. Exclude packs, farming efficiency scores, drop estimates and unverified monster modifiers.

## Decisions

### Resolve once

Expose a local searchable projection of monstats with stable row ID, localized name and values per difficulty. Use explicit ID matching for planner selections. A unique legacy string can be resolved on review. Keep free-text CLI behavior compatible. Preserve missing, zero and negative resistance values distinctly.

### One encounter model

Represent difficulty, average or monster ID, all and elemental overrides, enemy category and sunder as one validated value mapped to existing request fields. Use one engine resolver for evaluation and preview. Show each element’s base, override and combat steps from simulation traces, including the unmodeled cases. Keep preset labels outside equality comparisons.

### Snapshot semantics

Use independent versioned preset records in the browser library. Apply a complete value by replacement, never by patching stale fields. Recompute difficulty penalties and quest allowance. Route comparison normalization through the same conversion without rewriting sources. Preserve unrelated objective, timing and character fields.

## Risks / Trade-offs

Changed tables may remove a row. Keep the ID readable and offer explicit reselection. Do not turn a missing target into an ordinary average result.

## Migration Plan

Read existing inline settings without requiring a preset. Persist selected values and stable IDs on edit. Reject incompatible future versions and keep previous JSON exports usable.

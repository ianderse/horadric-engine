# Design

## Context

The current optimizer models ten hero slots and class-specific restrictions. The local hireling table is a starting point for variants. A hero weapon rule or passive alone cannot establish a hireling rule.

## Goals / Non-Goals

Ship a verified subset with at least one complete hireling variant and one supported hero-affecting aura. Exclude autonomous companion gear search, combat AI, personal mercenary DPS and invented uptime averages.

## Decisions

### Separate actor

Build an evidence-backed variant registry keyed by stable hireling identifiers. Record level bounds, progression, legal slots, weapon families, requirements and innate effects for each supported variant. Validate equipment against hireling attributes. Reuse exact item decoding and socket context but never route companion stats directly into the hero sheet.

### Effects ledger

Track owner, source, recipient, level, activation assumption and stacking group. Resolve verified same-aura interactions before simulation. Apply eligible effects exactly once through shared modifiers. Display active and suppressed sources. Compare hero results with the same gear, ranks and target while temporarily switching companion effects off. Keep reservations fixed for this comparison.

### Joint inventory

Pass both loadouts through one Stock allocation, including recipes and fillers. Reserve the fixed hireling first for hero optimization and upgrades. Dismissal releases reservations in that hypothetical build only. Integrate companion selection, gear edits and dismissal into normal undo and comparison.

## Risks / Trade-offs

Variant data can disagree with observed mod rules. Gate each supported combination on fixtures. An unresolved interaction remains visible with no numerical claim.

## Migration Plan

Default older builds to no companion. Store a versioned optional companion snapshot. Reconcile previously imported unresolved hireling records only after explicit review.

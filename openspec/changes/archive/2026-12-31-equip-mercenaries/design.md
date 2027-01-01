# Design

## Context

The current editor selects a hireling but planner transport retains only an item ID and base per equipped slot. Hero-oriented item selection and a subtype hint cannot establish companion eligibility.

## Goals / Non-Goals

Deliver a manual loadout for evidenced variants. Exclude automatic mercenary optimization, combat AI and invented aura uptime.

## Decisions

### Separate wearers

Build an eligibility record in src/mercenary.ts keyed by revision, variant and level. Record sources for slot, weapon family, attributes and requirement adjustments. Offer all evidenced choices regardless of hero class. Explain unsupported combinations. Stage edits in a separate draft so switching a variant cannot erase prior equipment.

### One resource pool

Use shared exact-item validation in src/exact.ts and preserve rolls, fillers and optional private IDs through web/builddoc.js and src/planner.ts. Reserve explicit identities for both actors before assigning unbound copies. Prefer deterministic distinct matches and report ambiguity when outcomes differ. Use one fresh Stock transaction per trial including loose sockets and recipes.

### Recipient and stacking

Derive hero-facing effects from each candidate's actual equipment and active variant. Pass only evidenced contributions to simulation. Keep provenance on excluded sources. Re-evaluate a temporary comparison with contributions disabled while preserving item reservations. Commit accepted loadouts through normal history.

## Risks / Trade-offs

Legacy partial gear may lack a unique match. Keep it visible for repair. Use an independent fixture for any new supported rule and retain hero-only snapshots as a regression baseline.

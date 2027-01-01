# Spec Delta

## Purpose

Make a single swap explainable and cancelable before a player commits it.

## ADDED Requirements

### Requirement: Inspectable replacement

The planner SHALL show current and proposed exact copies, rolled values, socket order, set thresholds, timing, objective, price and shortages for the selected swap. Search MUST provide cancellation and release its worker.

#### Scenario: Set loss
- **WHEN** a glove upgrade breaks a two-piece bonus and crosses a timing threshold
- **THEN** the preview identifies both changes, shows before and after scores and preserves the current ranks

#### Scenario: Catalog deficit
- **WHEN** a catalog recipe requires a missing base or contested rune
- **THEN** the preview lists the precise shortfall after other slots and companion reservations and requires explicit ownership change before Apply

#### Scenario: Cancel and retry
- **WHEN** a player cancels a running search and immediately starts another
- **THEN** the old search relinquishes capacity, late responses cannot replace the new results and no build edit is recorded

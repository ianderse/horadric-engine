# Spec Delta

## Purpose

Players need a short list of worthwhile single swaps while preserving their chosen skills. Today the upgrade operation is available through the CLI and MCP.

## ADDED Requirements

### Requirement: Exact baseline

The planner SHALL evaluate one replacement at a time against the active exact loadout, hard ranks, target and objective. It MUST preserve all other equipment and exclude locked slots, fixed IAS hands and infeasible results.

#### Scenario: Same base
- **WHEN** a second owned ring with the same name and base has a better modeled damage roll
- **THEN** the distinct copy is evaluated while the other ring stays unchanged

#### Scenario: Minimum broken
- **WHEN** the strongest damage option falls below the requested resistance floor
- **THEN** it is excluded and the player can see the constraint responsible

### Requirement: Attainability and ranking

Players SHALL filter by slot, owned copies, possible crafts or catalog and optional price ceiling. Results MUST identify source, cost, missing resources, exact replacement, absolute and relative improvement where defined, sheet changes, set thresholds and timing.

#### Scenario: Budget zero
- **WHEN** free, unpriced and positive-price options exist under a zero ceiling
- **THEN** only explicitly free options remain

#### Scenario: Zero baseline
- **WHEN** a candidate improves a zero baseline
- **THEN** the absolute gain is shown with no numerical percentage

#### Scenario: No gains
- **WHEN** no tested option improves the objective
- **THEN** the view states that no improvement was found within the tested scope

### Requirement: Reversible replacement

The planner SHALL preview the exact swap, invalidate stale results, and apply a reproducible legal option as one undoable edit. Catalog-only options MUST require an explicit change of ownership mode before application to a restricted build.

#### Scenario: Apply
- **WHEN** the player accepts an available upgrade and undoes it
- **THEN** the preview matches evaluation and Undo restores every original socket, roll and rank

#### Scenario: Stale response
- **WHEN** the player changes target or stash revision during search
- **THEN** the prior result cannot be applied to the changed inputs

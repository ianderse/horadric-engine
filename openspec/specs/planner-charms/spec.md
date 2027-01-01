# planner-charms Specification

## Purpose

The current extraStats field cannot show whether the charms behind those bonuses fit, belong to the player or satisfy Reimagined rules.

## Requirements

### Requirement: Charm layout

The planner SHALL show verified Reimagined charm space, footprints, occupied and reserved cells, placement locks and activation limits. Players MUST be able to place, move and remove individual copies by keyboard and touch.

#### Scenario: Collision
- **WHEN** a charm overlaps another copy, a reserved cell or an outside edge
- **THEN** the move fails with a reason and preserves the previous layout

#### Scenario: Ownership
- **WHEN** a player tries to place one owned charm twice
- **THEN** the second placement is blocked even in a different region

### Requirement: Auditable effects

Evaluation SHALL distinguish carried, active and unsupported charms. It MUST enforce evidenced uniqueness, weight and activation rules and apply each supported effect once. Unknown rules MUST be disclosed and excluded from scoring.

#### Scenario: Inactive charm
- **WHEN** an otherwise supported charm is moved outside the verified active area
- **THEN** its contribution disappears and returning it restores the same score

#### Scenario: Unknown property
- **WHEN** a charm includes an unmodeled property
- **THEN** the detail view identifies the omission and never invents a bonus

#### Scenario: Legacy bonuses
- **WHEN** a player adds charms to a build with manual extra stats
- **THEN** the planner flags possible overlap and leaves manual values unchanged unless explicitly edited

### Requirement: Bounded charm search

A separate search SHALL consider legal layouts of available charm copies, preserve reserved cells, locks, hard ranks and gear, honor existing minimums and show its search limits. Apply MUST replay the chosen layout as one reversible edit.

#### Scenario: Tradeoff
- **WHEN** a stronger charm displaces required resistance or violates a locked cell
- **THEN** the planner rejects the layout and retains the legal baseline

#### Scenario: Replay
- **WHEN** the player applies an improved layout, undoes it, redoes it and reloads
- **THEN** Undo restores the prior grid and both Redo and reload reproduce the accepted preview

#### Scenario: Stale layout
- **WHEN** a charm is removed from the stash before Apply
- **THEN** the proposal is invalidated without changing the grid

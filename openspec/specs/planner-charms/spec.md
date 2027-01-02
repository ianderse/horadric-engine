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

### Requirement: Charm copy lifecycle

Players SHALL create, inspect, edit and remove small, large and grand charm copies from Stash without editing JSON. Each copy MUST retain its identity, base, footprint and declared properties through backup and restore.

#### Scenario: Two identical bases
- **WHEN** a player creates two small charms and edits one value
- **THEN** only that copy changes and both remain distinguishable in Stash and the placement picker after reload

#### Scenario: Deleted binding
- **WHEN** a saved build refers to a removed or changed copy
- **THEN** the layout shows the affected placement and excludes its unresolved effects until the player explicitly repairs or removes it

### Requirement: Evidence for active cells

The planner MUST derive board bounds, occupied cells and effect eligibility from local evidence. A document cannot certify its own activation rules. The sheet SHALL explain each counted or excluded property and any overlap with manual bonuses.

#### Scenario: Unverified layout
- **WHEN** a restored layout claims verification or uses a larger grid than the local profile allows
- **THEN** the claim grants no bonus, invalid geometry is rejected and unsupported activation remains visible

#### Scenario: Partial support
- **WHEN** a charm in a verified active cell has one modeled property and one unknown property
- **THEN** the supported value contributes once, the omitted property is named and manual stats remain unchanged

#### Scenario: Mismatched footprint
- **WHEN** a placement references a grand charm using a small charm code
- **THEN** validation rejects it before inspection, search or Apply can use it

### Requirement: Editable layout and search review

Players SHALL reserve and release cells, move or remove a whole charm from any occupied cell, lock placements and review proposed changes before Apply. Search MUST preserve all fixed inputs and report the objective, feasibility and search limits.

#### Scenario: Occupied tail
- **WHEN** a keyboard or touch user selects the bottom cell of a grand charm and moves it over a reservation
- **THEN** the editor identifies the conflict and preserves the original three cells

#### Scenario: No proven improvement
- **WHEN** no active bonus is supported or every candidate fails a minimum
- **THEN** the current layout remains intact and the planner explains why no improvement is available. The player can still apply a valid manual arrangement

#### Scenario: Interrupted proposal
- **WHEN** the player cancels, edits the board or changes stock during a search
- **THEN** late results cannot alter the grid or history and a new search uses the latest state

# Spec Delta

## Purpose

Manage owned charm copies from an empty browser library and audit each contribution.

## ADDED Requirements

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

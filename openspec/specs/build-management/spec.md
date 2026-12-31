# build-management Specification

## Purpose

Players should be able to close the planner mid-experiment, return to their exact draft and try alternatives without losing a favorite build.

## Requirements

### Requirement: Local recovery

The planner SHALL autosave committed edits, restore the last active draft after reopening and distinguish pending, saved and failed writes. Stored drafts MUST be re-evaluated using current tables.

#### Scenario: Incomplete draft
- **WHEN** a player removes Fire Bolt from a Fire Ball build, waits for Saved and reloads
- **THEN** the missing prerequisite remains editable, the warning returns and no previous damage is shown

#### Scenario: Interrupted write
- **WHEN** a write fails or the app closes during a save
- **THEN** the next open yields a complete previous or new record, never a partial document or an automatic overwrite with the example

#### Scenario: Concurrent edits
- **WHEN** two tabs edit the same stored revision and one commits first
- **THEN** the stale writer preserves both the committed record and its unsaved draft and offers recovery

### Requirement: Independent named builds

Players SHALL be able to name, list, open, rename, duplicate and delete entries by stable identity. Destructive replacement or deletion MUST be explicit.

#### Scenario: Divergent copies
- **WHEN** a player duplicates a named build, edits its ranks and opens the original
- **THEN** the original ranks, equipment and priorities are unchanged

#### Scenario: Delete safely
- **WHEN** the player cancels deletion and later confirms deletion of the active entry
- **THEN** cancel changes nothing, confirmation removes only that entry and late saves cannot recreate it

#### Scenario: Switch during search
- **WHEN** the player changes builds before an old optimization or inspection completes
- **THEN** only results for the newly active revision can be displayed or applied

### Requirement: Portable documents

Export SHALL produce a single versioned JSON build. Import SHALL validate it and create a new identity without replacing existing entries.

#### Scenario: Round trip
- **WHEN** a build with locked empty offhand, Teleport minimum, exact sockets and explicit empty inventory is exported and imported
- **THEN** all inputs match and the two builds evaluate identically against the same revision

#### Scenario: Bad input
- **WHEN** a malformed, oversized or future-version file is selected
- **THEN** an actionable error appears and neither the library nor the active draft changes

#### Scenario: Table drift
- **WHEN** a valid document references an unavailable item
- **THEN** the player can recover the original data and see which reference needs repair without silent substitution

### Requirement: Undo and redo

The active build SHALL support at least 20 committed edits of session history. Undo and Redo SHALL persist the restored state without recording themselves as new edits.

#### Scenario: Apply as one step
- **WHEN** a player applies gear and rank changes together, undoes and redoes
- **THEN** each step restores a complete matching draft and Apply is a single history entry

#### Scenario: History boundaries
- **WHEN** a player undoes a change and commits a different edit
- **THEN** redo is cleared, while tab selection, inspection, canceled searches and discarded previews consume no history

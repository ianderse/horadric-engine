# planner-item-details Specification

## Purpose

Players need to model the exact item they own and understand which rolls, fillers and set thresholds explain the change to their character.

## Requirements

### Requirement: Accessible item inspection

Players SHALL be able to inspect item name, kind, base, requirements, roll assumptions, current and possible values, socket sources, recipe order, set effects and modeling caveats without committing an edit.

#### Scenario: Desktop and touch
- **WHEN** a player hovers, focuses or taps a slot or search result
- **THEN** the same detail is available by keyboard and touch, can be dismissed and does not change the draft

#### Scenario: Fixed properties
- **WHEN** a player inspects Magefist
- **THEN** the fire damage endpoints remain a damage range, fixed cast rate stays fixed and only supported rolled properties offer controls

### Requirement: Independent rolls

Each equipped copy SHALL retain its own validated overrides, fall back to global roll settings for unspecified values and provide reset. A committed change MUST replay through the engine and persist as one undoable edit.

#### Scenario: Two rings
- **WHEN** two Rings of Engagement have their life rolls set to 10 and 20 respectively
- **THEN** both slots keep distinct values across reload and comparison, and resetting one leaves the other intact

#### Scenario: Rejected value
- **WHEN** a caller sets the life roll above its table maximum or overrides a fixed property
- **THEN** the service rejects the candidate and the original item and catalog are unchanged

#### Scenario: Locked configuration
- **WHEN** an optimization keeps a locked item with custom rolls and fillers
- **THEN** the replay and applied result retain every configured value

### Requirement: Individual sockets

The planner SHALL support independent filler and empty positions for each native socket and validate all selections and resource counts before application.

#### Scenario: Mixed sockets
- **WHEN** Spirit Forge has one Ort and one empty socket, then receives a different legal rune in the second socket
- **THEN** each filler contributes once in armor context and both positions survive export and re-import

#### Scenario: Shared inventory
- **WHEN** one available Ort is already consumed by a planned Lore recipe
- **THEN** using that same rune in another socket is rejected with a shortage

#### Scenario: Legacy input
- **WHEN** an older document contains one filler for a two-socket item
- **THEN** the migrated configuration evaluates identically with both positions filled

#### Scenario: Recipe protection
- **WHEN** a player inspects a completed runeword
- **THEN** the ordered runes are shown as fixed and no socket can be replaced independently

### Requirement: Set and swap preview

An item preview SHALL show active and next set thresholds and resulting sheet, skill level and damage changes using the entire candidate build, without persisting intermediate edits.

#### Scenario: Threshold lost
- **WHEN** a proposed swap removes a distinct Sigon piece required for an active bonus
- **THEN** the lost bonus and resulting stat changes appear before Equip and cancel restores the original view

#### Scenario: Partial draft
- **WHEN** a proposed item cannot be evaluated with the current skill
- **THEN** the item details remain readable and the unavailable numerical comparison has an explanation

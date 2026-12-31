# Spec Delta

## Purpose

Choosing a monster by free text and entering resistance JSON makes it difficult to tell what an optimization assumes.

## ADDED Requirements

### Requirement: Identifiable opponents

The planner SHALL offer a searchable monster picker with stable identifiers, difficulty-specific table values and an explicit average-enemy option. Ambiguous or obsolete references MUST remain visible for repair.

#### Scenario: Duplicate names
- **WHEN** two table rows share a localized name
- **THEN** both show distinguishing information and the chosen ID survives export and reload

#### Scenario: Missing monster
- **WHEN** a preset refers to an absent row
- **THEN** calculation explains the missing target without silently falling back to average

### Requirement: Resistance explanation

The planner SHALL expose enemy type, sunder and per-element overrides, distinguish blanks from zero and show how the engine derives final resistances and immunity for each modeled damage component.

#### Scenario: Override precedence
- **WHEN** a player sets all resistances to 40 and fire to zero
- **THEN** fire starts at zero and clearing the fire override restores 40 before combat modifiers

#### Scenario: Immunity
- **WHEN** a component remains immune under current assumptions
- **THEN** the breakdown explains its zero contribution and recomputes when sunder changes

### Requirement: Reusable farming encounters

Players SHALL save, rename, duplicate and delete local single-target presets. Applying a preset MUST copy its complete target context as one undoable edit and comparison normalization MUST leave saved records untouched.

#### Scenario: No leftover overrides
- **WHEN** a named monster preset without overrides replaces an undead target with custom cold resistance
- **THEN** obsolete enemy type and overrides are cleared and Undo restores them

#### Scenario: Independent builds
- **WHEN** a preset is changed after two builds use it
- **THEN** both builds retain their prior assumptions until explicitly updated

#### Scenario: Difficulty change
- **WHEN** a preset alters quest credit and makes the current allocation invalid
- **THEN** the deficit is displayed without reallocating ranks or leaving a stale score

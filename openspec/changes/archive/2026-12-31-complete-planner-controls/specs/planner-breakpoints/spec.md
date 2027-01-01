# Spec Delta

## Purpose

Explain attack and recovery tier changes while preserving a stable manual editor.

## ADDED Requirements

### Requirement: Complete speed controls

The sheet SHALL display all applicable thresholds, source, current tier, next gap and terminal tier. Players MUST be able to edit or remove a single row, preview speed temporarily and compare tier changes across builds.

#### Scenario: Cast threshold
- **WHEN** a player previews 104 then 105 FCR for Fire Ball using the built-in estimate
- **THEN** the view reports nine then eight frames and a 12.5% increase at equal damage without editing the build

#### Scenario: Recovery comparison
- **WHEN** two otherwise identical builds cross a measured recovery threshold
- **THEN** comparison identifies the changed FHR tier and frames while outgoing DPS remains equal

#### Scenario: Invalid edit
- **WHEN** removing a row leaves an invalid first threshold
- **THEN** the editor identifies the row and retains the saved profile

#### Scenario: Stable controls
- **WHEN** a phone or desktop user changes hard points repeatedly across a displayed damage-width boundary
- **THEN** rank buttons and scroll position remain fixed throughout recalculation in both scoring modes

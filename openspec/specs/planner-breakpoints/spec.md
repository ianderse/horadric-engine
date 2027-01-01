# planner-breakpoints Specification

## Purpose

Players need to know how much speed will actually shorten their next cast, attack or recovery animation.

## Requirements

### Requirement: Visible timing tiers

The planner SHALL display applicable FCR, IAS and FHR profiles with source, current stat, active threshold, frames, next threshold and gap. It MUST label estimates, unsupported combinations and final tiers.

#### Scenario: Fire Ball
- **WHEN** a Sorceress previews 104 then 105 FCR using the existing estimate
- **THEN** the view shows nine then eight frames and a 12.5% DPS gain at equal damage and hit assumptions

#### Scenario: Last tier
- **WHEN** the listed maximum threshold is reached
- **THEN** the next threshold is explicitly unavailable and no further speedup is extrapolated

#### Scenario: Missing evidence
- **WHEN** a class lacks supported recovery data
- **THEN** the raw FHR remains readable and a measured recovery profile can be supplied

### Requirement: Profile editing

Players SHALL edit validated measured profiles, including cycle hits and probability for attacks. IAS profiles MUST bind to the exact hand configuration. Recovery frames MUST never multiply outgoing DPS.

#### Scenario: Changed weapon
- **WHEN** a measured IAS profile was recorded with different hands
- **THEN** the player must confirm applicable timing before the profile can drive optimization

#### Scenario: Invalid rows
- **WHEN** thresholds repeat, start above zero or frames fail to decrease
- **THEN** the editor identifies the row and preserves the prior valid profile

#### Scenario: Recovery only
- **WHEN** an FHR threshold is crossed without other stat changes
- **THEN** recovery frames change and the outgoing score stays identical

### Requirement: Temporary exploration

The planner SHALL offer a non-mutating speed preview and allow an explicit minimum stat to be committed separately. Derived tier changes MUST agree across evaluation, optimization and comparison.

#### Scenario: Preview then cancel
- **WHEN** a player moves a preview slider across a breakpoint and closes it
- **THEN** no stats, points, minimums, gear, undo history or saved revisions change

#### Scenario: Reach next tier
- **WHEN** a player at 104 FCR sets the next tier as a minimum
- **THEN** the optimizer requires 105 total FCR and never adds a free point of speed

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

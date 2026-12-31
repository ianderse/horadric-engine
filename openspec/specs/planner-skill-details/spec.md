# planner-skill-details Specification

## Purpose

Players should be able to inspect a skill, see how it affects their primary attack and decide where to spend the next hard point without disturbing their build.

## Requirements

### Requirement: Skill reference

The planner SHALL expose a readable description when available, unlock level, rank limits, hard ranks, bonuses, effective ranks and prerequisites for every class. It SHALL support keyboard and touch inspection without altering the primary.

#### Scenario: Multiline description
- **WHEN** a player selects Fire Ball at revision f47a440
- **THEN** the description preserves the source sentence order and is shown once without formatting codes

#### Scenario: Missing description
- **WHEN** no usable translation exists for a skill
- **THEN** its name and available mechanics remain visible with a clear unavailable label

### Requirement: Synergy navigation

The planner SHALL distinguish prerequisite and synergy relationships, show direction and current investment, and let players inspect linked skills without spending points.

#### Scenario: Fire Bolt to Fire Ball
- **WHEN** the player follows the Fire Bolt synergy from Fire Ball
- **THEN** the new selection explains its benefit to Fire Ball while the primary skill, hard points and saved document remain unchanged

#### Scenario: Unmodeled relationship
- **WHEN** an unsupported formula prevents resolving a relationship
- **THEN** the planner identifies the limitation without inventing a percentage or claiming complete coverage

### Requirement: Next hard point

The planner SHALL compare the existing primary against a copy with one legal extra rank in the selected skill. It MUST display absolute and relative changes where defined and the remaining budget without mutating the original.

#### Scenario: One Fire Bolt rank
- **WHEN** a level 30 Normal Sorceress with empty equipment, zero target resistances and one point each in Fire Ball and Fire Bolt previews a second Fire Bolt point
- **THEN** Fire Ball damage per hit moves from 11.2 to 12.4 at f47a440, a gain of 1.2, and the 31 free points would become 30

#### Scenario: Blocked investment
- **WHEN** the selected skill is capped, locked by level, missing a prerequisite or has no points available
- **THEN** the blocker is shown and the planner spends no points or substitutes an alternative

#### Scenario: Unrelated utility
- **WHEN** a legal utility rank has no modeled primary damage effect
- **THEN** the preview reports zero modeled change without claiming the skill has no benefit

#### Scenario: Rapid editing
- **WHEN** the player changes rank, selection, target or active build while an older preview is pending
- **THEN** only the latest result is shown and the stepper stays stationary through valid repeated clicks

### Requirement: Damage reconciliation

The explanation SHALL reconcile the primary's per-element expected damage to the existing displayed total within its rounding precision and identify modeled and omitted effects.

#### Scenario: Pierce and mastery
- **WHEN** the Fire Ball reference build in test/reference.test.ts is inspected
- **THEN** the trace accounts for synergy, mastery and pierce and reproduces 12.0 per hit using unrounded values

#### Scenario: Weapon and summon references
- **WHEN** the Zeal and Raven reference builds are inspected separately
- **THEN** the weapon critical effect and the flock multiplier each appear once and reconcile to 23.0 and 50.4 respectively

#### Scenario: DPS or unsupported damage
- **WHEN** the selected objective has measured timing, unsupported timing or an immune component
- **THEN** the view separates per-hit arithmetic from timing and explicitly explains unavailable or zero components

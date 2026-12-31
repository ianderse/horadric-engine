# Spec Delta

## Purpose

Players need to see how a companion and its equipment change the hero’s results without spending the same gear twice.

## ADDED Requirements

### Requirement: Supported companions

The planner SHALL allow no companion or one supported hireling variant with level, exact gear and visible requirements. It MUST enforce verified hireling-specific eligibility, level, attributes and slot rules separately from hero rules.

#### Scenario: Wrong weapon
- **WHEN** the chosen weapon violates a documented hireling restriction
- **THEN** the planner identifies the restriction and preserves the previous equipment

#### Scenario: Variant switch
- **WHEN** a new variant cannot wear an equipped item
- **THEN** the planner previews the conflict and cancellation retains all prior choices

### Requirement: Shared supply

Hero and hireling SHALL consume one combined pool of copies, bases and runes. Hero optimization and upgrade searches MUST reserve fixed companion gear and avoid spending the same resources again.

#### Scenario: Single copy
- **WHEN** one owned item is equipped by the companion
- **THEN** it cannot also appear on the hero without a second available copy

#### Scenario: Competing crafts
- **WHEN** the hero and companion recipes need the last available rune
- **THEN** the shared deficit is identified and no impossible result can be applied

### Requirement: Hero effects

The planner SHALL show sourced, verified hero bonuses separately from mercenary-only stats. Unknown stacking or uptime MUST be marked unresolved. A temporary with-and-without view MUST retain identical hero inputs.

#### Scenario: Local property
- **WHEN** an item raises only the mercenary’s resistance
- **THEN** the hero’s resistance is unchanged

#### Scenario: Aura overlap
- **WHEN** two sources provide the same aura
- **THEN** the evidenced rule is applied once or the ambiguous combination is explicitly excluded

#### Scenario: Dismissal
- **WHEN** the player dismisses the mercenary and undoes it
- **THEN** gear reservations and verified effects disappear and return together, and saved builds reproduce the selected state

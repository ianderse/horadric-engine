# planner-mercenary Specification

## Purpose

Players need to see how a companion and its equipment change the hero’s results without spending the same gear twice.

## Requirements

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

### Requirement: Companion equipment transaction

The companion editor SHALL stage variant, level, weapon, helm and armor as one decision. It MUST expose compatible bases, exact rolls, socket positions, requirements and removal for each supported slot. Unsupported rules MUST be identified before Apply.

#### Scenario: Separate actors
- **WHEN** the hero can equip an item but the selected hireling lacks the required strength
- **THEN** the editor displays required and available strength for the hireling and preserves the prior gear

#### Scenario: Changing a variant
- **WHEN** changing level or variant invalidates a staged item
- **THEN** the editor lists affected slots and permits explicit removal or cancellation without silently discarding gear

#### Scenario: Reopen
- **WHEN** a player accepts two occupied slots and one empty slot, then reopens the build
- **THEN** the same variant, level, exact rolls, fillers and empty slot survive export, import and reload

### Requirement: Joint ownership across actors

All restricted calculations SHALL reserve each actor’s actual copy and loose ingredients together. An unequipped or dismissed item MUST become available without mutating the stash.

#### Scenario: Distinct copies
- **WHEN** the hero and companion wear two copies of the same item with different rolls
- **THEN** each uses the selected copy and assigning either identity twice fails with a slot-specific reason

#### Scenario: Shared recipe
- **WHEN** a companion craft and a hero socket both need the final loose Ort
- **THEN** inspection, optimization and upgrade preview agree on the deficit and an already installed Ort has no loose cost

### Requirement: Companion contribution review

A temporary effects comparison SHALL hold equipment, stock reservations, skills and target constant. Every hero effect MUST identify its source, recipient, level and stacking decision. Unverified contributions MUST remain excluded.

#### Scenario: Duplicate aura
- **WHEN** a hero item and hireling supply an aura whose interaction is unverified
- **THEN** the disputed bonus is excluded with an explanation and the sources remain visible

#### Scenario: Temporary toggle
- **WHEN** a player toggles effects, closes the comparison and reloads
- **THEN** the original build, revision, ownership and history remain unchanged and companion-only stats never appear on the hero

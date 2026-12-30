# inventory-aware-optimization Specification

## Purpose

Players need builds they can equip or assemble using only the copies, socketed bases and runes they actually have.

## Requirements

### Requirement: Owned equipment

The optimizer SHALL respect copy counts, exact runeword bases and locks and distinguish omitted and empty inventories.

#### Scenario: Single ring
- **WHEN** only one ring is listed
- **THEN** at most one slot uses it

#### Scenario: Unavailable lock
- **WHEN** a locked item is unavailable
- **THEN** the tool explains the failure

### Requirement: Shared crafting resources

Each recipe SHALL consume one matching socketed base and every required rune without double spending.

#### Scenario: Contested rune
- **WHEN** two locked recipes require the same single rune
- **THEN** the request fails until sufficient copies exist

#### Scenario: Craft report
- **WHEN** the selected loadout requires crafting
- **THEN** the result identifies the base and runes used

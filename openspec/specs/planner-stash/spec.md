# planner-stash Specification

## Purpose

Players currently type inventory JSON to answer a simple question. What can I equip or craft with what I own?

## Requirements

### Requirement: Owned copies

The planner SHALL provide searchable, keyboard and touch accessible controls to add, inspect, edit and remove unique and set copies, finished runewords on exact bases, loose runes and bases with socket counts. Counts MUST be nonnegative integers.

#### Scenario: Two rings
- **WHEN** the player saves Rings of Engagement with 10 and 20 life and reloads
- **THEN** both copies remain identifiable and changing one leaves the other intact

#### Scenario: Invalid base
- **WHEN** a base has more sockets than its table allows
- **THEN** the entry is rejected without changing stock

### Requirement: Craft availability

Craft previews and optimization SHALL account for all copies, bases, socket contents, locks and recipe quantities together. Planning MUST leave the stash unchanged.

#### Scenario: Shared rune
- **WHEN** one loose Ort is assigned to Spirit Forge and Lore needs that same Ort
- **THEN** the preview identifies one missing Ort and cannot recommend that craft

#### Scenario: Finished item
- **WHEN** an owned Lore is selected
- **THEN** the finished copy is reserved without spending its recipe again

### Requirement: Build restrictions

Each build SHALL independently select unrestricted, existing private inventory or shared stash mode. Search and Apply MUST use a consistent revision and preserve unresolved equipment.

#### Scenario: Empty stash
- **WHEN** shared mode is enabled with no items
- **THEN** no gear is supplied and unavailable locks are explained

#### Scenario: Changed stock
- **WHEN** another tab removes a copy after Optimize
- **THEN** Apply requires a fresh preview and both drafts retain their equipment

### Requirement: Portable backup

The planner SHALL export a separate versioned stash backup and preview replacement before committing it atomically. It MUST preserve the previous revision on cancellation, conflict or failure.

#### Scenario: Restore
- **WHEN** the player restores a valid backup twice
- **THEN** counts equal the backup after each restore and saved builds are unchanged

#### Scenario: Broken backup
- **WHEN** a duplicate copy ID or invalid count occurs late in the file
- **THEN** the entire restore fails with a location and no partial changes

### Requirement: Reviewable replacement

Restore SHALL show copies added, removed and changed, rune and base count changes, and affected saved bindings before confirmation. It MUST validate the complete backup against local tables and the revision reviewed.

#### Scenario: Same count
- **WHEN** a backup replaces one rolled copy with another while keeping the total count
- **THEN** the preview identifies both identities and the affected build without changing it

#### Scenario: Conflict
- **WHEN** another tab saves during review
- **THEN** confirmation fails without partial replacement and reopening review computes fresh differences

#### Scenario: Repeat restore
- **WHEN** a player confirms the same backup twice
- **THEN** copy IDs and quantities remain identical and no saved equipment is rewritten

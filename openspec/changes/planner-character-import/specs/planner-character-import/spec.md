# Spec Delta

## Purpose

An offline Reimagined character should be a starting point for an experiment without retyping gear and hard points or risking the original save.

## ADDED Requirements

### Requirement: Local read-only input

The planner SHALL accept a manually selected offline D2R Reimagined .d2s in a verified format. It MUST parse locally, never request write access, transmit or retain the binary, inspect adjacent files or contact a game account.

#### Scenario: Supported character
- **WHEN** a verified Reimagined fixture is selected
- **THEN** the preview identifies format, class and level without modifying the file, active draft or stash

#### Scenario: Unsafe input
- **WHEN** the file exceeds 4 MiB, is truncated, fails a required integrity check or has an unsupported layout
- **THEN** the planner stops with a specific reason, writes nothing and remains usable

### Requirement: Faithful character preview

Preview SHALL distinguish decoded facts, proposed planner defaults and omissions. It MUST show class, level, hard ranks, unspent points, quest credit, attributes and the selected weapon set where verified. The player SHALL choose a primary or leave it unset.

#### Scenario: Gear bonuses
- **WHEN** a recorded Fire Ball hard rank of 12 has a gear bonus of three
- **THEN** the draft receives 12 hard points and recalculates bonuses from mapped gear

#### Scenario: Character above planner level cap
- **WHEN** a verified level 100 character exceeds the level 99 planner limit
- **THEN** the report preserves level 100 and every decoded hard rank, offers cancellation or an explicit level 99 projection, and leaves overspending visible for manual repair without automatic trimming

#### Scenario: Partial rewards
- **WHEN** earned rewards cannot be represented by the planner quest toggle
- **THEN** the preview shows the discrepancy, requires an explicit assumption or unresolved draft and avoids claiming an exact match

### Requirement: Item mapping

The importer SHALL preserve supported equipped items, bases, rolled values and ordered socket contents. It MUST list unmapped locations, effects and items with reasons and prevent a partial model from being presented as exact.

#### Scenario: Mixed equipment
- **WHEN** a verified fixture includes two different ring rolls, filled sockets and an unsupported rare
- **THEN** both rings and socket positions survive reload, the rare remains unresolved and no substitute is equipped

#### Scenario: Unknown boundary
- **WHEN** an unrecognized property makes the next item boundary uncertain
- **THEN** decoding stops safely without treating following bytes as verified items

### Requirement: Reviewed import

Confirmation SHALL create a new build and optionally add only selected verified possessions to the stash in a single durable operation. Repeated submissions MUST avoid silent duplicate ownership. Cancel, stale revisions, failed writes and existing save conflicts MUST preserve prior state.

#### Scenario: Build only
- **WHEN** the player confirms without selecting stash transfer
- **THEN** a new editable record appears and existing records and quantities remain unchanged

#### Scenario: Repeat import
- **WHEN** the same file is selected again after a successful transfer
- **THEN** the importer identifies the prior transfer and defaults to adding no duplicate copies or rune quantities

#### Scenario: Interrupted commit
- **WHEN** storage fails while adding selected copies
- **THEN** reopening shows either the complete import or the complete prior state

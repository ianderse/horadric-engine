# planner-character-url-import Specification

## Purpose

Import a public d2r-reimagined.com character into a new planner build from a pasted URL, mapping the site's parsed save onto local table identities and reporting every field that cannot be represented instead of guessing.

## Requirements

### Requirement: Accept a character URL or id

The system SHALL accept a pasted `https://www.d2r-reimagined.com/characters/<id>` URL or a bare character id (with or without dashes) and resolve it to the character's parsed save. Inputs that are not a d2r-reimagined.com character URL or a 32-hex-character id SHALL be rejected with a clear error before any network request.

#### Scenario: Pasting the example URL
- **WHEN** the player pastes `https://www.d2r-reimagined.com/characters/6b5316a681fc404abf94f2bda90e269d`
- **THEN** the system fetches that character's parsed save and shows an import report naming the character

#### Scenario: Bare id with dashes
- **WHEN** the player pastes `6b5316a6-81fc-404a-bf94-f2bda90e269d`
- **THEN** the system resolves the same character as the undashed form

#### Scenario: Wrong site or malformed id
- **WHEN** the player pastes a URL from another site or an id that is not 32 hex characters
- **THEN** the system shows an error, makes no network request, and leaves the current build untouched

### Requirement: Import character identity and skill ranks

The imported build SHALL use the character's class and level, the character's name as the build name, and every skill rank with points greater than zero mapped by numeric skill id to the local skill name. Skills with zero points SHALL not appear in the imported ranks.

#### Scenario: Example character import
- **WHEN** the example Druid at level 100 is imported
- **THEN** the build is a level 100 Druid named after the character, with ranks only for skills that have points (for example Summon Spirit Wolf at 25)

#### Scenario: Unknown skill id
- **WHEN** the save contains a skill id with no matching local skill
- **THEN** the import report lists the unknown id as skipped and the build imports without it

### Requirement: Import equipped gear as exact equipment

Each equipped item SHALL be placed in the slot corresponding to its body location, identified by local table identity: unique and set items by their numeric table id, runewords by their socketed rune sequence matched against the runeword table, and socket contents (runes and gems) as per-socket fillers in socket order. The primary skill SHALL be the highest-ranked non-passive, non-aura skill in the imported ranks, or left unset when no such skill exists.

#### Scenario: Unique and set gear
- **WHEN** the character wears a unique ring identified by table id 1370
- **THEN** the build equips `unique:Jordan's Sigil` on the corresponding ring slot

#### Scenario: Runeword by rune sequence
- **WHEN** the character wears a Normal flail socketed with a rune sequence matching a runeword
- **THEN** the build equips that runeword on the weapon slot, identified by the rune sequence rather than any site-specific runeword number

#### Scenario: Socketed unique
- **WHEN** the character wears a socketed unique with two gems in order
- **THEN** the build equips the item with both fillers in the same order

#### Scenario: Unrecognized equipped item
- **WHEN** an equipped item is rare, magic, or otherwise not identifiable by table id or rune sequence
- **THEN** the slot is left empty, the report names the item and slot as skipped, and the rest of the import proceeds

### Requirement: Import stored holdings as inventory

Stored (non-equipped) unique, set, and runeword items SHALL be added to the imported build's inventory by name, and stored runes SHALL be added to the inventory rune list. Stored magic, rare, charm, and gem items SHALL be reported as not imported, since the planner does not model them.

#### Scenario: Stash holdings
- **WHEN** the character's inventory holds a stored unique and two loose runes
- **THEN** the imported build's inventory lists the unique by name and both runes

### Requirement: Show an import report before committing

Importing SHALL show a report listing imported fields, skipped items with reasons, and unmapped data (attribute points, difficulty, mercenary gear, weapon-switch state) before creating the build. Confirming the report creates a new build through the normal saved-build path; cancelling creates nothing and leaves the current build untouched.

#### Scenario: Report then confirm
- **WHEN** the player confirms the import report
- **THEN** a new build appears in the library with the imported draft and becomes active

#### Scenario: Cancel
- **WHEN** the player cancels the import report
- **THEN** no build is created and the previously active build is unchanged

### Requirement: Fail safely on unavailable characters

Private, deleted, or unreachable characters SHALL produce a clear error and create no build. A slow or failing fetch SHALL time out rather than hang the planner.

#### Scenario: Private character
- **WHEN** the id belongs to a private or deleted character
- **THEN** the system reports that the character is unavailable and creates nothing

#### Scenario: Network failure
- **WHEN** the character API cannot be reached
- **THEN** the system reports a fetch failure and creates nothing

### Requirement: Do not modify the source character

Importing SHALL be read-only toward the website: it SHALL only read public character data and SHALL never write to, authenticate with, or otherwise modify the source account or character.

#### Scenario: Import is read-only
- **WHEN** any import runs
- **THEN** the only website request is a read of the character's parsed save

# item-possession-identity Specification

## Purpose

Name possessions across saves without a persistent item id: cells
are namespaced by container, fingerprints are hard constraints, and
ambiguous copies are reported as ambiguous instead of guessed.

## ADDED Requirements

### Requirement: Cells are namespaced by container

A possession key SHALL include the save format's panel, location,
equipped slot or grid position, and parent for socketed children.
Identical coordinates in different containers SHALL produce
different keys.

#### Scenario: Same coordinates, different containers
- **WHEN** an item sits at inventory (3,1) and an identical item sits at stash (3,1)
- **THEN** their possession keys differ

#### Scenario: Socketed child keys by parent
- **WHEN** a rune is socketed in an equipped weapon
- **THEN** its key names the parent's cell, not a grid position

### Requirement: Fingerprint is a hard constraint

Two possessions SHALL match only when their fingerprints (item id,
base, exact rolls, socket contents) agree. A changed fingerprint
SHALL be reported as removal plus addition, never as a move.

#### Scenario: Item moved between cells
- **WHEN** an item moves from inventory to stash with identical content
- **THEN** it matches as `strong`, not as removed plus added

#### Scenario: Item re-rolled in place
- **WHEN** the same cell holds an item with different rolls
- **THEN** the old possession is removed and the new one added

### Requirement: Ambiguity is reported, never guessed

When two or more assignments achieve the minimum cost, the matcher
SHALL report every involved possession as `ambiguous` with the
candidate set. No possession SHALL be matched to two after-items.

#### Scenario: Equidistant identical copies
- **WHEN** two identical charms move to cells equidistant from their origins
- **THEN** both matches are `ambiguous` with both candidates

### Requirement: Planner-authored moves are authoritative

A ledger of planner-authored moves SHALL always win over
inference, and the matcher SHALL reproduce ledger decisions when
the ledger is hidden.

#### Scenario: Ledger beats position
- **WHEN** the ledger says charm A moved to the cell inference would assign to charm B
- **THEN** the ledger pairing is reported as `exact`

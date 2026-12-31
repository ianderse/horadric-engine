# build-comparison Specification

## Purpose

Players need to see whether a different build improves damage, what it gives up and whether both results use comparable assumptions.

## Requirements

### Requirement: Snapshot selection

The planner SHALL compare two saved revisions without changing the active build, its history or either source. It SHALL offer Swap and a differences-only view.

#### Scenario: Reversible swap
- **WHEN** the player swaps A and B
- **THEN** the columns exchange places and signed differences reverse with percentages recalculated from the new A

#### Scenario: Exit safely
- **WHEN** the player closes comparison after switching records while an inspection is pending
- **THEN** the original editor and pending manual changes survive and no late result appears

### Requirement: Comparison rows

The comparison SHALL show matching slots, item bases and sockets, skill allocations and priorities, point balances, sheet statistics, damage, timing and constraint failures. It SHALL label units, display B minus A and distinguish unavailable values from zero.

#### Scenario: Breakpoint tradeoff
- **WHEN** comparable Fire Ball builds have 104 and 105 FCR with equal per-hit damage
- **THEN** the view shows +1 percentage point, 9 versus 8 frames and a 12.5% DPS increase under the default timing profile

#### Scenario: Exact identities
- **WHEN** two builds have the same named runeword on different bases or two different socket choices
- **THEN** the affected slot remains visible in differences-only mode

#### Scenario: Incomplete side
- **WHEN** one side lacks a prerequisite or fails a minimum
- **THEN** the other side remains readable, the failure is explained and the affected comparison has no misleading gain percentage

### Requirement: Comparable assumptions

The planner SHALL identify mismatched assumptions and suppress incompatible damage deltas. A temporary shared target and objective MUST be reversible and preserve both saved records.

#### Scenario: Target mismatch
- **WHEN** only B targets a monster with overridden fire resistance
- **THEN** the view identifies the mismatch and withholds damage deltas until the assumptions match

#### Scenario: Temporary normalization
- **WHEN** a player uses A's target and objective for both and then restores the saved settings
- **THEN** both evaluations use the complete selected context during comparison and both original documents remain unchanged

#### Scenario: Unavailable DPS
- **WHEN** a shared DPS objective lacks valid timing for one build
- **THEN** the view explains which side is unsupported and never copies another weapon's timing or substitutes a numeric zero

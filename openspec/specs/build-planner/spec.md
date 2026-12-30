# build-planner Specification

## Purpose

Let players make a build by hand and selectively optimize its equipment and hard points while preserving the parts they care about.

## Requirements

### Requirement: Manual character editing

The planner SHALL support every engine class, level, difficulty, quest setting, target, roll assumption and spare attribute policy. It SHALL show all ten equipment slots, a searchable compatible item picker, independent ring slots, class skill tabs with prerequisite links and an editable hard-point allocation. Manual changes SHALL update the character sheet without running an optimization.

#### Scenario: Experiment with a draft
- **WHEN** the player equips Magefist, changes Fire Ball ranks, then removes the gloves
- **THEN** the planner shows actual hard ranks, equipment bonuses, unspent points, attributes, life, resistances, speed and damage from the current draft without moving other skill points or changing other slots

#### Scenario: Incomplete draft
- **WHEN** a player removes a prerequisite, switches to an incompatible weapon or has no primary selected
- **THEN** editing remains available, the affected control explains what is missing and the planner hides stale damage and feasibility claims

#### Scenario: Access on different screens
- **WHEN** the player edits on a phone or uses only a keyboard
- **THEN** all slot, rank, lock, comparison and optimization actions remain reachable, with visible focus, text labels and no hover-only controls

### Requirement: Player priorities

The planner SHALL distinguish one primary skill, hard points currently spent, minimum hard points marked Keep, and locked equipment including intentionally empty slots. The engine SHALL reserve at least one primary point, every requested minimum and the transitive prerequisites before allocating remaining points. Shared prerequisites count once. Equipment bonuses cannot satisfy a hard-point minimum.

#### Scenario: Keep a utility skill
- **WHEN** a level 30 Normal Sorceress with quests selects Fire Ball, keeps one Teleport and three Warmth, and locks Magefist
- **THEN** the reserved minimum is seven of 33 including Fire Bolt and Telekinesis, and every candidate retains the gloves and all minimum ranks

#### Scenario: Impossible preferences
- **WHEN** a player requests Teleport below its unlock level or reserves more points than available
- **THEN** the planner identifies the conflicting rank or deficit and preserves the draft without silently relaxing a minimum

#### Scenario: Exact allocations stay exact
- **WHEN** the engine receives an existing exact skillPoints map
- **THEN** it honors the map as before and rejects an attempt to combine it with minimumSkillPoints

### Requirement: Joint search

Optimize SHALL search legal equipment and discretionary skill ranks for the primary skill together. The planner SHALL offer damage per hit by default and DPS when timing is supported, and honor the selected target, stat minimums, item locks and optional inventory. A feasible current build satisfying all priorities SHALL remain a candidate. The planner SHALL identify heuristic results and timing assumptions.

#### Scenario: Gear changes skill values
- **WHEN** a test fixture has different best point allocations with two different weapons
- **THEN** the search evaluates allocations against the actual candidate weapons and selects the better legal pair in the bounded fixture

#### Scenario: No feasible improvement
- **WHEN** no tested combination beats a feasible baseline or no candidate meets all minimums
- **THEN** the planner distinguishes no improvement from unmet constraints, shows any shortfalls and leaves the draft unchanged

### Requirement: Reversible preview

The planner SHALL keep the original draft until explicit acceptance and show a comparison of changed slots, bases, socket choices, hard ranks, objective, breakpoints, sheet changes and crafting requirements. A stale, canceled, infeasible or failed result MUST NOT overwrite the draft.

#### Scenario: Apply and undo
- **WHEN** the player accepts a feasible preview and then chooses Undo
- **THEN** the accepted draft first reproduces the preview through ordinary evaluation and Undo restores the previous items, ranks, locks and priorities exactly

#### Scenario: Discard or edit during search
- **WHEN** the player discards a preview, cancels a search or edits the build before a search completes
- **THEN** the current manual state survives and a late response cannot be applied

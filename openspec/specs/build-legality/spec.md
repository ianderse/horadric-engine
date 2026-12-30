# build-legality Specification

## Purpose

Give players a consistent answer about whether their character can use a proposed build under the optimizer's modeled rules.

## Requirements

### Requirement: Hard point eligibility

Evaluation and optimization SHALL require an integer character level from 1 through 99 and nonnegative integer hard points in skills of the selected class. The main skill MUST have at least one hard point. Each invested skill MUST have all direct and indirect prerequisites funded and respect both its table maximum and the cap of one point per character level starting at unlock. Gear bonuses SHALL neither count as hard points nor satisfy prerequisites.

#### Scenario: Excess ranks at unlock
- **WHEN** a level 12 Sorceress requests one Fire Bolt point and two Fire Ball points
- **THEN** the error identifies Fire Ball and its current limit of one

#### Scenario: Missing prerequisite
- **WHEN** a level 12 Sorceress requests only one Fire Ball point with a bonus to all skills
- **THEN** the error identifies the missing Fire Bolt investment

#### Scenario: Original invalid build
- **WHEN** either build command receives a level 12 Normal Sorceress with only 25 Fire Ball points
- **THEN** the CLI exits unsuccessfully and the corresponding MCP call returns a tool error, each explaining a violated rule without returning damage

### Requirement: Point accounting

Both build operations SHALL apply the same budget to automatic and explicit plans, equal to character level minus one plus four per credited difficulty. CLI and MCP SHALL credit all difficulties through the selected one by default and zero when `questsDone` is false. They MUST reject overspending, preserve valid explicit allocations and report the remaining budget as `unspentSkillPoints`.

#### Scenario: Quest switch
- **WHEN** a level 12 Normal Sorceress spends one point each on Fire Bolt and Fire Ball
- **THEN** 13 points remain by default and 9 remain with quests disabled

#### Scenario: Budget exceeded independently of rank caps
- **WHEN** the same character disables quests and spends 11 points on Fire Bolt and one on Fire Ball
- **THEN** the error reports 12 spent against 11 available

#### Scenario: Automatic allocation
- **WHEN** the player omits skill points
- **THEN** the returned hard points meet all eligibility rules and sum with the unspent balance to the budget, or the tool explains why it cannot produce a legal plan

### Requirement: Equipment feasibility

Both operations SHALL enforce modeled class, level, slot, weapon compatibility and hand restrictions even for locked items. A result SHALL report `feasible: true` only if the final build also meets the modeled strength and dexterity budget and all requested minimum stats.

#### Scenario: Incompatible lock
- **WHEN** an explicit loadout or lock requires a two-handed weapon and an incompatible shield
- **THEN** the operation reports an error without dropping either choice

#### Scenario: Insufficient attributes
- **WHEN** a structurally valid returned loadout needs five more attribute points than available
- **THEN** the result reports `feasible: false` and identifies the five-point deficit in `unmet`

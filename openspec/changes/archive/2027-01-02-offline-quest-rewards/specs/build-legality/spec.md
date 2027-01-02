# Spec Delta

## MODIFIED Requirements

### Requirement: Point accounting

Both build operations SHALL apply the same budget to automatic and explicit plans, equal to character level minus one plus the sum of validated bonus skill points. Legacy builds receive four points per credited difficulty. Without an explicit reward profile, CLI and MCP SHALL credit all difficulties through the selected one by default and zero when `questsDone` is false. They MUST reject overspending, preserve valid explicit allocations and report the remaining budget as `unspentSkillPoints`.

#### Scenario: Quest switch
- **WHEN** a level 12 Normal Sorceress spends one point each on Fire Bolt and Fire Ball
- **THEN** 13 points remain by default and 9 remain with quests disabled

#### Scenario: Budget exceeded independently of rank caps
- **WHEN** the same character disables quests and spends 11 points on Fire Bolt and one on Fire Ball
- **THEN** the error reports 12 spent against 11 available

#### Scenario: Automatic allocation
- **WHEN** the player omits skill points
- **THEN** the returned hard points meet all eligibility rules and sum with the unspent balance to the budget, or the tool explains why it cannot produce a legal plan

#### Scenario: Partial credit in both operations
- **WHEN** a level 12 build has one credited bonus skill point and spends 12 otherwise legal hard points
- **THEN** evaluation and optimization use a budget of 12, report zero remaining for that allocation and reject a thirteenth point

## ADDED Requirements

### Requirement: Independent quest effects

An explicit reward profile SHALL replace legacy tier credit. The engine MUST validate each difficulty and reward identity and derive amounts from the supported rules. It MUST reject duplicate entries, conflicting modes and arbitrary amounts. The attribute budget SHALL equal `(level - 1) * StatPerLevel + bonusAttributePoints`. Life and resistance bonuses MUST depend only on their own modeled rewards. All evaluation and search paths SHALL apply each effect once.

#### Scenario: Attribute reward without other credit
- **WHEN** a validated reward grants five attribute points and no other rewards are credited
- **THEN** the available attribute pool increases by five in both evaluation and gear search while skill budget, direct quest life and quest resistance bonuses remain unchanged

#### Scenario: Same reward in different difficulties
- **WHEN** the same one-point reward is claimed in Normal and Nightmare
- **THEN** the bonus is two and a repeated Normal entry is rejected before scoring

#### Scenario: Invalid input
- **WHEN** a request supplies an unknown reward, a forged amount or both an explicit profile and a legacy quest switch
- **THEN** validation returns a specific error without a score or a saved mutation

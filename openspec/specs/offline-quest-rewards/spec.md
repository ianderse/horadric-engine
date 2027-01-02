# offline-quest-rewards Specification

## Purpose

Let players inspect the quest rewards their offline Reimagined character has claimed and use the resulting point budgets in the planner.

## Requirements

### Requirement: Evidence for reward states

The browser worker SHALL read bounded quest records only for a supported save version and table profile. Each supported reward MUST have a stable identity per difficulty and a claimed, unclaimed or unknown state. The mapping MUST document independent evidence for each credited state and amount. Progression, quest completion alone, unspent points and allocated ranks MUST NOT imply collection.

#### Scenario: Reward waiting for collection
- **WHEN** a verified save pair differs in collection of a reward for a completed quest
- **THEN** only the collected state grants that reward and the other difficulties retain their original states

#### Scenario: Unknown state
- **WHEN** an otherwise valid record contains an unverified flag combination
- **THEN** the affected reward is unknown, the review identifies the uncertainty and no credit is inferred

#### Scenario: Invalid structure
- **WHEN** the quest section exceeds its bounds or conflicts with the selected profile's verified structure
- **THEN** the worker refuses the import with a section-specific explanation, preserves the file and leaves local records unchanged

### Requirement: Review of earned and assumed rewards

The planner SHALL show reward states by difficulty, point contributions, recorded unspent balances and proposed budgets before confirmation. It MUST retain the original hard ranks and attributes, distinguish recorded values from automatic attribute allocation and report any discrepancy. Unresolved reward inputs MUST prevent scoring until the player explicitly chooses a disclosed assumption. A player MAY cancel or keep an unresolved draft.

#### Scenario: Partial credit
- **WHEN** a level 12 character has one verified bonus skill point, 12 hard points spent and no unspent points with all other rewards known unclaimed
- **THEN** the preview reports 12 available, 12 spent and zero remaining without granting any unrelated reward

#### Scenario: Projection and conflicting evidence
- **WHEN** a level 100 save is projected to 99 or recorded balances disagree with the computed budget
- **THEN** the review separates source and planner values, explains any deficit and preserves every hard rank without inventing rewards or trimming points

#### Scenario: Missing evidence
- **WHEN** the player keeps an unresolved draft without selecting an assumption
- **THEN** the draft remains unscored after reload and the planner explains the missing evidence

### Requirement: Durable reward choices

Confirmed credit SHALL survive save, reload, optimization and undo. A change of target or difficulty MUST NOT fabricate, discard or re-award claimed rewards. Replacing imported credit with a legacy setting MUST be explicit and reversible. Comparisons MUST flag different reward assumptions. A share MUST preserve disclosed modeled credit or refuse with an explanation. Raw quest bytes, save identifiers and transfer history MUST stay private.

#### Scenario: Changed reward only
- **WHEN** a revised save changes only a claimed reward and the player confirms twice
- **THEN** the changed credit produces one new build, the retry reuses its receipt and previously transferred items remain single copies

#### Scenario: Lower difficulty target
- **WHEN** a player changes a target from Hell to Normal with an explicit reward profile
- **THEN** the profile and earned point budget remain intact while difficulty-dependent combat rules update

#### Scenario: Comparison and exchange
- **WHEN** two builds differ only in modeled quest rewards
- **THEN** the comparison identifies the difference, suppresses a like-for-like damage delta and a supported share round trip preserves the modeled budgets without private evidence

### Requirement: Confirmed transfer selection

The planner SHALL apply only the transfers selected at confirmation and MUST discard pending requests when the review is cancelled, dismissed or superseded before the write begins.

#### Scenario: Last transfer removed
- **WHEN** a player clears the last selected copy after changing a quest assumption and confirms
- **THEN** only the new build is created and the stash and transfer history remain unchanged

#### Scenario: Review dismissed
- **WHEN** the player cancels, presses Escape or closes the dialog while a confirmation plan is in flight
- **THEN** the delayed response cannot create a build, change the active build or transfer any copies

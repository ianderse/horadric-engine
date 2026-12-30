# upgrade-recommendations Specification

## Purpose

Players need to see which single equipment change improves their current build and how much it costs in other stats.

## Requirements

### Requirement: Single-slot comparisons

Recommendations SHALL report the baseline, replacement, absolute and percentage gains, and changed sheet stats without changing the hard point allocation.

#### Scenario: Constrained upgrade
- **WHEN** a higher damage swap breaks a resistance minimum
- **THEN** it is excluded

#### Scenario: No improvement
- **WHEN** no legal tested swap improves damage
- **THEN** the result is an empty recommendation list

### Requirement: Attainability

The service SHALL respect supplied inventory, slots and budget and show only known affordable options when a budget is active.

#### Scenario: Priced shortlist
- **WHEN** one item is over budget and another is unpriced
- **THEN** neither appears in the budgeted output

#### Scenario: Inventory limits
- **WHEN** a swap would require a second copy of an owned ring
- **THEN** it is omitted unless the inventory provides both

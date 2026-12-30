# damage-throughput Specification

## Purpose

Players need to compare sustained single-target damage when one loadout crosses a speed breakpoint and another hits harder.

## Requirements

### Requirement: Throughput estimates

The tools SHALL preserve per-hit defaults, report frames, next threshold and expected DPS in DPS mode, and rank by unrounded DPS.

#### Scenario: Fire Ball breakpoint
- **WHEN** FCR increases from 104 to 105
- **THEN** the assumed cast changes from nine to eight frames

#### Scenario: Attack cycle
- **WHEN** a fixed weapon profile reaches its next IAS threshold
- **THEN** the shorter cycle and supplied hit probability affect DPS

#### Scenario: Missing timing
- **WHEN** an unsupported skill requests DPS without a profile
- **THEN** the request fails with guidance

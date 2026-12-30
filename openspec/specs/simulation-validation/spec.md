# simulation-validation Specification

## Purpose

Players need reproducible damage comparisons that distinguish table-derived expectations from observations made in the game.

## Requirements

### Requirement: Reference damage

The suite SHALL check five legal builds against independent arithmetic and record data provenance.

#### Scenario: Reference replay
- **WHEN** the five builds run against the reference revision
- **THEN** the displayed ranges and post-resistance averages match the recorded calculations

#### Scenario: No client capture
- **WHEN** a build has no in-game evidence
- **THEN** the record labels it unverified in game

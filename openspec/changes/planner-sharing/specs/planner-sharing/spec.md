# Spec Delta

## Purpose

Players should be able to exchange builds without exposing private stash contents or requiring a hosted account.

## ADDED Requirements

### Requirement: Privacy preview

The planner SHALL show the shareable fields and exclusions before creating a link or file. Only reviewed build inputs and optional public labels may be included. Raw saves, character identifiers, private inventory, prices, local IDs, paths and import history MUST be excluded.

#### Scenario: Imported character
- **WHEN** the player shares a build created from an offline save and bound to a stash
- **THEN** the preview shows equipped copies and disclosed assumptions, omits private metadata and warns the recipient that ownership limits were removed

#### Scenario: Compact fallback
- **WHEN** the encoded link exceeds its documented size budget
- **THEN** the player receives a complete sanitized file option without truncation or silent upload

### Requirement: Portable read-only opening

Players SHALL be able to paste a link or code into a local planner on another port and inspect the build without automatic persistence. Decoding MUST be bounded and schema validated before rendering. Unsupported data MUST never overwrite existing drafts.

#### Scenario: Different origin
- **WHEN** a recipient running a different loopback port pastes the shared code
- **THEN** the receiving planner decodes locally and re-evaluates with its own tables, reporting revision mismatches

#### Scenario: Bad payload
- **WHEN** a malformed, oversized or future-version payload is opened
- **THEN** the planner explains the failure without executing content, fetching a remote URL or changing local records

### Requirement: Community collection

Players SHALL be able to review, label, filter and compare locally retained shared builds, fork an editable copy and remove a collection entry independently. Received content MUST remain separate from trusted built-in examples.

#### Scenario: Fork
- **WHEN** a player edits and saves a copy then deletes the shared entry
- **THEN** the edited build and other saved drafts survive

#### Scenario: No consent
- **WHEN** the player closes a received preview without saving
- **THEN** the active draft, history, collection and stash remain unchanged

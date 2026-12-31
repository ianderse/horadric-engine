# Spec Delta

## Purpose

Show exactly how restoring a backup changes resources and existing bindings.

## ADDED Requirements

### Requirement: Reviewable replacement

Restore SHALL show copies added, removed and changed, rune and base count changes, and affected saved bindings before confirmation. It MUST validate the complete backup against local tables and the revision reviewed.

#### Scenario: Same count
- **WHEN** a backup replaces one rolled copy with another while keeping the total count
- **THEN** the preview identifies both identities and the affected build without changing it

#### Scenario: Conflict
- **WHEN** another tab saves during review
- **THEN** confirmation fails without partial replacement and reopening review computes fresh differences

#### Scenario: Repeat restore
- **WHEN** a player confirms the same backup twice
- **THEN** copy IDs and quantities remain identical and no saved equipment is rewritten

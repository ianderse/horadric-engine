# Proposal

## Why

An offline Reimagined character should be a starting point for an experiment without retyping gear and hard points or risking the original save.

## What Changes

- Pick a local .d2s, verify its supported format and show an import report.
- Create a new editable build from confirmed fields and optionally add selected copies to the shared stash.
- Explain differences between recorded character values and planner assumptions.

## Capabilities

### New Capabilities

- `planner-character-import` covers read-only offline Reimagined character import.

### Modified Capabilities

None.

## Impact

Follow planner-stash for optional item transfer. Add a bounded browser decoder, explicit table mapping and transactional library writes. Keep game files out of the server and repository.

# Proposal

## Why

Players should be able to close the planner mid-experiment, return to their exact draft and try alternatives without losing a favorite build.

## What Changes

- Restore the active draft on launch, including incomplete builds. Show saving, saved and unsaved states without shifting the rank controls.
- Offer named builds with Save as, Open, Rename, Duplicate and Delete. Autosave edits to the active entry. Explain when to duplicate before experimenting.
- Add portable, versioned JSON export and import and per-build Undo and Redo.

## Capabilities

### New Capabilities

- `build-management` covers a local build library, draft recovery, portable files and edit history.

### Modified Capabilities

None.

## Impact

First in the planner sequence. Establish one reusable draft format for build-comparison, planner-item-details and planner-skill-details. Keep user data local to the browser profile and origin. Update the README's reload warning.

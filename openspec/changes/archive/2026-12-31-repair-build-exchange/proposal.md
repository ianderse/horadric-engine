# Proposal

## Why

Opening a received build currently writes to the collection before consent. A placed charm loses its binding during export and fails draft validation on receipt.

## What Changes

- Define portable snapshots for both actors and placed charms.
- Separate decoding, read-only review, explicit retention and independent forking.

## Capabilities

### New Capabilities

- `planner-sharing` adds portable snapshots, consent and local collection operations.

### Modified Capabilities

None in the archived baseline. These additions extend the same capability paths in the open roadmap. Keep the original requirements and merge each original delta before its follow-up.

## Impact

Implementation touches web/share.js, web/library.js, web/builddoc.js, web/app.js and local evaluation. Validate against the branch containing the original roadmap and the first repair pass. This work requires no offline save decoder.

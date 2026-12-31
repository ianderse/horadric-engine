# Design

## Context

web/app.js currently starts from a level 30 Sorceress, mutates d in event handlers and stores a single undo snapshot. src/planner.ts validates requests for calculation. It requires a primary skill even though blank and incomplete drafts are legitimate saves. The version counter that guards async responses is unrelated to file format or record revisions.

## Goals / Non-Goals

Persist user inputs and intent. Keep results, catalog data, unaccepted previews, session history and transient UI state out of portable files. No accounts, remote sync, save-file access, public links or import of arbitrary disk paths.

## Decisions

### One document, separate library metadata

Use a portable envelope with format "horadric-build", integer version 1, a display name and draft. The draft carries class, level, difficulty, quests, primary, ranks, keep, equipment, locks, roll, spare stats, objective, target and overrides, timing, constraints, extra stats and inventory. Preserve empty hands, exact base and filler codes and explicit zero values. Omitted inventory and {} have different meanings. Use stable IDs and preserve a known data revision when available. Never guess it.

Library records add a local ID, a monotonic revision and a last-edited timestamp. Use IndexedDB transactions or an equivalent atomic local store. Commit the record and active pointer together. Serialize writes per record, compare the stored revision before overwriting and expose conflict recovery via Save as. A late completion cannot change which record is active. Persist edits independently of /inspect and the network. Never depend on unload alone.

### Editing and recovery

Route committed edits through one mutation boundary. Capture the prior draft, clear redo on divergence, invalidate stale work, save the new revision and refresh the necessary UI. Keep the rank stepper mounted. Use a bounded session history, with each stepper click or committed field change as one edit. Treat applying an optimization or changing class as one edit. Switching IDs must never apply another build's history.

An unnamed scratch draft gets the same recovery protection. Before replacing it, preserve it in the library or request an explicit discard. Show saved status only after durable success. A new user sees the existing starter once. On corrupt storage or unsupported versions, preserve the source and offer export or recovery before replacement. Treat imported names and strings as untrusted text. Validate structure, limits, types and version before writing. Distinguish a malformed file from a valid draft missing a prerequisite or an item from a different mod revision.

## Risks / Trade-offs

Browser storage can be cleared and is scoped to the origin, including port. Explain that JSON export is the portable backup. Do not imply a pending edit has reached storage. If a write fails, preserve the last good copy and allow the current draft to be exported.

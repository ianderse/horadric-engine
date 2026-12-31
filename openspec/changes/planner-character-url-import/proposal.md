# Proposal

## Why

Players have a public character page on d2r-reimagined.com, but starting a planner build from it means retyping class, level, hard points and every equipped item by hand — and hand-typing is exactly how gear mistakes happen. The site exposes a read-only parsed-save API for public characters, so the planner can import the real build in one paste and let the player experiment from their actual character.

## What Changes

- Accept a pasted d2r-reimagined.com character URL (or bare character id) in the planner, resolve it server-side against the public character API, and create a new editable build from the parsed save.
- Import class, level, hard skill ranks, and equipped gear as exact equipment: unique/set items by table `*ID`, runewords matched by socketed rune sequence, and socket contents (runes/gems) as per-socket fillers.
- Import stored unique/set/runeword names and stash runes as an inventory list; report everything that cannot be represented (rare/magic items, charms, mercenary gear, attribute points, difficulty) instead of guessing.
- Show an import report before committing: what was imported, what was skipped and why, and any item that could not be matched. The source character is never modified.
- Fail safely: private, deleted, malformed, or unreachable characters produce a clear error and leave the current build untouched.

## Capabilities

### New Capabilities

- `planner-character-url-import`: import a public d2r-reimagined.com character (by pasted URL or id) into a new planner build, with an explicit import report and no silent drops.

### Modified Capabilities

None. The import writes through the existing build library and draft codec; it does not change saved-build, comparison, or engine behavior.

## Impact

- New server-side fetch of `https://api.d2r-reimagined.com/characters/{id}/details` from the local planner (no API key, read-only, public characters only). The browser never calls the site directly.
- New mapping from API payload fields to local table keys (`*ID` for uniques/sets, `*Id` for skills, rune-sequence match for runewords, `codeText` for socket fillers).
- New UI entry point (paste URL → report → confirm) plus tests against a recorded API fixture. No new dependencies; the planner stays local-only and read-only toward the website.

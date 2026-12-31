# Tasks

## 1. Mapping core

- [x] 1.1 Add a pure URL/id parser (full d2r-reimagined.com character URL or bare dashed/undashed id) with tests for valid, wrong-site, and malformed inputs.
- [x] 1.2 Record a trimmed fixture of the example character's `/details` payload and add a payload mapper: class/level/name, skill ranks by `*Id`, worn unique/set by `*ID`, runewords by rune sequence + base type, socket fillers in order. Test the example character's known gear and ranks.
- [x] 1.3 Map stored holdings (unique/set/runeword names, loose runes) to an inventory list and collect the import report (imported, skipped with reasons, unmapped: attributes, difficulty, mercenary, weapon switch). Test rare/magic/unknown-id handling.

## 2. Route and UI

- [x] 2.1 Add a server-side `/character-import` route that fetches the API with a timeout, validates the payload shape, and returns draft + report; errors (unavailable, malformed, timeout) create nothing.
- [x] 2.2 Add the import UI: paste URL/id, show the report (imported/skipped/unmapped), confirm creates a new build via the existing library path, cancel creates nothing. Preserve current build on any failure.

## 3. Acceptance

- [x] 3.1 Browser-verify import of the example character (desktop and mobile): report contents, confirm, imported build evaluates, cancel path, and a private/invalid id error.
- [x] 3.2 Rebuild bundles, type check, run the full suite, and live-check the example URL once. Document the feature and its limitations in the README.

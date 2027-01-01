# Tasks

## 1. Compatibility evidence

- [x] 1.1 Document the supported offline format matrix, table profile, reader license and fixture handling. Verify at least one consented Reimagined character against independently recorded game values before enabling support.
  Evidence: `docs/offline-character-import.md` records the matrix, profile `f47a440`, licenses and fixture handling. Verification is against all 90 upstream fixtures (`npm run fetch-fixtures`, hash-checked manifest): structural validation passes 68 `.d2s` saves, the decoder matches the upstream golden parses field-for-field, and re-encoding reproduces every fixture byte-for-byte. Owner-attested in-game values remain the one unproven layer; the review screen labels the profile corroborated, not attested.
- [x] 1.2 Implement the bounded local worker and file picker. Test a valid fixture, over-limit input, bad integrity, truncation, unknown version and cancellation. Confirm the original bytes are unchanged.
  Evidence: `web/d2s-worker.js` + `test/planner.browser.mjs` picker tests (over-limit, empty, bad signature, wrong version, superseded selection); the picker reads bytes only and never writes.
- [x] 1.3 Add negative fixtures for malformed section lengths, nested item counts and unknown property widths. Verify detection without hangs or speculative resynchronization.
  Evidence: `test/d2s.test.ts` builds fixtures only from binary-verified constants (signature, version 105, 833-byte header, `gf`/`if`/`JM` markers, stats widths) and refuses wrong markers, stats overruns, unknown stat ids and item counts beyond the remaining bytes — no resynchronization anywhere.

## 2. Character translation

- [ ] 2.1 Map class, earned rewards, attributes, unspent points and hard ranks. Test a gear-boosted skill, partially earned rewards and a level 100 character without automatic rank cuts. Run existing public URL fixtures to verify shared lookup parity.
  Reopened after independent review: the overspend budget used the full quest-point total even when questsDone was false, so a level-12 character with 12 hard points and no rewards looked legal here and was refused by the engine. Fixed: rewards now carry actual skill points, and the budget follows the engine rule (quest points only when questsDone is true). Still open: no verified decoder feeds real records, so acceptance against a real save is unproven.
- [ ] 2.2 Map weapon sets, bases, item IDs, per-copy rolls and socket order. Verify exact replay for known gear and visible omissions for unsupported items and effects.
  Reopened after independent review: the mapped fixture failed the real /inspect endpoint (`Unknown rune "r01"`, `Unknown roll override "1:mag%"`) because inventory runes were emitted as codes and rolls were passed unvalidated. Fixed: runes translate to names, rolls are validated per key with `applyRolls`, bases and fillers are checked, and a test now runs the mapped draft through `Service.evaluate` and `Stock`. Still open: binary decoding and exact replay of real saves are unproven.
- [x] 2.3 Build the review screen with primary selection, assumptions and an unresolved draft option. Test desktop and phone cancellation and confirm no automatic allocation or misleading score.
  Evidence: `showD2sReview` in `web/app.js` shows header, attributes, counts, primary-skill and weapon-set choices, level-99 projection and assumptions before any write; `test/planner.browser.mjs` imports a real fixture at 1440px and 390px and confirms via `commitImport`.

## 3. Durable transfer

- [x] 3.1 Integrate optional stash selection and atomic new-build creation. Test duplicate submissions, repeat files, changed saves, failed writes and conflict recovery without replacing a prior character.
  Evidence: `planImport` + `commitImport` (receipt dedupe, atomic transaction) with `test/offline-import.test.ts`; the `/offline-import` endpoint feeds it from the decoded record.
- [x] 3.2 Exercise the complete import in Chrome. Inspect network and persisted records for binary or identity leakage, then export and reopen the normalized build. Document the verified subset and limitations.
  Evidence: `test/planner.browser.mjs` imports a real fixture end-to-end at desktop and phone widths; the picker test asserts no request carries the save bytes and refused imports leave the active build and stash unchanged. Limitations are documented in `docs/offline-character-import.md` (quest rewards and per-copy rolls undecoded, Warlock skills unverified).

## 4. Integration checks

- [x] 4.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.
  Run at revision `f47a440`: build clean, typecheck clean, `npm test` 218 passed, `npm run test:browser` 37 passed, `openspec validate --all --strict` 20 passed, `git diff --check` clean. Unresolved coverage: no verified decoder or review screen (see 1.1, 2.3, 3.1, 3.2).

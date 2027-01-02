# Tasks

## 1. Compatibility evidence

- [ ] 1.1 Document the supported offline format matrix, table profile, reader license and fixture handling. Verify at least one consented Reimagined character against independently recorded game values before enabling support.
  Partially done: `docs/offline-character-import.md` records the matrix, profile `f47a440`, licenses and fixture handling, and the decoder is verified structurally (all 90 fixtures), against upstream golden parses (68/68 field-for-field) and by byte-exact re-encode. Owner-attested in-game values were never collected. Decoding was enabled on that structural/golden evidence with the profile explicitly labeled corroborated-not-attested in the review screen and docs; this task stays open until an owner-attested character confirms semantics.
- [x] 1.2 Implement the bounded local worker and file picker. Test a valid fixture, over-limit input, bad integrity, truncation, unknown version and cancellation. Confirm the original bytes are unchanged.
  Evidence: `web/d2s-worker.js` + `test/planner.browser.mjs` picker tests (over-limit, empty, bad signature, wrong version, superseded selection); the picker reads bytes only and never writes.
- [x] 1.3 Add negative fixtures for malformed section lengths, nested item counts and unknown property widths. Verify detection without hangs or speculative resynchronization.
  Evidence: `test/d2s.test.ts` builds fixtures only from binary-verified constants (signature, version 105, 833-byte header, `gf`/`if`/`JM` markers, stats widths) and refuses wrong markers, stats overruns, unknown stat ids and item counts beyond the remaining bytes in those header tests. Item decoding tolerates some count differences and uses bounded recovery for unknown stat widths. See the JM count notes in `docs/offline-character-import.md`.

## 2. Character translation

- [ ] 2.1 Map class, earned rewards, attributes, unspent points and hard ranks. Test a gear-boosted skill, partially earned rewards and a level 100 character without automatic rank cuts. Run existing public URL fixtures to verify shared lookup parity.
  The v105 reader decodes quest section structure. Players can choose partial credit and review both budgets. No claimed reward is yet verified against in-game observations. Warlock skill offsets also remain unverified.
- [ ] 2.2 Map weapon sets, bases, item IDs, per-copy rolls and socket order. Verify exact replay for known gear and visible omissions for unsupported items and effects.
  Reopened after independent review: the mapped fixture failed the real /inspect endpoint (`Unknown rune "r01"`, `Unknown roll override "1:mag%"`) because inventory runes were emitted as codes and rolls were passed unvalidated. Fixed: runes translate to names, rolls are validated per key with `applyRolls`, bases and fillers are checked, and a test now runs the mapped draft through `Service.evaluate` and `Stock`. The decoder matches the upstream golden fixtures. Weapon sets are distinct and ordered runes identify recipes. Per-copy roll translation and exact in-game replay remain open.
- [x] 2.3 Build the review screen with primary selection, assumptions and an unresolved draft option. Test desktop and phone cancellation and confirm no automatic allocation or misleading score.
  Evidence: `showD2sReview` in `web/app.js` shows header, attributes, counts, primary-skill and weapon-set choices, level-99 projection, stash transfer candidates and assumptions before any write; `test/planner.browser.mjs` imports a real fixture at 1440px and 390px and confirms via `commitImport`. Independent review caught that the handler replaced the form before reading its controls, discarding every selection; fixed by capturing choices first and re-planning with the stash selection on confirm.

## 3. Durable transfer

- [x] 3.1 Integrate optional stash selection and atomic new-build creation. Test duplicate submissions, repeat files, changed saves, failed writes and conflict recovery without replacing a prior character.
  Evidence: `planImport` + `commitImport` (receipt dedupe, atomic transaction) with `test/offline-import.test.ts`; the `/offline-import` endpoint feeds it from the decoded record. Stash IDs bind container, cell and content independently of record order. The browser passes accumulated transfer history as `previousPool` for matching moved items. This history is best-effort local storage written after the atomic commit. Browser tests cover identical copies, no-selection imports and a third copy.
- [x] 3.2 Exercise the complete import in Chrome. Inspect network and persisted records for binary or identity leakage, then export and reopen the normalized build. Document the verified subset and limitations.
  Evidence: `test/planner.browser.mjs` imports a real fixture end-to-end at desktop and phone widths; the picker test asserts no request carries the raw save bytes (only the decoded record goes to the local server) and refused imports leave the active build and stash unchanged. Limitations are documented in `docs/offline-character-import.md` (claimed rewards unverified and per-copy rolls undecoded, Warlock skills unverified, no owner attestation).

## 4. Integration checks

- [x] 4.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.
  Run at revision `f47a440` after the independent-review remediation: build clean, typecheck clean, `npm test` (recorded in the commit), `npm run test:browser` (recorded in the commit), `openspec validate --all --strict` (recorded in the commit), `git diff --check` clean. Unresolved coverage: owner attestation (1.1), quest rewards and per-copy rolls (2.1, 2.2), Warlock skills.

## 5. Independent quest verification

Carried forward from `2027-01-02-offline-quest-rewards` tasks 1.2 and 4.2. These checks remain prerequisites for automatically crediting claimed rewards.

- [ ] 5.1 Check claimed, pending and unclaimed states against consented in-game observations, including at least one character with partial credit. Record independently observed before/after balances without private files or identifiers. Keep unsupported mappings unknown and this task open if evidence is missing.
- [ ] 5.2 Compare imported budgets to observed in-game values for the consented character. Document remaining assumptions and update related character-import task evidence without closing unrelated work.

# Tasks

## 1. Compatibility evidence

- [ ] 1.1 Document the supported offline format matrix, table profile, reader license and fixture handling. Verify at least one consented Reimagined character against independently recorded game values before enabling support.
- [ ] 1.2 Implement the bounded local worker and file picker. Test a valid fixture, over-limit input, bad integrity, truncation, unknown version and cancellation. Confirm the original bytes are unchanged.
- [ ] 1.3 Add negative fixtures for malformed section lengths, nested item counts and unknown property widths. Verify detection without hangs or speculative resynchronization.

## 2. Character translation

- [ ] 2.1 Map class, earned rewards, attributes, unspent points and hard ranks. Test a gear-boosted skill, partially earned rewards and a level 100 character without automatic rank cuts. Run existing public URL fixtures to verify shared lookup parity.
- [ ] 2.2 Map weapon sets, bases, item IDs, per-copy rolls and socket order. Verify exact replay for known gear and visible omissions for unsupported items and effects.
- [ ] 2.3 Build the review screen with primary selection, assumptions and an unresolved draft option. Test desktop and phone cancellation and confirm no automatic allocation or misleading score.

## 3. Durable transfer

- [ ] 3.1 Integrate optional stash selection and atomic new-build creation. Test duplicate submissions, repeat files, changed saves, failed writes and conflict recovery without replacing a prior character.
- [ ] 3.2 Exercise the complete import in Chrome. Inspect network and persisted records for binary or identity leakage, then export and reopen the normalized build. Document the verified subset and limitations.

## 4. Integration checks

- [ ] 4.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.

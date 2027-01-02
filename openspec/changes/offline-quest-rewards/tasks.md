# Tasks

## 1. Evidence and fixtures

- [ ] 1.1 Inventory the v105 quest section and profile-specific rules. Document bounds, masks, byte order, difficulty, reward identity, effect, amount and source for each proposed mapping in `docs/offline-character-import.md`.
- [ ] 1.2 Check claimed, pending and unclaimed states against consented in-game observations, including at least one character with partial credit. Record independently observed before/after balances without private files or identifiers. Keep unsupported mappings unknown and this task open if evidence is missing.
- [ ] 1.3 Add distributable fixture cases for zero, partial and full credit, repeated identities across tiers, unknown flags, malformed lengths and unsupported profiles. Establish expected values independently of the decoder.

## 2. Local decoding and review

- [ ] 2.1 Implement bounded profile-specific parsing in the worker and typed normalized observations in the mapper. Test unchanged source bytes, cancellation, malformed sections and absence of raw quest bytes in local requests and storage.
- [ ] 2.2 Display per-tier reward states, skill and attribute totals, recorded unspent values and source versus projected deficits. Verify a level 100 projection, gear-boosted ranks, conflicting balances, explicit assumptions, unresolved reload and cancellation.

## 3. Budget and persistence

- [ ] 3.1 Validate an explicit reward mode and derive effects from the allowlist. Reject unknown IDs, duplicate tier/reward pairs, forged totals and mixed modes. Preserve old draft, URL, CLI and MCP behavior.
- [ ] 3.2 Apply independent rewards across skill allocation, gear feasibility, simulation, planner endpoints and browser totals. Test the level 12 example, attribute-only gear thresholds, life and resistance isolation and parity of explicit and optimized builds.
- [ ] 3.3 Preserve credit through difficulty changes, presets, manual overrides, undo, save/reload and comparison. Test sharing for equivalent sanitized credit or a clear refusal.
- [ ] 3.4 Include canonical observations and choices in import identity. Exercise reward-only revisions, retries, failed transactions and existing stash transfers through the local HTTP and browser paths.

## 4. Acceptance

- [ ] 4.1 Run the public URL and offline fixture suites, desktop and phone review flows, build, typecheck, full unit and browser suites, strict OpenSpec validation and whitespace checks. Record fixture counts, profile revision and remaining evidence gaps.
- [ ] 4.2 Compare imported budgets to observed in-game values for the consented character. Document remaining assumptions and update related character-import task evidence without closing unrelated work.

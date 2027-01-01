# Tasks

## 1. Cell namespace

- [x] 1.1 Replace bare-coordinate possession keys with the Appendix A
  namespace (panel, location, equipped slot, grid position, parent
  for socketed children), keeping the content binding. Evidence:
  `test/possession.test.ts` proves inventory (3,1) and stash (3,1)
  differ; `test/offline-import.test.ts` stays green unmodified.

## 2. Matcher

- [x] 2.1 Implement fingerprint-hard-constraint matching with
  exact/strong/ambiguous/removed/added verdicts and ledger
  precedence in `src/possession.ts`. Evidence:
  `test/possession.test.ts` covers moves, fingerprint mismatch,
  equidistant ambiguity, order-independence, ledger precedence and
  no double-spend.

## 3. Integration checks

- [ ] 3.1 Run `npm run build`, `npm run typecheck`, `npm test`,
  `npm run test:browser` and strict OpenSpec validation. Record
  results and any unresolved coverage gaps.

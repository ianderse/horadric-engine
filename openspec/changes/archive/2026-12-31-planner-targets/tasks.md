# Tasks

## 1. Target identity

- [x] 1.1 Create a searchable table-backed opponent list and ID resolver. Test colliding names, missing IDs, difficulty rows and average mode.
- [x] 1.2 Centralize resistance precedence and show the engine trace. Verify all=40, fire=0, immunity, sunder and clearing overrides against fixed calculations.
- [x] 1.3 Build the picker and per-element editor. Verify keyboard and touch access, invalid values and immediate recalculation. Document the distinction between enemy and hero resistance.

## 2. Reusable encounters

- [x] 2.1 Persist independent presets and inline snapshots. Test rename, duplicate, deletion, old free-text drafts and unresolved references after a table change.
- [x] 2.2 Use full replacement in Apply and comparison. Test a difficulty-induced point deficit, cleared overrides, normalization reversal and one-step Undo with unchanged source builds.

## 3. Integration checks

- [x] 3.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.

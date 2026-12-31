# Tasks

## 1. Eligibility and snapshots

- [x] 1.1 Document one evidenced hireling profile with level bounds, attributes, slot rules and supported recipients. Add independent positive and negative fixtures and an unsupported variant.
- [x] 1.2 Preserve exact gear across validation, HTTP, storage and export. Verify legacy partial slots, two same-name copies, mixed sockets and incorrect bases.

## 2. Equipment decisions

- [x] 2.1 Implement a staged slot picker, details, removal, dismissal and variant conflict review. Test insufficient companion attributes, hero-only restrictions, cancellation, one-step Undo and reload.
- [x] 2.2 Reserve both actors in inspection, equipment previews, optimization and upgrades. Test a shared ID, reversed copy order, an installed filler and a contested final rune.
  Residual: the installed-filler case is verified at the shared inventory layer (`stashToInventory` never turns an installed filler into loose stock, covered for both wearers by the same `Stock`) and through copy transport, not as a dedicated hireling-versus-hero socket fixture.

## 3. Contribution review

- [x] 3.1 Trace verified effects for each candidate, including a changed hero aura source. Test duplicate and uncertain stacking, companion-only resistance and unchanged hero-only builds.
- [x] 3.2 Add temporary with-and-without review and saved comparison rows. Verify actor gear, stock, history and revision remain identical across temporary toggles.

## 4. Acceptance

- [x] 4.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

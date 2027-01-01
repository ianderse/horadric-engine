# Tasks

## 1. Portable format

- [x] 1.1 Integrate the charm and mercenary snapshot contracts. Add a failing round-trip fixture for two placed charms and exact companion gear before changing the codec.
- [x] 1.2 Implement nested allowlists, reference validation and bounded decoding. Test old versions, unknown fields, private sentinels, malformed references and both sides of the 8 KiB and 256 KiB limits.
- [x] 1.3 Render the disclosure from the actual projected document. Verify decoded link, code and file parity and full file fallback without uploads.

## 2. Read-only exchange

- [x] 2.1 Remove automatic collection writes for fragments, pasted links, codes and files. Recompute locally in an isolated evaluation context. Test hostile labels, ID collisions, changed tables and cancellation.
- [x] 2.2 Add explicit retention, tags, labels, filtering, comparison, deletion and independent unrestricted forks. Test repeated clicks, failed writes, retry, active save conflict and deleting a fork’s source.
- [x] 2.3 Run the complete exchange in isolated Chrome profiles on different ports. Capture outbound destinations and compare library, stash and active revision before and after dismissal, retention and fork.

## 3. Acceptance

- [x] 3.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

## Residuals kept open

- A received copy enters the saved-build Compare dialog only after it has been
  forked. Inside the review, comparison is offered against the live active build
  (both sides evaluated on this machine), which is what a receiver can act on;
  the record-backed dialog itself is record-based and was not restructured.
- Charm placements arrive as document-local references (`share-ref-N`) and stay
  unbound in the receiver's board: nothing is added to the stash, and at
  revision `f47a440` no charm is scored at all because the activation region is
  unverified, so a received board changes no figure on either side.
- Version 1 links decode and are flagged `legacy` with a note, but they carried
  no placement identities, so per-copy rolls cannot be shown for them.
- The failed-write harness throws inside the IndexedDB transaction handler, which
  the page also reports once per injection as an uncaught error. The browser test
  asserts that every recorded page error is exactly that injected failure.
- The hashchange path is exercised by navigating an already-loaded planner; a
  player reaches it by clicking a shared link in a planner tab that is open.

# Tasks

## 1. Portable format

- [ ] 1.1 Integrate the charm and mercenary snapshot contracts. Add a failing round-trip fixture for two placed charms and exact companion gear before changing the codec.
- [ ] 1.2 Implement nested allowlists, reference validation and bounded decoding. Test old versions, unknown fields, private sentinels, malformed references and both sides of the 8 KiB and 256 KiB limits.
- [ ] 1.3 Render the disclosure from the actual projected document. Verify decoded link, code and file parity and full file fallback without uploads.

## 2. Read-only exchange

- [ ] 2.1 Remove automatic collection writes for fragments, pasted links, codes and files. Recompute locally in an isolated evaluation context. Test hostile labels, ID collisions, changed tables and cancellation.
- [ ] 2.2 Add explicit retention, tags, labels, filtering, comparison, deletion and independent unrestricted forks. Test repeated clicks, failed writes, retry, active save conflict and deleting a fork’s source.
- [ ] 2.3 Run the complete exchange in isolated Chrome profiles on different ports. Capture outbound destinations and compare library, stash and active revision before and after dismissal, retention and fork.

## 3. Acceptance

- [ ] 3.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

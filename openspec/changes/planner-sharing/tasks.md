# Tasks

## 1. Public representation

- [ ] 1.1 Define the allowlist, optional label and versioned public projection. Add sentinel tests for stash details, prices, personal identifiers, raw save metadata and nested extensions.
- [ ] 1.2 Implement bounded encode and decode for fragments, pasted codes and sanitized files. Test the 8 KiB link and 256 KiB document boundaries, malformed data and future versions.
- [ ] 1.3 Show the disclosure preview, ownership warnings and file fallback. Verify no uploads or private fields in copied text, URLs, logs or exported files. Document the local receiver requirement.

## 2. Received builds

- [ ] 2.1 Open received content in a read-only preview and recompute locally. Verify separate ports, changed tables, hostile display text and cancellation without writes.
- [ ] 2.2 Add local collection labels, tags, filters, comparison and independent forks. Test deletion after editing a fork and a save conflict before switching.
- [ ] 2.3 Run the complete exchange with two isolated browser contexts. Verify a phone-width recipient can inspect and save a copy without contacting the sender or a hosted service.

## 3. Integration checks

- [ ] 3.1 Run `npm run build`, `npm run typecheck`, `npm test`, `npm run test:browser` and strict OpenSpec validation. Record the table revision, observed results and any unresolved coverage gaps.

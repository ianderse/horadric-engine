# Design

## Context

web/share.js removes placement IDs required by the ordinary draft validator. The receiver currently calls putNamed before showing a preview. Exact companion and charm snapshots depend on the preceding two changes.

## Goals / Non-Goals

Exchange a single disclosed snapshot between local planners. Leave public hosting, automatic uploads, collection synchronization and importing stash ownership out of scope.

## Decisions

### Separate wire schema

Version the public representation. Build nested fields from explicit allowlists, including companion gear and only placed charms. Assign document-local ordinal references for repeated charm bases. Reject dangling or duplicate references. Produce file and fragment from the same validated payload. Measure final URL and UTF-8 file sizes. Preserve valid previous payloads and flag incomplete legacy charm data for repair.

### Local evaluation

Decode bounded data before rendering. Never fetch pasted URLs. Map portable references to isolated evaluation copies, independent of IndexedDB stash IDs. Recompute from receiver tables, label differences and preserve unsupported fields as inert disclosures. Fork as unrestricted with portable snapshots. Require explicit binding to use private stock.

### Consent and recovery

Route all entry points through a single in-memory preview. Remove a consumed fragment from browser history. Use explicit save and fork actions with stable operation IDs, guarded writes and busy states. Keep collection metadata separate from the immutable received snapshot. Use existing conflict recovery before changing the active build.

## Risks / Trade-offs

Untrusted labels and unknown nested keys can leak data or alter rendering. Use text rendering, reject undisclosed extensions and test decoded outputs with private sentinel values. Keep file fallback available when links exceed the limit.

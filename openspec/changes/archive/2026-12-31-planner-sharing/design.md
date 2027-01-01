# Design

## Context

The planner runs on loopback and stores personal drafts in IndexedDB. A URL pointing to the sender’s port cannot provide a public service. Existing JSON exports can carry private inventory and metadata.

## Goals / Non-Goals

Exchange self-contained links and codes and organize received builds locally. Exclude public hosting, moderation, accounts, remote fetching, ratings and ownership synchronization.

## Decisions

### Explicit projection

Construct an allowlisted public draft from class, level, ranks, priorities, exact equipped stats, locks, assumptions, constraints and supported charm or companion snapshots. Strip player names by default, local bindings, purchase information, stash, private IDs, file fingerprints and import diagnostics. Preserve only anonymous modeling warnings. Use export preview and opt-in public title. Treat unrecognized extensions as unsupported until classified.

### Transport

Use a versioned base64url envelope in the URL fragment and offer Copy code for other ports. Use a dedicated shared-build input. Parse pasted URLs as text without navigation and never route them through the public character URL fetcher. Support up to 8 KiB for the complete link and 256 KiB decoded JSON. Use the sanitized file fallback above the link limit. Avoid compression initially to keep size checks transparent. Never place the payload in a path, query, referrer or server log. Explain that recipients can read the payload and browser history can retain links.

### Review and collect

Validate structure, bounds and references locally before evaluation. Render text safely and discard sender-derived scores. Compare local revision and unresolved fields, then offer a read-only preview. Save received snapshots in a separate local collection with searchable title, class, skill and tags. Fork through the normal new-record path after protecting pending edits. Keep imported community content clearly labeled.

## Risks / Trade-offs

Removing ownership changes future search results. Disclose unrestricted search in both views. Reject unknown envelope versions before writing anything.

## Migration Plan

Keep independent transport and build schema versions. Migrate supported old payloads through the build codec in memory. Leave ordinary backups and saved drafts untouched.

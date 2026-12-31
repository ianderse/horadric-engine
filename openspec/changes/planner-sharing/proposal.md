# Proposal

## Why

Players should be able to exchange builds without exposing private stash contents or requiring a hosted account.

## What Changes

- Preview exactly what a link contains and create a versioned, self-contained payload.
- Open a shared build safely in a local planner and save a separate editable copy.
- Organize received builds locally and offer a sanitized file fallback for large payloads.

## Capabilities

### New Capabilities

- `planner-sharing` covers portable build links and a local collection of community builds.

### Modified Capabilities

None.

## Impact

Implement after build document extensions. Reuse web/builddoc.js, web/library.js and the comparison workflow. No public server, global feed or account service is required.

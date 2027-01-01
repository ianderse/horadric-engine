# Design

## Context

Stock in src/inventory.ts counts item names, finished words by base, loose bases and runes. Exact rolls and sockets belong to slots in src/optimize.ts. A name count cannot tell which ring is locked.

## Goals / Non-Goals

Support one shared stash per browser origin and independent hypothetical builds. Exclude in-game transactions, account sync and automatic destruction of items.

## Decisions

### Ownership records

Store versioned copies with local IDs, exact item and base, optional overrides and ordered socket contents. Preserve finished words separately from recipes. Group identical loose materials by code and bases by code plus socket count. Installed fillers belong to the item. Only additional proposed fillers consume loose stock. A finished item never releases its installed runes for crafting.

### Replay and contention

Extend Stock with an optional exact-copy pool. An adapter keeps existing name counts working without expanding them into invented roll values. Match reserved IDs first, assign remaining copies deterministically, then allocate recipe resources. Reject ambiguous references instead of falling back to a similarly named piece. Return copy IDs and a material ledger with each proposal. Recheck the whole loadout on Apply. Separate builds can plan around the same copy.

### Local transactions

Keep one versioned stash with a revision in IndexedDB alongside builds. Check expected revisions inside the write transaction. Store exact equipped snapshots plus optional bindings in the build. Capture a dependency revision for running searches. Use explicit mode controls, a searchable table, numeric counts and a craft breakdown. Confirm deletes and backup replacement with affected builds listed.

## Risks / Trade-offs

Large collections can slow search. Index by slot and base, preserve distinct variants when pruning and test cancellation. A removed copy leaves an editable snapshot with a broken binding.

## Migration Plan

Treat legacy omitted inventory as unrestricted and supplied inventory, including {}, as private. Promote private entries only on explicit copy. Version new fields, preserve old JSON readers for prior versions and provide separate backups before migration.

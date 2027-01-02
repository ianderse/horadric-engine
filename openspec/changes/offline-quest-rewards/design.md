# Design

## Context

The v105 reader preserves quest bytes during fixture round trips. This verifies preservation only. `src/d2s-mapper.ts` emits empty reward arrays and derives difficulty from progression. `src/offline-import.ts` credits only complete tiers. `src/optimize.ts`, `src/sim.ts`, the planner endpoint and browser currently derive several different bonuses from one switch.

## Goals / Non-Goals

Account for partial skill and attribute credit consistently while preserving the existing full and zero modes. Keep the save local and read-only. This work does not reproduce the player's exact attribute allocation, infer missing rewards from spent points or enable unsupported save profiles.

## Decisions

### Establish evidence before enabling a mapping

For v105 and table revision `f47a440`, investigate the candidate `Woo!` block against pinned upstream fixtures and a consented character. Record section bounds, byte order, tier stride, state masks, reward amounts and evidence per rule. Compare before and after collection with independently recorded game values. Include completed but unclaimed cases where available. Do not assume vanilla offsets or amounts. Keep private files outside version control and use minimal synthetic fixtures for reproducible tests. If evidence is unavailable, leave those mappings unknown and the verification tasks open.

### Separate observation from the modeled budget

Keep a bounded list of observations keyed by difficulty and reward ID. Resolve states through a profile-specific allowlist. Send only normalized observations for quest mapping to the local planner. Store modeled choices as a discriminated mode, either legacy full/none or explicit reward IDs, with unresolved and assumed states visible in the review. Derive amounts centrally from the allowlist. Never trust a client-supplied total. Use a stable ordering in receipts and comparisons.

Legacy full credit currently contributes four skill points, five attribute points, 20 life and ten resistance points per tier. Preserve these defaults for existing callers. Explicit profiles add effects independently, including for partial tiers. Do not derive life or resistance from skill credit. Unsupported effects stay unknown until resolved by evidence or a labeled assumption.

### Use one calculation throughout

Derive the skill pool from `level - 1 + bonusSkillPoints` and the attribute pool from `(level - 1) * StatPerLevel + bonusAttributePoints`. Compare source balances at source level separately from the projected draft. Show mismatches without changing ranks or manufacturing bonuses. Keep target difficulty separate from earned credit. Use shared budget logic or parity tests for browser totals, planner validation, simulation, search, presets and comparison.

### Preserve choices across boundaries

Round-trip the explicit mode through draft validation, library storage, undo, optimizer requests and sanitized sharing. Refuse unsupported representations before export. Reuse the existing atomic import receipt and include normalized reward states and assumptions in its identity. Never persist raw quest bytes. Keep public URL imports and legacy documents unchanged.

## Risks / Trade-offs

A plausible flag can mean quest completion or a pending turn-in. Independent observations decide the mapping. Profile evidence can arrive incrementally. A structurally valid save with missing evidence remains reviewable, while a broken section boundary stops import. Keep the separate character-import acceptance tasks open until their broader requirements are met.

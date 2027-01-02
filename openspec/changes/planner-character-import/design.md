# Design

## Context

Horadric Engine imports JSON drafts and public character URLs. The offline v105 reader matches upstream fixtures for profile f47a440. Independent in-game verification is still pending. Keep the public URL importer and its network path separate from local file selection. Revision f47a440 supplies local table identities, not proof of a save layout. Potential references include the [Reimagined browser editor](https://github.com/GildyBoye/D2R-Reimagined-Save-Editor) and [d2rr-toolkit](https://github.com/tormod23/d2rr-toolkit). Neither is a selected dependency.

## Goals / Non-Goals

First release supports verified offline Reimagined .d2s variants only. Exclude vanilla and classic compatibility claims, separate shared-stash files, live monitoring, online characters, editing and save export.

## Decisions

### Evidence before compatibility

Build a matrix keyed by observed save header version and verified Reimagined table profile. Record expected class, skill IDs, attributes, earned rewards, inventory locations and exact item values independently from the decoder using consented local fixtures and in-game observations. Require at least one end-to-end verified character before release. Never infer mod revision from filename. If profiles overlap, require explicit selection and structural validation. Leave unverified variants unavailable.

### Bounded local reader

Use a browser worker served by the existing loopback planner, with same-origin static assets and a narrow table projection. This avoids sending binary data through the JSON endpoint. Review license, dependencies and fixture fidelity before adapting a reader. Disable all writer paths. Check size before reading, format signature, declared length, supported version, integrity, section boundaries and nested counts before allocation. Stop on unknown bit widths. Cap work and terminate on cancel or replacement. Never retain bytes, paths or character names in logs or telemetry.

### Separate facts from build choices

Extract pure identity lookups from src/character-import.ts for both readers where verified. Calling mapCharacter directly would inherit its public payload assumptions, level clamping and automatic rank trimming. Preserve the offline source level and ranks in the report. For a level above 99, offer an explicitly labeled level-99 projection or cancel. Carry the original hard ranks into the editable projection, flag any illegal allocation and withhold scoring until the player resolves it. Do not change the public URL contract in this work.

Resolve numeric identities against verified class and skill maps, item codes, property widths and mod tables. Preserve hard ranks separately from effective levels. Show earned rewards, allocated attributes and unspent points alongside the engine’s all-or-none quest credit and automatic attribute allocation. Never synthesize compensating extra stats. Require confirmation of modeled differences before scoring. Show both weapon sets when decoded and select one for the ten hero slots. Keep unsupported charms, companion effects, rare properties and ambiguous rolls in a local omissions report. Track unresolved items without adding phantom stock.

### Review and commit

Reuse build-management validation, conflict handling and planner-stash transactions. Stage a new record and an optional list of selected personal inventory, equipped and stored copies, including verified loose runes and bases. Deduplicate by local file digest plus stable decoded location and selected transfer identity, including stack quantities. Reopening a changed file requires review against previous transfers and defaults uncertain matches to skip. A repeated confirmation uses the same operation ID. Commit receipt, selected stock, build and active pointer atomically after flushing the old draft. Keep receipts local and out of shares.

## Risks / Trade-offs

Unsupported layouts can yield plausible wrong values. Reject uncertain boundaries and provide section-specific errors. Synthetic fixtures cover failures only. Never commit private saves, extracted game assets or identifying dumps.

## Migration Plan

Label the local action Import offline save alongside the existing character URL and JSON actions. Persist only normalized reviewed fields, omissions and local receipts. Version the additions, keep earlier drafts readable and allow disabling the decoder without losing imported builds.

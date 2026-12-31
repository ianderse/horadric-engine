# Design

## Context

src/catalog.ts exposes basic tree metadata. src/service.ts skill() computes isolated values using a synthetic character. src/sim.ts already computes damage components before aggregating resistances, critical expectation and flock size. web/app.js debounces inspections and keeps rank controls mounted. Use these boundaries to separate reference information from actual build effects.

## Goals / Non-Goals

Support all class trees and expose only verified table descriptions and engine-modeled effects. No new combat rules, rotation simulator, automatic respec, optimizer explanations or fabricated skill descriptions.

## Decisions

### Readable details

Use skilldesc reference keys and available localized strings. At f47a440, Fire Ball's short and long keys both resolve to skillld47. Data.text reverses lines for name rendering, so read descriptions in source order, preserve useful paragraph breaks, strip control codes and render as text. Avoid repeated identical passages. Keep generic names and other display helpers unchanged.

Resolve dependency edges by stable ID. Differentiate prerequisites from damage synergies, and distinguish incoming sources from skills benefiting from the selected rank. Reuse the engine's supported formula relationships, including indirect calc references where understood. Exclude self-links, deduplicate and explain incomplete coverage. Do not infer a precise effect from a word in a description. Show actual invested and effective levels separately from isolated reference calculations.

### One-point experiment

Clone the current draft and increment exactly one selected hard rank. Use the same target, exact gear, socket choices, roll overrides, quest assumptions and objective for both evaluations. Leave primary, locks and Keep settings untouched. Evaluate legality first. A preview must never fund prerequisites, move another point, change gear or call Optimize. Report why the next point cannot be assigned. Separate a legal zero change from a missing calculation. For partial drafts show the description and relevant blockers.

### Damage explanation

Expose an optional trace from the same calculation used by Sim.run for final inspection only. Keep search scoring free of trace allocations. Report pre-resistance ranges, applicable modifiers, target resistance, modeled reductions, effective resistance and expected contributions by element. Show applicable critical expectation and summon multiplicity once. Preserve full precision until display. Explain immunity and unsupported mechanics. Show timing, hits and hit chance only for a valid throughput calculation. Reconcile trace totals to the primary result, never to a separately reconstructed formula.

Keep details in a stable pane or accessible dialog. Key async work to draft revision and selected skill. Neither selection nor hover should create history or save a preview. Keep the rank stepper stationary during pending and completed calculations.

## Risks / Trade-offs

A table description can mention effects the engine does not simulate. Label reference text, estimates and unavailable effects separately. At f47a440 the numerical fixtures below are engine regression checks, not client observations. Investigate table drift before changing expected values.

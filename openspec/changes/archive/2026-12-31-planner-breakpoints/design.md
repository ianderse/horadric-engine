# Design

## Context

src/throughput.ts estimates three Sorceress casts and accepts measured FCR or IAS sequences. The sheet reports FHR, but no recovery curve is established. The same percentage can imply different frames across skills.

## Goals / Non-Goals

Show supported speed tiers, including user-measured recovery. Exclude invented universal tables, automatic measurement and attack sequences outside current simulation coverage.

## Decisions

### Shared calculation

Extract a pure tier lookup used by scoring and display. Require minimum zero first, strictly increasing integer thresholds and decreasing positive integer frames. Resolve the greatest threshold at or below the actual stat. The gap is the next minimum less current stat. Use existing 25 frames per second and hit parameters only for attack timing. Preserve full precision until presentation.

### Profile identity

Keep measured attack timing tied to class, skill and applicable weapon context including both IAS hands and explicit empties. Store recovery separately by evidenced class and form. Use no FHR default without a documented source. Label built-in estimates and user measurements distinctly. Preserve invalidated profiles for correction, never silently reuse them.

### Explore without editing

Provide a keyboard accessible tier list and numeric what-if control beside the sheet. Use a temporary stat value solely for the projection. Applying a minimum writes an absolute floor through constraints and leaves a stronger existing floor intact. Keep point controls stationary as results update.

## Risks / Trade-offs

Rounding near a tier can mislead. Test immediately below, exactly at and above each threshold. Never report FHR as attack speed or a DPS multiplier.

## Migration Plan

Keep current timing inputs valid. Bind legacy measured profiles to their confirmed context on edit. Persist new recovery settings separately and omit them from requests that do not support recovery.

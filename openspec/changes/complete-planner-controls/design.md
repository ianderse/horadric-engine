# Design

## Context

The first repair pass added exact replay, source filters, pricing, target normalization and timing floors. Remaining controls span four existing roadmap capabilities. Each section can be delivered and reviewed independently.

## Goals / Non-Goals

Complete player decisions on desktop and phone using existing evaluation paths. Keep current scoring formulas, table assumptions and bounded search strategy.

## Decisions

### Restore and upgrades

Compute the restore difference from validated normalized snapshots by copy ID and resource key. Bind confirmation to the reviewed revision. For upgrades use one abort controller per search and terminate work on disconnect. Derive the swap display from baseline and replay, including setChanges, exact inventory demands, timing and cost. Discard obsolete replies using the complete request and current revision.

### Targets

Share encounter resolution between preview and scoring. Preserve raw legacy references until explicitly resolved. Combine the base and override trace with the simulation's per-element trace. Explain a blocked calculation even if no damage result exists. Keep the planner difficulty selector synchronized with the selected encounter and the quest budget.

### Timing

Return validated tier rows and provenance from the scoring path. Use the same lookup for current, temporary and comparison values. Recompute projected DPS from unrounded damage and cycle assumptions. Keep recovery independent. Reserve sheet geometry while recalculating and preserve focus on the active stepper.

## Risks / Trade-offs

Async dialogs can outlive their inputs. Test delayed replies, repeated cancellation and stale confirmations. Verify controls at 390 and 1440 pixels and retain the previous first-pass browser tests.

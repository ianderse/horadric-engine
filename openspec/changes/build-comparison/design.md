# Design

## Context

web/app.js currently renders a Current and Proposed modal tied to the mutable draft and Apply action. src/planner.ts exposes /inspect and returns manual results, warnings and reservation conflicts. The existing throughput and legality specs define what can be compared.

## Goals / Non-Goals

Give A and B equal space and make opportunity costs visible. Limit this view to two saved records. No edits, implicit gear search, cross-build item transfer, new price model or automatic winner.

## Decisions

### Two immutable snapshots

Open from the library without activating either selection. Load independent snapshots keyed by ID and record revision. Evaluate both through the same inspection path against the same running data. Supply each complete draft even when one side is invalid. Prevent stale responses after swapping, changing selectors or closing. If a source revision changes, offer refresh or label the snapshot stale. Do not write comparison overrides to autosave.

### Read the difference

Show identity, level, class, primary skill, target, difficulty, quest assumptions, roll settings, constraints and feasibility above the numbers. Group slots, hard and effective ranks, remaining points, life, mana, attributes, resistances, speed, breakpoints, damage per hit, DPS and missing targets. Compare by stable slot and skill identity. Keep both ring slots distinct. Use raw numeric values before display rounding. A missing result is unavailable, while a known unspent skill has zero hard points.

Use B minus A. Show percentage change for comparable damage with a positive baseline. Show resistance and speed changes in percentage points. Explain different targets, hit units, active skill, timing source, hit chance and objective. Suppress damage deltas when units, primary skills, objectives or target assumptions differ. Show per-side values anyway. Never compare a Raven flock hit with a single Fire Ball as equivalent.

For a reproducible speed check on f47a440, use a level 30 Normal Sorceress, empty gear, zero target resistances and one hard point each in Fire Ball and Fire Bolt. Set item_fastercastrate in extraStats to 104 on A and 105 on B. Both hit for 11.2. At 25 frames per second the displayed DPS changes from 31.1 to 35.0. The exact ratio is 9/8. Use the unrounded calculation for the percentage, not the displayed DPS values.

### Controlled comparison

Let the player use A's or B's difficulty, target settings and objective on both snapshots temporarily. Replace the whole target, including monster, overrides, versus and sunder. Keep each build's gear, hard ranks and quest choice. Remind players that difficulty can also change quest credit and penalties. Keep measured timing bound to its own gear. If either side lacks valid timing, mark DPS unavailable and offer per-hit comparison. Return to saved assumptions in one action.

## Risks / Trade-offs

An infeasible result may still contain informative numbers. Mark its unmet conditions prominently and withhold a gain claim. Use labeled rows, signed text and a mobile layout that keeps each pair together. Show meaningful differences even when both rounded damage values match.

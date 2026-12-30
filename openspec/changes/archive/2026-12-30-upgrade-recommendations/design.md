# Design

## Context

Players need to see which single equipment change improves their current build and how much it costs in other stats.

## Goals / Non-Goals

Add recommend_upgrades and a CLI upgrades command. Compare one slot at a time with a complete baseline, with optional inventory, slot selection, spending limit and player-provided prices.

## Decisions

Run the same simulator for all swaps with the original hard points, target, unchanged equipment and selected per-hit or DPS objective. Filter structural failures, deficits and non-improvements. Rank by gain, then supplied cost and stable names.

## Risks / Trade-offs

Results are independent alternatives. Inventory includes equipped items. Missing prices must never become zero. No market values, multi-swap searches or automatic trades.

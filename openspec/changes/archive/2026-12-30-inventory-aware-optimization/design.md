# Design

## Context

Players need builds they can equip or assemble using only the copies, socketed bases and runes they actually have.

## Goals / Non-Goals

Accept an optional inventory on optimize_build. Account for repeated named unique and set items, finished runewords with exact bases, and recipes using shared loose runes and matching socketed bases. Report consumption without modifying the inventory.

## Decisions

Filter candidates before search and check quantities for the entire loadout, including locks. Spend finished copies first. Keep unfilled sockets empty to avoid inventing fillers. Preserve unrestricted behavior when inventory is absent.

## Risks / Trade-offs

Inventory describes names and base codes at the selected roll assumption. It cannot recover individual rolls or validate item provenance. Search remains heuristic.

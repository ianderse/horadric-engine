# Proposal

## Why

Players need builds they can equip or assemble using only the copies, socketed bases and runes they actually have.

## What Changes

Accept an optional inventory on optimize_build. Account for repeated named unique and set items, finished runewords with exact bases, and recipes using shared loose runes and matching socketed bases. Report consumption without modifying the inventory.

## Capabilities

### New Capabilities

- `inventory-aware-optimization` covers owned equipment and shared crafting resources.

### Modified Capabilities

None.

## Impact

Implement candidate filtering and whole-loadout resource accounting. Document inventory inputs and expose them via MCP. Check duplicates, locks, empty inventories, competing recipes and CLI/MCP parity.

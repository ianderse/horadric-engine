# Design

## Context

src/items.ts expands one source property into one or more Mod values. A pair of min and max fields can encode a damage range or a proc, not necessarily a variable roll. src/optimize.ts currently uses a global roll choice and ExactItem.filler repeated for every socket. src/inventory.ts counts finished items, bases and runes. Inspect these before changing the representation.

## Goals / Non-Goals

Model supported deterministic properties and native sockets. Keep the current global min, average and max defaults for untouched values. Exclude new sockets from quests, jewels, corruption, random property selection, crafting actions and exhaustive mixed-filler optimization.

## Decisions

### Source identity and editable values

Resolve item ID plus base code and slot against the loaded data. Fetch detailed property metadata on demand. Key overrides by stable source property position and identity, independent of label or sorted display order. One property expanding to several stats must keep its shared roll. Handle integer steps, level scaling and fixed effects according to table semantics. Reject unknown keys, out-of-range inputs and unsupported overrides on the server. Never mutate shared catalog entries. Leave uncertain fields read-only with a reason.

### Exact equipment round trip

Introduce document version 2 for the extended equipment shape. Read version 1 scratch drafts, named records and exported files through the same migration. Preserve the original if validation or the storage transaction fails. Let build-comparison resolve both versions through that shared reader. Keep legacy single filler input readable by expanding it to all available sockets. Use an ordered list of filler codes or empty positions for new configurations. Reject mixed legacy and new input, wrong length, unknown or under-level fillers and edits to runeword recipes. Recompute allowed socket count from the resolved item. Require explicit resolution if reducing a roll would remove a filled socket.

Resolve each filler by weapon, armor or shield context with the same stat application as ordinary simulation. Include item overrides in attribute requirements, weapon damage and all relevant effects. Carry exact properties through CLI, MCP, inspection, Apply, Undo, save, export and comparison. A lock preserves the exact configuration. Keep the current configured item as a candidate when unlocked. Do not transfer its custom rolls to a replacement or generate perfect rolls by default.

### Costs and set thresholds

Stock must remain a whole-loadout check. In inventory mode, explicitly chosen rune fillers and recipes share the existing rune counts. Do not auto-fill from an unlimited pool. Reject gems without a supported ownership representation in restricted mode and explain why. Preserve the existing unrestricted manual gem picker. Show active and upcoming set bonuses using distinct equipped pieces and the engine's own thresholds. Evaluate temporary edits through the same path used after Equip.

## Risks / Trade-offs

An item name alone cannot identify a roll, base or copy. Show unresolved legacy data and preserve the source rather than guessing. Keep the comparison usable when a candidate is invalid. Document what can be edited and how the optimizer treats assumed rolls on other items.

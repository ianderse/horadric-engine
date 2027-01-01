# Spec Delta

## Purpose

Make encounter assumptions inspectable when changing tables, presets or difficulty.

## ADDED Requirements

### Requirement: Encounter diagnosis

The editor SHALL identify unresolved legacy names and obsolete IDs, show difficulty-specific base resistances and explain each modeled combat step through final resistance and damage. Unsupported steps MUST be visible.

#### Scenario: Ambiguous legacy name
- **WHEN** a legacy name resolves to multiple rows
- **THEN** the editor retains the original text and offers distinct choices without silently calculating against an arbitrary row

#### Scenario: Immune component
- **WHEN** a player changes sunder on an immune target with explicit overrides
- **THEN** the trace shows applied overrides, immunity, reductions and resulting component damage in engine order, including any zero contribution

#### Scenario: Point deficit
- **WHEN** a preset reduces available quest points below spent ranks
- **THEN** the planner reports the deficit, preserves ranks and suppresses stale results until correction or Undo

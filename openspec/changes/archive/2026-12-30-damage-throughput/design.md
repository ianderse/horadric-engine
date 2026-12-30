# Design

## Context

Players need to compare sustained single-target damage when one loadout crosses a speed breakpoint and another hits harder.

## Goals / Non-Goals

Offer an opt-in DPS objective on both build tools, retaining per-hit results. Use documented D2R casting profiles for Fire Ball, Lightning and Chain Lightning and explicit player-supplied IAS or FCR profiles for other supported direct hits.

## Decisions

Use the highest reached threshold at 25 frames per second and apply expected hits per cycle and hit probability once. Tie attack profiles to fixed gear in both hands so the optimizer cannot silently switch weapons. Keep speed stats in pruning.

## Risks / Trade-offs

Mod animation changes are unverified. Label timing sources. Reject unsupported automatic timing, poison duration, aura pulses and autonomous summon damage.

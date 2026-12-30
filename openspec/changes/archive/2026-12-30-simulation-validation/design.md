# Design

## Context

Players need reproducible damage comparisons that distinguish table-derived expectations from observations made in the game.

## Goals / Non-Goals

Add independent calculations and replayable fixtures for Fire Ball, Zeal, Blade Fury, Raven and Apocalypse. Leave live verification pending where no observation exists.

## Decisions

Use fixed inputs with zero target resistance and minimum rolls. Derive expected averages separately from the simulator and test displayed ranges separately to avoid premature rounding.

## Risks / Trade-offs

A changed table can invalidate the fixture. Record its revision and investigate mismatches before updating expectations.

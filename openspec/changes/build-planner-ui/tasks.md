# Tasks

## 1. Engine contracts

- [ ] 1.1 Expose structured class trees and compatible item data with stable identifiers. Cover all eight classes and missing layout metadata.
- [ ] 1.2 Implement exact draft evaluation including base and socket identity. Round-trip a runeword, an empty locked hand and a socketed unique without changing loadout or damage.
- [ ] 1.3 Implement minimumSkillPoints validation across the shared engine, CLI and MCP. Test the seven-point example, transitive shared prerequisites, incompatible exact input, level gates and impossible budgets.
- [ ] 1.4 Implement bounded joint search and verify a small gear-dependent allocation against exhaustive enumeration. Retain feasible baselines and cover inventory, stat minimums, locks and both objectives.

## 2. Playable planner

- [ ] 2.1 Add a local launch command, loopback API, input validation and cancellable search worker. Confirm the manual evaluation path stays responsive during search.
- [ ] 2.2 Build the character strip, equipment picker, skill trees, point summary and live sheet. Support partial manual drafts, explicit locks, primary selection, minimum ranks and keyboard controls.
- [ ] 2.3 Wire Optimize to draft snapshots and show results, conflicts, no improvement, pending, failure and cancellation states. Prevent stale results from being applied.
- [ ] 2.4 Show a before-and-after diff with gear, skills, crafting, timing and survivability. Implement replay validation, Apply, Discard and Undo.

## 3. Acceptance

- [ ] 3.1 Exercise the Fire Ball, Teleport, Warmth and locked Magefist example end to end in a desktop and mobile browser. Verify manual edits never trigger automatic allocation.
- [ ] 3.2 Check focus order, touch operation, narrow layouts and non-color indicators. Test mid-search edits, cancellation, service failures and exact restoration after Undo.
- [ ] 3.3 Run the full suite, type checking, build and CLI/MCP compatibility checks. Document launch, controls, limitations and the tested mod revision.

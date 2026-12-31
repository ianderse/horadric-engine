# Horadric Engine implementation prompt

Implement these four existing OpenSpec changes in order on the current local branch. Complete one change at a time. I will have a separate agent review your work afterward.

1. `build-management` — local autosave, named builds, duplicate, JSON import/export and multi-step undo/redo.
2. `build-comparison` — read-only A/B comparisons between saved snapshots.
3. `planner-item-details` — accessible item details, individual rolls, mixed sockets and set progress.
4. `planner-skill-details` — descriptions, synergy navigation, one-point previews and a reconciled damage breakdown.

## Working agreement

- Start at the repository root. Read applicable instructions, README.md and the output of `git status -sb`, `git log -5 --oneline` and `openspec list --json`. Preserve unrelated work and existing player data. Use the checked-out planning branch. Do not reset, switch branches, open nested worktrees or use additional agents.
- For each name run `openspec status --change NAME --json` and `openspec instructions apply --change NAME --json`. Follow the apply workflow. Read that change's proposal, design, delta spec and tasks from the returned paths. Read the relevant current specs, especially build-planner, build-legality, inventory-aware-optimization and damage-throughput. Earlier changes in this sequence stay active until review, so use their deltas too.
- Implement the actual behavior. Do not rewrite requirements to fit the solution. Keep the current local Node service, vanilla browser UI and shared TypeScript engine. Reuse the existing evaluation and exact gear paths. Keep the current appearance, responsive layout, keyboard support, cancellation, preview safety and stable rank controls.
- Use the existing local data checkout or D2RR_DATA. Record its revision. The reference revision is f47a440. Do not refresh or edit the tables, commit game data or private builds, or send user data to remote services. Do not assume game behavior that the tables and tests cannot establish.
- Mark tasks complete only after their acceptance checks pass. Make one focused local commit per completed change with just that change's code, tests, docs, rebuilt tracked bundles where applicable and task checkboxes. Keep going in order without waiting for approval between changes. If blocked, preserve completed work, leave affected tasks unchecked and report the exact blocker and remaining work. Never claim an unrun check passed.
- Leave all four changes open. Do not archive, sync to main specs, merge, push or publish. Leave review and release to me.

## Verification

Use focused tests while editing. Run `npm run build` before `npm test` because reference tests exercise the bundled CLI. Also run `npm run typecheck`, `git diff --check` and `openspec validate --all --strict`. Check staged changes for unrelated files. Exercise the actual HTTP, CLI and MCP interfaces when touched.

Launch a separate local planner with `PORT=4181 npm run planner` or another free port. Use an isolated browser profile with synthetic builds. Verify actual desktop and phone-width behavior, touch and keyboard access, late responses, errors, reload and recovery. Check that 5 plus clicks and 5 minus clicks at fixed coordinates return to the original rank and damage without moving the buttons while evaluation and autosave run. Stop only the processes you started.

At the end, report the branch, one commit hash per change, task counts, test results, actual browser scenarios and remaining risks. Include concise reproduction steps for review. Keep real-client observations separate from table-based estimates.

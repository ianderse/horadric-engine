# Tasks

## 1. Document and storage

- [x] 1.1 Define a versioned draft codec and stable record identity. Test missing versus empty inventory, zeroes, exact gear, partially edited trees and incompatible versions.
- [x] 1.2 Add local transactional saves, active ID recovery and conflict handling. Test delayed writes, quota failure, interrupted saves and two-tab edits.

## 2. Planner controls

- [x] 2.1 Route edits, accepted optimizations, New build and class changes through the same state transition. Add per-build undo and redo and guard stale responses.
- [x] 2.2 Add named library actions, scratch recovery and safe JSON import/export with a documented size bound. Test duplicate names, bad files, deletion and round trips.

## 3. Acceptance

- [x] 3.1 Exercise reload, switch, duplicate, import, undo, redo and repeated rank clicks in desktop and mobile browsers. Verify the controls stay put during autosave and evaluation.
- [x] 3.2 Document storage scope, migration and backup. Run the repository build, type check and tests, and record results and any unresolved gaps.

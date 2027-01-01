# Tasks

## 1. Portable format

- [x] 1.1 Integrate the charm and mercenary snapshot contracts. Add a failing round-trip fixture for two placed charms and exact companion gear before changing the codec.
- [x] 1.2 Implement nested allowlists, reference validation and bounded decoding. Test old versions, unknown fields, private sentinels, malformed references and both sides of the 8 KiB and 256 KiB limits.
- [x] 1.3 Render the disclosure from the actual projected document. Verify decoded link, code and file parity and full file fallback without uploads.

## 2. Read-only exchange

- [x] 2.1 Remove automatic collection writes for fragments, pasted links, codes and files. Recompute locally in an isolated evaluation context. Test hostile labels, ID collisions, changed tables and cancellation.
- [x] 2.2 Add explicit retention, tags, labels, filtering, comparison, deletion and independent unrestricted forks. Test repeated clicks, failed writes, retry, active save conflict and deleting a fork’s source.
- [x] 2.3 Run the complete exchange in isolated Chrome profiles on different ports. Capture outbound destinations and compare library, stash and active revision before and after dismissal, retention and fork.

## 3. Acceptance

- [x] 3.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

## Reviewer findings (independent review, round 2) — reproduced and fixed

**The encoder sent what the disclosure said it withheld.** A draft carrying two
`timing` profiles and a `recovery` profile left as `{"timing":[…],"recovery":{…}}`
— 220 of 2 071 bytes on the sample build, 24 timing rows — and the decoder read
them back, so the panel's "Not included: casting breakpoints, …" was false. Only
the three top-level private names were checked. Both sides now agree on one list:
the encoder projects timing and recovery down to `{stat, source?, breakpoints:
[{min, frames}]}`, the decoder refuses anything else by name, and the panel prints
what a *specific* build leaves behind (`shareOmissions`) instead of a fixed
sentence ("Not sent from this build: your shared stash and its inventory, which
items you own and which copies, the exact sockets filled in each item, skill
points spent outside the ranked skill"). Measured on the fixture: link 2 070 →
1 872 bytes, and the emitted object keys are exactly
`["class","difficulty","level","objective","questPoints","questsDone","ranks","roll","skill","spareStats"]`.
Refusals are named, not silent: `timing.breakpoints[0] carries an undisclosed
field "sourcePath"`, `draft carries a private field "inventory"`, `draft carries
an unknown field "nonsense"`, `mods[0] carries an undisclosed field "maxLevel"`.
A fixture carrying `inventory`, `ownership`, `stashRevision`, `exactGear` and
`skillPoints` round-trips with none of the five present.

**Version 1 links are now stricter, not looser.** The same private-field refusal
and the same mod and timing checks run for `v: 1`, whose placements are checked
against a narrower key set than v2's.

**Fields the decoder accepted were dropped on the way out.** A charm mod's
`param` — the row name under which a table stores its own parameter — was
stripped while the decoder allowed it, so Collin's Lesser Might (`cm4`, func 11,
par1 = `item_allskills`) and Collin's Destruction (`cm5`) left the machine at
`{"stat":"item_other_percent","min":2,"max":5}` and came back unable to be
scored; the `param` now travels and both bases round-trip through a file.
`d.monster`, present since round 11, is carried as well. `test/share.test.ts` went
from 11 tests to 17 covering these.

**The size limits were six, not five.** The link bound was compared against the
`d2rr://` payload alone and the file bound against `JSON.stringify(project)`
pretty-printed with two-space indents while the bytes actually written use
`JSON.stringify(doc, null, 2)` (6 789 measured vs 5 671 bounded on the same
payload). Both are fixed with **one** measurement per artefact: the link gate, the
reported figure and the decoder share a single byte count, with a named
`HOST_ALLOWANCE_BYTES = 64` reserved for the origin the encoder cannot know — so a
build can no longer pass the gate and then refuse to encode ("Shared build link
would be 8205 bytes, over the 8192-byte limit (8 KiB link budget); use the
sanitized file instead."), and the file bound measures the text that is written.
Both artefacts keep an unsent sentinel off the wire at every size.

**A received build that fights a different monster was reported as stronger.**
The review compared only class, skill and objective (line 1 543 of `web/app.js`
before this change) and printed a damage delta for a difference that was entirely
the target's resistance, while `renderComparison`'s own guard refused exactly
that. `versusHtml` now decides with the same helper (`damageComparable`) plus
level, roll and quest-point parity, and both sides having been scored here; the
refusal sentence names what differs (skill, objective, difficulty, level, roll,
and the encounter: `No damage delta: these builds fight different monsters or
assume different monster statistics…`). Evidence: browser test
`a received build differing only in its enemy override gets no damage delta`,
which shares a build with `target.enemyResist.fire = 100`, refuses the delta, and
then — as the control — shares the same build with one extra ring and *does* print
the delta, so the guard is a rule about assumptions and not a hidden number.

## Residuals kept open

- A received copy enters the saved-build Compare dialog only after it has been
  forked. Inside the review, comparison is offered against the live active build
  (both sides evaluated on this machine), which is what a receiver can act on;
  the record-backed dialog itself is record-based and was not restructured.
- Charm placements arrive as document-local references (`share-ref-N`) and stay
  unbound in the receiver's board: nothing is added to the stash, and at
  revision `f47a440` no charm is scored at all because the activation region is
  unverified, so a received board changes no figure on either side.
- Version 1 links decode and are flagged `legacy` with a note, but they carried
  no placement identities, so per-copy rolls cannot be shown for them.
- The failed-write harness throws inside the IndexedDB transaction handler, which
  the page also reports once per injection as an uncaught error. The browser test
  asserts that every recorded page error is exactly that injected failure.
- The hashchange path is exercised by navigating an already-loaded planner; a
  player reaches it by clicking a shared link in a planner tab that is open.

# Offline `.d2s` import — compatibility status

Local, read-only import of an offline D2R Reimagined character. The file is
picked by the player and decoded in a same-origin browser worker; the
original bytes are never written, uploaded, logged or retained. The
decoded record (including the character name) is sent only to this local
planner server for catalog mapping. The public URL importer is separate
and unchanged.

Version 105 is verified and registered (`SUPPORTED_PROFILES = { 105: "f47a440" }`)
against all 90 upstream fixtures (68 `.d2s`, 22 `.d2i`) fetched by
`npm run fetch-fixtures` at the pinned upstream revision and hash-checked
against `test/fixtures/d2s/MANIFEST.json`:

- Structural validation: every `.d2s` passes `inspectHeader` and the
  `gf`/`if`/`JM` walk; every `.d2i` is refused by name.
- Item decode: `web/d2s-items.js` matches the upstream golden parses
  field-for-field on all 68 character fixtures (header, stats, flags,
  quality data, property values, socket children). The five ItemStatCost
  encodings the vendored table gets wrong are recorded in
  `test/fixtures/d2s/isc-overrides.json` and solved by
  `scripts/solve-isc-widths.mjs` from the goldens.
- Round-trip: `web/d2s-encode.js` re-encodes every fixture byte-for-byte
  (checksum recomputed over identical content; last-saved timestamp
  preserved). One missed bit anywhere breaks the equality.

What the verification does *not* prove is in-game semantics: the goldens
are third-party corroboration, not owner attestation. The review screen
therefore labels the profile as corroborated, and reports quest rewards
and per-copy rolls as undecoded assumptions rather than facts.

## Evidence sources

| Source | Revision | License | Role |
|---|---|---|---|
| `tormod23/d2rr-toolkit` | `e059a6c` | MIT | Binary-verified (real saves, fixtures TC##) D2R v105 Reimagined format: signature, 833-byte header, section markers, stats widths, checksum, item framing. |
| `GildyBoye/D2R-Reimagined-Save-Editor` | `88f9faa` | none found (unofficial, not adopted) | Single-file browser editor; inline parser corroborates signature, version 105, name/class offsets. |
| `krisives/d2s-format` | `ab63360` | none (documentation only) | General Diablo II header facts, cross-checked against the above. |
| `D2R-Reimagined/d2r-reimagined-mod` | `dbb9712` | data tables only | Game tables (revision `f47a440` locally); no save-format implementation. |

General Diablo II facts (signature, checksum shape, class ids 0-6) come from
the general format. Reimagined behaviour is claimed only where the toolkit
marks it binary-verified or the editor corroborates it.

## Verified format facts (version 105)

- Signature `0xAA55AA55` (uint32 LE, offset 0); version uint32 LE at 4;
  declared file size uint32 LE at 8; checksum uint32 LE at 12 (rotate the
  running sum left by one and add each byte, with bytes 12-15 zeroed).
- Header is **833 bytes**. Class at 0x18, level at 0x1B, name at 0x12B
  (null-terminated UTF-8). Class ids 0-7 (7 = Warlock).
- Sections: `gf` stats at byte 833 (LSB-first bitstream, 9-bit ids,
  widths from ItemStatCost.txt `CSvBits`, terminated by 9-bit `0x1FF`),
  then `if` + 30 skill bytes, then `JM` + a uint16 count. See JM count semantics below.
- Items are Huffman-encoded (D2R+), 53 flag bits, code at bit 53;
  `location_id` 3 bits (0 stored, 1 equipped, 2 belt, 6 socketed).
  Reimagined extends mercenary paperdolls to all 10 hero slots.

## Supported-format matrix

| Header version | Reimagined table profile | Status |
|---|---|---|
| 105 | f47a440 | **Decoding enabled** — structural, golden-parse and byte-exact round-trip verified; **not yet attested in-game** |
| 96, 97, 98 | — | Not verified for Reimagined (classic / early D2R) |

`web/d2s.js` checks signature, version, declared size, checksum, the
833-byte header, the `gf`/`if`/`JM` markers, stats widths and item-count
bounds, and refuses everything else with a specific reason. Stats widths
are the `CSvBits` values of every `Saved=1` row in
`data/source/tables/itemstatcost.json` (table profile `f47a440`), which
includes the Reimagined-only saved stat 438 (`lab_boss_kill`) that a
classic-only width list would refuse. A `.d2i` is identified by its
section version (2) and refused by name, never as a save with a bad
version. The worker decodes supported characters via `web/d2s-items.js`.
The item reader can probe padding and scan for a terminator when
a property width is unknown. These checks do not prove every boundary. The picker (`web/app.js`, worker `web/d2s-worker.js`) checks
`file.size` before reading, terminates superseded workers, drops stale
verdicts and bounds inspection time.

## Mapping and transfer behavior

- Pure mapping from a normalized character record to a planner draft
  (`src/offline-import.ts`): class, level, hard ranks (never clamped or
  trimmed), attributes and unspent points as facts, quest-reward
  discrepancies, weapon sets, item identities, rolls, ordered sockets,
  inventory. Level above 99 stays unresolved until the player explicitly
  requests a level-99 projection; overspending stays visible.
- Imported private inventory uses exact copies for equipped and stored gear.
  Each copy keeps its rolls, base and installed fillers. Only loose runes
  can be spent on another item. Private builds with these copies require a
  planner that understands `inventory.copies`.
- Quest credit covers each difficulty through the selected one. Each tier
  must have four skill points from distinct rewards. Partial credit is
  reported and the planner uses its no-quest budget.
- Cancel retires the review: the panel's request token and the review's both
  advance, so a plan still in flight — a re-plan, or a Create build whose
  answer arrives after the click — can neither render nor reach the commit.
  The build, its transferred copies and the receipt land in one transaction,
  so cancelling before it starts writes nothing; a commit whose transaction
  had already started is named in the status line rather than closed over in
  silence.
- The transfer checkboxes follow the player. A box ticked while a re-plan is
  in flight stays ticked when that answer rebuilds the panel — the rebuild
  follows the live selection, not the snapshot the request carried — and the
  final plan is re-planned with that selection before the commit.
- The commit helper in `web/offline-import.js` writes the build, active
  pointer, selected stash copies and local receipt in one transaction.
  Receipts stay in local metadata. Stash IDs use the container, cell
  and item contents, so reordering the records preserves each ID.
  After a successful import, the browser appends transferred copies to
  local history keyed by character name. An empty selection preserves
  earlier transfers. The matcher compares this history with the new
  pool to recognize moved items. Clearing browser storage, reusing a
  name or moving indistinguishable items can make identity uncertain.
  History is separate from the atomic receipt and can be lost.

## Quest section ("Woo!")

The quest data is a 298-byte section inside the fixed header. It was
inventoried across all 68 upstream fixtures (pinned upstream revision
`e059a6c`, hash-checked against `test/fixtures/d2s/MANIFEST.json`); every
fixture agrees on the bounds, and the two documented single-byte case
pairs below fix one state mapping. This is the evidence behind
`web/quests.js`; `test/quest-decode.test.ts` pins it.

| Offset | Width | Content | Evidence |
|---|---|---|---|
| 403 | 4 | `"Woo!"` magic | 68/68 fixtures; upstream spec §3.2 [VERIFIED] for structure |
| 407 | u32 LE | constant `6` | 68/68 fixtures |
| 411 | u16 LE | section length `298` | 68/68 fixtures; the `WS` waypoint tag follows at 701 in all 68 |
| 413 + 96·tier | 96 bytes | tier block: 48 little-endian uint16 words | upstream spec §3.2; tier order Normal/Nightmare/Hell is corroborated by fixtures: higher tiers stay all-zero whenever the progression byte is below Hell and are populated only on Hell characters (8/68) |

State evidence, from upstream case READMEs (in-game observations by the
case authors, not this project's attestation):

- **Value 0 = no recorded progress.** Every character whose case notes say
  "None started" (TC08, TC09, TC10, TC12) has all-zero words in every tier;
  TC03 ("Quests: None started (Fresh character)") has only one nonzero word
  and it is slot 0, which is not a quest-progress state.
- **Slot 1 = `0x0004` = Den of Evil started, not completed.** TC01 → TC02
  differs by exactly one byte in the quest section (415: `0x00` → `0x04`),
  and TC02's notes say Den of Evil was started. TC07, an independent
  character, holds the same value with the same documented state. No other
  word or bit is mapped.

What the evidence does **not** prove: which word belongs to which quest
(beyond slot 1), which bit means completed, which bit means a reward was
claimed, and which quest grants which reward in Reimagined. No table in
the local profile (`f47a440`) or the Reimagined mod repository describes
quest rewards. Therefore no save state is credited: nonzero words that are
not the documented pattern decode to `unknown`, and the planner requires an
explicit assumption before scoring: no credit, full legacy credit, an
explicit earned-reward profile (chosen with per-difficulty boxes in the
review, or a profile object), or unresolved.

The chosen assumption is applied server-side, so the review's numbers are
the committed build's numbers; changing it re-plans before anything is
written, and an answer that loses that race cannot overwrite a newer
selection. Every scoring surface (`/inspect`, `/optimize`,
`/skill-preview`, `/upgrades`, `/charms`) refuses an unresolved draft
rather than quietly assuming no credit, and an unreadable or invalid profile
(unknown difficulty, duplicate reward, unknown reward id) is refused with no
build created instead of degrading to zero credit. The review also
reconciles both point pools completely — decoded hard ranks plus recorded
unspent skill points, and attributes above the class base from the tables
plus recorded unallocated points — against the budget the chosen credit
projects, and explains any difference instead of hiding it. The receipt
identity names the canonical profile, so the same credit written in a
different order is the same import.

Where the decoder cannot read spent skill ranks — a class whose skill offset
is unverified upstream — the skill pool is reported as **not reconcilable**
rather than as zero spent: the recorded unspent balance says what is left,
not what was spent, so a difference computed from it would be an invention.
The attribute pool still reconciles from the tables.

A claimed state will be credited only when a mapping is attested with an
independently recorded before/after game value; see task 1.2 in
`openspec/changes/offline-quest-rewards/tasks.md`.

Recorded balances **are** attested facts: the `gf` stats section stores
`statpts` (unspent attribute points) and `newskills` (unspent skill
points). TC01's stored values (205 / 41) and TC03's (55 / 11) match the
case authors' in-game character-screen readings exactly, and TC01's life
(137 = 35072 / 256) matches the fixed-point rule. The review screen shows
these recorded balances beside the calculated budget and explains any
difference instead of manufacturing credit. A level-12 character with
zero quest credit therefore has a budget of 11 — TC03/TC11 are real
examples (11 skill points remaining, 55 stat points = 5 per level).

## JM count semantics

The JM count is advisory: the decoder validates the item stream
structurally (socket-child quotas, section markers, Huffman codes)
and the extras region after the counted records is a legitimate part
of the format. A declared count that is too small spills records
into the extras region and decodes to the identical character. A
count that is too large usually fails closed on the following
section's bytes, but increased-count variations also decoded
successfully in independent testing (25 cases) — the count is not
independently verifiable from the stream, and the decoder does not
claim otherwise.
Zero counts and counts that would spill the whole list into an
extras region with no socketed parent are rejected outright.

## What remains (evidence-gated)

1. Owner-attested in-game values (class, level, hard ranks, attributes,
   rewards, inventory locations, exact item values) for one character, to
   promote the profile from corroborated to attested.
2. Quest-reward bit decoding beyond the one corroborated state (slot 1 =
   Den of Evil started) and per-copy roll translation (ISC stat names to
   catalog mod stats), both currently reported as assumptions. The quest
   section structure is decoded (`web/quests.js`); claimed-reward
   mappings stay unknown until attested in-game.
3. Warlock skill offsets and the Iron Golem item structure (spec §8
   unverified fields); Warlock imports decode with no hard ranks.

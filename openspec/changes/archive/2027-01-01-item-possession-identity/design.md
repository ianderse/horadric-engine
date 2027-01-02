# Design

## Cell namespace

A cell is unique only inside its container. The key is
`p{panel}:l{location}` plus `s{slot}` for equipped items,
`{x},{y}` for stored and belt items, and `parent:{parentKey}` for
socketed children (location 6). Inventory (3,1) and stash (3,1) are
therefore different possessions. The content binding (id, base,
rolls, sockets) is unchanged: the same cell holding a different item
is a different possession.

## Fingerprint, not position

Identity between saves is inference because the format has no item
id. The fingerprint is a hard constraint: different fingerprints are
never the same possession. The cell only breaks ties between
identical copies and grades confidence. A move must always beat
removal plus addition for a fingerprint-preserving change, so the
add/remove penalty dominates any spatial distance.

## Assignment

Pools are partitioned by fingerprint. Unique fingerprints match
directly. Duplicate groups use an exact minimum-cost assignment
(Hungarian algorithm with forced assignments to detect ties) over panel,
grid-distance, slot and quantity costs. Two or more optimal
assignments mean the copies cannot be told apart: report
`ambiguous` with the candidate set, never a coin flip. Ledger
entries (planner-authored moves) are applied first and always win.

## Verification

- Synthetic pools pin: namespace distinctness, move vs loss+gain,
  fingerprint mismatch, equidistant ambiguity, order-independence,
  ledger precedence, no double-spend.
- The TC78/TC79 Laura pair is a candidate for an independently labeled
  comparison. Current browser tests exercise repeated imports and identical
  copies without establishing ground truth for every move.

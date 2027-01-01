# Tasks

## 1. Eligibility and snapshots

- [x] 1.1 Document one evidenced hireling profile with level bounds, attributes, slot rules and supported recipients. Add independent positive and negative fixtures and an unsupported variant.
- [x] 1.2 Preserve exact gear across validation, HTTP, storage and export. Verify legacy partial slots, two same-name copies, mixed sockets and incorrect bases.

## 2. Equipment decisions

- [x] 2.1 Implement a staged slot picker, details, removal, dismissal and variant conflict review. Test insufficient companion attributes, hero-only restrictions, cancellation, one-step Undo and reload.
- [x] 2.2 Reserve both actors in inspection, equipment previews, optimization and upgrades. Test a shared ID, reversed copy order, an installed filler and a contested final rune.
      Fixed after review: hireling entries named their socket fillers to nobody — `reserveMercenary` built a candidate without resolving `entry.fillers`, and `socketRunes` only counts `looseFillers`/`fixedFillers`, so the rune the hireling was wearing stayed in the shared pool. Now hireling gear is resolved through `resolveFillers` and reserved before the hero is searched.
      Evidence (`test/mercenary.test.ts`, "a rune socketed into hireling gear is spent from the shared stock"): one Ort and one Sol with the hireling wearing Spirit Forge socketed with the Ort and the hero crafting Lore is now refused; with a second Ort both are satisfied and the hero still crafts its Lore; a hireling wearing no named filler claims nothing; two wearers of one recipe against one recipe's worth of runes is refused. The hero-only control (Spirit Forge + Lore on one Ort) was already refused and still is.
      Residual, unchanged: the *installed-filler-on-an-owned-copy* case is verified at the shared inventory layer (`stashToInventory` never turns an installed filler into loose stock, one `Stock` for both wearers) and through copy transport, not as a dedicated hireling-versus-hero fixture.

## 3. Contribution review

- [x] 3.1 Trace verified effects for each candidate, including a changed hero aura source. Test duplicate and uncertain stacking, companion-only resistance and unchanged hero-only builds.
- [x] 3.2 Add temporary with-and-without review and saved comparison rows. Verify actor gear, stock, history and revision remain identical across temporary toggles.

## Reviewer findings (independent review, round 2) — all three reproduced and fixed

1. **Hireling attributes were about five times too high.** `mercenaryAttributes`
   read the table's `Str/Lvl` column as strength per hireling level and
   extrapolated from the group's lowest row. The column is not that: the Act 2
   defensive hireling is sampled at `L9 str 57 dex 40`, `L31 str 96 dex 73`,
   `L55 str 138 dex 109` — 1.77 str per level across the first bracket while the
   column reads 14 — so the planner answered 365/304 at L31 and 701/592 at L55
   where the table says 96/73 and 138/109, and `test/mercenary.test.ts` plus
   `test/planner-http.test.ts` asserted those inflated numbers.
   `mercenaryAttributes` now returns the sampled row at or below the level
   (interpolating between two rows in between, floored, so nothing is claimed as
   wearable that the table has not shown, and continuing the last bracket's own
   rate past the end). The tests were re-pinned to the table's own rows read back
   through the loader, not to the function under test:
   `hireling attributes are the table's sampled rows, not a rate extrapolation`
   asserts every sample equals its row, and `/mercenary-profile`'s expected
   `hireling` became `{str: 117, dex: 91}` (midpoint of L31→L55 at L43).
2. **Two row families were interleaved.** The table holds `Version 0` (60 rows,
   sampled to 75) and `Version 100` (84 rows, sampled to 80) and 21 of the 51
   groups carry both; grouping by `Hireling|*SubType|Act|Difficulty` alone merged
   them — Act 1 `Rogue Scout|Fire - Normal` advertised levels 3/25/36/49/67, two
   progressions interleaved, with 16 `(group, level)` collisions. A variant now
   carries the family it answers from (the lineage sampled to the deeper level,
   which is what D2R hires) and every lookup is filtered by it
   (`variant registry covers hireling rows and one row family each`). Three
   `Barbarian|2hs-*` groups also carry two descriptor ids whose sampled attribute
   rows are identical; those stay merged, which the family test notes.
3. **Illegal hireling equipment was accepted, twice over.** A request naming
   Magefist in the hireling's *helmet* slot, and Magefist on a *Cap* base, both
   came back feasible through `/inspect` (`{ok: true, reasons: []}` from
   `/mercenary-check`), while the same pairings on the hero are refused.
   `mercenaryEligibility` compared only level/str/dex, class-reserved item types
   and — for weapons only — handedness; and `reserveMercenary` was a second gate
   that skipped the check whenever there was no shared stock, so with no inventory
   nothing was checked at all.
   Both now decide slot and base from the tables: the base's own slot and the
   item's slot must be the requested slot, a non-runeword item must sit on its
   fixed base, a runeword must fit the base's item types and have enough sockets.
   Evidence (`hireling gear is refused when the slot or the fixed base is wrong`):
   `Magefist is gloves gear, not helm gear`, `fixed to the tgl base`,
   `tgl is gloves gear` from the picker helper, and
   `Invalid mercenary gear for helm: …` from `Service.evaluate` with no stock, no
   picker and no helper in the call path. Genuine hireling gear (Spirit Forge on
   `xng` in armor) stays available.
   Consequence worth knowing: hireling gear data is validated like hero gear now.
   The sharing browser test carried `rolls: {"3:dmg%": 88}` on The Gnasher — every
   property of that unique is fixed, so the override was always invalid and had
   only ever been ignored; the fixture now rolls Tarnhelm's magic find, which the
   tables do give a range for.

## 4. Acceptance

- [x] 4.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.

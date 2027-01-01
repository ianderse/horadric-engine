# Tasks

## 1. Review and cancellation

- [x] 1.1 Add validated restore differences by identity and resource count. Test equal-count replacements, affected builds, a stale revision, malformed final entry and repeated restore.
      `stashDiff(before, after)` (`web/stash.js`, typed in `web/stash.d.ts`)
      compares runes, gems, base codes, runewords, charms and uniques by identity
      and count rather than by list length, and names the builds that reference a
      changed resource together with the slot it is installed in. `showStash`
      reviews the selected backup against the stash re-read at selection time,
      keeps the review open until it is confirmed, offers Cancel, and binds the
      confirmation to the revision that was reviewed.
      Evidence: 4 new cases in `test/stash.test.ts` (16 total) — an equal-count
      swap of two one-socket bases shows as a removal and an addition, an
      unchanged backup stays identical across a moved revision and timestamp, a
      malformed final entry is refused by the preview, and rolls/runes/counts are
      separated from copy identity. Existing stale-writer coverage retained.
      Browser: "a stash backup is reviewed by identity and revision before it
      replaces anything" — cancel leaves the data alone, confirming an illegal
      roll fails as an engine rejection and not as a revision conflict, an
      identical backup is confirmable and inert, and a second tab changing the
      stash forces a fresh comparison.
      Residual: "affected builds" is verified in the browser, where the library
      lives; the node tests cover the pure difference only.
- [x] 1.2 Add upgrade cancellation and server worker cleanup. Verify immediate retry, changed filters and delayed responses cannot apply a superseded swap.
      Every search owns an `AbortController`; changing a filter or pressing Cancel
      aborts the in-flight request, retires its serial number and removes the row
      list, so nothing from it can be applied. `/upgrades` terminates its worker
      after answering (`src/planner.ts`), so a cancelled or completed search
      returns its capacity.
      Evidence: browser "a cancelled upgrade search cannot apply, and gives its
      capacity back" — the answer is held by a page-side `fetch` wrapper (so the
      arrival is deterministic), Cancel is pressed, the delayed answer is then
      released and never appears, a re-search with a different filter reaches the
      server and wins, and only that newer row is applicable.
- [x] 1.3 Show both exact items, set losses, cost, missing resources and timing. Test contested Lore, a two-piece set loss, a 100 FCR Magefist swap and unchanged hard points.
      Each row expands into "Both sides of this swap": what is worn now, what
      would be worn, which set bonuses are lost or gained (`setChanges`, computed
      in the route against the loaded tables), score before/after at the chosen
      objective, frames per cast before/after with the equal-damage percentage,
      and the price or "no price given". Recommendations carry `replaceExact`,
      `replaceName`, `fillers`, `framesBefore`, and their runes fall back to the
      word's own recipe for bought words. A top-level `shortages` list states what
      a craft would still need after other slots and the hireling have taken their
      share (from `Stock.craftShortage`), capped at two per slot and twelve total.
      Evidence: browser "an upgrade row discloses both items, the set bonus it
      loses and the tier it crosses" (Magefist at 100 FCR, the two-piece Iratha's
      Finery loss, 9 → 8 frames; after the swap is applied the stored ranks are
      unchanged, the draft's own allocation is exactly what it was — `spareStats`
      still vitality, no allocation field added, `keep` still empty — while the two
      points the set gloves had been holding back are visibly released in the
      budget readout, `2 reserved` → `— reserved`) and "a catalog swap states the
      craft shortfall and asks before changing ownership" (an unowned craft names
      the missing rune and base and leaves ownership alone until confirmed).
      `test/planner-upgrades.test.ts` is 8 tests, including the row payload with
      its set loss and the shortage arithmetic cross-checked against the recipe
      plus the no-deficit case.
      Residual: a row forecasts set losses and timing, not the requirement
      reservation its item will cause; that consequence is reported in the point
      budget after the swap is applied, and Undo takes it back.
      Contested resources are covered at the shared-inventory layer
      (`test/stash.test.ts`: one loose Ort cannot serve two crafts, a finished
      word costs nothing) and by the post-reservation arithmetic above; the
      upgrade search is not separately tested for a rune that exists but was
      claimed by a higher-scoring slot.

## 2. Encounter controls

- [x] 2.1 Expose missing and ambiguous legacy targets with explicit repair. Test duplicate localized names, obsolete IDs and a difficulty change causing a point deficit followed by Undo.
      `resolveMonster` (`src/optimize.ts`) answers `resolved`, `ambiguous` or
      `missing` for a stored `monsterId` or free-text name, `Optimizer#
      duplicateMonsterNames()` lists the duplicated localized names, and
      `/target-resolve` exposes both. The Target dialog's `#t-diagnose` block
      keeps the text the build carried, refuses to score a guess, offers one
      distinct choice per matching row, names an id that is no longer in the
      tables, and for a resolvable reference prints the per-difficulty base
      resistances it resolves to.
      A pool that cannot cover the ranks is reported before any request:
      `refresh()` compares the spent ranks against `total()` (level plus quest
      points for the difficulty), withdraws the previous result, prints the
      deficit in `#status` and `#stats`, and leaves the ranks untouched; removing
      points or pressing Undo restores calculation.
      Evidence: browser "a stored monster reference that no longer means one
      thing offers the choices" (ambiguous "Skeleton" offers distinct rows, the
      Options field retains the original text, nothing is scored, choosing a row
      makes it calculable; an obsolete id is named as dead and offers no fake
      repair) and "a difficulty change that outspends the pool reports the deficit
      and keeps the ranks" (Hell 100 / 101, Normal gives 93 → "7 too many",
      damage readout withdrawn, stored ranks byte-identical, Undo clears it).
      `test/target-resolution.test.ts` and `test/planner-routes.test.ts` cover the
      verdicts, the per-difficulty resistances and the rejection of an
      out-of-range level.
- [x] 2.2 Display per-element base, override, immunity, sunder and final combat steps. Compare against simulation output for all=40, fire=0, clearing fire and an immune component.
      `resistanceBreakdown(req, target?)` (`src/service.ts`) returns per-element
      `TraceElement`s carrying `steps` (`base`, `override`, `sunder`, `curse`,
      `pierce`, `immunity`, `crit`, `expected`, `unsupported`), the applied aura,
      whether the immunity was sundered and which sources are unmodelled.
      `/resistance-trace` exposes it; the sheet renders it in `#trace-detail`
      (`#trace-out`), lazily on open and guarded by a serial so a late answer
      cannot overwrite a newer draft.
      Evidence: `test/resistance-trace.test.ts` reconciles all = 40, fire = 0, a
      clearing override, an immune component with and without sunder;
      `test/planner-routes.test.ts` cross-checks the chain against the
      `result.trace` the same draft gets from `/inspect` and checks that an immune
      `/inspect` says it has no direct damage. Browser: "the sheet lays out each
      element's resistance chain and drops it when it stops being true" — the
      chain reconciles to the table total, disappears when the override is cleared
      and an immunity makes the trace meaningless, and returns after Undo.
      Residual: the engine applies a curse at one fifth strength before testing
      the ≥ 100 path and at full strength after; the trace reports the applied
      value, not the assumption, and is disclosed in
      `OVERNIGHT_PROGRESS.md`.

## 3. Speed controls

- [x] 3.1 Add row removal, full tier displays and before/after timing comparisons. Test invalid first row, terminal tier, 104 to 105 FCR, 12.5% gain and recovery-only differences.
      Every timing row has its own Remove control; saving re-validates the whole
      profile, marks the offending row and names it in the message, and a rejected
      save leaves the stored profile in force. `tierAt` now lives in
      `web/compare.js` and is imported by the sheet, so a comparison cannot
      disagree with the panel; `buildComparison` adds cast/recovery tier threshold
      and frame rows beside the existing measured values, and a what-if previews
      the tier it crosses plus the projected damage-per-second at equal damage.
      Evidence: browser "a timing row is removable, and an invalid first row is
      refused by number" (row count drops, cancel keeps the saved profile, the
      removed terminal tier stops being offered), "the built-in estimate previews
      104 then 105 FCR as nine then eight frames, worth 12.5%" (with the table's
      own unverified provenance still on screen, nothing saved, nothing added to
      Undo, and the terminal tier saying so) and "a recovery-only difference names
      its tier change while damage stays equal" (8 → 5 frames across the measured
      63 % FHR threshold with identical expected DPS on both sides).
- [x] 3.2 Automate five increments and five decrements at fixed screen coordinates in hit and DPS modes. Record button position and scroll across animation frames at both viewport widths.
      Browser "rank steppers stay exactly where they are while damage crosses a
      width boundary": for 1440 × 900 and 390 × 844, in damage-per-hit and DPS
      scoring, the `+` and `−` rank buttons are clicked five times each at
      coordinates captured once, each click observed after the recalculation and
      autosave have settled. The buttons' bounding rectangles must equal the
      original and `window.scrollY` must not move after every single click, the
      run must return to the starting rank, and the damage readout must have
      changed string width during the run (asserted, so the test cannot pass by
      holding damage constant). No layout change was needed: the run is green as
      written.

## 4. Acceptance

- [x] 4.1 Run npm run build, npm run typecheck, npm test, npm run test:browser and openspec validate --all --strict. Record the table revision, desktop and phone results, and any remaining gaps in OVERNIGHT_PROGRESS.md. Keep unverified scenarios open.
      Recorded in the "4. complete-planner-controls" section of
      `OVERNIGHT_PROGRESS.md`: table revision `f47a440`, desktop 1440 × 900 and
      phone 390 × 844 results, command output counts, and the residuals below and
      in 1.1 / 1.3 / 2.2.

## Residuals kept open

- The upgrade search's shortage list is not tested against a rune that is present
  in stock but consumed by a higher-scoring slot; that accounting is proven at the
  shared-inventory layer instead.
- Installed filler charms are verified at the shared-inventory layer only
  (carried forward from `equip-mercenaries`).
- Curse strength inside a ≥ 100 % resistance path is an engine assumption; the
  trace reports the applied number without endorsing the order of operations.
- Reimagined timing tables remain unverified. The sheet only ever shows a player
  profile or the engine's own estimate, and the estimate labels itself
  "D2R Sorceress estimate, unverified in Reimagined"; nothing here scores damage
  from an unverified timing rule.

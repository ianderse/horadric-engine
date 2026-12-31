# Offline `.d2s` import — compatibility status

Local, read-only import of an offline D2R Reimagined character. The file is
picked by the player, read in the browser only, and never written, uploaded
or logged. The public URL importer is separate and unchanged.

## Supported-format matrix

| Header version | Reimagined table profile | Status |
|---|---|---|
| 96 | — | Not verified |
| 97 | — | Not verified |

No profile is verified yet: enabling a version requires a consented save
checked against independently recorded in-game values (class, level, hard
ranks, attributes, rewards, inventory locations, exact item values).
Until then `web/d2s.js` rejects every save with a specific reason after
bounded header and section-boundary checks, and writes nothing.

## What will be mapped (once verified)

- Class, level, hard ranks (preserved separately from gear bonuses),
  unspent points, earned rewards, allocated attributes.
- Weapon sets, bases, item identities, per-copy rolls, ordered socket
  contents — mapped by table identity only.
- Unmapped locations, effects and items are reported as omissions, never
  substituted. Levels above 99 are offered as an explicit level-99
  projection or cancelled, never silently trimmed.

## Blockers

- A consented Reimagined `.d2s` fixture verified against in-game values.
- Independent confirmation of the save layout for the supported profile.
  Neither the Reimagined browser editor nor d2rr-toolkit is a selected
  dependency; any reader code adapted later must be license-reviewed.

# Five small faults in features just shipped

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

The reviews of the last features found faults a person using them meets, deferred as minor while
each feature shipped. Five of them say or do the wrong thing on screen; this fixes those five.

## Behaviour

1. **"Saved 1 files"**: saving each chosen part to a file of its own, with one file left (the rest
   had nothing the format holds), the toast says "Saved 1 file next to the model". The ZIP's
   "({count} files)" is plural-aware too.
2. **Best side, an answer for other settings**: an answer that comes after the way up, the
   overhang angle or the unit changed lays nothing, as one after the model moved already does.
   The side was best for what was asked.
3. **Best side, a failure said**: a search that fails says "Couldn't find the best side" under
   the buttons, until the next press, a lay, or the model moving.
4. **The far size after a stop**: stopping Changes while it measures a scan against a mesh, or a
   measure that fails, keeps the "Leave out points further than" field, with its size, as the
   smallest change's field is kept.
5. **Save alignment after a failed ask**: when asking for the fit saved for a pair fails (not a
   pair with none), Save alignment is still offered once Align fits it; a save the server refuses
   says so, as it does now.

## Non-goals

- The other deferred minors (a late Save or Forget, the alignment cap, the each-part progress, the
  ±180° seam, a raycast through a cut).

## Decisions (my calls)

| # | Decision |
|---|---|
| 1 | `n('threedviewer', 'Saved {count} file next to the model', 'Saved {count} files next to the model', …)` and the same for the ZIP. |
| 2 | `layBestSide` keeps `up`, `settings.overhangAngle` and the unit it asked with; a different one when the answer comes drops it. |
| 3 | `usePrintCheck.bestSideFailed` (ref), set in the catch for a search of this opening that was not stopped, cleared where `alreadyBest` is; the card shows it in its live region. |
| 4 | `useVersionChanges`' cancelled and error states keep `scanMesh` and `farMm` from the run. |
| 5 | `useSavedAlignment.load` sets `canEdit` true when the ask fails for the pair still compared, then throws as before (the viewer logs it). |

## Testing

- Wiring (`exportChosenWiring.test.js`): the toasts use `n` for the counts.
- `usePrintCheck.test.js`: an answer after the up or the angle changed lays nothing; a failed
  search sets `bestSideFailed`, and the next press clears it.
- `printCheckCard.test.js`: the failure is said.
- `scanChanges.test.js`: stopped or failed, the state keeps `scanMesh` and `farMm`.
- `useSavedAlignment` test: a failed ask leaves Save offered once aligned.

# Choosing the smallest change Changes colours

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Compare's **Changes** leaves a change uncoloured when it is smaller than a tolerance the viewer
picks: 0.05 % of a mesh's diagonal (at least 0.01 mm), or three point spacings between two
scans. The three Changes specs (`2026-12-04-version-changes-design.md`,
`2026-12-06-scan-changes-design.md`, `2026-12-07-scan-mesh-changes-design.md`) left "a setting
for the tolerance" out. The automatic value suits two exports of one CAD model, but not every
job:

- A machinist checking a scan of a part against its CAD model works to a drawing's tolerance,
  say ±0.2 mm, and wants exactly what is outside it coloured, not 0.05 mm of scanner noise.
- An architect comparing two surveys of a building wants walls that moved by more than 5 mm,
  not the 1 mm differences of two scanner positions.
- A designer looking for a 0.02 mm fillet change on a 300 mm part finds the automatic
  0.15 mm hides it.

## Behaviour

- **In the key**, under the colours, the smallest change coloured becomes a number field:
  "Colour changes over [0.087] mm", in the unit the key already writes lengths in. The field
  holds the size in use, the automatic one until it is changed.
- **Changing it** measures again with that size: what is coloured, the largest of each, the
  colours' range and "Nothing changed by more than …" all follow. An empty field, 0 or a
  negative number puts the automatic size back.
- **Automatic** is a button beside the field while a size of one's own is in use; it puts the
  automatic size back and measures again.
- The size chosen is kept while the same two models are compared: pressing Changes off and on
  keeps it. Comparing another version or file, or opening another model, goes back to the
  automatic size.
- It works for every kind of Changes: two meshes, two scans, and a scan against a mesh.

## Non-goals

- **Choosing the colours.** Orange and purple were picked to be told apart with any colour
  vision and from the ghost's blue; a choice adds a control for little gain.
- Remembering the size between sessions, or per file. (Done per pair compared: `2026-12-07-remember-changes-sizes-design.md`.)
- A separate size for what was added and what was removed.
- Colouring by a maximum as well (a band).

## Anti-goals

- A size that hides changes without saying so: the key always shows the size in use.
- A field that measures again on every keystroke of a large model.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | A `toleranceMm` option, null for automatic, given to each measure (`measureChanges`' caller, `measureCloudChanges`, `measureSurfaceChanges`, the worker jobs and the client), and Changes run again with it. | One path for the three kinds. A mesh measured again costs its measuring time, a few seconds on a large model, once per change of the field. |
| B | Recolour from the stored distances without measuring again. | Instant for two meshes, but the two scan kinds keep only the points past the automatic size, so a smaller size would still need a new measure: two paths. |
| C | A slider. | Its range would have to cover 0.001 mm to metres; a typed number is what a tolerance on a drawing is. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| When it measures again | On the field's `change` (Enter or leaving it), not on `input`. |
| Where the size lives | `ThreeViewer.changesToleranceMm` (null: automatic), passed to `useVersionChanges.run(..., { toleranceMm })`, reset by the watch that clears the colours for another comparison or model. |
| What the state says | `state.automatic` (whether the size in use is the automatic one) beside `state.tolerance`. |
| The unit | The key's: it gets `perMillimetre` (display units in one millimetre) and `unitSuffix`, so the field reads and writes what the key shows. |
| Smallest size | Any positive number. The floor of 0.01 mm stays for the automatic size only. |

## Testing

- `versionChanges.test.js`, `cloudChanges.test.js`: a `toleranceMm` given is used, in the
  positions' units, and the automatic size without one.
- Worker and client tests: the option reaches the job.
- `useVersionChanges` tests: each kind measured with a size given; `state.automatic`.
- `VersionChangesKey` test: the field shows the size in the key's unit, emits the size in mm
  on change, nothing for an empty field (automatic), and the Automatic button.
- Viewer source test: the size is passed to `run`, a change measures again when colours are
  shown, and another comparison resets it.
- Browser (`version-comparison.spec.ts`): two versions of a model whose largest change is
  known; a size above it says nothing changed, Automatic colours it again.

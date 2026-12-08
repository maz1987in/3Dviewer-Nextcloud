# Remember the Changes sizes for a pair compared

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Compare's Changes has two sizes typed in its key: the smallest change coloured
(`2026-12-07-changes-tolerance-design.md`) and, for a scan against a mesh, how far a point may be
from the mesh before it is left out (`2026-12-07-scan-far-points-design.md`). Both go when another
comparison or model comes, and that spec left out "remembering the size between sessions, or per
file". Someone checking each new scan of a part against its CAD model types the same bench
distance and the same tolerance every time: the pair is the same, the sizes are the pair's.
A fit for the pair is already kept (`2026-12-07-save-alignment-design.md`); its sizes should be too.

## Behaviour

- **A size typed for a pair is kept for that pair**: the open file and another file compared with
  it, or the open file and its earlier versions, which are one pair: last week's check compares
  another version than this week's, and the sizes are the file's. Comparing the pair again, in this
  session or a later one, starts Changes with the sizes last typed for it, the fields showing them.
- **Another pair** starts with its own sizes, or none: the automatic tolerance and no points left
  out, as now.
- **Both sizes back to automatic and empty** forget the pair.
- **Kept in this browser**, as the panel's state and bookmarks are: not on the server, not for
  other people or other devices.
- **A public share, or a model not saved in Nextcloud**, keeps nothing: there is no file to name the
  pair by. The sizes work as now for the comparison in view.
- **At most 100 pairs** are kept; typing a size for a 101st forgets the one used longest ago.

## Non-goals

- Sizes kept on the server, or shared with whoever opens the pair.
- Sizes per file alone (whatever it is compared with): a scan's bench distance depends on the mesh
  it is measured against, and a tolerance on the pair's accuracy.
- Remembering whether Changes was on.

## Anti-goals

- A size from one pair used for another.
- A stored value that is not a positive, finite length used at all.
- Storage failing (full, blocked, private mode) breaking Changes.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | `localStorage`, `threedviewer:changes-sizes`, keyed `<open file id>|<pair>`: `file-<id>` as the saved fit names another file (`alignmentKey`), and `version` for any earlier version. | No server change; kept per browser, as the panel's state; nothing to migrate. |
| B | On the server, beside the saved fit. | Follows the user across devices, but a table, an API and permissions for two numbers, and a fit is saved deliberately while a size is just typed. |
| C | In the URL of a view link. | Links hold no comparison today. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| The store | `utils/changesSizes.js`: `changesSizesKey(openFileId, pair)` (null for an id that is not a positive integer or no pair); `readChangesSizes(key, storage)` gives `{ toleranceMm, farMm }`, each a positive finite number or null, both null for a key not kept, unreadable storage or JSON; `writeChangesSizes(key, sizes, storage)` keeps them, newest last, at most `MAX_CHANGES_PAIRS = 100`, and forgets the key with both null; it never throws. |
| The pair | `changesPairName({ source, fileId, versionId })`: `alignmentKey`'s `file-<id>`, or `version` for any version (a saved fit is per version, as each version is placed differently; a size is the file's). `ThreeViewer.changesPairKey`: null on a public share; else `changesSizesKey(props.fileId, changesPairName(…))`. |
| Load | The watch that clears Changes for another comparison or model also watches `changesPairKey`, and sets both sizes from `readChangesSizes`: the compared file's id is set after its model, so the key can change after the model does. |
| Save | `setChangesTolerance` and `setChangesFar` write both sizes for the pair. |

## Testing

- `changesSizes.test.js`: the key; round trip; values not positive and finite read as null; a
  key not kept, bad JSON, a storage that throws; both null forgets; the 101st pair forgets the
  oldest, and writing a kept pair makes it newest.
- `changesToleranceWiring.test.js`: the pair key, the watch loading the sizes, the setters saving.
- Browser (`version-comparison.spec.ts`): a far size typed for a scan against a version, the
  viewer opened again on the same file: the field shows it and Changes leaves the points out.

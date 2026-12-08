# One download per file, whatever path finds it

## Why

The viewer and the thumbnail loader look a model's companions up by path, and both lookups can find one file from two paths:

- `getFileIdByPath` matches names case-insensitively and finds a texture by its name in another folder.
- The thumbnail loader's `locate` falls back to the name beside the model.

A USD stage written on Windows naming `Checker.PNG` and `checker.png`, or two layers naming one texture from folders that are not there, then downloads that texture twice. In the viewer the two downloads run at the same time (six at once), so the dependency cache does not catch the second. The thumbnail loader runs them one at a time, but counts both against its budget, so a model with room for the texture once is refused a thumbnail.

## Goals

- Each file is downloaded once per load, in the viewer's USD gathering and in the thumbnail loader.
- The thumbnail budget counts it once.
- Each path still gets a `File` of its own: callers mark a file with where it was found (`_relativePath`, `_usdKeys`), and one shared object would carry only the last path's marks.

## Non-goals

- Two spellings of one folder each listing the folder (left from #378).
- Sharing downloads across loads, which the dependency cache does.

## Approaches

1. **Share by URL in `fetchUsdDependencies`, and by file id in the thumbnail loader's `fetchCompanion`** (chosen): the duplicate is caught where the path has become a file, which is the only place both paths are known to be one file; a new `File` over the same bytes costs no copy.
2. Fold paths case-insensitively in `gatherUsdCompanions`: misses the fallback by name from two folders, and would merge two real files that differ in case on a case-sensitive store.
3. A general in-flight cache in `fetchFileFromUrl`: would hand one `File` object to every caller, whose marks then clash, and widens the change to every format.

## Tests

- `tests/unit/loaders/usdDependencies.test.js`: a stage naming one texture in two cases downloads it once, and both entries carry their own name, path and keys over the same bytes.
- `tests/unit/thumbnails/backgroundLoad.test.js`: a stage naming one texture from two folders that are not there downloads it once, and fits a budget with room for it once.

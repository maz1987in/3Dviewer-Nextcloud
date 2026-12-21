# The file index skips hidden and `.no3d` folders however a model gets there

## Why

The app's file browser lists models from its own index. A full re-index leaves out every
model in a hidden folder (a name starting with a dot) and in a folder holding a `.no3d`
marker, at any depth below it. The file events that keep the index current did not apply
those rules:

- **Send to slicer** writes a temporary STL or 3MF into `.3dviewer_temp`. Its upload event
  indexed it, so the browser listed a `.3dviewer_temp` folder of slicer copies. The nightly
  clean-up deletes them without a signed-in user, so the listener ignores those deletes and
  the browser keeps listing files that are gone, until a manual re-index.
- A model uploaded into, moved into, copied into or restored into a hidden or `.no3d`
  folder was listed, and dropped again by the next re-index.

## What changes

One rule, `FileIndexService::isSkipped(Node)`, decides whether a model belongs in the
index: no folder on its path below the user's home starts with a dot, and none of them,
nor the home itself, holds `.no3d`. Every event path uses it:

| Event | Before | After |
|---|---|---|
| Model created or written | indexed | indexed unless skipped |
| Model moved or renamed | re-indexed at the new path | the same, or removed if the new place is skipped |
| Folder moved or renamed | paths rewritten | rewritten; removed if the new place is skipped; indexed from the files if the old place was skipped and the new one is not |
| Folder copied or restored | indexed from the folder down | the same, unless the folder itself is skipped |
| `.no3d` created in a folder | nothing | that folder's models are removed |
| `.no3d` deleted from a folder | nothing | that folder is indexed again, unless it is still skipped |

A re-index is unchanged.

## Approaches

1. **Check the rule in the service, on every path into the index** (chosen). The listener
   stays a router; `indexFile` itself refuses a skipped file and removes a row it had,
   which covers a model moved into a hidden folder without a separate branch.
2. Filter skipped folders out when listing. Cheap, but leaves the rows (and the ghost rows
   of deleted slicer copies) in the table, and every listing query would need the rule.
3. Make the slicer write its copies somewhere outside the user's files (app data). Fixes
   the worst case only, and changes how the slicer hands files over; out of scope.

## Costs

`isSkipped` walks the file's folders up to the home: one `nodeExists('.no3d')` per level,
answered from the file cache. An upload three folders deep costs about three more queries.

## Not changed

- Deletes made without a signed-in user (a background job) still leave their rows; this
  fix stops the slicer's copies from being indexed at all, which was the case that hit
  users.
- Which folders are skipped: still dot-folders and `.no3d`, the rules a re-index applies.

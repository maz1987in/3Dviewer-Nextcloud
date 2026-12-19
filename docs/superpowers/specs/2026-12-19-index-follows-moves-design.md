# The file browser follows models that are moved or renamed

## Why

The app's file browser lists models from its own index (`tv_file_index`), which
`FileIndexListener` keeps up to date from Nextcloud's file events. It handled created,
written and deleted files, but not `NodeRenamedEvent`, which is the only event a move or
a rename sends. On Nextcloud 35:

- a model moved from `a` to `b` stayed listed in `a`, and `b` showed nothing;
- a renamed model kept its old name;
- a model renamed to `.txt` stayed listed, and a `.txt` renamed to `.stl` was never listed;
- renaming a folder left every model below it under the old folder.

Only the manual "re-index" in the app's settings put the list right.

## Change

`FileIndexListener` also listens for `NodeRenamedEvent`:

- a file: indexed again if it is a model (the row is kept by file id, so its name, path
  and folder are updated in place); removed from the index if it was a model and no
  longer is one. A file that was never a model costs nothing.
- a folder: `FileIndexService::moveFolder($oldPath, $newPath, $userId)` finds the indexed
  folders at or below the old path in one query, then gives each one its new path in one
  UPDATE (folder, folder hash, and path as folder plus name). It works from the event's
  two paths, not by looking files up: the user's move waits for it, and a received share
  inside the folder is only moved to its new place after this listener runs, so a lookup
  would still find the share's files at the old path.

Everything runs inside a `try`: a failure is logged and never fails the user's move. As
for the other events, the index is kept for the user who makes the change.

## Measured

On Nextcloud 35 with SQLite, moving a folder with 200 models in 10 subfolders takes 104
queries and about 22 ms, the same as with 20 models. A first version that indexed each
file again by id took about 4 more queries per model (802 for 200).

## Not done

- Moves made by another user in a shared folder update that user's index, not the
  owner's: the same as for created and deleted files today.
- Rows left wrong by moves made before this change stay until a re-index.
- Hidden folders and folders with a `.no3d` marker are skipped by a re-index but not when a
  model is created, moved or renamed into one: the same as for created files today.
- Copies, deleted folders and the trash: followed in a later change (`removeFolder`, `addFolder`).

## Checks

Integration tests on a real Nextcloud: a model moved to another folder, renamed, renamed
to another type, a file renamed to a model, a folder renamed with models in it and two
levels down, next to a folder whose name starts the same way, and a folder move that costs
the same number of queries for 2 models as for 12.

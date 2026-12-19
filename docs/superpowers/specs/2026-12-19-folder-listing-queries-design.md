# Opening a folder in the file browser in a fixed number of queries

## Why

Opening a folder in the app's file browser calls `GET /api/files/list?folder=…`, which
answers with the folder's models and its whole tree of subfolders that hold models, at any
depth. `buildFolderStructureForPath` built that tree folder by folder: for every subfolder
it asked the index for that folder's subfolders (a LIKE query that returns every folder
below it) and for its files. That is two queries per subfolder, and the folder rows read
grow with the square of the number of folders.

On Nextcloud 35 with SQLite, a folder with 930 subfolders took 1,862 queries and 0.6 to
0.9 s to open, while the same data as a flat list took one query. On MySQL or Postgres
each of those queries is also a round trip to the database server.

## Change

- `FileIndexMapper::getFilesBelowFolder($userId, $parent)` reads every index row below the
  folder in one query, oldest entry first, with the escaped LIKE `getFolders` used.
- `FileIndexMapper::childFolders($paths, $parent)` gives the sorted immediate subfolders of
  the folder and of every folder below it, with the rules `getFolders` used: only the
  leading parent prefix comes off a path, a folder on the way to files is included, and
  paths compare case-sensitively as the database does.
- `getFolders` had no other caller and is gone. Its unit and integration tests now run
  against `childFolders` and `getFilesBelowFolder`, so the escaping and prefix cases they
  pin still guard the listing.
- The controller groups the rows by folder and builds each level in memory, with the
  same filtering, names and order as before.

The answer stays the same, with two differences:

- A folder's files came back in whatever order the database gave, which on Postgres can
  move a row to the end after a re-index updated it. They now come in index order (by id),
  for the folder opened and every folder below it.
- On MySQL, `SELECT DISTINCT` ignores trailing spaces, so of two folders named `a` and
  `a ` only one was listed. Both are listed now.

Every row below the folder is held in memory while the tree is built, as the default
listing of all models already does for all of them.

## Checks

- An integration test opens a folder with 2 subfolders and one with 12 and requires the
  same number of queries for both (10 against 50 before the change).
- An integration test pins the tree the browser gets: an empty folder on the way to a
  model kept, a folder with no models left out, sibling folders whose names differ only in
  case, and each folder's own models only, in the order they were indexed.
- The answer for the 930-folder tree is byte for byte the same before and after, and so
  is the answer for 22 folders over 42 index rows with LIKE wildcards, case variants,
  empty segments, numeric names and repeated names in their paths (SQLite).

# Fewer queries for the thumbnail status check

## Why

The Files list asks `GET /api/thumbnails/status?ids=…` for up to 200 model files at a time,
to learn which have a thumbnail, which the user may edit, and which were measured. On a
Nextcloud 35 with SQLite, one call for 200 models (half with a thumbnail) ran 1,101
database queries and took about 165 ms. On MySQL or Postgres every one of those queries is
a round trip to the database server, so the cost grows with the folder.

A trace of the SQL showed where the queries go, per file (5.5 on average):

- 4 queries: the file is looked up twice by id (a mount lookup plus a filecache row each
  time), once to find it and once again inside `NoteAccess::forUser` to judge the rights.
- 1–2 queries: the file's own thumbnail folder, and the PNG in it when the folder exists.
  Nextcloud's `AppData` already keeps the app's `thumbnails-v2` folder once found.

## Change

- `status` looks each file up once, and judges the rights from the nodes it found, through
  a new `NoteAccess::forNodes(Folder $home, array $nodes)`. `forUser` keeps its behaviour
  and now calls `forNodes` itself.

The answers stay the same, file for file.

## Not done

- Batch lookups of many ids at once: Nextcloud's public API looks nodes up one id at a
  time, and the private ones are off limits for an App Store app.
- The thumbnail folder and PNG checks stay one file at a time: listing the whole
  `thumbnails` folder would read every model's entry, on every call.

## Checks

- An integration test on a real Nextcloud counts the extra queries for each extra file in
  the call and allows at most 4 on average (5.5 before the change, 3.5 after).
- Unit tests: `forNodes` judges as `forUser` does, and `status` looks each id up once.

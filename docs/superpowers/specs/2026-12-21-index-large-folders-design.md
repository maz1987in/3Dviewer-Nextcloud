# Large folders are indexed in the background, and old `.no3d` rows are cleared

Follows [the hidden-folders fix](2026-12-21-index-skips-hidden-design.md), which left two gaps.

## Why

1. Some file events index a whole folder from its files while the user's request waits:
   - a folder copied or restored from the trash
   - a folder moved out of a hidden or `.no3d` folder, or a hidden folder renamed to a
     visible name
   - a `.no3d` taken out of a folder

   Each model costs about three queries, so a folder of tens of thousands of models keeps
   the move, delete or copy open for minutes. WebDAV clients and proxies time out, and a
   desktop client may retry a move whose source is already gone.
2. Models indexed from a `.no3d` folder before the fix stay listed until a re-index. The
   update's migration finds hidden-folder rows by their path, but a marker isn't in the
   path.

## What changes

1. **A budget for indexing in a request.** An event's folder walk lists at most
   `index_inline_limit` folders and models (app config, default 1000, about a second; other
   files cost nothing). When it runs out, it stops and queues `IndexFolderJob` with the
   user and the folder's file id, so a folder moved or renamed before the job runs is still
   found. The job indexes the whole folder again on the next cron run, unless it is gone or
   now in a hidden or `.no3d` folder. Rows already written are updated, not duplicated. A
   full re-index has no budget. A value stored with the wrong type falls back to 1000.
2. **A one-time job on update.** Migration `Version032500Date20261221000000` (not yet
   released) also queues one `ClearMarkedFoldersJob` for each existing user with indexed
   models. The job searches the user's files for files named `.no3d` (one file-cache query)
   and treats each as just added, which removes the rows at and below its folder. One job
   per user means a failure, or a web cron's time limit, costs that user only, and each
   user's mounts are set up and torn down separately.

## Approaches

- **Budget, then queue** (chosen). Small folders, the common case, are listed at once, as
  now. Only a big folder waits for cron, and the request stays bounded.
- Always queue. Simple, but every copied or restored folder would vanish from the browser
  for up to the cron interval (or until a page load, on AJAX cron).
- Index in a deferred PHP shutdown step. Still inside the PHP worker's time limit, and
  Nextcloud has no API for it.

For the old rows, a migration that checks markers inline would run during `occ upgrade`
for every user. The job does the same work without holding up the upgrade.

## Behaviour to know

- Between the request and the job, a big folder is partly listed.
- If the folder is deleted before the job runs, the job finds nothing and stops.
- The jobs run without a signed-in user. They use the user they were given.
- A web or AJAX cron runs a job under PHP's time limit for a request, and Nextcloud doesn't
  retry a queued job it killed. A folder too big for one run (tens of thousands of models)
  needs system cron, or a re-index. Before this change, the user's own request hit that
  limit.
- External storage that uses login credentials kept only in the session (common for SMB)
  can't be read from cron. A job for a folder there finishes with the folder partly listed.
- The marker search sees only what is in the file cache. A marker on external storage that
  was never scanned is missed.

# The sidebar opens models in Nextcloud 36's viewer without the old API

## Why

The "Open in 3D Viewer" button of the Files sidebar's "3D" tab calls `OCA.Viewer.open({ path })`.
On Nextcloud 36 that is a stand-in the server keeps for apps that have not moved to
`@nextcloud/viewer`. It logs a deprecation warning on every click, looks the file up over
WebDAV again although the sidebar already has it, and is removed in Nextcloud 39, when the
button would stop opening the viewer. Follow-up of
`2026-12-21-nextcloud-36-viewer-design.md`.

## Goals

- On 36 and later, the button opens the model the way a click on it in the Files list does.
- Nothing more for the sidebar to download.
- Nextcloud 31 to 35 unchanged.

## Non-goals

- Handing the viewer the folder's other files. The sidebar knows the file, not the list it
  is in. (In the Files app the address the action sets makes the list open the file again
  with its folder, which the viewer takes as the file it already shows.)

## Approaches

1. **Run the viewer's Files action for the handler (chosen).** Registering the handler
   registers `viewer-open-with-threedviewer` in `@nextcloud/files`' shared scope
   (`_nc_files_scope.v4_0.fileActions`). Its `exec({ nodes, contents, view, folder })` is
   what the Files list runs: it opens the server's viewer with that handler and keeps the
   URL in step (`openfile=true`, back button closes it). The sidebar's tab element is
   given `node`, `folder` and `view` by the sidebar, so all it has to do is pass them on.
   Reading the Map directly, as `registerSidebarTab.js` does for tabs, imports nothing.
2. `getViewer().open()` from `@nextcloud/viewer`. The full entry registers this app's own
   copy of the viewer as a candidate for the page; a newer copy than the server's would be
   elected and loaded instead of the server's.
3. `window._nc_viewer_scope.handlers_v2.service`. Only there once something has called
   `getViewer()`; not on a page where nothing was opened yet.

## Design

- `viewer/sidebarOpen.js`: `openFromSidebar({ node, folder, view, path })` returns a promise
  when it has taken the click over and `null` when the link should be followed.
  - When the server's viewer has the model handler (`serverViewerOpensModels()`): the
    action, its `enabled` passing for `[node]`, then `exec`. No action or no node: `null`.
    The stand-in is not used on 36: without the handler it has nothing to open the model
    with either.
  - Otherwise `OCA.Viewer.open({ path })` when there is one (31 to 35), as before.
- `ModelStatsTab` takes optional `node`, `folder` and `view` props, which the tab element
  (33 and later) passes on. When the Viewer app's `open` throws (31 to 35), the browser goes
  to the link, the app's page. On 36 the action never rejects: a viewer that fails to load
  says so itself, as it does for a click in the list.

## After review

- The 36 fallback to the app's page was dead code against the real action, and its test
  mocked an action that rejects. The test now covers the case that happens: the Viewer
  app's `open` throwing.
- The legacy tab (31, 32) passes none of them and keeps `OCA.Viewer.open`.

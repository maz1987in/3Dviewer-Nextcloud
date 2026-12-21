# Models open from Files on Nextcloud 36

## Why

Nextcloud 36 (due 2027-02-17) no longer has a Viewer app. The server builds in the
`@nextcloud/viewer` 2 library instead (nextcloud/server#63954). Measured against server
master on 2026-12-21:

- **The handler is never registered.** The server installs an `OCA.Viewer` stand-in for old
  callers, but it has no `registerHandler`. `main.js` finds the global, calls the missing
  function, and logs "Failed to register viewer handler". Clicking a model in Files then
  does nothing a person would want.
- **A single-file public share shows a file list, not the model.** On 36, initial state
  arrives as one JSON `<script id="initial-state">`, which the server copies into
  `window._nc_initial_state`. The app's own readers (`usePublicShare.js`,
  `utils/initialState.js`) look only for the old `<input id="initial-state-…">` elements,
  so they find no share.
- **Unaffected:** the backend (psalm against OCP master, 109 integration tests, 105 HTTP
  tests), and the app's own page, notes, exports, link previews and the sidebar tab.
  11 of the 38 Nextcloud e2e tests fail, all of them opening a model from Files or from a
  single-file share.

Anyone who upgrades to 36 loses the app's main way in, so the fix has to ship before 36
does.

## Goals

- On 36, a model opens in the viewer from Files, from a folder share, and from the
  sidebar's "Open in viewer", as it does on 35.
- On 36, a single-file public share shows the model on the page, as it does on 35.
- Nextcloud 31–35 keep working exactly as they do now, from the same release.

## Non-goals

- Comparing versions (`canCompare`), editing, or a slideshow of models. The handler sets
  `canSlideshow: false`: each model is a download and a load of its own.
- Moving the sidebar's "Open in viewer" off `OCA.Viewer.open()`. The 36 stand-in keeps
  `open({ path })` until Nextcloud 39. The alternative, `getViewer()` from the full
  package, would bundle the whole viewer into the app.
- Dropping the `OCA.Viewer` path. 31–35 need it until they are out of support.

## Approaches

1. **Register with `@nextcloud/viewer/register` (chosen).** This is the package's light
   entry: `registerHandler`, `canView` and `getHandlers`, without the viewer, in a 34 KB
   chunk. Its imports (`@nextcloud/files` 4, l10n, logger) are already in the bundle
   through `@nextcloud/vue` and `@nextcloud/dialogs`. The handler points at a custom
   element, so the Vue 2 bridge (`ViewerWrapper.js`) isn't needed: the app is Vue 3
   already.
2. **Bundle the full `@nextcloud/viewer`.** This puts the whole viewer, with its image,
   video and audio handlers, into the app's bundle. On 31–35 it would run beside the
   Viewer app, which the package calls unsupported. Rejected.
3. **The app's own Files action, opening the app's page.** This needs no library, but
   loses the modal, next and previous, and the sidebar beside the model. A step back from
   35. Rejected.

## What changes

1. **An init script registers the handler on 36.** A new entry,
   `threedviewer-viewer-init`, calls `registerHandler` with:
   - `id: 'threedviewer'`
   - `displayName: t('threedviewer', '3D Viewer')`
   - `tagName: 'threedviewer-viewer-handler'`
   - `group: '3d-models'`
   - `enabled`: every node's MIME type is one of `SUPPORTED_MIMES`, which moves out of
     `main.js` into a module both entries import
   - `onInit`: defines the element, importing the view only then

   A listener on `BeforeTemplateRenderedEvent` adds the script with
   `Util::addInitScript`, only when the server's major version is 36 or later. An init
   script runs before the viewer reads its handlers, which a regular script doesn't.
2. **The element.** `ViewerElement.vue` takes the viewer's props (`file`, `maxWidth`,
   `maxHeight`, `embedded`) and renders `ViewerComponent` with:
   - `fileid`: the node's `fileid`
   - `filename`: its `path`
   - `basename`: its `basename`
   - `mime`: its `mime`
   - `davPath`: its `encodedSource`
   - `active`: always true

   It is defined with `defineCustomElement(…, { shadowRoot: false })`, so Nextcloud's
   styles and the app's own reach it.
   - **It emits `loaded` as soon as the view is mounted**, not when the model is in. The
     viewer keeps an element hidden (`v-show`) until `loaded`. Waiting would hide the
     app's progress bar (percentage, Cancel) behind a bare spinner, and give the canvas a
     0×0 size to start from.
   - **It emits `errored` only if its own code fails to load.** A model that fails keeps
     the app's error box, with its reasons and suggestions, rather than the viewer's
     one-line message.
3. **The old path only where it exists.** `main.js` registers with `OCA.Viewer` only when
   `typeof OCA.Viewer.registerHandler === 'function'`. That is the case on 31–35, and it
   ends the error logged on 36.
4. **Initial state from either place.** `readInitialState` and `getPublicShareContext`
   read `window._nc_initial_state` (key `#initial-state-threedviewer-{key}`) first, then
   the input. This is the same order as `@nextcloud/initial-state`.
5. **The single-file share on 36.** Checked in the browser: 36 opens a single shared file
   in its own viewer by itself (`…/s/{token}/{id}?openfile=true`). With the handler
   registered, the model shows there, and the in-place mount would be a second viewer
   loading the same model. `main.js` therefore mounts in place only when the server's
   viewer has no model handler (`viewer/serverViewer.js`), which is the case on 31–35.
6. **The thumbnail pause.** `isViewerOpen()` also counts the 36 modal
   (`[data-handler]`), alongside `openfile=true` and `#viewer`.
7. **CI covers 36.** `info.xml` gets `max-version="36"`, so the version matrix includes
   server master. The e2e job checks out the Viewer app only for 35 and older. Activity's
   default branch is `main`, not `master`. The e2e test that waits for
   `OCA.Viewer.availableHandlers` also accepts `window._nc_viewer_scope.handlers_v2`.
   Whether the pinned `nextcloud-version-matrix` gives master for 36 is checked on the
   PR's first CI run.

## Tests

- **Unit:**
  - the handler definition: its MIME types, and `enabled` for models and for others
  - the element's mapping from a node to the props
  - `loaded` emitted once, at mount
  - `errored` when the view fails to import
  - `main.js` skipping the old registration when `registerHandler` is missing
  - both initial-state readers reading the map
  - the PHP listener adding the init script on 36 and not on 35
- **e2e** (CI's matrix, 35 and master): the existing suite unchanged, run on master. It
  is the measure: 38 of 38.

## Left to the builder

- File names, and whether `SUPPORTED_MIMES` lives in `src/viewer/` or `src/utils/`.
- The element's size inside the modal: 100% of the box it is given, or `maxWidth` and
  `maxHeight`. Checked in the browser.
- The init script entry's bundle budget in `scripts/check-bundle-size.mjs`.

## Limits

`@nextcloud/viewer` is at 2.0.0-beta.22. A later beta may change a prop or an event name.
The e2e run on master is what catches that.

## After review

- The element emits `update:canSwipe` with `false`: the 36 viewer keeps swipes on until a
  handler says otherwise, and a horizontal drag that turns a model would move to the next
  file in a folder of models.
- The `host.style.display = 'block'` line went: the viewer's `v-show` overrides it, and the
  modal's flex container sizes the element anyway.
- `window.t`/`window.n` are set when the element is defined, for pages that open a model in
  the server's viewer without running `main.js`.
- The e2e workflow skips the Viewer checkout when the server checkout has `apps/viewer`,
  not by branch name, so `stable36` works the day the version matrix starts returning it.
- Left for later: an `embedded` preview (`<nc-viewer-file>`, used by Files' link widget when
  no other provider matches) renders the full viewer in the small box; the app's own link
  card is matched first for model links. The sidebar's `OCA.Viewer.open` logs the stand-in's
  deprecation warning and has to move to the package API before Nextcloud 39.


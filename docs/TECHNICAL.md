# Technical Documentation

This document provides comprehensive technical information about the 3D Viewer for Nextcloud application architecture, implementation details, and advanced features.

## Table of Contents

- [System Architecture](#system-architecture)
- [Performance Monitoring](#performance-monitoring)
- [Multi-File Loading](#multi-file-loading)
- [Composables API](#composables-api)
- [Lazy Loading Implementation](#lazy-loading-implementation)
- [Model Loading Implementation](#model-loading-implementation)
- [Advanced Viewer Wiring](#advanced-viewer-wiring)
- [Thumbnail Generation System](#thumbnail-generation-system)
- [Print Check](#print-check)
- [File Versions](#file-versions)
- [View Links](#view-links)
- [File Units](#file-units)
- [Embedding](#embedding)
- [Point Clouds](#point-clouds)
- [Gaussian Splats](#gaussian-splats)
- [Parts](#parts)
- [View in AR](#view-in-ar)
- [Link Previews](#link-previews)
- [Note Notifications and Activity](#note-notifications-and-activity)
- [Note Review](#note-review)

## System Architecture

### High-Level Architecture

The 3D Viewer is a Nextcloud application that provides 3D model viewing capabilities through a modern web interface. It consists of a PHP backend integrated with Nextcloud and a Vue.js frontend with Three.js for 3D rendering.

```
┌─────────────────────────────────────────────────────────────┐
│                    Nextcloud Platform                      │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────┐  │
│  │   Files App     │  │   Admin Panel   │  │   Other     │  │
│  │                 │  │                 │  │   Apps      │  │
│  └─────────────────┘  └─────────────────┘  └─────────────┘  │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────────────────────────────────────────────────┐ │
│  │              3D Viewer Application                     │ │
│  │  ┌─────────────────┐  ┌─────────────────────────────┐  │ │
│  │  │   Backend       │  │        Frontend             │  │ │
│  │  │   (PHP)         │  │        (Vue.js + Three.js)  │  │ │
│  │  └─────────────────┘  └─────────────────────────────┘  │ │
│  └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

### Architecture Principles

- **Modularity**: Clear separation of concerns between frontend and backend
- **Performance**: Optimized for large 3D models with streaming and compression
- **Security**: Permission-based access control and CSRF protection
- **Extensibility**: Easy to add new 3D formats and features
- **Accessibility**: WCAG compliant with keyboard navigation support

### Backend Architecture

#### Core Components

**Controllers:**
- **`ApiController`**: OCS endpoints (`/api`, `/api/files`, `/api/file/{id}`)
- **`FileController`**: App routes for authenticated streaming/listing (`/file/{id}`, `/files`)
- **`PublicFileController`**: Public share streaming (`/public/file/{token}/{id}`, sibling MTL)
- **`PageController`**: Frontpage route returning the app shell
- **`SettingsController`**: User settings management (`/settings`)
- **`SlicerController`**: Slicer integration and temporary file handling (`/api/slicer/temp`)
- **`ThumbnailController`**: Thumbnail status and upload (`/api/thumbnails/status`, `/api/thumbnail/{fileId}`)

**Slicer temp file security posture:**
- Temp folder: `.3dviewer_temp` under each user’s home.
- Expiry: 24h enforced on access and cleanup; public share expires at now+24h.
- Cleanup: cron every ~6h plus per-request cleanup of old files/shares.
- Limits: per-upload cap 50 MB; folder cap 200 MB; filename sanitized/forced to `.stl`.
- Validation: MIME/header check for STL; access restricted to owner; public shares deleted on removal/expiry.
- Headers: downloads served with no-cache and content-length; CORS allowed for slicers.

**Services:**
- **`FileService`**: File operations and validation
- **`ShareFileService`**: Public share file handling
- **`ModelFileSupport`**: 3D format support wrapper (delegates to `SupportedFormats`)
- **`FileIndexService`**: Database-backed file indexing for navigation. `FileIndexListener` keeps it current from the file events: a created, written, moved, copied or restored model is indexed unless a folder on its path below the home is hidden or a folder on it, or the home, holds `.no3d` (`isSkippedFolder`, one `nodeExists` per level; a missing marker is asked of the storage, which on external storage is a round trip). A re-index applies the same rules on its way down and skips that check. A folder moved into such a place loses its rows; one moved out of one is indexed from its files. Putting a `.no3d` in a folder (created, moved, renamed or restored from the trash, which sends only its restored event) removes the rows at and below it; taking it out indexes the folder again. Indexing a folder for an event (moved out of a skipped place, copied, restored, or whose marker went) walks at most `index_inline_limit` folders and models (app config, default 1000) inside the user's request; past that it stops and queues `BackgroundJob\IndexFolderJob` (`user`, `folder`: the folder's file id), which finds the folder wherever it is now (`FileIndexService::finishFolder`) and indexes it again without a limit. A re-index has no limit. Migration `Version032500Date20261221000000` removes the rows the events left in hidden folders before 3.25 (`FileIndexMapper::deleteInHiddenFolders`) and queues a `BackgroundJob\ClearMarkedFoldersJob` for each existing user with indexed models (`user`), which searches that user's files for `.no3d` and follows each as just added (`FileIndexService::clearMarkedFolders`). See [the large folders spec](superpowers/specs/2026-12-21-index-large-folders-design.md). See [the spec](superpowers/specs/2026-12-21-index-skips-hidden-design.md).
- **`ThumbnailService`**: One thumbnail per file version, stored in IAppData
- **`ModelDrawingService`**: A simple STL, OBJ, PLY, GLB or 3MF drawn without a browser, with the readers and the renderer in `Service/Drawing/`
- **`EmbeddedThumbnailService`**: The picture a G-code, 3MF or FreeCAD file carries of itself

**Constants:**
- **`SupportedFormats`**: Centralized format definitions and MIME type mappings (single source of truth)

**Models:**
- **`Application`**: App configuration and metadata
- **`MimeType`**: MIME type handling and registration

#### API Design

**OCS Endpoints:**
```
GET /ocs/v2.php/apps/threedviewer/api              # index (hello)
GET /ocs/v2.php/apps/threedviewer/api/files        # list files
GET /ocs/v2.php/apps/threedviewer/api/file/{id}    # stream file for current user
```

**App Routes:**
```
GET /apps/threedviewer/file/{id}                   # stream file
GET /apps/threedviewer/files                       # list files
```

**Shares without download** (`DownloadLimit`): a colleague's share can have "Allow download"
turned off. `GET /apps/threedviewer/api/file/{id}` then answers as Nextcloud's own WebDAV does:
403 when the share's `canSeeContent()` says no (Nextcloud 32 and later, where the
administrator may turn off showing such files). Nextcloud 31 has no such setting and refuses
them all; models are still sent there, as people have always been able to open them, with the
pictures they name (the client asks for a refused one again with `?model={id}`), and no other
pictures. `GET /api/file-settings/{id}` has `canDownload`, and where it is false the viewer
offers no Export, Save next to the model, Send to Slicer, repaired file or design STL
(`useDownloadAllowed.js`). A file the user also has some other way, with download, is not
limited. This is about what is offered, not copy protection.

**Public Share Endpoints:**
```
GET /ocs/v2.php/apps/threedviewer/public/file/{token}/{id}
GET /ocs/v2.php/apps/threedviewer/public/file/{token}/{id}/dep/{name}
GET /ocs/v2.php/apps/threedviewer/public/file/{token}/{id}/mtl/{mtlName}   # deprecated alias of /dep/
```

`/dep/{name}` serves a companion file — a material, one of its textures, or a glTF
buffer — for the model identified by `{id}`. Anonymous callers cannot reach the
file-listing API, so there is no id to fetch these by; the name is the handle instead.
A name is only served when the model itself declares it (`mtllib`, `map_*`, `bump`,
`refl`, a glTF `buffers[].uri` / `images[].uri`, or a PNG or JPEG a loose USD stage names),
which is what stops a share link from becoming a way to name-guess files beside the model
that were never shared. A model format is never served this way, whoever names it: a USD
layer the shared stage references is not shared by being referenced.

That holds as long as whoever writes the model may show the files it names. A link to a
folder shares them all. For a link to the model alone, `ShareFileService` serves nothing
beside it when someone can edit the model without its folder (`CompanionAudience::isEditedAlone()`,
the link itself included), or when the link was made by someone who has the model alone;
otherwise the files are looked for where the person who made the link has the model, on the
model's own mount.

A USD stage's images are read two ways (`usdDependencies()`). A text layer's are the values
between `@` marks in its first 16 MiB, as for glTF and COLLADA, found by a forward scan that
stops at `BinaryModelScanner::MAX_TEXTURES` images or 100,000 marks (a crafted layer of
millions of `@a.png@` would otherwise be built into an array first).
A binary layer's (a crate, told apart from a text `.usd` by its `PXR-USDC` magic) are in its
TOKENS section, where every name and asset path of the stage is kept once: the bootstrap
gives the table of contents' offset, the table the section's, and since crate 0.4.0 the
tokens are LZ4-compressed (OpenUSD's TfFastCompression: a leading 0, then one LZ4 block).
`BinaryModelScanner::usdTexturePaths()` reads the last TOKENS entry, as three does, with
seeks; refuses a compressed length longer than its output could need (LZ4's compress bound)
before reading it, so a crafted crate cannot have each request read the whole model;
decompresses at most 4 MiB (`lz4Block()` checks every length against what is left of the
input and the limit); and takes the tokens ending in `.png`, `.jpg` or `.jpeg`, trimmed as
the viewer trims them. Either way a path is declared only if the file it names once
normalised is an image: `file:///x/a.mtl?.png` names `a.mtl`. Only the shared stage's own
declarations count, so the textures of a layer it references are not served either.

Each declared reference is reduced to a path inside the model's folder by
`ModelDependencyResolver::normalise()`, and the client asks for the names the same rules
give (`normaliseRef()` in `src/loaders/textureReferences.js`; a table both test suites read,
`tests/fixtures/texture-references.json`, holds the two to the same answers):

- **Relative paths** have `\` folded to `/` and `..` collapsed; one holding a NUL or a
  segment made only of dots and spaces (`...`, `.. `), which storage on a Windows share may
  read as `.` or `..`, is rejected, wherever that segment is. A material's maps are
  relative to the material: the map is joined to the material's folder before it is
  normalised (`mats/chair.mtl` naming `../textures/wood.png` is `textures/wood.png`, and
  naming `wood.png` is `mats/wood.png`). The client does the same join
  (`parseMtlTexturePaths()`, with `normaliseRef()`'s `directory`), in the background queue
  and the viewer; the table's `mtl` rows hold both sides to it.
- **Relative paths that climb above the model's folder** — `..\..\textures\wood.jpg`,
  `../maps/wood.png`, or `textures/../../wood.jpg`, which climbs out once collapsed — are
  how 3ds Max and other exporters write a path relative to the project rather than the
  model, while the texture is usually uploaded beside the model. Such a path falls back to
  its last segment as a bare file name, exactly as an absolute path does (below): the
  server, public shares and background thumbnails look for it in the model's own folder
  and nowhere else, and the folders it names are never followed. (The signed-in viewer
  resolves every bare name it is given through `getFileIdByPath()`, which also searches
  the model's subfolders and conventional texture folders such as `textures` and `maps`;
  that is the viewer's search, not the path's folders. While `loadModelWithDependencies()`
  runs, each folder it lists, for that search and for the folder fallback, is listed once
  and shared by every lookup in the load (`listFolder()`); the listings are dropped when the
  last load running ends, so the next sees files added since. Loads that overlap share them,
  but a listing is used for 30 seconds at most, so a load whose download stalled does not
  keep later ones on old listings, and a listing that failed is not kept, so the next lookup
  lists the folder again. A lookup made outside a load lists afresh.) A path counts as climbing if `..` goes above the model's folder at any
  point, even if it comes back down (`../textures/wood.jpg` is `wood.jpg`, not
  `textures/wood.jpg`). A path that stays inside is unchanged (`textures/../wood.jpg` is
  `wood.jpg`, `maps/wood.jpg` is `maps/wood.jpg`). The name is rejected as an absolute
  path's is: empty (`..\..\`, `../wood.jpg/`), `.` or `..` (`../..`), or made only of dots
  and spaces; and the whole path is rejected for a NUL or a dots-and-spaces segment
  anywhere in it (`../ .. /x.png`). For a material in a subfolder, climbing is measured
  from the model's folder: `mats/chair.mtl` naming `../wood.png` means `wood.png` beside
  the model by collapsing, and `../../wood.png` means it by falling back. A climbing
  path's name is the last segment of the joined path, with only the name checks: the
  start of that path is the material's folder, so it is not read for a scheme, a drive
  letter or a `file:` URL.
- **Absolute paths and `file:` URLs** — `C:\textures\wood.jpg`, `C:/…`, `/home/…`, a UNC path
  `\\server\share\…`, `file:///C:/…` with or without a host — name a place on the author's
  machine, as SketchUp, 3ds Max and some Blender exports write. They fall back to their
  bare file name, looked for in the model's own folder (and, in the signed-in viewer,
  its subfolders, as above), whichever file declared them: the directories they name are
  never followed. A `file:` URL loses its
  query and fragment and its name is percent-decoded once. A name that is empty, made
  only of dots and spaces, or that holds a separator or NUL once decoded, is rejected.
- **Any other scheme** (`http:`, `https:`, `ftp:`, `data:`, `blob:`, …) is not a file
  beside the model and is rejected: it is never declared, looked up or served as a companion.

Only the ASCII blanks (space, tab, CR, LF, VT, FF) are trimmed, on both sides; a no-break
space or a byte-order mark is part of the name. COLLADA, X3D and glTF values are
percent-decoded first, as `decodeURIComponent()` decodes them: a stray `%` or bytes that
are not UTF-8 keep the value as written. An encoded separator divides the value like any
other once decoded, so `..%2F..%2Fmaps%2Fchecker.png` is a climb to `checker.png`, and the
loaders match the request to the companion by the decoded value's last segment. An MTL map that starts with an option
(`map_Kd -bm 0.3 file:///…`) names its path as its final token. An FBX `Video` whose
`RelativeFilename` is empty names its file by `Filename`, which is what three's FBXLoader
then asks for.

Declarations are keyed by lower-cased basename and the first one wins, so a bare name an
absolute or climbing path fell back to neither replaces nor is replaced by a relative
declaration of the same name that came before it. Every check is a fixed-length test at the start of the
reference or a single forward scan, so each is linear in the reference.

### Frontend Architecture

#### Component Structure

**Views:**
- **`ViewerComponent.vue`**: Main entry point for the viewer application. Handles routing and initialization.
- **`PersonalSettings.vue`**: User settings interface for configuring appearance, performance, and controls.

**Core Components:**
- **`ThreeViewer.vue`**: Main 3D rendering component. Handles scene setup, model loading, and interaction.
  - **`CircularController.vue`**: 3D camera navigation widget.
  - **`ViewCube.vue`**: Interactive 3D orientation cube.
  - **`SlicerModal.vue`**: Interface for sending models to 3D slicing software.
  - **`HelpPanel.vue`**: In-app documentation and keyboard shortcuts.
  - **`MinimalTopBar.vue`**: Minimal interface for embedded/mobile views.
  - **`SlideOutToolPanel.vue`**: Collapsible panel for advanced tools.
  - **`ToastContainer.vue`**: System for displaying notifications.

**File Management:**
- **`FileBrowser.vue`**: Integrated file browser for navigating 3D models.
  - **`FileBrowser/FolderHierarchy.vue`**: Recursive folder structure component.
- **`FileNavigation.vue`**: Navigation component for file lists.

#### Opening a model from Files

Two ways, one per server generation, chosen without asking the user:

- **Nextcloud 31-35: the Viewer app.** `main.js` (a script on every logged-in page, `LoadFilesListener`) calls `viewer/viewerApp.js`, which registers the `threedviewer` handler with `OCA.Viewer.registerHandler` when that function exists. The handler's component is `views/ViewerWrapper.js`, a Vue 2 options object, since the app renders handlers with its own Vue 2; it mounts `ViewerComponent.vue` in a Vue 3 app of its own. The app keeps the components of the files beside the one shown and only changes `active`. A load belongs to one `AbortController`: leaving the file while it loads aborts the download and the loader, and coming back loads it again on a new canvas (the canvas is keyed by `loadSerial`, since a canvas whose context was given up never gets another). A model that has loaded stops drawing while its file is not shown (`pauseDrawing`, `resumeDrawing`). The wrapper emits `update:canSwipe` with `false` while its file is the one shown, as the 36 element does, and `true` as the viewer closes, since the app keeps the last answer for the files opened after.
- **Nextcloud 36 and later: the server's viewer.** 36 has no Viewer app; the server builds in `@nextcloud/viewer` 2, and the `OCA.Viewer` it keeps for old callers (until 39) cannot register handlers. `ViewerInitListener` adds `threedviewer-viewer-init` as an init script on every page when `ServerVersion::getMajorVersion()` is 36 or more, skipping the error page. That entry registers `viewer/handler.js` with `@nextcloud/viewer/register`, the package's light entry (no viewer, no built-in handlers). The handler takes `SUPPORTED_MIMES` (`viewer/mimes.js`, shared with the 31-35 path), offers no slideshow, and names the custom element `threedviewer-viewer-handler`, which `onInit` defines the first time a model is opened (`viewer/element.js`, `defineCustomElement` with no shadow root, so Nextcloud's and the app's styles reach it). The element maps the `@nextcloud/files` node to the props the Viewer app passed (`fileid`, `path` as `filename`, `basename`, `mime`, `encodedSource` as `davPath`, `active: true`) and sizes itself to the viewer's `maxWidth` and `maxHeight`. It emits `update:canSwipe` with `false` with `loaded` and each time it is shown (the viewer listens from a tick after the element mounts), so a drag that turns the model is not taken for a swipe to the next file. Defining it sets `window.t` and `window.n` where `main.js` has not, since parts of the view read them from the page. It emits `loaded` as soon as `ViewerComponent` is mounted, because the viewer hides an element until then and the component has its own progress, Cancel and error box; `errored` only when the component's chunk cannot be loaded. On a single-file public share, 36 opens the file in its viewer by itself, so `main.js` mounts no viewer in place when `viewer/serverViewer.js` finds the handler in `window._nc_viewer_scope.handlers_v2`. The sidebar's "Open in 3D Viewer" (`viewer/sidebarOpen.js`) runs the Files action the viewer registered for the handler, `viewer-open-with-threedviewer`, read from `@nextcloud/files`' shared scope, with the node, folder and view the sidebar gives the tab element: the model opens as a click on it in the Files list opens it, with the address in step (`openfile=true`); that address makes the Files list open the file again with its folder, which the viewer takes as the file it already shows, so the folder's models can be paged. The `OCA.Viewer` that 36 keeps until 39 is not used; it warns on every call.
- **From the keyboard.** The light viewer's canvas can be reached with Tab once the model is there. An arrow turns the model as a drag that way does (it slides a drawing), Shift with an arrow slides it, `+` and `-` zoom and Home frames it again (`utils/viewKeys.js`). Nextcloud's viewer changes the file with the arrows, so the canvas takes them only when it was reached with the keyboard (`:focus-visible` as it gets the focus, `keysSteer`): after a drag with the mouse they still change the file. Every other key goes on to the page.

Nextcloud 36 also writes initial state as one `<script id="initial-state">` that it copies into `window._nc_initial_state`; `utils/initialState.js` reads that map first and the old `<input>` second, and `usePublicShare.js` reads through it.

#### State and Composables

- Composition API with refs/computed: All 16 composables for comprehensive state management
- Core composables: `useCamera`, `useModelLoading`, `useComparison`, `useMeasurement`, `useAnnotation`
- UI composables: `useController`, `useExport`, `useFaceLabels`, `useModelStats`, `useProgressiveTextures`, `useTheme`, `useUI`
- Utility composables: `usePerformance`, `useScene`
- Emits include: `model-loaded`, `error`, `toggle-comparison`, `export-complete`, etc.

#### Three.js Integration

**Scene Management:**
```javascript
// Scene setup
this.scene = new THREE.Scene();
this.camera = new THREE.PerspectiveCamera(75, aspect, 0.1, 1000);
this.renderer = new THREE.WebGLRenderer({ antialias: true });

// Lighting setup, the same in both viewers (utils/viewerLights.js): ambient, main and fill
scene.add(...createViewerLights({ ambientIntensity, directionalIntensity }));
```

**Model Loading:**
```javascript
// src/loaders/registry.js
const loaders = {
  gltf: () => import('./types/gltf.js'),
  glb: () => import('./types/gltf.js'),
  stl: () => import('./types/stl.js'),
  ply: () => import('./types/ply.js'),
  obj: () => import('./types/obj.js'),
  fbx: () => import('./types/fbx.js'),
  '3mf': () => import('./types/threeMF.js'),
  '3ds': () => import('./types/threeDS.js'),
  dae: () => import('./types/dae.js'),
  x3d: () => import('./types/x3d.js'),
  vrml: () => import('./types/vrml.js'),
  wrl: () => import('./types/vrml.js'),
}
```

#### Model Units

A scene unit is not always a millimetre. `src/utils/sourceUnits.js` says what it is for each format: metres for glTF, COLLADA, IFC, X3D, VRML and dotbim, millimetres for STL, OBJ, PLY, OFF, 3DS, AMF, the OCCT CAD formats and G-code, and the file's own unit for Rhino (`modelUnitSystem`), 3MF (the `unit` attribute of `<model>`) FBX (`UnitScaleFactor`, centimetres per unit; centimetres when absent), USDZ and loose USD (the stage's `metersPerUnit`; centimetres when absent, as USD has it) and DXF (`$INSUNITS`; millimetres when it names none). Loaders record a file's unit on the model (`userData.threeMFUnit`, `userData.unitScaleFactor`, `userData.usdMetersPerUnit`, `userData.tdvDrawing.unit`). Most never rescale the scene for it, so framing and thumbnails are unaffected; ColladaLoader scales the scene into metres itself. Three loaders do rescale a model: the FBX loader shrinks one larger than 50 units to 5 and the OBJ loader one larger than 1000 units to 1000, to fit the viewer, and three's USDLoader scales a USDZ stage by its `metersPerUnit` into metres. Each records its factor as `userData.viewerScale`, which is divided back out; a loader that adds such a rescale must record it the same way.

`ThreeViewer` calls `millimetresPerUnit(filename, root)` once per model load and hands the result to `useMeasurement.setModelScale`, `useModelStats.setModelScale` (with `millimetresPerFileUnit` too), the comparison table and the GLB, 3MF and USDZ exporters. Lengths scale by the factor, areas by its square and volumes by its cube; angles have no unit. Both unit pickers start in `defaultDisplayUnit(filename, root)`, the model's own unit, until the user picks one (`suggestUnit` versus `setUnit`); the pick lives in the composables, so it lasts as long as the `ThreeViewer` instance. In the 3D Viewer app that is until the page is reloaded: `App.vue` mounts one `ThreeViewer` (`key="three-viewer"`) and changes its `fileId` prop to open another model. It is not saved anywhere. The Files viewer (`ViewerComponent.vue`, via `ViewerWrapper.js`) has no measurement or statistics panels. Its warnings (`push-toast`, such as textures that could not be loaded) are shown as Nextcloud toasts by the page that mounts it, `ViewerWrapper.js` in Files and `utils/publicViewer.js` on a public link, through `utils/viewerToasts.js`, since neither the Nextcloud Viewer nor the share page listens to the event. The toast part of `@nextcloud/dialogs` (`@nextcloud/dialogs/toast`) is loaded with the first toast, not with the viewer, so a chunk that cannot be loaded drops the toast and never keeps the viewer from opening; each toast stays as long as the person's own toast setting says. Its text has `&`, `<` and `>` escaped: `@nextcloud/dialogs` reads a plain-text toast as HTML and shows what that keeps, so a file name such as `x<y.png` lost part of itself. The missing-files warning (`utils/missingFilesToast.js`, both viewers) calls the files textures only when they all are images, and counts each once, case aside. "Generic Units" (`fileUnits: true` in `VIEWER_CONFIG.measurement.unitScales`) shows the file's own numbers: scene units with any `viewerScale` divided out. Shared notes and the annotations JSON store model-space points only, so they carry no unit and need no conversion. The JSON file says so (`space: 'model'`, version 3, `utils/notesFileSpace.js`): Export writes each note's place on the model as `useSharedNotes` keeps it (`placeOnModel`), or converts its point through the model root when it has none, Import converts a file marked that way back through the root as it is then, and reads an older file, which has no `space`, in scene space, as it was written.

### Data Flow

#### Model Loading Flow

```
1. User clicks 3D file
   ↓
2. FileAction triggers viewer
   ↓
3. ThreeViewer component mounts
   ↓
4. API request to /files endpoint
   ↓
5. File list returned
   ↓
6. User selects file
   ↓
7. API request to /file/{fileId}
   ↓
8. File stream begins
   ↓
9. Three.js loader processes data
   ↓
10. Model added to scene
    ↓
11. Camera positioned
    ↓
12. Grid updated
    ↓
13. Render loop starts
```

### Performance Architecture

#### Code Splitting

**Dynamic Imports:**
```javascript
// Lazy load Three.js loaders
const GLTFLoader = await import('three/examples/jsm/loaders/GLTFLoader');
const OBJLoader = await import('three/examples/jsm/loaders/OBJLoader');
const OrbitControls = await import('three/examples/jsm/controls/OrbitControls');
```

**Bundle Optimization:**
```javascript
// Vite configuration
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'three-core': ['three'],
          'three-loaders': ['three/examples/jsm/loaders'],
          'three-controls': ['three/examples/jsm/controls']
        }
      }
    }
  }
});
```

#### CAD and IFC files are read in a worker (`src/cad/`)

STEP, IGES, BREP and the shapes of a FreeCAD document are read by OpenCascade (`occt-import-js`), and IFC files by `web-ifc`, each of which reads a file in one WebAssembly call. On the page's thread a 14 MB STEP file froze the page for half a minute, Cancel loading with it, and so did an IFC with thousands of openings to cut into its walls. So the loaders read through `withCadReader` (`readCad.js`):

- the first read starts a dedicated worker (`cad.worker.js`), whose engine is made ready before anything is sent to it; it then answers one job at a time (`answerJobs.js`), and is ended when the load is over. A FreeCAD document has all its shapes read by one worker;
- Cancel loading (the context's `abortController`) ends the worker, since nothing can interrupt the call, and the load ends in an `AbortError`;
- `readOcct` (`occtReader.js`) turns OCCT's lists of numbers into typed arrays, its triangles sorted by colour, and these are transferred. A list would be copied number by number and block the page again. STEP products are read there too, from the same bytes. The page only builds three.js objects (`buildGroupFromOccResult`), and the worker bundles no three.js;
- an IFC file is read by the thumbnail worker's script, asked with an `open` message instead of a thumbnail job: a worker is bundled on its own, and web-ifc's 3.6 MB of JavaScript would be in the package a third time. `readIfc` (`ifcReader.js`) gives each shape and colour once, and for each place an element is drawn its express ID, its shape, its colour and its matrix; `types/ifc.js` builds the meshes. The page loads web-ifc itself only when the Parts panel reads storeys and properties;
- when the worker never became ready (no `Worker`, a script that does not load, a policy that forbids it, an engine that does not start), the file is read on the page as before, with a warning in the console. An error while reading is the file's: it is shown, and the file is not read a second time;
- the thumbnail worker reads in its own thread (`inline`).

#### FreeCAD documents (`.fcstd`)

An FCStd file is a ZIP of `Document.xml`, `GuiDocument.xml` and one `.brp` B-Rep per shape. FreeCAD saves a shape for every feature, not only the result, so `fcstd.js` (`visibleShapeEntries`) draws only what FreeCAD shows:

- an object's `Shape` property in `Document.xml` names its file; other shape properties (`AddSubShape`, the tool a Pocket cut away, `SuppressedShape` and so on) are never drawn;
- an object is drawn when `GuiDocument.xml` does not save it hidden (`Visibility`), and neither does any container above it. A `PartDesign::Body`, an `App::Part` and an assembly hide their members (their `Group` links) without clearing the members' own flags, so a Body hidden after a Part Cut used it still has a tip flagged visible. A plain `App::DocumentObjectGroup` is not such a container: hiding one sets each member's flag;
- a Body in its default "Through" display mode draws nothing of its own (its shape is a copy of its tip); in "Tip" mode it draws its own shape and none of its members;
- a `.brp` holds a shape where the object's own `Placement` puts it, but not what its containers do, so the Placements of every App::Part, Body and assembly above it are applied to it, the outermost first (`loaders/freecadPlacement.js`), when everything is drawn too;
- colours are in `GuiDocument.xml` (`loaders/freecadColours.js`): `ShapeColor`, `Transparency` and, in a file it names, `DiffuseColor`, a colour a face in the order OCCT lists the faces. FreeCAD 1.0 saves a list of materials instead (`ShapeAppearance`), read as its source writes it and only when every value is one a material can have. A list that does not match the faces is not used;
- an `App::Link` has no shape: `loaders/freecadLinks.js` draws its target's, or what a linked App::Part, Body or group shows of its members, whether or not the target itself is hidden. `LinkPlacement` stands in for the target's own Placement, which is taken off again, unless `LinkTransform` keeps both. Arrays (`PlacementList`, or one `App::LinkElement` each) and link groups are followed, within a limit. What a link group holds, and all that is in it, is not drawn again on its own (`drawnByLinks`). Links come after the shapes in the model, each shape is read once, and a link to another file is counted for a notice (`leftOut.inOtherFiles`, `utils/leftOutToast.js`);
- everything is drawn, as before, when `GuiDocument.xml` is missing (FreeCADCmd saves none) or either document cannot be parsed, when nothing visible is in the archive, and when no visible shape can be tessellated; the last two not for a document that shows links.

The XML is read with the global `DOMParser`: the browser's on the page, the worker's own in the background (see the background thumbnails section). A document too long for the worker's parser fails the load rather than falling back to drawing everything.

#### USDZ (`.usdz`)

A USDZ is a ZIP whose first entry is the root layer, text (USDA) or binary (USDC), followed by the textures and layers it names. `types/usdz.js` runs three's `USDLoader` and adds four things to it:

- **Nothing outside the package is requested.** The loader's manager is a `companionLoadingManager()` with no companions, so a texture path the package does not hold (`https://…`, `../../x.png`) becomes the placeholder that requests nothing. three would otherwise ask the page's own server for it, relative to the page.
- **A stage with no `metersPerUnit` is centimetres**, USD's fallback, rather than the metres three assumes. `USDComposer.compose` is wrapped once to record the root layer's authored value for the group it returns, in a `WeakMap`. The value used is the root's scale, and is recorded as `userData.usdMetersPerUnit` (the file's unit) and `userData.viewerScale` (divided back out), so measurements, the 3D tab and Align read a centimetre stage in centimetres.
- **Whole-number vectors are read.** OpenUSD packs a vector whose components are whole numbers from -128 to 127 into its value representation, a signed byte each. three r187's `USDCParser` read that for float and int vectors but not for `double2/3/4` or `half3/4`, so a binary stage with a `translate (0, 0, 4)` failed to open, and the app wrapped `_readInlinedValue` for those five types. three r188 reads them all, so the wrapper is gone; `usdzLoader.test.js` still checks each type.
- **A reference that loops is left out.** three composes a referenced layer by composing it whole, with a composer of its own, so two layers that reference each other (or a layer that references itself) were composed again and again until the stack ran out, and the file failed to open with "Maximum call stack size exceeded". `_resolveReference` is wrapped once to keep the layers a parse is composing, each with the prim it was referenced for (`''` for the whole layer); the wrapped `compose` puts the stage's own layer first. A layer is composed at most twice on one chain: whole, and then once for a prim it holds, which is how a layer references one of its own prims by its own path (`@./a.usda@</Proto>`). Any other reference into a layer on the chain resolves to nothing (`loopsBack`), as OpenUSD drops an arc that leads back; a reference to the very prim that holds it is composed once more before it stops, where OpenUSD composes it not at all. Keying on the layer and prim alone would let a layer whose prims reference one another be composed once for every order of its prims, a million times for ten. A stage with no loop can still reference a layer twice that references the next twice, which three composes once per path, so a parse composes at most `MAX_USD_COMPOSITIONS` (10,000) referenced layers, and leaves out the rest. Either way the log gets one warning per parse. The list and the count are reset when the outermost `compose` starts and emptied when it returns or throws.

The model is handed over once every texture has settled. That includes the textures of layers the stage references, which three composes with composers of their own, while `onLoad` waits only on the root's. A Z-up stage is turned upright by three, on the root, as `dae.js` turns a Collada scene, and the root's animations are handed over as the glTF and DAE loaders hand theirs. Loose `.usd`, `.usda` and `.usdc` stages open through it too; see below.

#### USD (`.usd`, `.usda`, `.usdc`)

three composes a stage's references and textures only inside a package, so a loose stage is packed into one. `types/usd.js` extends the USDZ loader: it zips the stage, first and under its own name, with each companion the viewer fetched under the key three's composer looks it up by (`fflate`'s `zipSync`, no compression), and opens the result as a USDZ, so the unit, up axis, animation and the guard against outside requests are the USDZ loader's. A stage opened with no companions is packed alone and draws what it holds itself.

`loaders/usdCompanions.js` finds the companions. Each layer is read with three's own `USDAParser` or `USDCParser` (by the crate's `PXR-USDC` magic), and every value in its specs, `subLayers` left out since three does not compose them, is looked through for paths to a layer (`.usd`, `.usda`, `.usdc`) or a PNG or JPEG image (three's package reader keeps AVIF too, but the server does not serve it as a companion), from inside `@…@` marks when there are any. A fetched layer three's parser cannot read is not packed, since three would fail to open the whole package, and is reported missing. Each path has three names:

- as the layer writes it (`../textures/checker.png`), which is what the missing-files notice shows;
- its package key (`packageKey`): the path joined to the naming layer's folder with `LoaderUtils.resolveURL`, as `USDComposer._resolveFilePath` joins them, `./` dropped and `.` and `..` folded (`parts/../textures/checker.png` is `textures/checker.png`). three does not fold them, so `types/usdz.js` wraps `_resolveFilePath` once to fold what it returns, for USDZ packages too. Unfolded, two layers naming each other through `..` made a longer key on every turn, and every spelling of one file was another copy in the package;
- where it is in the user's files (`folderPath`), from the stage's folder, `.` and `..` folded; none for a path that climbs above that folder, is absolute, or has a scheme or drive letter.

On a public share `fetchUsdDependencies` asks only for the images, each once by its name through `/dep/{name}`, and never for a layer, which the server does not serve: a layer is reported missing, and a stage whose drawing is all in its layers has nothing to draw. `gatherUsdCompanions` fetches breadth first, a layer's own companions once the layer has arrived: each at its folder path, then by its name beside the stage, each path once and each key once, at most `MAX_USD_FILES` (256) fetches. A file the cap kept from being looked for at every place it could be is reported `skipped`, apart from `missing`, since it may well be there: the viewer passes it on as `skippedFiles` and says the model uses more files than it opens for one, and that at least so many were not loaded (`utils/skippedFilesToast.js`), rather than that they could not be loaded; at least, since what a layer that was not fetched names is not known. The thumbnail loader counts it with the files it did not fetch. On a public share a layer is never asked for (`asks`), so it is missing, and costs nothing against the cap. The files one level of layers names are fetched `USD_FETCH_CONCURRENCY` (6) at a time in the viewer, with the same result, in the same order, as one at a time (unless the cap is reached partway through a level); the thumbnail worker fetches one at a time, since it checks each companion against what the last one left of its budget. A file named by several layers is fetched once and keeps every key; a layer is read once, under the first key it was found by, so layers that reference each other end, and so does a layer naming a copy of itself in a folder that is not there, which its name beside the model finds again at a deeper key on every turn. In the viewer the fetch is `locateDependency` and the dependency cache (`fetchUsdDependencies` in `multiFileHelpers.js`). Two paths can find one file, since the lookup ignores case and finds a texture by its name in another folder: each file is downloaded once, by its URL, and each path gets a `File` of its own over the same bytes, which is marked with where it was found. On a share, where one request by name serves every path ending in that name, each path gets a `File` of its own as well. The thumbnail worker gathers them the same way through its own lookup and budget, and reports a missing file as the layer writes it. A file handed to the thumbnail worker loses the properties set on it, so `workerRenderer.js` posts each companion's `_relativePath` and `_usdKeys` beside it as `filePaths`, and the worker sets them again.

#### Memory Management

**Resource Cleanup:**
```javascript
// Cleanup on component destroy
beforeDestroy() {
  // Dispose geometries
  this.scene.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    if (object.material) object.material.dispose();
  });
  
  // Dispose renderer
  this.renderer.dispose();
  
  // Remove event listeners
  this.controls.removeEventListener('change', this.onControlsChange);
}
```

## Format Parity Contract

Supported 3D format definitions are spread across five files. They **must** stay synchronized.

### Source files

| File | Role |
|------|------|
| `lib/Constants/SupportedFormats.php` | Backend single source of truth — extension-to-MIME map |
| `src/config/viewer-config.js` (`SUPPORTED_FORMATS`) | Frontend format metadata (name, MIME, features, icons) |
| `src/loaders/registry.js` | Maps each extension to its loader module |
| `src/main.js` (`SUPPORTED_MIMES`) | MIME types registered with the Nextcloud Viewer API |
| `appinfo/mimetypemapping.json` | Nextcloud's extension-to-MIME mapping for file detection |

### Rules

1. Every model extension in the PHP `EXT_MIME_MAP` must appear in `SUPPORTED_FORMATS`, `registry.js`, and `mimetypemapping.json`.
2. The primary MIME type for each extension must match across all files.
3. Every unique MIME type must be registered in `main.js` `SUPPORTED_MIMES` (except `application/octet-stream`, which is too generic).
4. Extra compatibility MIMEs (`application/sla` for STL, `model/x.ply` for PLY) may be added to `main.js` only.

### Automated enforcement

```bash
npm run format:check     # runs scripts/check-format-parity.mjs
```

This check runs in CI (`.github/workflows/node.yml`) before the build step and will fail the pipeline on any extension or MIME drift.

### Adding a new format

1. Add the extension and MIME type(s) to `SupportedFormats.php` `EXT_MIME_MAP`
2. Add the extension to `CONTENT_TYPE_MAP` in the same file
3. Add the format entry to `SUPPORTED_FORMATS` in `viewer-config.js`
4. Create or reuse a loader in `src/loaders/types/` and register it in `registry.js`
5. Add the primary MIME to `SUPPORTED_MIMES` in `main.js`
6. Add the extension to `appinfo/mimetypemapping.json`
7. Run `npm run format:check` to verify parity

## Performance Monitoring

### Overview

The ThreeDViewer includes a comprehensive performance monitoring and optimization system that automatically detects browser capabilities and adjusts rendering quality for optimal user experience.

### Key Features

- **🤖 Auto-Detection**: Automatically detects hardware capabilities and sets optimal quality
- **📊 Real-time Monitoring**: Live FPS, frame time, memory usage, draw calls, and triangle count
- **⚙️ Manual Control**: 5 quality presets (Low, Balanced, High, Ultra, Auto)
- **🎨 Visual Overlay**: Optional performance stats display (toggle with eye icon 👁️)
- **🔧 Smart Optimization**: Browser scoring system (0-100+) for quality recommendations

### Performance Modes

| Mode | Pixel Ratio | Shadows | Antialias | Target FPS | Use Case |
|------|-------------|---------|-----------|------------|----------|
| **Low** | 0.5x | ❌ | ❌ | 30 | Old hardware, mobile devices |
| **Balanced** | 1.0x | ✅ | ✅ | 60 | Mid-range systems |
| **High** | 1.5x | ✅ | ✅ | 60 | Good desktops (recommended) |
| **Ultra** | 2.0x | ✅ | ✅ | 120 | High-end gaming PCs |
| **Auto** | Detected | Detected | Detected | 60 | **Default** - Smart detection |

### Large Models That Draw Slowly

A model of 500,000 faces or more is measured while it is drawn (`useSlowModel.js`; the numbers are `performanceScaling` in `viewer-config.js`): from a second after it is in, the middle one of the times between its frames over two seconds, with no load, export or VR going on and no texture still arriving (waited for up to eight seconds). It is drawn at the full rate until then, though nothing moves: a viewer standing still otherwise draws four frames a second (`idleDrawing.js`), which would read as slow. The number of faces alone decides nothing, since a fast computer draws millions of them smoothly.

- **Slow** is under 24 frames a second, or under 80% of "Max Frame Rate" where that is less.
- **In Auto** the pixel ratio goes to 1, and the model is measured again; still slow, it is drawn with the settings of Low. The mode stays Auto (`reduceAutoQuality`), and a toast says so once.
- **In a mode someone chose** nothing is changed: a toast suggests a lower mode, once in five minutes.
- The next model starts with the full quality of the mode chosen, and choosing a mode measures the model again.

### Browser Capability Detection

#### Scoring System

The system scores your browser/hardware from 0-100+ based on:

| Capability | Points |
|------------|--------|
| WebGL 2.0 support | +20 |
| 16K texture support | +10 |
| 8K texture support | +15 |
| High-DPI display (2x+) | +15 |
| 8GB+ RAM | +20 |
| 4GB+ RAM | +10 |
| 8+ CPU cores | +15 |
| 4+ CPU cores | +10 |
| 2+ CPU cores | +5 |
| Mobile device | -20 |

#### Score Thresholds

| Score Range | Recommended Mode | Expected Performance |
|-------------|------------------|----------------------|
| 0-24 | Low | 30 FPS, basic quality |
| 25-54 | Balanced | 60 FPS, good quality |
| 55+ | High | 60 FPS, high quality (1.5x rendering) |

### Visual Performance Overlay

#### Enabling the Overlay

Click the **👁️ Eye Icon** button in the toolbar to toggle the performance stats panel.

#### Understanding the Stats

```
Performance    [HIGH]     ← Current mode badge
━━━━━━━━━━━━━━━━━━━━━━
FPS:        60           ← Frames per second (green if ≥60)
Frame:      16.6ms       ← Time per frame in milliseconds
Memory:     190.0MB      ← JavaScript heap memory usage
Quality:    1.50x        ← Current pixel ratio multiplier
Draws:      3            ← WebGL draw calls per frame
Triangles:  10.2K        ← Total triangles being rendered
```

**Color Indicators:**
- 🟢 **Green**: FPS ≥ 60 (excellent)
- 🟡 **Yellow**: FPS 30-59 (acceptable)
- 🔴 **Red**: FPS < 30 (poor)

### Integration Guide

#### For Developers

**1. Import the Composable:**
```javascript
import { usePerformance } from '../composables/usePerformance.js'
```

**2. Initialize in Component:**
```javascript
// In setup()
const performance = usePerformance()

// After renderer creation
performance.initPerformance(renderer.value)

// Set initial mode (auto recommended)
performance.setPerformanceMode('auto', renderer.value)
```

**3. Update in Animation Loop:**
```javascript
const animate = () => {
	requestAnimationFrame(animate)
	
	// Update performance metrics every frame
	performance.updatePerformanceMetrics(renderer.value, scene.value)
	
	// Your render code
	renderer.value.render(scene.value, camera.value)
}
```

## Multi-File Loading

### Overview

Implemented multi-file model loading support for OBJ+MTL+textures and GLTF+bins+images, adapted to work with our secure API architecture.

### What Was Implemented

#### Multi-File Helper Module (`src/loaders/multiFileHelpers.js`)

Created a comprehensive helper library for parsing and fetching multi-file 3D models:

**Core Functions:**
- **`fetchFileFromUrl(url, name, type)`**: Fetch files and convert to File objects
- **`parseObjMaterialFiles(objContent)`**: Extract MTL file references from OBJ
- **`parseMtlTextureFiles(mtlContent)`**: Extract texture references from MTL
- **`parseGltfDependencies(gltfJson)`**: Extract buffers and images from GLTF JSON
- **`fetchObjDependencies(...)`**: Fetch MTL files + textures for OBJ models
- **`fetchGltfDependencies(...)`**: Fetch bins + textures for GLTF models
- **`loadModelWithDependencies(...)`**: Main entry point for multi-file loading

**Key Features:**
- **Regex parsing** for material/texture references
- **Promise.allSettled** for robust error handling (graceful degradation)
- **Security**: All fetches go through our API endpoints
- **Logging**: Comprehensive console logging for debugging

#### Backend API Endpoint (`lib/Controller/ApiController.php`)

Added new endpoint for fetching files by path:

```php
#[ApiRoute(verb: 'GET', url: '/api/file/by-path')]
public function getFileByPath(string $path): FileDisplayResponse|DataResponse
```

**Purpose**: Fetch dependency files (MTL, textures) when only path is known (not file ID)

**Security**: 
- User authentication required
- Path normalized (no directory traversal)
- Read permission checks
- User folder scoped

**Usage**: `/apps/threedviewer/api/file/by-path?path=/models/texture.jpg`

### Multi-File Loading Flow

#### For OBJ Models:

```
1. Fetch model.obj via /api/file/{fileId}
2. Parse OBJ content for "mtllib material.mtl"
3. Fetch material.mtl via /api/file/by-path?path=/models/material.mtl
4. Parse MTL content for "map_Kd texture.jpg"
5. Fetch texture.jpg via /api/file/by-path?path=/models/texture.jpg
6. Pass all files to OBJLoader
```

#### For GLTF Models:

```
1. Fetch model.gltf via /api/file/{fileId}
2. Parse JSON for buffers[].uri and images[].uri
3. Fetch each dependency via /api/file/by-path
4. Pass all files to GLTFLoader
```

#### For GLB/STL/PLY (Single-File):

```
1. Fetch model via /api/file/{fileId}
2. Load directly (no dependencies)
```

### Security Model

```
┌──────────────────────────────────────────────────────────────────┐
│ Browser                                                           │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ JavaScript can ONLY access:                                  │ │
│ │ - /api/file/{fileId}     (requires valid file ID)           │ │
│ │ - /api/file/by-path      (requires valid user path)         │ │
│ │                                                               │ │
│ │ ❌ Cannot access:                                             │ │
│ │ - Direct file paths                                          │ │
│ │ - Other users' files                                         │ │
│ │ - Files without read permission                              │ │
│ └──────────────────────────────────────────────────────────────┘ │
└───────────┬──────────────────────────────────────────────────────┘
            │ HTTPS + Auth
            ▼
┌──────────────────────────────────────────────────────────────────┐
│ PHP Backend                                                       │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ For EVERY request:                                           │ │
│ │ 1. ✅ Check: User authenticated?                              │ │
│ │ 2. ✅ Normalize: Remove ../ and absolute paths               │ │
│ │ 3. ✅ Scope: Limit to user's folder                          │ │
│ │ 4. ✅ Check: File exists?                                     │ │
│ │ 5. ✅ Check: User has read permission?                        │ │
│ │ 6. ✅ Stream: Return file content                            │ │
│ └──────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

## Composables API

### Overview

The ThreeDViewer composables provide reusable logic for Three.js scene management, camera controls, model loading, and mobile detection. They follow Vue 3 Composition API patterns but are compatible with Vue 2.7's backport.

**Architecture Philosophy:**
- **Composables manage state via refs** (scene, renderer, camera, etc.)
- **Methods mutate internal refs directly** (no readonly wrappers)
- **Consumers access refs via `.value`** in Composition API context
- **Options API auto-unwraps refs** (avoid `.value` there)

### Core Concepts

#### Refs vs Readonly

**After refactoring (current state):**
```javascript
// ✅ Correct: Direct ref export (mutable and reactive)
return {
  scene,       // ref<THREE.Scene>
  renderer,    // ref<THREE.WebGLRenderer>
  initScene,   // (container, options) => void
}
```

**Before refactoring (removed):**
```javascript
// ❌ Old: readonly() wrappers froze refs at initialization
return {
  scene: readonly(scene),       // Frozen at null!
  renderer: readonly(renderer), // Never updates!
}
```

#### Auto-unwrapping in Options API

Vue 2.7's Options API **automatically unwraps refs** in `data()`, `computed`, and template contexts:

```javascript
// Composition API (<script setup>)
const { scene, renderer } = useScene()
console.log(scene.value)       // ✅ Access via .value
console.log(renderer.value)    // ✅ Access via .value

// Options API (data/computed)
data() {
  return {
    sceneManager: useScene()
  }
},
computed: {
  sceneChildren() {
    return this.sceneManager.scene.children  // ✅ Auto-unwrapped (no .value)
  }
}
```

**Rule of thumb:**
- **Composition API**: Always use `.value`
- **Options API**: Never use `.value` (auto-unwrapped)

### Composables

#### useScene

**Purpose:** Manages Three.js scene, renderer, lighting, and helpers.

**API:**
```javascript
const {
  // State refs
  scene,              // ref<THREE.Scene>
  renderer,           // ref<THREE.WebGLRenderer>
  backgroundColor,    // ref<string>
  fog,                // ref<THREE.Fog | null>
  grid,               // ref<THREE.GridHelper | null>
  axes,               // ref<THREE.AxesHelper | null>
  lights,             // ref<[ambient, main, fill]>
  helpers,            // ref<{ directional }>
  
  // Methods
  initScene,          // (container, options) => void
  setupLighting,      // (options) => void
  updateLighting,     // (options) => void
  setupHelpers,       // (options) => void
  toggleGrid,         // () => void
  toggleAxes,         // () => void
  setBackgroundColor, // (color) => void
  enableFog,          // (near, far) => void
  disableFog,         // () => void
  addObject,          // (object) => void
  removeObject,       // (object) => void
  clearScene,         // () => void
  render,             // (camera) => void
  handleResize,       // (width, height) => void
  dispose,            // () => void
} = useScene()
```

#### useCamera

**Purpose:** Manages camera and OrbitControls.

**API:**
```javascript
const {
  // State refs
  camera,        // ref<THREE.PerspectiveCamera>
  controls,      // ref<OrbitControls | null>
  isAnimating,   // ref<boolean>
  autoRotate,    // ref<boolean>
  
  // Methods
  initCamera,    // (container, options) => void
  fitCameraToObject, // (object, offset = 1.5) => void
  resetCamera,   // () => void
  startAnimation, // () => void
  stopAnimation,  // () => void
  toggleAutoRotate, // () => void
  updateControls, // (deltaTime) => void
  dispose,        // () => void
} = useCamera()
```

#### useModelLoading

**Purpose:** Load 3D models with automatic format detection and multi-file support.

**API:**
```javascript
const {
  // State refs
  isLoading,          // ref<boolean>
  loadedModel,        // ref<THREE.Object3D | null>
  loadProgress,       // ref<number> (0-100)
  loadError,          // ref<string | null>
  currentFormat,      // ref<string | null>
  
  // Methods
  loadModel,          // (url, format?) => Promise<THREE.Object3D>
  loadModelFromFileId, // (fileId, filename, context) => Promise<THREE.Object3D>
  loadModelWithDependencies, // (primaryUrl, dependencyUrls, format?) => Promise
  unloadModel,        // () => void
  getSupportedFormats, // () => string[]
} = useModelLoading()
```

#### useController

**Purpose:** Manage the 3D camera controller widget and navigation.

**API:**
```javascript
const {
  // State refs
  controllerVisible,    // ref<boolean>
  controllerPosition,   // ref<{ x, y }>
  controllerSize,       // ref<number>
  snapViews,           // ref<boolean>
  
  // Methods
  toggleController,     // () => void
  setControllerPosition, // (x, y) => void
  snapToView,          // (viewName) => void
  savePreferences,     // () => void
  loadPreferences,     // () => void
} = useController()
```

#### useExport

**Purpose:** Write the open model as a file: GLB, STL, OBJ, PLY, 3MF or USDZ, or its source files as a ZIP.

**API:**
```javascript
const {
  exporting,       // readonly ref<boolean>
  exportProgress,  // readonly ref<{ stage, percentage }>
  exportError,     // readonly ref<string | null>
  exportAsGLB,     // (object, name, { millimetresPerUnit, onFile }) => Promise<void>, written in metres
  exportAsSTL,     // (object, name, { millimetresPerUnit, onFile }) => Promise<void>, millimetres, Z up
  exportAsOBJ,     // (object, name, { onFile }) => Promise<void>
  exportAsPLY,     // (object, name, { millimetresPerUnit, onFile }) => Promise<void>, millimetres, Z up
  exportAs3MF,     // (object, name, { millimetresPerUnit, onFile }) => Promise<void>
  exportAsUSDZ,    // (object, name, { millimetresPerUnit, onFile }) => Promise<void>
  exportAsZIP,     // (sourceFiles, name, { onFile }) => Promise<void>
} = useExport()
```

Each one makes the file and hands it to `onFile(blob, filename)` when that is given, or downloads it. `ThreeViewer.handleExport(format, { save })` uses `onFile` for **Save {format} next to the model** in the tools panel's Export section: the file goes into the model's folder through `davFiles.saveNewFile`, as the turntable's save does (a free name such as "bracket (2).stl", `If-None-Match: *`, and a new listing on 412; see Turntable video). The viewer asks once per folder whether the logged-in user may create files there (`canCreateIn`), and the button is shown only then, never on a public link. `davFiles.js` loads on demand, not with the viewer. A failed save is an `ExportSaveError`, and `exportSaveFailure` words it by status: 507 says there is no space, 401 and 403 that the folder no longer takes new files.

#### useFaceLabels

**Purpose:** Display orientation markers on model faces.

**API:**
```javascript
const {
  // State refs
  labelsEnabled,       // ref<boolean>
  labels,             // ref<Array>
  labelRenderer,      // ref<CSS2DRenderer>
  
  // Methods
  addFaceLabels,      // (model, scene) => void
  clearLabels,        // (scene) => void
  toggleLabels,       // (model, scene) => void
  initLabelRenderer,  // (container, width, height) => void
  renderLabels,       // (scene, camera) => void
  dispose,            // () => void
} = useFaceLabels()
```

#### useModelStats

**Purpose:** Display detailed statistics about loaded models.

**API:**
```javascript
const {
  // State refs
  modelStats,         // ref<Object>
  statsVisible,       // ref<boolean>
  
  // Methods
  calculateStats,     // (model) => Object
  toggleStats,        // () => void
  getModelInfo,       // () => Object
} = useModelStats()
```

#### useProgressiveTextures

**Purpose:** Load textures progressively for better performance.

**API:**
```javascript
const {
  // State refs
  isProgressiveLoading, // ref<boolean>
  textureProgress,      // ref<number>
  loadedTextures,       // ref<number>
  totalTextures,        // ref<number>
  
  // Methods
  loadTexturesProgressive, // (textures) => Promise<void>
  pauseLoading,           // () => void
  resumeLoading,          // () => void
  cancelLoading,          // () => void
} = useProgressiveTextures()
```

#### useTheme

**Purpose:** Manage theme switching and RTL support.

**API:**
```javascript
const {
  // State refs
  currentTheme,        // ref<string>
  isRTL,              // ref<boolean>
  customColors,       // ref<Object>
  
  // Methods
  setTheme,           // (theme) => void
  toggleRTL,          // () => void
  setCustomColor,     // (key, color) => void
  resetTheme,         // () => void
} = useTheme()
```

### Usage Patterns

#### Pattern 1: Composition API (Recommended)

**✅ Use in `<script setup>` components:**

```vue
<script setup>
import { onMounted, ref, watch } from 'vue'
import useScene from '@/composables/useScene'
import useCamera from '@/composables/useCamera'

const container = ref(null)
const { scene, renderer, initScene } = useScene()
const { camera, initCamera } = useCamera()

onMounted(() => {
  // Always access via .value in Composition API
  initScene(container.value, { backgroundColor: '#263238' })
  initCamera(container.value, { position: { x: 10, y: 10, z: 10 } })
  
  console.log('Scene children:', scene.value.children)    // ✅
  console.log('Camera position:', camera.value.position)  // ✅
})

watch(() => scene.value?.children.length, (count) => {
  console.log('Scene now has', count, 'children')
})
</script>

<template>
  <div ref="container" class="viewer"></div>
</template>
```

#### Pattern 2: Options API (Advanced)

**⚠️ Only use if necessary (see ViewerComponent.vue for example):**

```vue
<script>
import useScene from '@/composables/useScene'
import useCamera from '@/composables/useCamera'

export default {
  name: 'MyViewer',
  
  data() {
    return {
      // Store composable instances (refs auto-unwrap here!)
      sceneManager: useScene(),
      cameraManager: useCamera()
    }
  },
  
  computed: {
    sceneChildren() {
      // ✅ No .value (auto-unwrapped in Options API)
      return this.sceneManager.scene?.children || []
    },
    
    cameraPosition() {
      // ✅ No .value (auto-unwrapped)
      return this.cameraManager.camera?.position
    }
  },
  
  mounted() {
    // Initialize composables
    this.sceneManager.initScene(this.$refs.container, {
      backgroundColor: '#263238'
    })
    this.cameraManager.initCamera(this.$refs.container)
    
    // ✅ Access refs WITHOUT .value in Options API
    console.log('Scene:', this.sceneManager.scene)
    console.log('Renderer:', this.sceneManager.renderer)
  }
}
</script>
```

## Lazy Loading Implementation

### Problem Statement

When opening a 3D model file in the Nextcloud Viewer, the app was **loading ALL 3D models in the directory simultaneously**, causing:

1. **Performance Issues**
   - Multiple ViewerComponent instances mounted at once
   - Heavy CPU/GPU usage from loading multiple large 3D files
   - Excessive network bandwidth consumption
   - Browser slowdown/freezing

2. **Poor User Experience**
   - Long initial load time
   - Unnecessary resource usage for files the user might never view
   - Console flooded with loading messages

### Solution: Lazy Loading with Activation Pattern

Implemented a **wait-for-activation** pattern where:

1. ✅ **Component mounts but doesn't load** - Waits for explicit activation signal
2. ✅ **Viewer activates only the visible instance** - Calls `update()` method on active file
3. ✅ **Load cancellation support** - Can abort loading if user navigates away
4. ✅ **Gallery navigation ready** - Infrastructure for preloading adjacent files

### Implementation Details

#### Added Activation State Tracking

```javascript
data() {
	return {
		// ... existing state
		isActive: false,        // Track if this instance is the active one
		hasLoaded: false,       // Track if model has been loaded
	}
}
```

#### Modified `mounted()` Hook

**Before (Eager Loading):**
```javascript
mounted() {
	console.info('[ThreeDViewer] ViewerComponent mounted', {...})
	
	// ❌ Immediately start loading
	this.$emit('update:loaded', false)
	this.initViewer()
}
```

**After (Lazy Loading):**
```javascript
mounted() {
	console.info('[ThreeDViewer] ViewerComponent mounted', {...})
	
	// ✅ Don't auto-load - wait for explicit activation from Viewer
	this.isActive = false
	console.debug('[ThreeDViewer] Instance created, waiting for activation signal from Viewer')
	
	// The Viewer app will call update() on the active instance
	// No fallback timeout - we trust the Viewer API
}
```

#### Added `update()` Method (Viewer API Contract)

```javascript
/**
 * Called by Viewer app when this file becomes active/visible
 * This is when we should actually load the model
 */
update() {
	if (!this.isActive) {
		console.info('[ThreeDViewer] Instance activated, starting load:', this.filename)
		this.isActive = true
		
		// Signal that we're handling loading
		this.$emit('update:loaded', false)
		
		// Start loading this file
		this.initViewer()
	}
}
```

### Performance Impact

#### Before (Eager Loading):
| Metric | Value |
|--------|-------|
| **Initial Load Time** | 5-10 seconds (all files) |
| **Network Usage** | 10-50+ MB (all files) |
| **CPU/GPU Usage** | High (all files parsing) |
| **Memory** | High (all models in RAM) |
| **Instances Loading** | N (all files) |

#### After (Lazy Loading):
| Metric | Value |
|--------|-------|
| **Initial Load Time** | 1-3 seconds (one file) |
| **Network Usage** | 1-10 MB (one file) |
| **CPU/GPU Usage** | Normal (one file parsing) |
| **Memory** | Normal (one model in RAM) |
| **Instances Loading** | 1 (active file only) |

**Performance Improvement:**
- ⚡ **5-10x faster initial load**
- 📉 **90% less network usage**
- 🎯 **99% less wasted resources**
- 💾 **90% less memory usage**

## Model Loading Implementation

### Overview

Implemented real 3D model loading to replace placeholder cubes in both viewer modes. The system uses the FileController API endpoint to securely stream model files and the loader registry to dynamically load format-specific parsers.

### Architecture

#### Data Flow

```
User clicks file
    ↓
Nextcloud Viewer API (Mode 1) OR Direct URL (Mode 2)
    ↓
ViewerComponent.vue OR ThreeViewer.vue
    ↓
Fetch from /apps/threedviewer/file/{fileId}
    ↓
FileController::serveFile() validates permissions
    ↓
Stream file content with proper MIME type
    ↓
ArrayBuffer received by viewer
    ↓
Loader Registry selects format-specific loader
    ↓
Dynamic import of loader module (code-splitting)
    ↓
Loader parses ArrayBuffer → Three.js Object3D
    ↓
Object added to scene, camera auto-fitted
```

#### Security

**FileController Validation Flow:**
1. Check user authentication
2. Resolve file by ID from user's folder
3. Validate file exists and is a file (not folder)
4. Check file extension is supported (ModelFileSupport)
5. Verify file size is acceptable (< 500 MB)
6. Log access for audit
7. Stream file with correct MIME type

**Key Security Features:**
- ✅ No direct filesystem access from frontend
- ✅ Permission checks via Nextcloud IRootFolder/IUserSession
- ✅ File ID validation (user can only access their own files)
- ✅ Extension whitelist (only registered 3D formats)
- ✅ File size limits
- ✅ Access logging

### Loader Registry

**Format Definitions - Single Source of Truth:**

All 3D model format definitions are centralized in `lib/Constants/SupportedFormats.php` to ensure consistency across the application:

- **Backend PHP**: `lib/Constants/SupportedFormats.php`
  - `EXT_MIME_MAP`: Extension to MIME type mappings for registration
  - `CONTENT_TYPE_MAP`: Extension to content type for file streaming
  - Used by `ModelFileSupport`, `RegisterThreeDMimeTypes`, `UnregisterThreeDMimeTypes`

- **Frontend JavaScript**: `src/config/viewer-config.js`
  - `SUPPORTED_FORMATS`: Format metadata with display names, features, icons
  - Derives `MODEL_EXTENSIONS`, `MULTI_FILE_FORMATS`, `FORMATS_DISPLAY_LIST`
  - `MULTI_FILE_FORMATS` (the formats marked `multiFile`) is the one list the app, the Files viewer and Compare decide companion loading from

- **Nextcloud Registration**: `appinfo/mimetypemapping.json`
  - Maps extensions to MIME types for Nextcloud's file system

**Supported Formats:**
- **GLTF/GLB**: glb, gltf → `types/gltf.js` (model/gltf-binary, model/gltf+json)
- **Wavefront**: obj → `types/obj.js` (model/obj)
- **STL**: stl → `types/stl.js` (model/stl)
- **PLY**: ply → `types/ply.js` (model/ply)
- **COLLADA**: dae → `types/dae.js` (model/vnd.collada+xml)
- **FBX**: fbx → `types/fbx.js` (model/x.fbx)
- **3MF**: 3mf → `types/threeMF.js` (model/3mf). A project of Bambu Studio, OrcaSlicer or PrusaSlicer is then drawn as the slicer shows it (`slicerParts.js`): each part in its filament's colour and by its name, without modifiers, support blockers and enforcers, and negative parts. `slicerProject.js` reads the slicer's settings from the archive, and `slicerPaint.js` the faces painted with the multi-material brush, whose triangles are cut where the paint ends without opening a closed mesh. See [the spec](superpowers/specs/2026-12-24-slicer-3mf-projects-design.md)
- **DXF**: dxf → `types/dxf.js` (application/dxf), see [DXF Drawings](#dxf-drawings)
- **DWG**: dwg → `types/dwg.js` (application/acad), turned into DXF first, see [DXF Drawings](#dxf-drawings)
- **OpenSCAD**: scad → `types/scad.js` (application/x-openscad), see [OpenSCAD Designs](#openscad-designs)
- **G-code**: gcode, bgcode and the other toolpath extensions → `types/gcode.js`. `src/gcode/toolpath.js` reads the moves (absolute and relative extrusion, `G92`, arcs, inches, modal CNC motion); `src/gcode/layers.js` decides what a layer is: the slicer's own marks (`;LAYER_CHANGE`, `; CHANGE_LAYER`, `;LAYER:n`, `; layer n`) where a file has them, otherwise the moves at one height, with a climb (vase mode, a scarf seam) cut at each layer height and a relief's cutting moves taken in batches with no height; `src/gcode/binaryGcode.js` turns `.bgcode` into text first (Deflate, Heatshrink, MeatPack). `src/gcode/features.js` reads what moves are for from the slicer's comments, for the colour by type (`src/utils/gcodeColorScheme.js`), which is a viewer setting: thumbnails and exports keep the gradient. A 3MF that holds sliced plates and no mesh goes the same way, from `types/threeMF.js`, the first plate unless the load context's `plate` names another
- **3DS**: 3ds → `types/threeDS.js` (application/x-3ds)
- **X3D**: x3d → `types/x3d.js` (model/x3d+xml)
- **VRML**: vrml, wrl → `types/vrml.js` (model/vrml)
- **USDZ**: usdz → `types/usdz.js` (model/vnd.usdz+zip)
- **USD**: usd, usda, usdc → `types/usd.js` (model/x-usd, model/vnd.usda, model/x-usdc)

**Adding a New Format:**

1. Update `lib/Constants/SupportedFormats.php`:
   ```php
   public const EXT_MIME_MAP = [
       'newext' => ['model/newext'],  // Add MIME mapping
   ];
   
   public const CONTENT_TYPE_MAP = [
       'newext' => 'model/newext',    // Add content type
   ];
   ```

2. Update `appinfo/mimetypemapping.json`:
   ```json
   {
     "mappings": {
       "newext": "model/newext"
     }
   }
   ```

3. Update `src/config/viewer-config.js`:
   ```javascript
   export const SUPPORTED_FORMATS = {
       newext: {
           name: 'NEWEXT',
           description: 'New Format Description',
           mimeType: 'model/newext',
           features: ['materials'],
           multiFile: false,
           displayOrder: 13,
           icon: '/apps/threedviewer/img/filetypes/newext.svg',
       },
   }
   ```

4. Create loader in `src/loaders/types/newext.js`

5. Run unit tests to verify synchronization:
   ```bash
   vendor/bin/phpunit tests/unit/Service/FormatSyncTest.php
   ```

6. Run repair step to register MIME types:
   ```bash
   php occ maintenance:repair
   ```

**Dynamic Import (code-splitting):**
```javascript
const loaders = {
    gltf: () => import('./types/gltf.js'),
    glb: () => import('./types/gltf.js'),
    // ... etc
}

export async function loadModelByExtension(ext, arrayBuffer, context) {
    const importer = loaders[ext]
    if (importer) {
        const mod = await importer() // Dynamic import!
        const LoaderClass = mod.default || ...
        const loaderInstance = new LoaderClass()
        return loaderInstance.loadModel(arrayBuffer, context)
    }
    throw new Error(`No loader found for extension ${ext}`)
}
```

**Benefits:**
- Only loads needed loaders (smaller initial bundle)
- Lazy loading on first use of each format
- Extensible (easy to add new formats)

### When a Model Does Not Open

The full viewer's error box takes its headline and suggestions from the error's `type` (`ERROR_TYPES` in `utils/error-handler.js`) and shows the error's message as details, unless it only repeats the headline. ThreeViewer emits `error` with `{ shown }`, true when the error box shows the failure, and App toasts only what the box does not show, such as a failure to start the viewer (`toastMessage` words it). A loader says why a file did not open with helpers in the same file, a chunk the loaders already share:
- `noGeometry(format, cause)` makes an `EMPTY` error: "No geometry was found in this {format} file."
- `unreadable(format, cause)` makes a `PARSING` error: "This {format} file couldn't be read. It may be damaged or incomplete."
- `modelError(type, message, cause)` takes any other type, with a message translated where it is thrown, such as binary OFF or G-code, an FBX in a version FBXLoader does not read, or glTF 1.0.
- `downloadError(status, serverMessage)` covers the model's own download. A 404 is `NOT_FOUND`, and a 403 or 401 is `PERMISSION`. Any other status keeps the server's words.

The light viewer (`ViewerComponent`, in Files, on a public link and in an embed) shows the same headline, details and suggestions in its own area (`.threedviewer-error`, `role="alert"`). It does not emit `error` for a model that did not open, since Nextcloud's Viewer would replace it with its own "Error loading {name}". It emits `update:loaded` instead. When Nextcloud's Viewer makes that file active again, its message stays and nothing restarts. The loader's own English text is kept as the error's `cause`, for the console. An error without a `type`, such as one raised inside three.js, gets the general headline, and the toast words it from English keywords as before. Format names are not translated. The error box offers Retry only where trying again could help: not for `EMPTY`, `NOT_FOUND`, `FORMAT`, `PARSING`, `PERMISSION` or `GRAPHICS` (`useModelLoading`'s `canRetry` follows the error state's). A browser that can't create the WebGL renderer gets `GRAPHICS` (`graphicsError`, with three.js's message as its cause). ThreeViewer puts a typed failure while it starts into the error box, so App does not toast it. The light viewer shows any failure to start in its message area, as it does a model that did not open. A file over the size the viewer opens (a PLY mesh over 500 MB, a scan over 2 GB, a splat over the device's ceiling) is `MEMORY`.

## Dependency Caching System

### Overview

The 3D Viewer implements an IndexedDB-based caching system for multi-file model dependencies (MTL files, textures, binary data) to improve loading performance and reduce network requests.

### Architecture

#### Cache Storage
- **Storage Backend**: IndexedDB for persistent client-side storage
- **Cache Key**: File id + filename, one entry a file
- **Version**: Each entry keeps the file's modification time and size, as `/api/files/find` and `/api/files/list` answered them when it was looked up (`versionOf` in `multiFileHelpers.js`). An entry of another version is not used, and the file downloaded takes its place. A file whose version is not known is neither read from the cache nor kept: on a public link, where companions are asked for by name, that is all of them.
- **Storage Limits**: Configurable size limits with LRU eviction
- **Expiration**: Automatic cleanup of expired entries

#### Cache Operations
```javascript
import { initCache, generateCacheKey, getCached, setCached } from '../utils/dependencyCache.js'

// Opens the database, and clears what expired or was kept without a version
await initCache()

// Null when there is none, it expired, or it is of another version
const key = generateCacheKey(fileId, filename)
const cached = await getCached(key, version)

// Store in cache after fetch
await setCached(key, { fileId, filename, data, mimeType, size, version })
```

### Integration with Multi-File Loading

The caching system integrates seamlessly with the multi-file loading architecture:

1. **Check Cache**: Before fetching dependencies, check if cached version exists
2. **Cache Hit**: Use cached data if available and not expired
3. **Cache Miss**: Fetch from server and store in cache
4. **Cache Update**: A file modified on the server is fetched again, and replaces the entry

### User Configuration

Cache behavior is configurable via **Personal Settings → 3D Viewer → Dependency Cache**:

| Setting | Default | Description |
|---------|---------|-------------|
| Enable Cache | `true` | Master toggle for the caching system |
| Max Cache Size | `100 MB` | Total size limit; oldest entries are evicted (LRU) when exceeded |
| Max File Size | `10 MB` | Individual files larger than this are not cached |
| Expiration | `7 days` | Entries older than this are automatically removed |

Settings are stored server-side per user and applied when the viewer loads.

### Performance Benefits

- **Faster Loading**: Subsequent loads of the same model are significantly faster
- **Reduced Bandwidth**: Avoid re-downloading unchanged dependencies
- **Offline Support**: Cached files available when offline
- **Smart Invalidation**: Automatic cache updates when files change

### Privacy Considerations

- **Local-only storage**: All cached data is stored in the browser's IndexedDB. No cache data is sent to the server or shared with other users.
- **Per-browser**: The cache is tied to the specific browser profile. Different browsers or devices maintain independent caches.
- **User-controlled**: Users can clear the cache at any time from Personal Settings or from the viewer's Settings panel.
- **No sensitive data**: Only model dependency files (textures, materials, binary geometry) are cached — never credentials, tokens, or user metadata.
- **Automatic cleanup**: Expired entries are removed on every viewer initialization.

## Slicer Temporary Files — Security Posture

The "Send to Slicer" feature creates temporary public share links so desktop slicer applications can download exported models. This section documents the security controls in place.

### Threat model

An exported file is stored in the user's Nextcloud storage (`.3dviewer_temp/`) and a read-only public share link is created. The link is passed to the slicer via a URL scheme. The main risks are: unauthorized access to the file, path traversal, resource exhaustion, and stale shares.

### Controls

| Layer | Control | Implementation |
|-------|---------|----------------|
| **Authentication** | All API endpoints require a logged-in user | `IUserSession` check; returns 401 if absent |
| **Path traversal** | Filename sanitized with `basename()` + regex whitelist | `preg_replace('/[^a-zA-Z0-9_\-\.]/', '_', ...)` |
| **Path containment** | Files verified inside `.3dviewer_temp/` before access | `str_starts_with($filePath, $tempFolderPath . '/')` |
| **Extension allowlist** | Only slicer-relevant formats accepted | `stl, obj, ply, gcode, bgcode, gco, nc, g, gx, 3mf, amf` |
| **MIME validation** | `finfo` sniffs actual content; heuristics for STL/G-code | Rejects files that don't match expected content |
| **Per-file size limit** | 50 MB hard cap | Checked via Content-Length header and actual data length |
| **Folder quota** | 200 MB rolling cap per user | Enforced before each upload |
| **Share permissions** | Read-only public link | `Constants::PERMISSION_READ` only |
| **Share expiry** | 24 hours, enforced by Nextcloud share system | `setExpirationDate('+1 day')` |
| **File expiry** | 24 hours, checked on every access and upload | Files older than `MAX_TEMP_FILE_AGE` are deleted |
| **Background cleanup** | Cron job every 6 hours | `CleanupTempFiles` deletes expired files + shares |
| **Frontend cleanup** | Auto-delete one hour after a send, or two minutes after the next one; not once its link was copied | `src/utils/tempFiles.js` |
| **No trash** | A deleted copy does not go to Deleted files | `SlicerTempTrashListener`, for `<time>_<name>` in `.3dviewer_temp` only |
| **Unique filenames** | Timestamp prefix prevents collision | `time() . '_' . $filename` |
| **Logging** | All operations logged with user, size, MIME, errors | Via `LoggerInterface` |

### File lifecycle

```
Upload (POST /api/slicer/temp)
  → Authenticate → Size check → MIME/extension validate
  → Sanitize filename → Check folder quota → Save file
  → Create read-only share (24h expiry) → Return download URL

Access (GET /api/slicer/temp/{fileId})
  → Authenticate → Verify file in temp folder → Check 24h age
  → Return file with no-cache headers

Delete (DELETE /api/slicer/temp/{fileId})
  → Authenticate → Verify file in temp folder → Delete shares → Delete file

Cleanup (cron, every 6h)
  → Find the users with a file > 24h old in .3dviewer_temp/ (file cache) → Delete those files + their shares
```

### CORS

The download endpoint returns `Access-Control-Allow-Origin: *` intentionally, because desktop slicer applications fetch files via HTTP from arbitrary origins. Share tokens are cryptographically random and not guessable.

## KTX2 Texture Compression Support

### Overview

The viewer supports KTX2/Basis Universal texture compression for improved performance and reduced bandwidth usage.

### Implementation

#### Decoder Integration
- **Basis Transcoder**: `basis_transcoder.js` and `basis_transcoder.wasm`
- **Auto-Detection**: Automatically detects KTX2 support at runtime
- **Fallback**: Graceful degradation when KTX2 not available
- **Dynamic Loading**: Transcoder loaded only when needed

#### Build Integration
```javascript
// Build script copies transcoder files
// scripts/copy-decoders.mjs
const basisFiles = [
  'basis_transcoder.js',
  'basis_transcoder.wasm'
]

// Runtime detection
const hasKTX2Support = await detectKTX2Support()
if (hasKTX2Support) {
  const KTX2Loader = await import('three/examples/jsm/loaders/KTX2Loader')
  gltfLoader.setKTX2Loader(KTX2Loader.KTX2Loader)
}
```

### Benefits

- **Smaller Files**: Up to 90% reduction in texture size
- **Faster Loading**: Reduced bandwidth and faster texture uploads
- **Better Quality**: GPU-optimized texture formats
- **Wide Support**: Works across different devices and browsers

## Advanced Viewer Wiring

### Overview

Successfully implemented **TODO #2**: Wire up the advanced viewer (App.vue) to load at a dedicated URL endpoint using a RESTful routing pattern.

### Implementation Summary

#### URL Patterns

**Primary Route (RESTful):**
- **Pattern**: `/apps/threedviewer/f/{fileId}`
- **Example**: `/apps/threedviewer/f/123`
- **Benefits**: Clean RESTful pattern, SEO-friendly, direct file access
- **Note**: Uses `/f/` prefix to avoid conflicts with static assets

**Query Parameter Fallback:**
- **Pattern**: `/apps/threedviewer/?fileId={fileId}&filename={name}&dir={path}`
- **Example**: `/apps/threedviewer/?fileId=123&filename=model.glb&dir=/models`
- **Without a name**: `/apps/threedviewer/?fileId=123` opens the file by the name it has, which the server looks up
- **Benefits**: Flexible, supports legacy links, easy to construct programmatically

**Index Route:**
- **Pattern**: `/apps/threedviewer/`
- **Example**: `/apps/threedviewer/`
- **Benefits**: Shows file browser, allows navigation without specific file

#### Backend Changes

**PageController Implementation:**
```php
#[FrontpageRoute(verb: 'GET', url: '/f/{fileId}')]
public function viewer(string $fileId): TemplateResponse {
    $user = $this->userSession?->getUser();
    
    // Fetch file information to get filename and directory
    $filename = null;
    $dir = null;
    if ($user) {
        $userFolder = $this->rootFolder->getUserFolder($user->getUID());
        $files = $userFolder->getById((int)$fileId);
        if (!empty($files) && $files[0] instanceof \OCP\Files\File) {
            $file = $files[0];
            $filename = $file->getName();
            // Extract directory path from file path
            // ... (directory extraction logic)
        }
    }
    
    return new TemplateResponse(
        Application::APP_ID,
        'index',
        [
            'fileId' => $fileId,
            'filename' => $filename,
            'dir' => $dir,
        ]
    );
}
```

#### Frontend Changes

**Template Implementation:**
```html
<div id="threedviewer" 
     data-file-id="<?php p($_['fileId'] ?? ''); ?>" 
     data-filename="<?php p($_['filename'] ?? ''); ?>"
     data-dir="<?php p($_['dir'] ?? $_GET['dir'] ?? ''); ?>"></div>
```

**Main.js Implementation:**
```javascript
// Mode 2: Mount advanced viewer app when #threedviewer div exists (standalone page)
const appRoot = document.getElementById('threedviewer')
if (appRoot) {
    const fileId = appRoot.dataset.fileId
    const filename = appRoot.dataset.filename
    const dir = appRoot.dataset.dir

    // Dynamically import Vue and App component
    Promise.all([
        import('vue'),
        import('./App.vue'),
    ]).then(([{ default: Vue }, { default: App }]) => {
        new Vue({
            el: '#threedviewer',
            render: h => h(App, {
                props: {
                    fileId: fileId || null,
                    filename: filename || null,
                    dir: dir || null,
                },
            }),
        })
    }).catch(err => {
        console.error('Failed to mount advanced viewer:', err)
    })
}
```

**App.vue Props Declaration:**
```javascript
export default {
    props: {
        fileId: { type: [Number, String], default: null },
        filename: { type: String, default: null },
        dir: { type: String, default: null },
    },
    data() {
        // Prefer props if provided, otherwise parse from DOM/query params
        const initialFileId = this.fileId || this.parseFileId() || null
        const initialFilename = this.filename || this.parseFilename()
        const initialDir = this.dir || this.parseDir()
        return {
            fileId: initialFileId,
            filename: initialFilename,
            dir: initialDir,
            // ... other data properties
        }
    },
    mounted() {
        // If props weren't provided, try parsing from DOM now that it's ready
        if (!this.fileId) {
            const parsedFileId = this.parseFileId()
            if (parsedFileId) this.fileId = parsedFileId
        }
        // Similar for filename and dir...
    }
}
```

### Dual-Mode Architecture

The 3D Viewer supports two distinct modes of operation, each optimized for different use cases:

#### Mode 1: Simple Viewer (Viewer API / Modal Mode)
- **Entry Point**: Click file in Files app → Nextcloud Viewer API modal
- **Component**: `ViewerComponent.vue`
- **URL Pattern**: Handled by Nextcloud Viewer API (no direct URL)
- **Features**: 
  - Quick preview of 3D models
  - Basic camera controls
  - Lightweight and fast loading
  - Modal overlay interface
- **Status**: ✅ Fully functional
- **Use Case**: Quick preview when browsing files

#### Mode 2: Advanced Viewer (Standalone App Mode)
- **Entry Point**: Direct URL access
- **Component**: `App.vue` + full component ecosystem
- **URL Patterns**:
  - `/apps/threedviewer/f/{fileId}` - RESTful route with fileId in path
  - `/apps/threedviewer/?fileId={fileId}&filename={name}&dir={path}` - Query parameter fallback
- **Features**: 
  - Full-featured 3D viewer with all tools
  - File browser and navigation
  - Annotations and measurements
  - Model comparison
  - Performance monitoring
  - Export functionality
  - Slicer integration
  - Settings and preferences
- **Status**: ✅ Fully functional with complete model loading
- **Use Case**: Detailed viewing, analysis, and editing of 3D models

### Viewer Lifecycle

#### Initialization Flow

```
1. User accesses URL
   ├─ /apps/threedviewer/f/{fileId} → PageController::viewer()
   └─ /apps/threedviewer/ → PageController::index()

2. Backend Processing
   ├─ PageController extracts fileId from route
   ├─ Fetches file metadata (filename, directory path)
   └─ Passes data to template via $_ array

3. Template Rendering
   ├─ templates/index.php renders <div id="threedviewer">
   ├─ Sets data attributes: data-file-id, data-filename, data-dir
   └─ Loads main.js script

4. Frontend Mounting (main.js)
   ├─ Detects #threedviewer element
   ├─ Extracts data attributes
   ├─ Dynamically imports Vue and App.vue
   └─ Mounts App component with props

5. App.vue Initialization
   ├─ Receives props (fileId, filename, dir)
   ├─ Falls back to DOM parsing if props missing
   ├─ Loads user preferences
   └─ Initializes ThreeViewer component

6. Model Loading
   ├─ ThreeViewer receives fileId prop
   ├─ Watches for fileId changes
   ├─ Calls useModelLoading composable
   ├─ Fetches file from /apps/threedviewer/api/file/{fileId}
   └─ Loads model using appropriate format loader

7. Rendering
   ├─ Model parsed and added to Three.js scene
   ├─ Camera positioned to fit model
   ├─ Grid and axes displayed
   └─ User can interact with model
```

#### Data Flow

```
Backend (PHP)
  PageController::viewer()
    ↓
  Fetches file info from IRootFolder
    ↓
  Template (index.php)
    ↓
  Sets data attributes on #threedviewer div
    ↓
Frontend (JavaScript)
  main.js extracts data attributes
    ↓
  Passes as props to App.vue
    ↓
  App.vue receives props (preferred) or parses DOM (fallback)
    ↓
  Passes fileId to ThreeViewer component
    ↓
  ThreeViewer watches fileId prop
    ↓
  useModelLoading composable fetches and loads model
    ↓
  Model rendered in Three.js scene
```

### What's Ready

#### Backend Infrastructure ✅
- RESTful routing in PageController
- Template data injection
- MIME type registration (10 formats)
- Model file validation service

#### Frontend Infrastructure ✅
- Dual-mode mounting logic in main.js
- App.vue accepts props from main.js (preferred) with DOM parsing fallback
- Props properly declared and passed through component chain
- Complete component ecosystem:
  - ThreeViewer.vue (main 3D renderer)
  - MinimalTopBar.vue (top toolbar)
  - SlideOutToolPanel.vue (side panel with all controls)
  - ToastContainer.vue (notifications)
  - FileBrowser.vue (file navigation)
  - FileNavigation.vue (navigation sidebar)

#### Loader System ✅
- BaseLoader.js (base class)
- registry.js (dynamic loader selection)
- Format-specific loaders: gltf, obj, stl, ply, dae, fbx, 3mf, 3ds, vrml, x3d
- Multi-file support with dependency resolution
- Flexible texture matching for naming variations

#### Error Handling ✅
- User-friendly error messages for common scenarios (404, 403, 401, network errors)
- Error toasts with appropriate timeout durations
- Graceful fallback when file lookup fails
- Comprehensive error logging for debugging
- DRACO/KTX2 decoder assets in place

#### State Management ✅
- useAnnotation.js
- useCamera.js
- useComparison.js
- useMeasurement.js
- useModelLoading.js
- usePerformance.js
- useScene.js
- useUI.js

## Internationalization (i18n)

All user-visible strings must be wrapped in `t('threedviewer', '...')`. The translation baseline is `l10n/en.json`.

### Checklist for new strings

1. Wrap the string: `t('threedviewer', 'Your text here')`
2. For variables use `{key}` placeholders: `t('threedviewer', '{count} items', { count: 5 })`
3. Add the key to `l10n/en.json` in the `translations` object: `npm run i18n:sync` adds every missing one (and removes those no source uses). A plural, `n('threedviewer', '%n part', '%n parts', count)` or PHP's `$l->n(…)`, is keyed `_%n part_::_%n parts_` with the value `["%n part", "%n parts"]`, which is how Nextcloud's `n()` looks it up
4. Import: use `import { translate as t } from '@nextcloud/l10n'` in `<script setup>` or composables; use global `t` in Options API components via `app.config.globalProperties`
5. Avoid: `OC.L10N.translate` (legacy pattern, only in PersonalSettings.vue)

### Translation files

| File | Purpose |
|------|---------|
| `l10n/en.json` | English baseline (source of truth) |
| `l10n/ar.json` | Arabic |
| `l10n/de.json` | German |
| `l10n/es.json` | Spanish |
| `l10n/<lang>.js` | The same translations for the browser, built from `<lang>.json` |

`l10n/en.json` is the file Transifex translates from (`.tx/config`), so a string missing from it is never translated. `scripts/check-i18n.mjs` (`npm run i18n:check`) extracts every literal `t()` and `n()` call from `src/` and `lib/` and fails when one is missing from `l10n/en.json`; CI runs it in the eslint workflow, and `tests/unit/l10nSource.test.js` holds the file to it. The extractor (`scripts/l10n-extract.mjs`) is a regular expression: it reads quoted strings, with comments between the arguments allowed. The check fails, naming the file and line, on a `t('threedviewer', …)`, `this.t('threedviewer', …)` or `n` call in JS or Vue that it cannot read, such as one given a variable, a template literal or a string joined with `+`. It does not look at a call that has `//` earlier on its line or that starts a line with `*` or `/*`, taking it for a comment, nor at a PHP call or one written `vm.t(…)`, `this.$t(…)` or `t(APP, …)`. Write the string where `t()` is called. `tests/unit/untranslatedText.test.js` reads `src/` for a bare string given to a progress message, an export stage, a toast title or message (or as its `||` fallback), the loading overlay's `updateProgress()`, or a text looked up by a constant such as `[ERROR_TYPES.NETWORK]`, and fails on one. It reads one line at a time, so it is a backstop, not a proof.

The server's PHP reads `l10n/<lang>.json`, but the browser gets only `l10n/<lang>.js`: `OCP\Util::addScript` queues it, and it registers the strings with `OC.L10N.register`. Transifex writes only the `.json`, so after pulling translations run `npm run i18n:sync`, which builds each `.js` with `scripts/l10n-bundle.mjs`. It also removes the entries Nextcloud cannot use from the `.json` and the `.js`:
- **A plural without exactly as many forms as its language has.** With too few, the browser throws for most counts, and PHP picks a wrong form or throws.
- **Every plural of a file that does not state its `pluralForm`.** The number of forms cannot be known.
- **A translation containing `|`.** PHP shows "Can not use pipe character in translations" in its place.
- **An empty translation.** It leaves the text blank.

Such a string shows in English. Arabic has six plural forms, so an Arabic plural is kept only once a translator has given all six. `npm run i18n:check` fails when a `.js` is missing or out of date with its `.json`, and `tests/unit/l10nBundle.test.js` loads a built bundle into `@nextcloud/l10n` to check that it translates.

---

## Viewer Integration and Decoders

### Viewer Integration (Three.js)

The in-browser 3D viewer is implemented with Vue 2 + Three.js with lazy-loaded official loaders.

**Supported formats (frontend & backend end-to-end):** `glb`, `gltf`, `obj` (+ `.mtl`), `stl`, `ply`, `fbx`, `3mf`, `3ds`, `dae`, `x3d`, `vrml`, `wrl`.

#### Key Implementation Points

- **Dynamic imports:** Individual Three.js loaders (`GLTFLoader`, `OBJLoader`, `MTLLoader`, `STLLoader`, `PLYLoader`, `FBXLoader`) are code-split so they only load when a matching extension is requested.

- **OBJ + MTL + textures:** After streaming an OBJ, the viewer parses its `mtllib` directive, fetches the material, then parses that material for `map_*`/`bump`/`refl` references and fetches those too. Signed in, each name is resolved to a file id through the file-listing API; on a public share that API needs a session, so the names go to `/public/file/{token}/{fileId}/dep/{name}` and the server resolves them against the model's own declarations. Missing or refused dependencies degrade to untextured materials rather than failing the model.

- **Texture URLs that match no companion:** a model names its textures with any URL it likes. Every loader that loads textures through a three.js loading manager (DAE, 3DS, FBX, OBJ/MTL, glTF, VRML) maps a request to a fetched companion by name; one that matches none never reaches the browser. `unmatchedResourceUrl()` in `BaseLoader.js` keeps the `data:` and `blob:` URLs loaders make themselves, hands anything else to three's default manager, which in the thumbnail worker carries the worker's resolver (it maps a handed file or records a refusal that fails the job), and on the page, where that manager has no resolver, returns a 1×1 white placeholder that requests nothing. So an `https://` texture, or a UNC path a browser would read as `http://host/…`, cannot make the viewer's browser contact another host, whatever the page's Content Security Policy allows. The FBX loader takes a texture it was not handed off its materials (`src/loaders/fbxTextures.js`) and reports its name, and the X3D loader only ever loads the companions it was handed. Decoders load their assets through their own loaders and are not affected. A glTF image in KTX2 (`KHR_texture_basisu`) goes through the KTX2 loader's own manager, which also loads the Basis transcoder from the app: that manager leaves URLs under the transcoder path alone and sends every other one through the glTF manager, so a KTX2 image URI is mapped or not requested like any other.

- **Camera framing:** On initial model load, the scene bounding box is computed and the camera + orbit controls are adjusted to frame the model (with a small margin) and set a sensible near/far range.

- **Wireframe & helpers:** Toolbar hooks are scaffolded for grid, axes, reset, wireframe. Wireframe goes through `setViewerWireframe` (`src/utils/viewerMaterialProps.js`), which sets each mesh's own materials' `wireframe` flag through the registry a thumbnail reads (see the Thumbnail Generation System), and stays on for the next model opened.

- **Background:** Respects Nextcloud light/dark theme variables by default; a custom color override toggle can be layered later.

- **Performance:** The decoders (DRACO, KTX2/Basis, Meshopt) are downloaded when a file needs them, and the DRACO and KTX2 workers are stopped once the model is open.

- **Accessibility:** Toolbar buttons expose ARIA labels; further keyboard shortcuts (reset view, toggle wireframe) are candidates for a future iteration.

- **Abortable loading:** Large model fetches can be canceled mid-stream to avoid wasting bandwidth and free UI quickly.

#### Fetch & Security Behavior

- The viewer never constructs raw WebDAV URLs; it only streams through the app's controlled endpoints, ensuring permission checks and extension allow-listing.
- Failed loads surface toast notifications with concise, localizable error messages.

### Specular-Glossiness Materials

`KHR_materials_pbrSpecularGlossiness` is the older of glTF's two ways to describe a material: a diffuse colour, a reflected colour and how glossy it is. Khronos has archived it and three.js dropped it, but Sketchfab's glTF downloads used it for years, usually with nothing beside it to fall back on.

`src/loaders/gltfSpecularGlossiness.js`, a GLTFLoader plugin, rewrites such materials in the file's parsed JSON before three reads them: the diffuse colour as the base colour of a material without metalness, the reflected colour through `KHR_materials_specular`, and an index of refraction of 0 (`KHR_materials_ior`), at which that colour is reflected whole. Glossiness in a texture's alpha channel is made into a roughness texture, at most 2048 pixels across. `metalReflections.js` counts such a material as metal by how strongly it reflects. USDZ cannot say it, so `usdz.js` writes such a material as paint, or as metal when it reflects more than it scatters by its factor alone; one that is metal by its texture comes out dark in View in AR on an iPhone. The server leaves these files to the browser (`GlbReader` draws no file that uses an extension it doesn't know).

### Material Variants

`KHR_materials_variants` gives a file several looks: a list of names, and for each mesh which material it has in which. GLTFLoader loads only the materials a file opens with and leaves the rest in `userData`, so `src/loaders/gltfVariants.js` (its own chunk, downloaded for a file that has them) loads the others before the decoders stop, and takes the extension's data off the objects so that a GLB export doesn't write it. The thumbnail worker skips this: a thumbnail is the file's own look. A material that can't be loaded costs the variant that mesh's change, not the model.

`src/utils/materialVariants.js` holds what was read in a `WeakMap` beside the scene. `variantsOf(root)` is what there is to choose (the file's own look is a choice only when no variant is the same), `showVariant` switches. Materials that aren't showing are still the model's: texture sizing, metal reflections and disposal reach them through `variantMaterials`. `withOwnDisplayState` draws the file's own look for a thumbnail; `withExportState` keeps the one showing. In the full viewer `selectVariant` sets the cut, the render mode and Wireframe aside for the switch and puts them back on the new materials.

### Compressed Geometry & Texture Decoders

Three.js supports additional compression / texture container formats via external decoder or transcoder binaries:

- **DRACO:** Geometry compression; requires `draco_decoder.{js,wasm}`.
- **KTX2 / Basis Universal:** GPU texture compression; requires `basis_transcoder.{js,wasm}`. `copy-decoders.mjs` rewrites the `.js` as `occt-no-eval.mjs` does the CAD runtime's: as published it makes functions from text, which Nextcloud's Content Security Policy blocks.
- **Meshopt:** Geometry and animation compression, as gltfpack and glTF-Transform write it (`EXT_meshopt_compression`, `KHR_meshopt_compression`). Its decoder is a chunk of the bundle with the WebAssembly inside, downloaded when the first file that needs it is opened.

The thumbnail worker has no renderer yet when it loads a model, so it cannot ask the graphics card which compressed textures it takes: KTX2 textures are unpacked whole there.

This app ships the DRACO and Basis binaries by copying them out of the `three` package during the build step rather than bundling them into JS. This keeps the main bundle lean and allows the browser to instantiate WebAssembly directly.

#### Build Integration

1. A prebuild script (`scripts/copy-decoders.mjs`) runs automatically before `vite build`.
2. It copies required files from `node_modules/three/examples/jsm/libs/{draco,basis}/` into top-level `draco/` and `basis/` directories in the app root.
3. At runtime the viewer points loaders to `/apps/threedviewer/draco/` and `/apps/threedviewer/basis/`.

**Files copied during build** (`npm run build` executes `scripts/copy-decoders.mjs`):

```
draco/
  draco_decoder.js
  draco_decoder.wasm         (copied from node_modules/three/)
  draco_wasm_wrapper.js
basis/
  basis_transcoder.js
  basis_transcoder.wasm      (copied from node_modules/three/)
```

**Note**: The `.js` files are committed to the repository, but `.wasm` binaries are copied during the build process from the `three` npm package. This keeps the repository size smaller and ensures decoder versions match the installed Three.js version.

#### Runtime Behavior

- On first glTF load the viewer probes `/apps/threedviewer/draco/draco_decoder.wasm` and `/apps/threedviewer/basis/basis_transcoder.wasm` (HEAD fallback to GET if 405) to detect decoder presence.
- If folders or files are missing the viewer silently skips enabling those compression paths; models encoded with DRACO or KTX2 will then fail to load and a user-facing error toast is shown.
- If present, the corresponding Three.js loaders (`DRACOLoader`, `KTX2Loader`) are dynamically imported and attached to `GLTFLoader` before parsing.
- If absent, parsing proceeds without compression support; DRACO / KTX2 content in models will fail gracefully (console warning) while uncompressed primitives/textures still load.

#### Packaging Considerations

- Ensure `draco/` and `basis/` directories are included in the distributed app tarball. (They are plain static assets; no build fingerprints.)
- CSP must allow compiling the Wasm modules. `lib/Listener/CspListener.php` adds `'wasm-unsafe-eval'` through `AddContentSecurityPolicyEvent`, so it applies on the Files app and public share pages as well as the app's own routes. `'unsafe-eval'` is never requested — Nextcloud 34 removed the API for it — which is why `scripts/occt-no-eval.mjs` rewrites the `occt-import-js` glue at build time to stop compiling its bindings with `new Function`. That rewrite matches the published glue exactly and fails the build when it no longer applies, so bumping `occt-import-js` may require updating it. The 3DM runtime gets the same treatment from `scripts/rhino3dm-no-eval.mjs`, applied by `scripts/copy-decoders.mjs` as it copies `rhino3dm.js` out of the `rhino3dm` package: Rhino3dmLoader fetches that glue as text into a worker, so it never passes through Vite. It too fails the build when the glue changes shape, so bumping `rhino3dm` may require updating it; keep the version on the one the `3DMLoader` names. That loader is `src/loaders/three/3DMLoader.js`, three 0.187's, for rhino3dm 8: three 0.188's speaks rhino3dm 9, which the app moves to once 9.3 is released (9.2 cuts the end off a name with an emoji or a rare CJK character).

#### Troubleshooting

- If the build log shows decoder files copied but runtime 404s occur, verify the deployment kept the `draco/` and `basis/` directories at the app root (same level as `appinfo/`).
- Clearing browser cache is rarely required because these are versioned implicitly by app release; still, stale caches can be invalidated via standard Nextcloud app upgrade.

### Abortable Model Loading

Large 3D assets (especially `fbx`, `3mf`, or high-poly `gltf`) can be slow to download or parse. The viewer exposes a cancel mechanism that aborts the in-flight fetch and parsing pipeline.

**Behavior overview:**

| Aspect | Detail |
|--------|--------|
| **Trigger** | User clicks the "Cancel loading" button displayed in the loading overlay. |
| **Mechanism** | An `AbortController` is attached to the streaming `fetch`; the reader loop periodically checks `aborting` and throws an `AbortError` if set. |
| **UI Feedback** | Button label changes to `Canceling…` until the abort resolves, then the overlay shows a localized "Canceled" message (short-lived until next action). |
| **Cleanup** | Partial buffers are discarded; any placeholder spinner state is cleared; the previous model (if any) remains rendered. |
| **Events** | Emits `model-aborted` with `{ fileId }`. Successful loads still emit `model-loaded`. Errors emit `error`. |
| **Camera State** | Existing saved camera state is preserved; aborted new load does not overwrite baseline or stored camera for previous model. |
| **Wireframe / Toggles** | Abort has no side effects on viewer toggles or persisted toolbar preferences. |

**Edge cases & guarantees:**

- If abort occurs after full download but before parse completion, a final abort check runs just before scene insertion, ensuring no partially parsed scene attaches.
- Parse failures unrelated to abort still emit `error` and reset progress counters.
- Multiple rapid cancels: repeated clicks while already aborting are ignored (button disabled).
- New load requests automatically cancel any prior in-flight load (programmatic preemption when `fileId` changes).

**Consuming events (example skeleton):**

```js
<ThreeViewer @model-loaded="onLoaded" @model-aborted="onAborted" @error="onError" />
```

#### Emitted Events Summary

| Event | Payload | When |
|-------|---------|------|
| `load-start` | `{ fileId }` | Emitted immediately after a new load begins (before `fetch`) so tests / external code can deterministically react (e.g. schedule an abort) |
| `model-loaded` | `{ fileId, filename }` | After successful parse, scene add, camera fit, saved camera restore attempt |
| `model-aborted` | `{ fileId }` | User or programmatic cancel mid-download or pre-parse (also proactively fired as soon as `cancelLoad()` executes to guarantee delivery) |
| `error` | `{ message, error }` | Fetch or parse failure (non-abort) |
| `reset-done` | none | After user triggers a camera reset action (toolbar integration) |

### Centralized Model File Support

Format definitions and MIME type mappings are centralized in **`lib/Constants/SupportedFormats.php`**, which serves as the single source of truth for all PHP backend format support. The `ModelFileSupport` service wraps this class and provides additional functionality like MTL sibling resolution.

**Architecture:**

```
lib/Constants/SupportedFormats.php (PHP)
    ↓ (used by)
lib/Service/ModelFileSupport.php
    ↓ (used by)
lib/Repair/RegisterThreeDMimeTypes.php
lib/Repair/UnregisterThreeDMimeTypes.php
lib/Controller/*Controller.php

src/config/viewer-config.js (JavaScript)
    ↓ (used by)
Frontend loaders and components
```

**SupportedFormats Class:**

The `SupportedFormats` constant class provides:

- `EXT_MIME_MAP` - Extension to MIME type mappings for registration
- `CONTENT_TYPE_MAP` - Extension to content type for HTTP streaming
- `getModelExtensions()` - List of 3D model formats only
- `getAllSupportedExtensions()` - All supported extensions (models + textures + dependencies)
- `isModelFormat($ext)` - Check if extension is a 3D model format
- `isSupported($ext)` - Check if extension is supported (any type)
- `getContentType($ext)` - Get content type for streaming
- `getMimeTypes($ext)` - Get MIME types for registration

**ModelFileSupport Service:**

Delegates to `SupportedFormats` and provides additional functionality:

- `getSupportedExtensions()` - Returns all supported extensions (delegates to `SupportedFormats`)
- `isSupported($extension)` - Validates if extension is supported (delegates to `SupportedFormats`)
- `mapContentType($extension)` - Maps extension to MIME type for HTTP headers (delegates to `SupportedFormats`)
- `findSiblingMtl($objFile, $mtlName)` - Finds MTL sibling for OBJ files (custom logic)

**When adding a new 3D format:**

1. Update `SupportedFormats::EXT_MIME_MAP` and `SupportedFormats::CONTENT_TYPE_MAP` in `lib/Constants/SupportedFormats.php`
2. Run unit test: `vendor-bin/phpunit/vendor/bin/phpunit tests/unit/Constants/SupportedFormatsTest.php`
3. Update frontend `SUPPORTED_FORMATS` in `src/config/viewer-config.js`
4. Add frontend loader in `src/loaders/types/`
5. Register loader in `src/loaders/registry.js`
6. Update `appinfo/mimetypemapping.json` if needed
7. Run MIME registration: `php occ maintenance:repair`

**Format Synchronization:**

The unit test `tests/unit/Constants/SupportedFormatsTest.php` validates:
- All model extensions have MIME types
- All supported extensions have content types
- Critical formats (glb, gltf, obj, stl, etc.) are present
- Dependency files (mtl, bin) and textures are supported
- MIME type mappings are valid
- Case-insensitive handling works correctly
- EXT_MIME_MAP and CONTENT_TYPE_MAP are synchronized

### Personal Settings Implementation

The application provides a comprehensive user-specific configuration system that allows users to customize their viewing experience.

**Backend Storage:**
- Settings are stored in the `oc_preferences` table using Nextcloud's `IConfig` service.
- The `SettingsController` handles `GET`, `PUT`, and `DELETE` requests to `/settings`.
- Settings are stored as a JSON blob under the `user_preferences` key to support complex nested structures.

**Frontend Integration:**
- `PersonalSettings.vue` provides the UI for modifying settings.
- Configuration defaults are defined in `src/config/viewer-config.js`.
- The frontend merges user preferences with default settings at runtime.
- Settings are applied reactively to the `ThreeViewer` component using composables (e.g., `useCamera`, `useTheme`).
- The light viewer that opens from Files (`ViewerComponent.vue`) follows the theme's background, field of view, texture quality, zoom and pan speed, damping and light levels (`utils/previewSettings.js`), and only where the user saved them: its own look is not the full viewer's defaults. The rest applies in the full viewer alone, as the page says. Public links and embeds read no settings.
- The theme last chosen in the viewer's tools is kept in the browser and wins over the setting; saving a theme on the settings page takes it away in that browser.
- `PersonalSettings.vue` reads the record again before it saves, and lays only its own changes over it. If the settings cannot be read, it offers to retry instead of showing the defaults.

### Thumbnail Generation System

The browser renders most models and uploads a PNG that the app's preview provider then serves to the Files app, as Nextcloud has no 3D renderer on the server. Two kinds need no browser (see the preview provider below): files that carry a picture of themselves, and simple STL, OBJ, PLY, GLB and 3MF models, which the server draws. There are two producers: the open viewer, and a background queue on the Files page that works through the folder being browsed. Both render with the same fixed look (512x512, transparent background, default lighting and camera framing), so a thumbnail does not depend on who made it or how the viewer was set up.

**Storage and the version rule:**

- One PNG per file version, shared by every reader, in the app data (`IAppData`), never in user files: `thumbnails-v2/<fileId>/<sha1(etag)>.png`.
- The ETag identifies the version. The first thumbnail stored for a version is kept; a later upload for it gets 409.
- An upload names the ETag of the version that was rendered. The server compares it with the file's current ETag and answers 412 (`stale`) when they differ, so a thumbnail of old bytes is never filed under a newer version. The storage key is always the server's ETag.
- `ThumbnailInvalidationListener` deletes a file's folder on `NodeWrittenEvent` and `NodeDeletedEvent`, alongside Nextcloud clearing its own preview cache. A deleted folder or account sends no event for the models in it: `OrphanThumbnails` deletes those of files gone from `filecache`, up to 1,000 a day, in the daily `CleanupOrphanModelStats` job. A model in the trash keeps its thumbnail.
- The `RemoveLegacyThumbnails` repair step removes the per-user store (`thumbnails/<userId>/`) that earlier versions used.
- Accepted images: PNG, 16 to 1024 px per side, at most 1 MB (`ThumbnailService::MAX_BYTES`).

**Endpoints** (`ThumbnailController`; both need a logged-in user and the request token):

- `GET /api/thumbnails/status?ids=1,2,3`: up to 200 ids. For each model file the user can read it returns `name`, `dir`, `size`, `etag`, `canEdit`, `hasThumbnail`, `serverDraws` and `hasStats` (each for that ETag; `serverDraws` is whether the server may make the thumbnail itself when the file's preview is asked for (`ServerThumbnails::mayMake`); `hasStats` is whether the Files sidebar tab's numbers were stored, see [The Files Sidebar Tab](#the-files-sidebar-tab)), and `companions` (below). Folders, other files and unreadable ids are left out.
- `POST /api/thumbnail/{fileId}?etag=<etag>`: the body is the raw PNG. 201 stored, 409 exists, 412 stale, 403 without edit rights (`NoteAccess::forUser(...)->canEdit`), 404 for a file the user cannot read or that is not a model, 400 for a missing ETag or an image that is not accepted.

**Which named files may show** (`CompanionAudience`): a thumbnail and the numbers of the "3D" tab are kept once and shown to everyone who can open the model, and whoever can edit the model chooses the files it names. In a shared folder everyone sees those anyway. A model shared on its own lies, for whoever received it, beside files the sender never saw, and for its owner beside files the recipients never saw. So the status and `GET /api/stats/{fileId}` say for a file that still lacks either one how far its names may reach (`CompanionReach`):
- `none`: the user has the model as a file shared on its own, or someone can edit it that way (a share of the file itself, a link included, that grants changes), or its folder is seen by others and holds another mount, such as a received share;
- `folder`: only files in the model's folder and below. Only an OpenSCAD design's paths can lead out of it (`../`);
- `any`: nobody else sees the folder, or the format names no files.

The shares are looked up once per folder, and only for formats that name files. `backgroundLoad.js` treats a file out of reach as missing without looking for it, so that a thumbnail made or not tells nothing of it; the viewer and the tab still show the model with everything it names, and keep nothing of it (`mayKeepWithCompanions` in `formats.js`). `ModelDrawingService` leaves an OBJ's library alone where the reach is `none`.

**Preview provider** (`ModelPreviewProvider`, registered with `SupportedFormats::getPreviewMimeRegex()`, which covers every thumbnail format's MIME type, including `application/x-step`, `application/x-fcstd` and `text/x-gcode`): `isAvailable()` is true when a thumbnail exists for the file's current ETag, or when the file is of a kind that may carry its own picture, and `getThumbnail()` returns it, scaled down to the requested size. For a file without a stored one, `EmbeddedThumbnailService` reads the picture a slicer or FreeCAD saved in it (`; thumbnail begin` comments in G-code, the thumbnail blocks of `.bgcode`, PNG entries of 3MF and FCStd), in PHP and without a browser, and stores it for that ETag. PNG is kept as it is and Prusa's QOI is converted by `QoiDecoder`; entries are read by `ZipEntryReader` with size limits, since the files come from users. Other files up to `ModelDrawingService::MAX_BYTES` may be drawn by the server (next paragraph). It does not depend on the session, so share recipients and public links get the same image. Files without one fall back to the MIME icon.

**Drawn by the server** (`ModelDrawingService`, `lib/Service/Drawing/`): a reader for each format (`StlReader`, `ObjReader`, `PlyReader`, `GlbReader`, `ThreeMfReader`) turns the file into a `Mesh` of packed triangles with a `Surface`, and `MeshRenderer`, a small software rasteriser in PHP, draws it with the camera, lights and materials of `renderThumbnail.js`: keep the two alike. Most colours come out within a few levels of 255 of the browser's, and the tests in `tests/unit/Service/Drawing/` expect the colours the browser gives a cube in each format.

Nextcloud keeps no record of a preview that wasn't there: it asks for it again at every visit to the folder, by everyone. So a model the server can't draw is noted beside its thumbnails (`<sha1(etag)>.none`, `ThumbnailService::noteRefusal()`) and not opened again for a day. Only when that would come out the same: the server is too slow for it (`Deadline::missed()`), or the model has something the readers don't know. A shortage of memory, a storage that doesn't answer, and an OBJ whose material library or textures aren't there yet are tried again at once. The note is no thumbnail: browsers still draw the model and store what they draw, which comes first.

**An OBJ with materials.** The browser draws an OBJ's materials with the app's own MTL parser (`parseMtlManually` in `src/loaders/types/obj.js`): three's `MTLLoader` makes its materials only when asked for one, so the loader never finds any and always falls back. `MtlReader` reads a library as that parser does. Each material is a double-sided Phong one, and `Kd` and `Ks` are linear colours as written (`mtlColor`). `Ns` is the shininess, 30 when it is 0, and numbers are read as `parseFloat` reads them. `ObjReader` then puts each face in its material as three's `OBJLoader` does:
- faces before an object's first `usemtl` are in that material;
- an object that names none is in the library's first, and an object takes the one before's last material unless that had no name;
- a name the library lacks is its first material, taken in the order a JavaScript object lists its keys (names that are numbers first);
- a material from a library takes no vertex colours, and `s off` doesn't flatten it.

Where JavaScript would read a file differently, it is left to the browser:
- names and spaces outside ASCII;
- a `usemtl` the library lacks whose name every object has (`constructor`), and a material called `__proto__`;
- a library of more than 1 MB.

**An OBJ's textures.** A material's `map_Kd` is drawn as the browser draws it. The colour is white unless `Kd` is near black (luminance above 0 and up to 0.05). The picture is sRGB, the right way up as WebGL flips an `<img>` (v runs up it), repeated past its edges, with its alpha ignored. `MtlReader` opens each picture once through a closure the drawing service gives it, wrapped in a `TextureMap` with OBJ's sampler. `ObjReader` reads `vt` and gives each corner its place as `OBJLoader` does: the index between a corner's first and second `/`, read with `parseInt`, counted from 1 or back from the latest. A face in a textured material with a corner the browser would put at 0, 0 or make NaN of is left to the browser. So is a texture the browser looks for otherwise:
- a `map_Kd` with options (`-s 4 4 1 wood.png`), which the browser tiles and moves as they say;
- one with `%` or `:`, or a run of spaces, which is fetched as written but looked for with single spaces;
- two different references with the same name after their folder, as the browser finds one file for both;
- a texture whose name another map line names first, whatever the map (`map_Ka`, `refl`, …): the thumbnail fetches every map's picture in turn (`parseMtlTexturePaths`) and takes the first of a name;
- a bump map, specular map or mask (`map_Bump`, `bump`, `map_Ks`, `map_Ns`, `map_d`), in any material.

In the browser `loadMtlMaps()` (`src/loaders/mtlMaps.js`) puts these on the material. An MTL names normal maps and height maps alike as `bump`, so the picture decides: a mostly blue one holds directions (`normalMap`), any other heights (`bumpMap`). Both are read as numbers, not as sRGB, and `-bm` is their strength. A `map_d` is the colour picture's own alpha where both name the same file, else the mask picture's alpha if it has one, else its green. It cuts the part out (`alphaTest`), unless over a fifth of what it leaves is half clear, as glass is: such a part is blended, since a cut would take it away whole.

The picture of a `map_Kd` is found by `ModelDependencyResolver::libraryTexture()`, relative to the library's folder, as `/dep/` serves it and the signed-in client asks for it. It must be a PNG, JPEG or WebP of at most 32 MB, on the model's storage and mount. Signed in, the browser finds a bare name as the first in the folder listing to match it in any case, so a folder with two such names is left to the browser. So is a texture it finds only in a subfolder or a texture folder. `TexturePace`, shared with GLB textures, opens each picture only while there is time for it. For an OBJ it also keeps no more than 16,777,216 pixels in all, four pictures of 2048 by 2048. The memory the model needs is checked again once they are open, with room for their smaller copies. `ObjReader` leaves a textured OBJ to the browser when it holds a lone carriage return, NUL, a form feed, or a space or line end outside ASCII, since JavaScript ends or trims lines there otherwise than PHP does, and a `vt` line counted on one side only would move every place after it.

The library is found by `ModelDependencyResolver::materialLibrary()`: the first `mtllib` followed by a space, the rest of its line, beside the model as `/dep/` would serve it. The browser takes that name in any case (`findMtlReference`), but fetches only what a lowercase `mtllib` names (`parseObjMaterialFiles`). So an OBJ with the keyword in capitals, or with bytes outside ASCII on a line that has it, is left to the browser. The library must be on the model's own storage and mount: a thumbnail is stored for the file and shown to everyone, and a model shared on its own sits, for whoever it was shared with, beside files of theirs. A changed library doesn't change the OBJ's ETag, so the thumbnail stays as it was, as one the browser made would.

**Textures** (GLB, and OBJ with an MTL file): `GlbTextures` opens the PNG, JPEG and WebP pictures of a file with PHP's GD, each once and only those a drawn material uses. GD is needed for nothing else here: without it, or without its WebP, such a model is left to the browser. The rasteriser only notes which triangle each sample shows; `MeshRenderer::texture()` then shades each triangle once for every pixel it is seen in, as a graphics card does, so the time depends on the picture and not on the model. `Facet` works out where that pixel is on the triangle and its textures, `Texture` reads it from the two halved copies whose pixels are closest in size to the picture's (mipmaps), blended as three's default filter blends them, or from the closest one where the file's sampler says so. The copies are chosen for the server's 384 pixels, not the browser's 512: one place is read for each pixel, and detail only the smaller pixels can hold would come back as moiré. A copy is not made when there isn't the memory for it (`Memory::has()`), since running out can't be caught; the larger one is read instead. A colour or emissive texture's copies are halved in linear light and kept in sRGB, as WebGL makes an sRGB texture's mipmaps; the other maps' are halved as numbers, and so is alpha, in the colour's copies, which masks read. Halving in light is done in PHP, about five times slower than GD, so `TexturePace` lets it take at most 30% of the time left when the thumbnail began, each picture at most 30% of the time left then, and stops a halving that runs over; past that, colours are halved as numbers too, a little darker where their pattern is finer than the thumbnail's pixels. A picture over 2048 pixels across is shrunk as it is opened. A colour of up to 4096 is halved in light when it has fine detail (4096 blocks of 2 by 2 pixels are mixed both ways, about 4 ms, and light has to make them 2 levels lighter on average; photographs seldom do) and there is time: at most 15% of the thumbnail's for all of them, half of what halving in light may take, which with PHP's JIT is enough for one or two of 4096 by 4096, and without it only for a smaller one; otherwise, and for larger ones and other maps, GD shrinks it as numbers. Colour, roughness and metalness, normal, occlusion and emissive maps follow three's shaders (tangents from the texture's own directions, `getTangentFrame()`; `computeSpecularOcclusion()`). With Khronos' sample models the average difference from the browser's thumbnail is between 0 and 6 levels of 255, most of it at edges.

**Masks** (glTF's `alphaMode: MASK`, three's `alphaTest`): a point of such a material is drawn where its colour's alpha, the `baseColorFactor`'s times the colour texture's, reaches `alphaCutoff` (0.5 when not given), so `Surface::$cutoff` is what the texture's alpha has to reach. Where a texture decides it, the rasteriser asks before it writes a sample's depth: once for each pixel of the picture a triangle covers, at the pixel's middle, as a graphics card runs a fragment once for the samples of a pixel, through the same `Facet` and mipmaps as the colour, but chosen for the browser's 512 pixels, since thin leaves and wires are gone from a smaller copy; so is the colour of such a material, or more of what is clear, often black, would be mixed into it. `Texture::alpha()` reads GD's seven bits of alpha; the see-through colour of a picture of few colours is clear. Where the factor alone decides it, the part is drawn whole, or the model is left to the browser, since a part drawn not at all still counts in the box three frames. A masked part whose corners' colours have an alpha (`COLOR_0` as `VEC4`) is left to the browser too, as the colours read here have none. On models made for the comparison, quads cut out in discs and holes in front of a box, the outline differs from the browser's by under one level of 255 on average.

**Metal** (`src/utils/metalReflections.js`): a metal shows its surroundings, so without any it is drawn almost black. Each renderer that shows a model gives its metals three's `RoomEnvironment` as their `envMap`, as strongly as they are metal; a material with a `metalness` of 0.1 or less has none and is lit by the lamps alone. It is set on the materials rather than as `scene.environment`, which would light everything else too. The room comes ready made, as a small table (`metalRoom.js`, written by `scripts/bake-metal-room.mjs`) that becomes a texture marked `isPMREMTexture`: three's `PMREMGenerator` takes seconds to prepare one without a graphics card. `tests/playwright/metal.spec.ts` fails if a three update stops taking it as it is. `renderThumbnail` swaps in its own while it draws a live model. Thumbnails have a dimmer room (0.25, the viewer 0.35) because their lamps are stronger, and a glTF model that names no material counts as white metal, which a brighter room turns flat white. The script writes the same table for `MeshRenderer` (`RoomLight.php`, read by `Room.php`), and `RoomTest` fails if the two differ. The thumbnails' strength is in both renderers: change both.

- **What is left to the browser.** The first thumbnail stored for a file version is kept until the file changes, so a reader returns null for anything it would draw differently: an OBJ whose MTL file or textures the server can't find or open, or whose MTL file has see-through materials, bump or specular maps or masks, an STL with colours, textures of a format other than GLB, in files of their own, in KTX2 or turned by a photo's Exif, see-through (blended) materials, a mask its factor alone makes clear or whose corners' colours have an alpha, bones, morph targets, compressed or external glTF data, glTF extensions it does not know, 3MF lattices and metals, 3MF projects with a slicer's settings, PLY scans, splats and face colours, and sliced 3MF files (`.gcode.3mf`). A reader that can tell so from the first `IMeshReader::HEAD_BYTES` does (`accepts()`), and the rest of the file is not read. A new feature in the browser's loaders that changes how such a model looks needs the same in its reader, or a refusal.
- **Limits.** The files come from users. `MAX_SECONDS` covers reading and drawing; a reader that finds early that it will not keep up, reading triangles or opening pictures, gives up then, so a slow server does not spend the whole time on every request. Counts and offsets in a file are checked against its size before they are used, XML is read without entities or the network, and 3MF and GLB have a limit on placed parts, nesting and triangles. Running out of memory cannot be caught, so `hasMemoryFor()` compares an estimate (`MEMORY_FACTORS`, measured) with `memory_limit` before the file is opened. How much a GLB takes depends on what is in it, so its reader asks `Memory::has()` before each large step: the description, each part, each picture (at most 8192 x 8192 pixels, kept at up to 2048). With Nextcloud's 512 MB a PLY of more than about 24 MB is therefore left to the browser. 720,000 triangles take 0.6 to 1.4 seconds, by format, on a desktop computer.

**From the viewer:**

```
Model load begins → GET /api/thumbnails/status (startStatusFetch, before the download)
    ↓
Model loaded, 500 ms later → captureForCurrentVersion (src/thumbnails/captureFromViewer.js)
    ↓
Skipped unless the user can edit the file and this version has no thumbnail; never on public shares
    ↓
renderThumbnail: fixed look on a detached canvas → POST /api/thumbnail/{fileId}?etag=<etag from the status>
```

`ThreeViewer.vue` and `ViewerComponent.vue` wait for the status (`awaitStatusBeforeDownload`) before they start the model download, and capture after the model loads, when "Enable Thumbnail Generation" (`thumbnails.enabled`) is on. The ETag therefore comes from a status that has arrived before the first byte of the download was requested; a request merely sent first would not do, as the server may read the file for the download before it reads it for the status. The wait is that one request: if it fails, or has no answer within 10 seconds, the model loads anyway and this open makes no thumbnail. A load that took a material or texture from the dependency cache (`_fromCache` on the file, set by `fetchFileFromUrl`) is not captured either, since that cache knows a file's version by its modification time and size only and a thumbnail is permanent; the next open or the Files page makes it from fresh files.

**The model as it is, not as the viewer shows it.** The capture renders the live model object, moved into a scene of its own for the one render, not a copy of it, and viewer tools change that object. A thumbnail is shared with everyone who can see the file, so no tool's state may reach it: each tool records what it changes in a small registry, a plain module with no Vue or DOM, and `renderThumbnail` frames and draws the model inside `withOwnDisplayState(root, fn)` (`src/utils/ownDisplayState.js`), which puts the model's own state back for that synchronous call and the viewer's state back in a `finally`, before the PNG is encoded, so the viewer never draws a wrong frame and a render that throws changes nothing. In the background worker no tool runs, every registry is empty, and the helper does nothing.

| Registry | Records | Tools |
|---|---|---|
| `materialStandIns.js` | each mesh's own material, while a stand-in shows | Clay, Normals and X-ray (`useRenderMode`) |
| `viewerMaterialProps.js` | each material's own value of a property a tool changed, from before the first change | Wireframe (`wireframe`), an open clipping plane or box (`side`), G-code Single colour (`color`, `vertexColors`) |
| `viewerHidden.js` | what a tool hid, as against what the file hides | G-code layer slider (`useGcodeLayers`) |
| `viewerTransforms.js` | each object's own position, rotation, scale and morph weights, from before a tool first moved it, and which tools (`MOVED_BY`) recorded it | Exploded view's parts (`useExplodedView`), the transform gizmo's root (`useTransformGizmo`, also what Reset returns to), every node of an animated model (`useAnimation`) |

A shared material is changed once, and multi-material meshes are covered. Switching Wireframe off gives a material its own value back, so a material a file ships as wireframe stays one. An animated model is drawn in the pose it loads in, as a background thumbnail is, not at whatever frame its clip has reached. G-code is always loaded in its own gradient, which the background worker draws too, and Single colour is shown over it. The camera fit is made inside the helper, so exploded parts and a model the gizmo turned are framed as the model puts them. The clipping planes themselves are on the viewer's renderer and never reach the thumbnail's, and measurements, annotations, face labels and the gizmo's handles are in the viewer's scene, not under the model. A tool that changes the live model must register in one of these registries, or in a new one composed into `withOwnDisplayState`.

Exports follow one rule in every format, set out in `withExportState(root, fn)` beside it: the model's own materials and its parts together, but placed where the user put it with the gizmo and in the pose its animation is in, so it undoes only what Exploded view moved (`withPartsTogether`). STL, OBJ and PLY, and Send to Slicer's copies of them, are written inside it. GLB, USDZ and 3MF are written asynchronously and cannot be wrapped in one call: for those the viewer sets the explosion aside for the export, and for GLB and USDZ the render mode as well. Send to Slicer's 3MF is written by the slicer dialog, which asks the viewer for the same through App (`holdModelForSlicer`): the explosion, and the Parts panel unless only the parts showing are sent. `suspend()` returns a token for the model it was made on and `resume(token)` ends that suspension; the suspensions are counted, so two exports at once both finish first, and a token from an earlier model does nothing, so an export still writing the last model cannot end one on the next. Setting the explosion aside moves the parts only while they are apart, so a paused animation keeps its pose, and brings their matrices up to date at once, since USDZ reads them as it starts.

The exporters read a mesh's plain arrays, which are not always what is drawn. `src/utils/drawnMeshes.js` gives them ordinary meshes standing in for a rigged or morphed mesh (vertices and normals moved into the pose, in the mesh's own space), for each copy an `InstancedMesh` draws, and for a mesh under a mirroring matrix (two corners of each triangle swapped, so its faces point out). STL, OBJ and PLY, for a download and for a slicer, walk the flat list `drawnModel(root)`, 3MF uses `drawnMeshes` and turns mirrored faces as it welds, and USDZ, which needs the tree, takes `drawnTree(root)`. A model with none of these is handed over as it is, and the model itself is never changed. GLB keeps its skins and instances, which glTF can say.

The model statistics are measured inside `withPartsTogether` too, so a model that opens in Exploded view (it carries on from the last model, as Wireframe and the render mode do) has the sizes of the assembled model. Its camera is fitted again to the parts as shown, unless a shared link's `cam=` parameter chose the view.

**From the Files page** (background):

```
main.js on /apps/files (not on public shares) → import('./thumbnails/filesPage.js') → startFilesThumbnails()
    ↓
MutationObserver (500 ms debounce, 2 s at most) + popstate → read the URL and the rendered rows
    ↓
First eligible view with a model row → import('./filesQueue.js'): logged-in user and
"Create thumbnails while browsing Files" (thumbnails.background) on, else stop watching the page
    ↓
Eligible view → queue.setFolder(folderKey, model ids, visible ids); recent, trash bin, search or ?query= → queue.stop()
    ↓
backgroundQueue: status → limits → wait for idle and a visible tab → download → render in a worker → upload
    ↓
Stored → the row's icon is replaced at once (swapRowIcon); after a reload the Files app shows the preview
```

- `filesPage.js` loads on every Files page, so it imports only the format list (about 15 KB with its chunks); the user, the settings, the API, the loader, the worker host and the queue live in `filesQueue.js` and its chunks (about 230 KB), loaded once per page and only when a folder shows a model. It reads the Files app's rows by their `data-cy-files-list-row-fileid` and `data-cy-files-list-row-name` attributes and passes on only rows whose extension the worker can render, so a folder without models costs no request. Rows on screen go first. The folder key is `<view>:<dir param or route file id>`.
- The thumbnail is put in the row as an extra `<img class="threedviewer-thumbnail">`; the Files app's own icon is hidden, not removed, since its list reuses row elements as it scrolls and patches the nodes it owns. Thumbnails made on the page are remembered (up to 200) and put back when their row is rendered again, and taken out of a row that now shows another file. A file replaced in the open folder keeps its id and its row, so `fileChanges.js` listens on the event bus (`files:node:created`, which an upload over a file emits, `files:node:updated` and `files:list:updated`) for files whose ETag changed: the old version's thumbnail is taken out, and the queue takes the file again in the same visit. The queue also takes a model again, three times at most, when the companion it was skipped for arrives, since an upload brings a model and its textures in any order.
- In views other than `files` (favorites, shares, tags), work starts only inside a folder, a `dir` other than the root: their top-level lists are flat and can span the whole library. In the tags view a `dir` whose first segment is a tag id is the flat list of that tag, so it does not count.
- `backgroundQueue.js` does one file at a time. Before downloading anything it skips files it cannot render in a worker, files the user cannot edit, versions that already have a thumbnail, files on the skip list and files over "Skip files larger than". `.nc` and `.g` are never rendered in the background (`AMBIGUOUS_FORMATS` in `formats.js`): other software uses them too, NetCDF for `.nc`, so only opening one in the viewer says it is a model. A file larger than what is left of "Download at most, per folder visit" ends the visit without being skipped, so the next visit's fresh budget tries it; one larger than the whole budget can never fit, so it is skipped and the visit goes on with the next file. A new folder, or `stop()`, aborts the current job, its download included, without skipping its file, and starts a fresh budget. The Files app asks for a preview of each row it shows, so the server is drawing the formats it can while the queue works. Files only a browser can draw (`serverDraws` false in the status) therefore go first, and the status of a file the server may draw is asked for again before its download when it is older than two seconds, together with up to 19 of the next in line. For the others that is a minute, since only another browser would have made their thumbnail. If the server can't answer then, the status it gave before is used.
- Downloads use `loadModelForBackground` (`backgroundLoad.js`), not the viewer's `loadModelWithDependencies`. It fetches only the companions the model declares (the OBJ's `mtllib` and the maps its MTL names, each relative to the MTL's folder as the server reads it, glTF buffers and images, FBX and 3DS texture names, the file each COLLADA `<image>` names in its `<init_from>` (not an effect's `<surface><init_from>`, which holds an image's id), and the `url` of each X3D `<ImageTexture>` (not an Anchor, Inline, AudioClip or Script `url`), entity-decoded; an FBX texture whose image is embedded in its `Video` node's `Content` is not a companion and is not looked up, in the viewer either), each found through `/api/files/find` at the path the model declares or by its name beside the model, and never lists or scans a folder. A companion named by an absolute path, a `file:` URL or a relative path that climbs above the model's folder is looked for by its name beside the model only (see the public share endpoints above for how a reference becomes a name), and the loaders map the URL they ask for, `C:\textures\wood.jpg`, a percent-encoded `file:` URL, or `../../maps/wood.jpg` as written or resolved against the model's URL, to the fetched file by its bare, decoded name; one the job was not handed is still refused. The viewer's loader does both: a COLLADA, X3D, FBX or 3DS model that names an image but declares no texture it can resolve makes it list the model's folder tree and download every image in it. That is fine for one model someone chose to open, and not for every model in a folder, unattended. A model names an image when either holds:
- its parser read a texture name the lookup did not find;
- its text, or for a model the parser read nothing from, its bytes, holds a name ending in `.png`, `.jpg`, `.jpeg`, `.tga`, `.tif`, `.tiff`, `.bmp` or `.gif` (`namesAnImage`).

In bytes, the name needs three name characters before the dot, because an FBX's compressed arrays hold a bare ".jpg" by chance. A model that names no image does not fall back, since nothing it uses could be one of the folder's images. The lookup reports each companion's size, which is checked against what is left of the budget before the companion is fetched; one of unknown size is not fetched. A companion two declared paths find, the same file id by its name beside the model, is fetched and counted once, and each path gets a `File` of its own; the queue charges the folder budget what a load received (`onBytes`), not the sizes of the files it returned, which would count such a companion twice. Once one declared companion cannot be had, no more are fetched, and the load reports `missingFiles`, `budgetReached` and `bytesNeeded` (everything downloaded plus the companion that did not fit). The queue never renders such a load, because a thumbnail is written once per version and a degraded one would stay: when the budget was the reason, the visit ends with nothing rendered, uploaded or skipped, and the next visit's fresh budget tries again, unless `bytesNeeded` is more than a whole folder budget, in which case the file is skipped so it is not downloaded on every visit; when a companion was not found (or was refused with a 4xx), the file is skipped for a while and the viewer, whose search also covers subfolders, makes the first thumbnail. So a glTF whose `.bin` did not fit never reaches the worker and does not count toward the breaker. A model that declares no companions, such as an FBX without textures, renders as it is, so a model whose textures are not declared gets an untextured thumbnail. One `AbortSignal` goes to every request of the load; it fires at "Give up on a file after", counted from the start of the download, and when the visit ends. Bytes are counted as they arrive, so a download stopped midway still counts against the budget. The dependency cache is not used.
- A file goes on the skip list, `localStorage['threedviewer:thumbnailSkips']`, keyed by file id and ETag (at most 2000 entries), when:
  - it runs past "Give up on a file after", while downloading or rendering;
  - it has nothing to draw;
  - the server refuses it (4xx);
  - the worker refuses it, because the model names a file it was not handed;
  - its loader cannot parse it, or runs out of room for it;
  - a companion it declares is not found; for ten minutes, since it may still be uploading, and for a day each time after that. Which files an OpenSCAD design lacks is known only once it is drawn, as some are in the libraries the app brings, so there the worker reports them (`missingFiles`, `ThumbnailIncompleteError`). An FBX with embedded textures declares none for them and renders with them; one that references external textures that are not found is skipped;
  - it is larger than a whole folder budget, or needs more than one with its companions.

  A changed file is tried again; "Retry skipped files" clears the list. Failures of the browser or the network never skip a file (`ThumbnailEnvironmentError`): a worker that will not load or crashes, a message that cannot be read, a failure while drawing (WebGL), a loader chunk that cannot be fetched, a network error or a 5xx. Before the first download on a page the queue asks the worker once whether it can create a WebGL 2 context on an `OffscreenCanvas` (`probeWorkerRendering`); if it cannot, nothing is downloaded on that page. After three failures in a row that are neither a timeout, an empty, unreadable or too large model, nor a refusal by the worker or a file the model lacks, background work stops for the page too. The worker tells those apart by the type the loader gave its error (`ERROR_TYPES`: `EMPTY`, `PARSING`, `FORMAT` and `MEMORY`), so a folder of OpenSCAD library files or Git LFS pointers does not stop the page. A loader therefore wraps what its parser throws at a damaged file (`unreadable()`), which `thumbnail-worker.spec.ts` checks for every format; an error no loader worded, such as WebAssembly that would not start, still counts. A refusal (the model named a URL outside the files it was handed, `ThumbnailRefusedError`) skips the file but is not counted and does not reset the count, so a folder of crafted models cannot stop background work for everyone who browses it.
- Work waits for `requestIdleCallback` (a 200 ms timer where there is none) and pauses while the tab is hidden, Save-Data is on, or the viewer is open over the list (the Files app's `openfile=true` URL parameter, the Viewer app's `#viewer` modal, or Nextcloud 36's `.modal-mask[data-handler]`). A job already running when the viewer opens finishes, within its time limit. Waiting callbacks share one `visibilitychange` and one `navigator.connection` listener; closing the viewer is noticed through the page's MutationObserver.

**The worker** (`workerRenderer.js`, `thumbnail.worker.js`): every render gets a fresh dedicated module worker, loaded from the app's own URL, which is terminated as soon as the job settles, times out or is aborted. Terminating is the only way to stop a parse running inside WebAssembly (OCCT, web-ifc), and it frees the parse's memory before the next file. The time limit covers the download and the render together: the download is aborted when it runs out, and the render gets whatever time is left. Every format the viewer opens renders in the worker; only `.nc` and `.g`, which may not be G-code at all (`AMBIGUOUS_FORMATS` in `formats.js`), are left to the viewer.

**XML in the worker** (`workerDomParser.js`): the 3MF, AMF, COLLADA, X3D and FreeCAD loaders parse XML with `new DOMParser()`, which workers lack. For those formats the worker imports `@xmldom/xmldom` (a lazily loaded chunk of the worker's own bundle, about 90 KB, which no other job and no page entry loads) and installs it as `self.DOMParser`; the viewer on the page keeps the browser's parser. What the loaders use and xmldom lacks is added to xmldom's prototypes: `querySelector`/`querySelectorAll` for type selectors (matched by local name in any namespace, as a browser does in XML), attribute selectors and the descendant combinator, which is all three's 3MF and COLLADA loaders and the X3D loader write, and any other selector throws a `SyntaxError`; `firstElementChild`, `nextElementSibling` and the rest of element traversal (the AMF loader); and the attributes the AMF loader reads by name on `element.attributes` (`id`, `type`, `unit`, `materialid`), as getters on xmldom's `NamedNodeMap` prototype, which cost nothing per element; a test checks the list against the loader's source. Malformed XML gives a document with a `<parsererror>` root, as in a browser, and xmldom's recoverable errors (an undefined entity, for one) count as malformed, as they do in a browser. xmldom never fetches anything, so an external DTD or entity is never loaded, and it expands no entity a document declares, so a billion-laughs document fails at its first entity reference. What it cannot avoid is memory in proportion to the document: measured under Node, mesh-like XML (a 3MF's vertices and triangles) holds about 31 bytes of heap per character once parsed. A worker that runs out of memory crashes, which the host reads as a broken browser: never skipped, downloaded again on every visit, and counted toward the breaker. So the parser refuses text longer than `MAX_XML_LENGTH`, 16 Mi characters (about 500 MB parsed, or a 250,000-triangle 3MF), before parsing it. The cap applies to each document as the loader hands it over, so a 3MF's model is measured inflated. The worker posts `tooLarge`, even when a loader wrapped the error in its own, and the host rejects with `ThumbnailTooLargeError`, which, like a timeout, skips the file for its version without counting toward the breaker; the viewer still makes its thumbnail. The time limit stops anything else that runs long. The COLLADA and 3MF textures go through three's `TextureLoader`, so through the image loader below and the URL guard: a COLLADA image the job was not handed fails the job as a refusal, and a 3MF texture is the `blob:` URL the loader made from its own archive. The X3D loader maps only the images it was handed and requests nothing. So the two treat an image named only by a remote URL differently, on purpose: COLLADA's loader requests whatever its `<image>` names, so in the worker a remote image is a refusal and the file is skipped; the X3D loader never loads a remote image, on the page or in the worker, so such an X3D is drawn without it in the viewer and in its thumbnail alike, and the thumbnail shows what the viewer shows. A relative image either one names is a declared companion, and a missing one skips the file.

**What the worker may load** (`workerResources.js`): the worker renders models from shared folders for someone who is only browsing them, and may run without the page's CSP, so it loads nothing a model merely names. It resolves only the files the job was handed (matched by name, as `blob:` URLs it makes), `data:` URLs, `blob:` URLs it made itself (embedded GLB images, decoder workers), and the decoder assets under the app's web root (`draco/`, `basis/`, `rhino3dm/`, `occt/`, `web-ifc/`, `lazperf/`, `fonts/`, `fonts-cjk/`, `openscad/`) on its own origin; a handed file never stands in for a decoder, and a decoder path with a `%` below its folder is refused, since URL parsing leaves an encoded slash or backslash (`%2F`, `%5C`) in place and a server that decodes it would read `draco/..%2F..%2Fremote.php` as a climb out of the folder. `guardWorkerRequests` makes `fetch()` and `XMLHttpRequest` refuse anything else before a request is sent, the default `LoadingManager`'s URL modifier and the worker's image loader resolve through the same rules, and the glTF and 3DS loaders pass a URL they cannot map to one of their files to the default manager (on a page it has no modifier, so the viewer is unchanged). Every refusal is recorded, and a job with one fails at the `load` stage with `Refused to load …: not one of the model's files`, even when the loader would have carried on without the texture, so the file is skipped rather than given a degraded thumbnail. Loaders that fetch by URL in the worker, and how each is covered: glTF/GLB buffers and images (the glTF manager, then the default one), the Draco decoder (`DRACOLoader`'s `FileLoader`, a decoder asset), OBJ/MTL textures (decoded from the handed files directly; the native `MTLLoader` path goes through the default manager), FBX textures (its own texture loader, which never asks for a network URL; an embedded image is the `blob:` or `data:` URL FBXLoader made from it), 3DS, VRML and COLLADA textures (the default manager, or for COLLADA its own manager mapping handed images to `data:` URIs and passing anything else through), 3MF textures (`blob:` URLs the loader made from its archive), X3D textures (`data:` URIs of handed files only), 3DM (`rhino3dm.js` and `.wasm` through the default manager; embedded textures are `data:` URLs), STEP, IGES, BREP and FCSTD (the OCCT `.wasm` via `locateFile`) and IFC (`web-ifc.wasm` via `SetWasmPath`). STL, PLY, OFF, BIM, AMF and G-code parse the bytes they are given and request nothing. Loader chunks come in through `import()`, from the app's `js/`, which no model controls.

The worker script is a static file served without a CSP header, so the Files page's `worker-src 'self'` allows it, and the Draco decoder worker it starts from a `blob:` URL is allowed by the worker's own (empty) policy.

**Settings** (Personal Settings → 3D Viewer → Thumbnails; `THUMBNAIL_SETTINGS` in `src/config/viewer-config.js`, read by `loadThumbnailSettings()`, which falls back to the default for anything missing or out of range):

| Setting | Key | Default | Range |
|---|---|---|---|
| Enable Thumbnail Generation (viewer) | `thumbnails.enabled` | on | |
| Create thumbnails while browsing Files | `thumbnails.background` | on | |
| Skip files larger than | `thumbnails.maxFileSizeMB` | 50 MB | 1 to 2048 |
| Give up on a file after | `thumbnails.timeoutSeconds` | 30 s | 5 to 300 |
| Download at most, per folder visit | `thumbnails.folderBudgetMB` | 500 MB | 50 to 10000 |

The two switches are independent. "Retry skipped files" clears this browser's skip list.

### File Browser Implementation

The integrated File Browser allows users to navigate and manage 3D models directly within the viewer application, providing a specialized interface optimized for 3D content.

**Architecture:**
- **Frontend**: `FileBrowser.vue` serves as the main container, managing state for current path, filter mode (folder, type, date), and selection.
- **Backend**: `FileController` provides specialized endpoints:
  - `GET /api/files/list`: Returns files and folders for a specific path or filter. `sort=folders` answers the tree of folders alone; with `home=1`, `{folders, files}`, where `files` are the models that lie in the home folder itself and so in none of the folders.
  - `GET /api/files/find`: Searches for files based on criteria.
  - `POST /api/files/index`: Re-indexes the user's files. With `onlyChanges=true` it looks only where something changed, and answers `changed`: whether the list is another now.
- **Keeping the index right** (`FileIndexService`): the user's own changes are followed as they are made, by file events. What others change (a colleague in a shared folder, a new share, a public upload, `occ files:scan`) sends no event of the user's, so the browser asks for a refresh (`refreshUser`) once its list is on screen, at most every five minutes, and reads the list again only if it changed (`FileNavigation.refresh`, `utils/browserPlace.js`). `FileIndexMarks` keeps a mark of the home and of each folder in it (up to 200), made of their ETags, which Nextcloud changes with anything in them, shares and external storages included. An unchanged home costs one look-up; otherwise only the changed folders of the home are looked in. Files put on an external storage from outside show once Nextcloud itself has seen them. A folder whose size in the file cache is negative has been seen only in part, and its ETag needn't change with the rest: it gets no mark and is looked in each time. A re-index and a refresh leave what was listed in place while they run and take out at the end what they found gone (`IndexPass`): a model has one entry, so one that is gone from its folder is first looked for, by its id, in the folders that weren't looked in; what is in a folder that can't be read stays.
- **Navigation**: Implements a breadcrumb-based navigation system similar to Nextcloud Files.
- **Filtering**:
  - **Folders**: Hierarchical navigation.
  - **Types**: Groups files by extension (e.g., all .obj files).
  - **Dates**: Groups files by year and month.
- **Performance**: Uses lazy loading to fetch folder contents only when requested, ensuring scalability with large file sets.

## Print Check

Print check (the tools panel's Analyze section) answers five questions about the open model without changing it: does it fit a printer, where does it overhang, roughly how much filament does it take, how thick are its walls, and what is wrong with the mesh (and can that be mended). For a G-code file it shows the numbers the slicer wrote instead. The code is in `src/printCheck/` and `src/composables/usePrintCheck.js`. The composable and the card are only loaded the first time someone opens Print check.

- **What it measures.** The model as an export writes it: its parts together however Exploded view has moved them, and placed as the user placed it with the transform gizmo (`withPartsTogether`). Clipping is ignored. Lengths are in millimetres, using the same millimetres-per-unit as measurements (`utils/sourceUnits.js`). For STL, OBJ, PLY, OFF, 3DS and G-code, which record no unit, the card says sizes assume millimetres.
- **Which way is up.** Up is the viewer's +Y. **Z up** treats the scene's +Z as up instead, for a file drawn Z-up that lies on its side. It turns the camera and the build box, never the model: `camera.up` changes, and so does OrbitControls' orbit basis (`_quat`), which OrbitControls only works out from `camera.up` when it is created. The choice lasts for the session, per file. It is also which way is up in the files made for printing (`chosenUp`, passed as `up` to Export's STL, PLY and 3MF, the repaired file and Send to Slicer), Print check open or not: with Z up their axes are the scene's own, not turned, so a model stands on the slicer's bed as it stood on the build box. The Export section says so while it applies. GLB, OBJ and USDZ downloads stay Y up.
- **Fit.** The model's extent along the bed's width, depth and up axes, against the printer's build volume (`printCheck/printers.js`, the makers' published print areas). It reports how far each side sticks out, and whether the model would fit turned 90° on the bed.
- **Overhangs.** A triangle overhangs when its flat normal leans past the chosen angle from vertical toward facing down: 0° is a wall and 90° a ceiling. The default is 45°, adjustable from 20° to 80°. Triangles no higher than 0.05 mm above the model's lowest point rest on the bed and are left out. The share is overhang area over total area (`overhangShare`). The shading is a shader that applies the same rule on the GPU, using a flat normal from `dFdx`/`dFdy`, so smooth normals don't change it.
- **Lay on a face.** **Lay on a face** in the card sets `usePrintCheck.laying`. While it is set, `ThreeViewer.onCanvasClick` hands the click to `layAt` before any other tool, and nothing else gets it. A press and release more than 5 px apart turned the view and lays nothing (`notePointerDown`), as in Parts. `layAt` casts a ray over the model's meshes, leaving out overlays and helpers. As the clicks of measurement, notes and Parts (`raycastHit`), it passes through what an open cross-section takes away: `useClippingPlane` gives `utils/cutPlanes.js` the renderer's planes, which it moves in place, and a hit counts only on the kept side of each (`keptByCut`; a scan's hit by its point). A hit reached through the cut (`throughCut`) is the inside of a wall, so its normal is not turned toward the eye. The hover readings of Changes (a mesh's surface or a scan's coloured point) and of the thickness shading, and the statistics' pick, take the first hit drawn the same way (`firstDrawn`, which `raycastHit` uses too), passing a part hidden in Parts, or inside a group hidden, as well (`isDrawn`): a raycaster tests the objects it is given whether they are drawn. The hit triangle's normal, by its mesh's normal matrix, is the face's direction in the world, turned toward the side clicked: a face wound the wrong way and drawn from both sides has its normal behind it. `layOnFace(root, normal, axes)` (`printCheck/layOnFace.js`) turns the root by the shortest turn that points it along the bed's down (`bedAxes`); a face pointing straight up is turned over about the bed's width. The turn is about the middle of the model's box. The model is then moved along up so its lowest point is where it was, both measured with `modelExtentMm`, so exploded parts count as put together. The turn is put on the root in its parent's space, recorded first with `rememberOwnTransform(root, MOVED_BY.gizmo)` as the gizmo records it, so Export, Send to slicer and Reset treat it as the gizmo's placing. `onFrame` sees the root's matrix changed and measures again once it settles, as for the gizmo. `layOnFace` returns the transform it replaced, and `undoLay` puts back the last one. The list is forgotten when the model is moved from where the last lay or undo left it (the gizmo, its Reset), since putting a step back would throw that move away. It also ends, with asking, when Print check closes or the model changes. Turning on Measure, Notes, the gizmo or the stats' pick stops asking, so their clicks stay theirs.
- **Lay on the best side.** `usePrintCheck.layBestSide()` sends the session worker the parts' matrices with the parts together, as `recompute` does, in a `bestSide` job (`printCheck/bestSide.js`). The candidates are the model's larger flat sides: each triangle's unit normal is binned by a 5° step of both spherical angles (the longitude around, so a side facing along -x, whose triangles round to +180° or -180°, is one bin), weighted by its area, and the 24 bins with the most area give their mean directions, besides the way the model lies (`-up`), which is scored apart: a flat side within 1° of another flat side is the same side, but one within 1° of the way it lies (a base lifted at one edge) is still tried. Each is scored exactly as the card measures once laid, with that direction as down: the bed is the lowest finite vertex of every part along it (`extentAlong`'s rule, divide by w included); a triangle more than `bedEpsilon` above the bed overhangs by `overhangAreas`' own test, and one on the bed facing down within 5° is resting on it. Only sides with no more overhang than the way it lies are taken, so the card never shows more after the lay. Of those whose overhang is within 0.5% of the surface of the least, the one resting on most wins; the way it lies keeps a tie when it rests on at least 99% of that. A side that is not the way it lies is laid with `layOnFace`, as `layAt` lays a face (`layDown`), with an undo step; otherwise `alreadyBest` is set, and the card says so until the model moves, a setting changes, or another lay. An answer for a Print check since closed, another model, or a model moved while it was found is dropped. One pass over the triangles to gather them and two per side: about 25 passes, in the worker.
- **Closed or not.** A part is closed when every edge is shared by exactly two triangles. Vertices within 1e-6 of the part's largest extent are welded first, since an STL stores each triangle with its own three vertices. This runs in the print-check worker on every part, with no size cap (`closedMesh.edgeReport`), unlike the stats panel's check, which stops at 500,000 triangles on indexed meshes.
- **Filament estimate.** Only for a closed model, and measured again when the model is moved or scaled. The walls and the top and bottom count as solid to 1.2 mm, and the inside is filled at the infill percentage:

  ```
  shell    = min(volume, area × 1.2 mm)
  material = shell + (volume − shell) × infill / 100
  grams    = material / 1000 × density        (g/cm³: PLA 1.24, PETG 1.27, ABS 1.04, ASA 1.07, TPU 1.21)
  metres   = material / (π × (1.75 mm / 2)²) / 1000
  ```

  Volume and area are measured in the world (`modelVolumeAndArea`). The result is labelled as an estimate: a slicer's figure depends on settings this doesn't know.
- **Wall thickness.** In the print-check worker, using `three-mesh-bvh`. From each triangle's centre, a ray goes inward along the triangle's normal, and the distance to the first surface it meets is the wall's thickness there (`thickness.measurePartThickness`). Rays start at centres because a vertex is often a corner, where an inward ray grazes the faces beside it. Each vertex takes the thinnest triangle around it. Above 300,000 triangles per part an even sample is measured, and the rest take the value of the measured triangle before them; the card says when that happened, and gives the thickness under the pointer as "about". Progress counts every triangle of the part either way. Where a ray meets no wall, the colour data holds a large finite number rather than Infinity, which the GPU would turn into NaN along edges. Colours: red below the minimum (0.8 mm by default), yellow below 1.5 × the minimum.
- **G-code.** `slicerSummary.parseSlicerSummary` reads the first and last 512 KiB of the file, and only comment lines up to 512 characters. It reads the comments of PrusaSlicer, SuperSlicer, OrcaSlicer, Bambu Studio and Cura: print time ("total estimated time" first), filament length and weight (added up over extruders when a multi-material print lists one value each), and which slicer wrote it.
- **Nothing reaches an export or a thumbnail**, but for a lay on a face, which reaches an export as the gizmo's placing does. The box, the bed and both kinds of shading are objects added to the scene beside the model (`surfaceOverlay.js`). Each shading overlay shares its part's geometry and copies its world matrix every frame. Exports read the model, thumbnails render the model in a scene of their own, and render modes swap the model's materials, so none of them meets an overlay. An overlay takes its part's matrix again just before it is drawn (`onBeforeRender`), so it doesn't lag a frame behind a drag, and it is cut by an open cross-section like the model: the cross-section clips with the renderer's planes, which a `ShaderMaterial` only receives with `clipping: true`. Closing an overlay frees only what it made: the attributes it shares come off its geometry first, since disposing a geometry frees the GPU buffer of every attribute still on it.
- **Off the page's thread.** Nothing Print check does goes through every vertex or triangle on the page's thread. Opening it copies each part's positions (and index) once and transfers them to a print-check worker that keeps them while Print check is open (`printCheckClient.openSurfaceSession`). Each measurement is a request to it with the parts' world matrices, the bed's axes, the angle and the bed tolerance, answered with the extent, the overhanging and total area, and the volume and surface area (`surfaceMeasures.measureSurface`); the closed-model check runs in the same worker after the first measurement. These are the same sums, in the same order, as `modelExtentMm`, `overhangShare` and `modelVolumeAndArea`, so the results are identical to the bit (`tests/unit/printCheck/surfaceMeasures.test.js`). The card opens at once and shows "Measuring…" until the first answer. A new angle or unit, Z up, and a moved model ask again; only the newest answer is used. A new printer, infill or material needs no measuring: the fit is the stored extent against the new box, and the estimate is the stored volume and area. Closing Print check or opening another model ends the worker, and a request still waiting is dropped. The wall-thickness check keeps its own worker, as before.
- **What is measured is what is drawn.** Print check and Changes go by `drawnMeshes.drawnParts`: a mesh in the pose its bones and morph targets give it when Print check opens (an animation that plays on is not followed), one part for each copy of a repeated mesh (the worker holds, checks for open edges and analyses the geometry once), and a mirrored part from the side it is drawn from. The shading has an overlay for each copy.
- **Shaders.** The build box and bed are drawn with the overhang material's own shader in a flat-colour mode (`overhang.createFlatMaterial`), and the bed's two faces are triangles of their own, so Print check adds one shader, not three. It is compiled when Print check opens, with the box, bed and shading out of sight until it is ready (`surfaceOverlay.compileQuietly`): with `KHR_parallel_shader_compile` (desktop GPUs) the driver compiles it in the background and says when it is done; without it (software renderers such as SwiftShader) there is no way to ask without waiting, so they are shown 1.5 s later. The thickness colours are held back the same way. The box and bed are made once per opening and moved, not remade, so measuring again never makes a shader. On a software renderer, the first frame that draws a new shader still waits once for the frames before it.
- **Mesh problems.** The print-check worker also analyses each surface part (`printCheck/meshAnalysis.js`, request `analyze`) and the card lists what it counts, a line each (`printCheck/repairText.js`): holes (the boundary loops of the mesh) with their open edges, faces turned against their neighbours, parts that are inside out, vertices that almost meet but do not, faces with no area, repeated faces, and edges shared by more than two faces. Everything is typed arrays with no object per vertex or triangle: vertices are welded by a spatial hash (`meshWeld.weldVertices`, cells twice the tolerance wide, at most eight looked at per vertex), triangles are checked for zero area (no thicker, over their longest edge, than a tenth of the weld tolerance, `meshTopology.THIN_SHARE_OF_TOLERANCE`: a sliver thinner than the tolerance can still be part of a closed surface, and dropping it opens a hole) and repeats against a hash of their sorted corners, edges go in a hash of their two ends, and the faces are grown across edges of exactly two triangles to find which way each must face (`meshTopology.orientFaces`: the first face of a part sets the direction and the majority keeps it, so the fewest faces are called wrong). A part is inside out when its volume, taken about its own centre (which gives an open part a sign too), is negative, unless it lies inside another part: the wall of a cavity inside a solid is meant to face in, found by a ray along +x from just past the part's highest point that meets the other parts an odd number of times. A 400,000-triangle STL is analysed in about 1.5 s and repaired in about 2 s (`tests/unit/printCheck/meshRepairPerformance.test.js`). The analysis runs in a worker of its own (`printCheckClient.analyzeParts`, on a copy of the surface parts), started once the first measurement and the closed check have answered, so it never holds them up, and a measurement asked for while it runs (another angle, the other up axis) is answered by the session worker meanwhile; the card shows "Checking…" until it answers. Closing Print check or changing the model ends that worker. It runs for every model, large ones included, once per opening, never again for a setting, a unit or a move (`tests/unit/composables/usePrintCheck.test.js`); "Check the mesh for problems" appears only to try again after a check that failed. `tests/playwright/print-check.spec.ts` holds the page's own script to 200 ms while it opens on 240,000 triangles and the analysis runs. Testing the walls of a model that has many negative-volume parts against each other for cavities has a limit (about a second of work), past which a part is left as it is. Corners an STL gives every face of its own are noted ("repeat another one's place, as in most STL files") and do not by themselves offer a repair; vertices that miss each other by a hair, which a slicer reads as a crack, do. The "closed" verdict above still comes from `closedMesh.edgeReport`, and runs again on a repaired result.
- **The weld tolerance.** Two vertices are one when they are within a tolerance of the part's largest side times 1e-5, never more than a micron (`MAX_WELD_MM`, from the unit: `meshWeld.weldTolerance`), raised to what float32 can tell apart for a part far from the origin and kept under 1e-4 of its size. It is worked out in millimetres and converted to the part's units, so the same part gives the same tolerance in millimetres or in metres, and two vertices a micron apart on a 2 mm part are two vertices (`tests/unit/printCheck/meshAnalysis.test.js`). The analysis takes the unit of each part from the model's millimetres per unit and the part's own scale when Print check opens; a repair takes it when it runs.
- **One surface in several meshes.** A glTF has a mesh per material, so a plate with painted holes is two open meshes that are closed together. The closed check, the analysis and the repair group such meshes first (`printCheck/partGroups.js`): open edges are welded in the world, an edge counts as shared when exactly two meshes have it, and a rim (open edges that hang together) joins its mesh to its neighbours when at least half its length is shared, so two open boxes meeting along one edge stay two. Draco and quantized positions round each mesh to a grid of its own, which takes the rims apart by up to half a step of each: corners on edges nothing shares are then paired across meshes (`printCheck/rimMatch.js`) within what rounding to 11 bits can do, never further than half the shortest open edge there. A rim with corners finer than that rounding stays open. A group is merged into one mesh, its shared corners made identical, and analysed, repaired and counted as one part; the closed check names each report's `members`, and the volume is then measured of them together (`measure` with `groups`).
- **Repair.** "Repair" (offered only when the analysis says something can change, never for a clean model, a point cloud, a splat or G-code) sends a copy of each mesh, placed in the world as an export writes it, to a print-check worker of its own (`printCheckClient.repairParts`, ended to cancel, with a progress bar and Cancel). `meshRepair.repairMesh` runs in this order: weld; leave out faces with no area and repeated faces; separate solids that meet along an edge (`meshSplit.splitNonManifoldEdges`, below); turn faces to agree with their neighbours; turn a part whose volume is negative (and that is not a cavity); fill holes. A hole is filled when its edge is a simple loop (each vertex has one edge in and one out) of at most `MAX_HOLE_EDGES` (500) edges: ears are cut on the plane that fits the loop (Newell's normal), never making an edge the mesh already has; where no ear can be cut, a fan from the loop's centre is used, but only when every face of the fan faces the same way on that plane; otherwise the hole is left. New faces face the way the mesh's other faces do, found from the direction of the edges round the hole. A face of a patch must be thicker than the same thinness as above, so a hole only a face with no area could close is left and counted as not fillable, never refilled with the face that was dropped. An edge shared by an even number of faces (`report.splittableEdges`, which makes a model `fixable`) is separated before faces are turned: its faces are paired, two faces that the surface joins round one end of the edge without crossing a shared edge first (one surface running on through it, as where two surfaces cross there), otherwise neighbours by angle about the edge, preferring pairs whose half-edges run opposite ways and then pairs that bound a solid between them. Each fan of faces round an end of the edge, joined through edges of two faces and through those pairs, gets a vertex of its own, and every such vertex moves `2 × max(weld tolerance, extent × 1e-6)` (at most a few microns): along the bisector of its wedges, less what the fans' headings have in common, so two surfaces whose solids lie on the same side come apart too. The move is needed because an STL keeps no record of which faces share a corner: a slicer, and the closed check here, join corners by place and would find the edge again. Orientation, part volumes and holes are then worked out again on the separated mesh (`meshAnalysis.topologyOf`). An edge shared by an odd number of faces is left as it is and reported. Self-intersections are not looked for or changed. The worker answers with each part's repaired arrays, a summary (joined, removed, turned, filled, and holes left as too large, touching themselves or not fillable), the analysis before and after, and the closed-mesh check run on the result.
- **Solids that share a whole face.** Two faces on the same three corners are a repeat when they face the same way. Facing each other they may be where two solids touch (`meshTopology.dropOpposites`): when the patch they make has one more face of each solid all round its rim, both go and the two solids are one; a pair with anything less at its rim is a sheet with a face for each side and keeps one. A shared face cut into different triangles is separated by `meshSplit`: walls at the same angle are put in the order that keeps each solid's own two side by side, and the separation is kept, and counted, only by the shared edges it really ended.
- **A solid that is inside out as a whole.** When an outermost part is turned and every closed part inside it faces the other way from what its depth asks for, `partVolumes` turns those too, so a hollow keeps its hollow, whatever the solids beside it are like. A solid with a part inside it that is right is mended part by part, and a solid put inside another on purpose is left.
- **What the repair does to the viewer.** Nothing is replaced: the model on screen, Export, the measurements and the file in Nextcloud are as loaded. The repaired meshes are held by `usePrintCheck` until Print check closes, the model changes or moves (they are placed where it was), or "Undo repair" is pressed; until then the card shows the repaired state: the closed-mesh check on the result, and the filament estimate from the repaired volume and area. The faces the repair added are one overlay mesh in the scene, drawn with the same flat shader as the build box in green, and a checkbox hides them. The viewer's own model is never swapped for the repaired one because every other tool (exports, parts, measurements, the cross-section, the transform gizmo) holds on to its meshes.
- **The repaired file.** `printCheck/repairedModel.js` hands the repaired meshes to the exporters Export uses (three's `STLExporter`, binary, and the 3MF writer with the model's millimetres per unit), so the file is written the way Export writes it and keeps the model's real size and unit; both are loaded when a file is asked for. `printCheck/exportRepaired.js` names it "<model> (repaired).<ext>" and either downloads it or saves it with `davFiles.saveNewFile` (a folder listing for a free name, `If-None-Match: *`, 412 tried again), with Export's toasts and errors (`exportErrors.js`). Saving is offered exactly where Export's save is (a logged-in user whose folder permissions include `C`, never on a public link); the download is offered wherever Print check is, which is where Export is: both are off for scans and splats (`offTools.js`), and the viewer has no knowledge of a link share's hidden-download setting, which only the light viewer and the embed page see, and neither has Print check. The model's real size is kept: the repaired meshes are in the scene's units like the model, an STL carries no unit, and a 3MF records the millimetres per unit.
- **Remembered settings.** The printer (or custom size), angle, infill, material and minimum thickness are saved under `printCheck` in the viewer's preferences (`/apps/threedviewer/settings`), held to the same ranges whether typed or read back. A change waiting for its half-second debounce is sent when Print check closes or the viewer goes. On a public link they're kept in that browser's `localStorage`.

## File Versions

Version comparison lists and downloads a file's earlier versions straight from Nextcloud's `versions` WebDAV collection, so Nextcloud's own permission checks apply. The app adds no route of its own. This is what the collection returns. It was checked on a Nextcloud 34 server; the code that builds the list (`VersionCollection::getChildren` and `LegacyVersionsBackend::getVersionsForFile`) is the same on `stable31` and `stable35`.

- **Where:** `PROPFIND /remote.php/dav/versions/<user>/versions/<fileId>` with `Depth: 1`, where `<user>` is the **logged-in** user. A share recipient lists and downloads through their own collection (`versions/bob/versions/<fileId>`). The owner's collection answers them with 403.
- **What comes back:** one response for the collection itself, with no props, then one per version. Each version's href ends in its id, which is the version's timestamp in Unix seconds. A version is downloaded with a `GET` on its href.
- **The current version is listed too.** Its id equals the file's modified time, so a file that was never edited lists exactly one version. Version comparison leaves that entry out. When the file's modified time isn't known, it leaves out the newest entry, which is the current version on 31–35.
- **Props:** `d:getlastmodified`, `d:getcontentlength` and `d:getcontenttype` are always present, and `nc:version-author` is the user id of whoever made the version. `nc:version-label` is in a separate `404` propstat when the version has no label, and is read as no label.
- **Errors:** an unknown file id gives 404. With the `files_versions` app disabled, the whole `versions` root gives 404 (`File not found: versions in 'root'`). Version comparison treats both as "no earlier versions".

The captured responses are in `tests/fixtures/versions/`.

### Versions opened from Files

From Nextcloud 33, a click on an earlier version in the Files sidebar's Versions tab opens it in the light viewer (31 and 32 download it, as the handler has `canCompare: false`). The viewer is handed the version rather than a file: 33-35 give no file id, a date as `basename` and the version's address as `source`; 36's node has the file's id, and a path that ends in the timestamp. `utils/openedVersion.js` tells a version by its WebDAV address (`versionOf`) and downloads it from there; the file's own name, which says the format, comes from the answer's `Content-Disposition`. For a format that names other files it also asks the thumbnail status route for the file's folder, and those files are today's, as in Version comparison. The unit and the way up saved for the file apply. No thumbnail or measured numbers are stored for a version, and "Open in 3D Viewer" and "Copy link to this view", which lead to the file as it is now, are not shown.

### Changes

**Changes**, beside Overlay in the comparison bar, colours the open model where it differs from the earlier version. It is offered for a version of the same file, which shares its coordinates, and for another file once [Align](#aligning) has found where it fits. The measuring and colouring are `src/composables/useVersionChanges.js` and the key in the diff panel is `src/components/VersionChangesKey.vue`, both loaded at the first click; the distances are `src/compare/versionChanges.js`, run in the print-check worker, where three-mesh-bvh already is.

- **What is measured.** For every vertex of the open version, the distance to the nearest point of the earlier version's surface (`MeshBVH.closestPointToPoint`), positive where the vertex is outside that surface (material was added) and negative where it is inside (material was taken away). Vertices repeated at the same place, as every corner of an STL is, are measured once.
- **Where the earlier version is.** Where Overlay puts it: the earlier version's root takes the open model's placing, so the two are compared by the file's own coordinates whether Overlay is on or not, and a model moved or turned with the transform gizmo is compared as shown. Exploded parts are put back together for the measurement (`withPartsTogether`).
- **Inside or outside.** From the earlier surface's facing at the nearest point: the triangle's normal when the point is inside a triangle, and on an edge or a corner the angle-weighted normals of its corners, blended there. A face's own normal alone gives the wrong side next to a sharp edge, where the edge is nearest and either face may be the one found.
- **What is coloured.** Changes larger than 0.05% of the model's diagonal, and never under 0.01 mm. Smaller ones stay plain, so the differences between two tessellations of the same CAD model are not painted. The colour is orange for added and purple for removed material, and its strength goes from faint at the tolerance to full at the largest change, but never full below four tolerances. When nothing exceeds the tolerance, nothing is drawn and the key says so.
- **How it is drawn.** As Print check's thickness colours are: an overlay per part in the scene beside the model (`printCheck/surfaceOverlay.js`), reading a per-vertex `change` attribute, held out of sight until its shader is compiled. No export, thumbnail or render mode sees it. The colours follow the open model's visibility each frame, and are cleared when another version or file is compared, the comparison ends, or the viewer goes.
- **Choosing the tolerance.** The key's field (`VersionChangesKey`, in the stats panel's unit, `perMillimetre` from `diffLength(1)`) sets `ThreeViewer.changesToleranceMm`, null for the automatic size. `useVersionChanges.run(..., { toleranceMm })` uses it for two meshes in place of `changeTolerance`, and passes it to the worker for two scans (`measureCloudChanges`) and a scan against a mesh (`measureSurfaceChanges`), which take it in place of their own (`chosenTolerance`, in the positions' units). For two scans a chosen size also drops the check that asks a point to be further from a sparser scan (three of its spacings there): a size is the size coloured everywhere, and where the scans are sparser than it their sampling shows as change, which says that size cannot be told apart there. A size set while Changes is shown or measuring clears it and measures again; set while it is off, it is used at the next press. `state.automatic` says which is in use. Another comparison or model puts the automatic size back. The field measures again on `change`, not `input`, and stays while it measures, outside the key's live region, so the keyboard keeps its place; what is typed is kept in a `draft` the key's progress does not write over, and text the browser cannot read as a number (`validity.badInput`, a "0,2" where it writes "0.2") asks for nothing. Automatic moves focus to the field as it goes. Lengths in the key and the field have three significant figures under one of the unit (`changeDigits`, in `sourceUnits.js`), so 0.087 mm in inches is 0.00343, not 0.003. While the tools panel is open, the comparison's panel stands to its left (`is-offset`), as the measurement panel does, so the field and Automatic can be reached.
- **The key.** The largest change of each kind, the tolerance, and the change under the pointer, blended across the face it is on, all in the statistics panel's unit.
- **Which pairs.** Two meshes, two scans (see [Comparing scans](#comparing-scans)), or a scan against a mesh, each model holding only points or only meshes (`src/compare/changesOffered.js`).
- **A scan against a mesh.** Each point of the scan, whichever of the two is open, is measured to the mesh's surface with the same hierarchy and the same inside-or-outside rule (`measureSurfaceChanges`, a `surfaceChanges` job of the print-check worker). The sign is the open model's: a scanned point outside an open mesh is material the open model lacks, so it is removed, and a point of an open scan outside the mesh compared is added. Both are measured in the open root's own space, the compared root placed as Overlay places it (Align's placing, or the origin shift), the mesh with its parts together; the scan's points go to the worker with their matrix, as two scans' do. The tolerance, unless one is chosen, is the mesh's, 0.05% of its diagonal and never under 0.01 mm, since the design is what is measured against and a scan's own extent (the bench, a stray return) would move one taken from it. Only the points past it come back, and are drawn as two scans' colours are, over the open model, with the open model's clipping planes; full strength is at the 95th percentile (`colourRange`, shared with two scans), so the bench the part sat on does not fade the part. A mesh's colours would be spread over each face from its corners, and a CAD face may be two triangles, so the scan's points carry them. About a few microseconds a point.
- **Leaving out far points.** For a scan against a mesh only, the key has a second field (`diff-changes-far-input`, shown while `state.scanMesh`, which the running state already carries so the field keeps the keyboard). It sets `ThreeViewer.changesFarMm`, null for none; `changesSizes()` gives both sizes to `run`, and `measureChangesAgain()` is what either field's `set…` calls. `measureSurfaceChanges(..., { farMm })` sets a point further than that from the surface, on either side, to no change before it is sorted, so it is not coloured and counts for neither the largest changes nor `colourRange`; `leftOut` counts them, and the key says how many while any are, also when nothing else is coloured. The points left out come back as `far.positions` (the worker transfers them with the rest) and `createCloudChangesOverlay` draws them grey (`LEFT_OUT_COLOR`, `0x77767b`, at full strength) as a third cloud, `tdv-scan-changes-left-out` (`LEFT_OUT_NAME`), after added and removed: one material colour and positions alone, no colour or change per point. `pickScanChange` raycasts only the coloured clouds, so pointing at a grey point reads nothing and one nearer the eye does not hide a colour's reading, and a scan that is mostly bench costs the pointer nothing. `showPointChanges` draws the overlay while any point is coloured or left out, follows the pointer only while something is coloured, and the key's count has a grey swatch (`diff-swatch-left-out`). With the far size at or under the smallest change, every point kept is within it, so nothing can be coloured; the key says so (`diff-changes-far-under`). Two scans and two meshes have no such field: two scans of a part on a bench both hold the bench. Another comparison or model clears it, as it does the smallest change.
- **The sizes kept per pair.** Both sizes are kept in this browser for the pair compared (`utils/changesSizes.js`, localStorage `threedviewer:changes-sizes`): a list of `[key, { toleranceMm, farMm }]`, the pair used longest ago first, at most `MAX_CHANGES_PAIRS` (100). The key is `<open file id>|<pair>` (`changesPairName`): another file as a saved fit names it (`file-<id>`, `alignmentKey` in `utils/comparedPair.js`, so the viewer's chunk does not load the fit's API), and every earlier version as one, `version`, since each week's check compares another version and the sizes are the file's; `ThreeViewer.changesPairKey` is null on a public share or for a model with no Nextcloud file, which keeps nothing. `setChangesTolerance` and `setChangesFar` write both sizes; both none forgets the pair. The watch that clears Changes for another comparison or model also watches `changesPairKey`, since the compared file's id is set after its model, and sets both sizes from `readChangesSizes`, which reads a stored size only if it is a positive, finite number. Storage that is full, blocked or unreadable is as if nothing were kept.

### Comparing scans

A scan (LAS, LAZ, E57, PCD, XYZ, a point-cloud PLY) is compared as a mesh is: with another file or an earlier version side by side, and with an earlier version in Overlay too (Overlay is offered for a version, and for another file once it is aligned, as for meshes). Splats are not: Spark packs their points on the GPU, so there is nothing to ghost or measure, and `compare` stays in `SPLAT_OFF`. See [the spec](superpowers/specs/2026-12-06-scan-comparison-design.md).

- **Reading it.** An earlier version of a file that may be a scan (a scan extension or PLY) is fetched as a Blob (`fetchVersion` with `responseType: 'blob'`), which the scan reader takes a window at a time; one listed as larger than `SCAN_CEILING_BYTES` (2 GB) is refused before the download. The scan compared is read with a quarter of the device's point budget (`pointBudget` in the loader's context, which `loaders/types/pointCloud.js` uses before `currentBudget()`), since the open scan may hold all of it. The AbortController of the load reaches the loader, so cancelling stops the scan's worker, and a model that finishes loading after the cancel is taken out of the scene and disposed. A scan picked from the files is read with `readScanBody` within the same ceiling, as a Blob, and can be cancelled the same way.
- **Which way up.** The scan compared is turned the way the open scan is (`scanUp` in the context, from the open root's `tdvPointCloud.up`), or its own way beside a mesh, and its height colours are written again for that up. Turning the open scan while compared (`turnModel`) turns the scan compared too (`turnComparisonScan`), with Overlay taken off and put back, and lays the two out again; `fitBothModelsToView` reuses the comparison's wrapper when it is given one, and adds it to the scene only once. `upAxis.js` and `buildPointCloud.js` are imported when that happens; the scan's loader brought them already.
- **Overlay.** A scan's positions are stored from its own origin (`tdvPointCloud.origin`: a LAS header's minimum, otherwise its first point), so `placeOver` gives the comparison root the open root's world matrix and then moves it, in that root's own space, by the comparison's origin minus the open one's (a mesh's origin is zero). Two surveys of one site, stored from points metres apart, land on each other; a PLY version that is a mesh, laid over one that is a scan, lands in the same coordinates. The ghost of a scan is a `PointsMaterial` of the comparison blue at `GHOST_OPACITY`, with no vertex colours and at the scan's own point size, shown and taken away through `materialStandIns` as the mesh ghost is.
- **The table.** `collectModelStats` counts a scan by the points in its file (`tdvPointCloud.total`), not those drawn, since the two are thinned to different budgets; its box joins the bounding box. The table shows a Points row when either side has points, and Vertices, Faces and Meshes when either has meshes.
- **Changes.** Offered when both sides are scans, and for a scan against a mesh, which is measured point to surface (see [Changes](#changes)). Two clouds have no surface to be inside or outside of, so they are measured both ways (`compare/cloudChanges.js`): a point of the open scan with no point of the earlier one near it is added, and a point of the earlier scan with no point of the open one near it is removed, each as far as the nearest point of the other scan. They are measured in the open root's own space, the earlier scan shifted by its origin less the open one's as Overlay shifts it, and turned into millimetres by the root's scale and `mmPerUnit`. The nearest point comes from a k-d tree of each scan (`compare/pointTree.js`): balanced, split at the median along the longest side, 16 points a leaf, implicit and typed, with nothing recursive, and built in place in the worker's own copy of each scan, which saves a copy of 240 MB for 20 million points. 20 million points against 5 million take about 20 s, in a `cloudChanges` job of the print-check worker beside the mesh Changes, with the same progress and cancelling. A change is coloured when it is larger than three times the sparser scan's spacing (the median distance to the nearest other point, over at most 2,048 points), and never under 0.01 mm, since two scans of an unchanged wall never sample it at the same points: a randomly thinned scan has no point within twice its spacing of 1 place in 16, and within three times of 1 in 500. A scan from one place is sparser the further it reaches, so a point is also coloured only when it is further than three times the other scan's spacing where its nearest point is (that point's own nearest other point). The mesh tolerance, a share of the diagonal, is not used for scans: one stray return a kilometre off would raise it past any real change. The key's "up to" is the furthest point coloured. A node of the tree whose points all lie at one place (empty returns written at 0, 0, 0) is searched as one point. Colours are full strength at the 95th percentile of the changes coloured, but never under four tolerances, so a survey that reaches 50 m further does not leave a settlement of 5 cm too faint to see; the key's "up to" is still the largest. Only the points coloured come back from the worker, and are drawn as two `THREE.Points` in a group beside the scan in the scene (`compare/cloudChangesOverlay.js`), with per-point RGBA colours, a pixel larger than the scan's points, after the scan and with its clipping planes. `sync` copies the open root's world matrix, visibility and point size to them every frame, so they follow a turn, the gizmo, hiding and resizing. Pointing within 6 pixels of a coloured point reads its change.

### Aligning

**Align**, in the comparison bar beside Overlay, finds where the compared model best fits the open one by turning and moving it, never by resizing it. It is offered for another file and for an earlier version alike, for meshes and scans. The fit is `src/compare/align.js`, its samples `src/compare/samplePoints.js`, and the placing `align`, `placingOf` and `clearAlignment` in `useComparison.js`.

- **Spaces.** The alignment is a matrix from the compared model's root space into the open model's root space. A root's space holds its file's units, since the loaders put their rescale on the root. `placeOver` gives the compared root `open.matrixWorld × placingOf(open)`: the alignment when there is one for this compared root, and otherwise the origin shift scans have always had (none for meshes). Changes takes the same placing (`run(openRoot, wrapper, placing)`), for meshes and scans.
- **Units.** Each model's samples are turned into millimetres by its own unit and the root's rescale (`viewerScale`), and the fit `M` is rigid in millimetres. The alignment is `S(1/open) · M · S(compared)`, with each scale in millimetres per unit of its root's space, so a model in inches lies on one in millimetres at its true size.
- **Samples.** 20,000 points of each model, on the page's thread since they read the scene: a few milliseconds, about 50 ms for 2 million triangles. A mesh is sampled on its triangles, each as often as its area says, with a fixed seed (mulberry32), so two presses fit the same way and a CAD export's crowded fillets weigh no more than its flat faces; each sample carries its triangle's normal (`samplePointsWithNormals`). A scan gives every n-th point, with no normals. What tools draw over a model (`viewerOverlay`, helper meshes) is left out, and an exploded model is sampled with its parts together (`withPartsTogether`).
- **The fit.** An `align` job of the print-check worker, with progress and stopping as Changes has. It starts from 170 places: the compared model as it is; the same moved so the centroids meet; and the 24 turns that lay its principal axes (Jacobi eigenvectors of the covariance) on the open model's, each with the centroids meeting or moved a quarter of the open model's extent either way along each of its axes, since a part of a model has its own centroid. Each start gets 8 rounds of ICP on 500 points; the best 8 go on for 20 rounds on 2,000, and the best of those for up to 60 rounds on all of them, or until the median gap changes by less than 1 part in 10,000. A round pairs each compared sample with the nearest open sample (the k-d tree of `compare/pointTree.js`), leaves out pairs further than 2.5 times the median gap after the first 3 rounds (never more than half), and finds the best turn and move for the pairs by Horn's method (the largest eigenvector of a 4×4 matrix). About 2.5 s for 20,000 points on a desktop.
- **Which fit wins.** The one with the most samples within 2% of the open model's diagonal, then the smallest median gap. The median alone picks a part slid along a flat face: two thirds of a bracket lay on its base plate with a small median and many points off the model.
- **The other way round.** The share near the model is of the compared model's samples, so a whole CAD model compared with an open scan of half the part never reaches half. When the fit is refused, the open model is fitted to the compared one the same way, and that fit turned round if more of its points come near. Progress counts both ways from the start, and jumps to the end when one is enough.
- **The gap shown.** Measured from each sample to the other model's surface: along the normal of its nearest sample there (the normals are put in the k-d tree's order with the points, `alongside`). The nearest sample alone would show the samples' spacing, about 2 mm on a perfect fit of a 400 mm part. A sample further than 2% of the size keeps its distance to that nearest sample, so a part slid past an edge is not measured to the plane beyond it. Against a scan, which has no normals, the gap is to its nearest point, and so includes the scan's spacing.
- **Refusal.** A fit with fewer than half the samples within 2% of the diagonal, both ways, is refused: a toast says "Couldn't find where these models match", and nothing moves. A fit that fails for another reason, such as the worker not loading, says "Couldn't align these models". Shapes that share flat faces can pass, so the diff panel's line says how close the fit is, in the panel's unit.
- **After a fit.** Overlay is turned on (or put on the new place if it was on) and the camera fits both. The Changes colours, measured in the old placing, are cleared. For another file, Overlay and Changes are offered only while it is aligned.
- **Forgetting it.** Pressing Align again takes it away: a version back in its file's coordinates under Overlay, another file back beside the open model (a watch on `aligned` does this, whatever took it away). Another model on either side, ending the comparison, or a new unit for the open file (`setFileUnit`) forgets it too, since it carries the ratio of the two units. A fit still running for a model since replaced stops and is not applied. Turning a scan keeps it: a turn sets only the root's rotation, which the alignment leaves out.
- **Saving it.** A fit is saved with the open model for one pair, keyed `file-<id>` for another Nextcloud file or `version-<id>` for a version of the open file (its timestamp in seconds), in `threedviewer_alignments` (one row per model and pair, unique on the two, at most 100 per model) behind `GET`, `PUT` and `DELETE /api/file-settings/{fileId}/alignments/{with}` (`AlignmentController`, `AlignmentService`). A row holds the 16 numbers of the fit `M`, column-major, in millimetres, its median gap, and the millimetres in one unit of the open root when it was saved (`open_scale`). `applyAlignment` puts it through `layFit`, which `align` uses too, giving `S(1/open) · M · S(compared)` with today's units. Another file has its own unit, so its fit is laid in true millimetres. A version is read in the open file's unit, so a unit chosen since changes both models' millimetres alike: its move and median are scaled by today's `open` over `open_scale`, which lays it where it was in the roots' own units. A row also holds `content_tag`, a sha1 of the model's etag and, for a `file-` pair, the other file's, set by the controller on save: a GET whose files now have other etags (either uploaded again) answers as none saved, so a fit found for an earlier export is never laid on a new one. Reading needs access to the model, and for a `file-` key to the other file; anything else answers 404, as none saved does, so a reader cannot learn which files someone compared. Saving and forgetting need edit rights on the model, as the unit does. Signed in only: a public page and a model from the computer ask for nothing. The orphan job deletes the fits of models deleted for good.
- **Laying a saved fit.** `useSavedAlignment` (with `utils/alignmentsApi.js`, a chunk loaded with the first comparison) asks for the pair once the compared model is laid out beside the open one, wrapped by Fit Both: the watch on the compared model and the open root resets it and asks again for each new pair, and an answer for a pair since replaced, or one that comes after Align has fitted the model, is dropped. A fit found is laid as Align's own is (`showAlignment`: Overlay on, the camera on both). The diff panel's line says "Aligned as saved" while the fit in view is the one saved; **Save alignment** is offered to an editor for any other fit, and **Forget** for the one saved, which stays laid until Align is pressed.

## Turntable Video

**Record turntable** (the tools panel's Export section) records one full turn of the camera around what it looks at, for someone who won't open a viewer. The recording is `src/composables/useTurntable.js`, the helpers are `src/utils/turntable.js`, and the dialog is `src/components/TurntableDialog.vue`, which is only loaded the first time someone opens it.

- **Format.** `MediaRecorder` on the canvas's stream, in the first format the browser can record: MP4 (H.264), as Chrome, Edge and Safari do, because it plays on whatever the video is sent to and Apple's own apps play no WebM; otherwise WebM (VP9, then VP8), as Firefox does. A window of more than 3840 × 2160 pixels is recorded as WebM where the browser can, because H.264 encoders refuse it. The file's extension matches what was made. The button is disabled, with a title that says why, where there's no `MediaRecorder`, no format it can record, or no `canvas.captureStream` (`canRecordVideo`).
- **The turn.** It starts from the current view and zoom, and the camera turns about the camera's up axis through the orbit target, which is the model's centre unless the view was panned, and then keeps the framing chosen. The direction is the model's, as on a turntable: for the model to turn clockwise seen from above, the camera goes counter-clockwise round it. Lengths run from 4 to 15 s at 30 fps; the default is 8 s. Sizes are 720p, 1080p or the window's size, rounded to even pixels, which video encoders need. A perspective camera takes the video's aspect; an orthographic one keeps the height of the scene it shows and is widened or narrowed to the video's shape.
- **Frame timing.** The viewer's own render loop pauses for the recording (`renderPaused`), so nothing else moves the camera or draws in between. Each frame is drawn once and sent explicitly (`captureStream(0)` and `requestFrame()`), so a slow frame arrives late rather than going missing. Before each frame, labels are turned to face the camera, as the viewer's own loop does. A hidden tab throttles timers, so hiding the page ends the recording and keeps what was recorded; the dialog says it stopped early, and why.
- **Put back afterwards.** The renderer's size and pixel ratio, the camera's position and aspect, and the orbit controls' target and enabled state are restored whether the recording finished, was stopped or failed. The canvas keeps its place on the page throughout: only its drawing buffer changes size. Changing the buffer can change the page's layout, and the window can be resized meanwhile; the viewer's resize handling waits for the recording to end and then runs once, so the video keeps its size and the viewer fits the window afterwards. A recorder that stops on its own, when its encoder fails, ends the recording with an error, and everything is put back as above.
- **What's in the video.** Whatever the renderer draws: render mode, wireframe, lighting, background, grid and axes, annotations, measurements and Print check's colours if they're showing. Face labels aren't in it, because they're HTML on top of the canvas, not part of the scene. While it records, the dialog covers the viewer and the orbit controls are off. While any modal dialog is open, the tool shortcuts and the tools panel's Escape are left to the dialog, wherever the focus is; a dialog can name, in `data-shortcut`, the one shortcut that closes it, as Help does with `?`. Focus moves to Stop when recording starts and to Download when the video is ready.
- **Saving.** **Download** saves `<model name>-turntable.<ext>`. **Save next to the model** writes the file into the model's folder through WebDAV (`utils/davFiles.js`). It's offered only to a logged-in user whose folder permissions include `C` (create), checked with a `PROPFIND` for `oc:permissions`. A name that's taken gets " (2)", " (3)" and so on, from a listing of the folder made just before the `PUT`. The `PUT` sends `If-None-Match: *`, so it never replaces a file; if one took the name since the listing, the server answers 412 and the folder is listed again, up to three times. A model at the root of the user's files comes with no folder, and is saved at the root (`saveFolder`). The dialog stays open while it saves, so the result is always shown. On a public link, only Download is offered.


## View Links

A view link reopens a model as its sender saw it. Everything is in the link; nothing is stored on the server, and the link opens only for people who could open the file anyway. The format and its checks are `src/utils/viewLink.js`; clipboard writes go through `src/utils/clipboard.js`, and the user's link shares come from `src/utils/linkShares.js`.

- **Format.** `?view=1.<base64url JSON>`. The leading `1` is the format's version, so links made today keep opening after it changes. The JSON uses one-letter keys and rounded numbers (4 decimals for positions, 3 for factors) to stay short: `c` camera (`p` position, `t` target, `z` zoom, `o` 1 for orthographic), held relative to the model's root object rather than a viewer's scene, because the two viewers place a model differently (the full viewer stands it on the floor, the light viewer centres it in height too), `r` render mode, `w` wireframe, `l` lighting preset, `m` the number of the model's variant (left out for the file's own look), `k` cut (`{m:'p', a, s, f}` for a plane, `{m:'b', o:[xMin, xMax, yMin, yMax, zMin, zMax]}` for a box), `e` exploded factor, `n` a shared note's id, `p` the parts drawn (below). The older `?cam=px,py,pz,tx,ty,tz,zoom` links (`cameraUrlState.js`) are still read, as positions in the full viewer's scene (`inScene`), and `view` wins when both are present.
- **Checks.** Nothing in a link is trusted. A camera with a non-finite coordinate, or one past 10⁷, rejects the whole view; zoom is clamped to 0.01–100. Every other field is checked against what the viewer accepts and dropped when it fails: a render mode in `RENDER_MODES`, a lighting preset that is an own key of `LIGHTING_PRESETS`, a known axis or box face, a note id that is a positive integer. Cut positions and factors are clamped to their ranges. A broken view is ignored, never an error.
- **The full viewer** (`App.vue`, `ThreeViewer.vue`) applies a link once, to the first model the page shows (`takeViewFromUrl` hands it out once per page, so a retry, the next file or a second viewer frames as usual): the projection first (switching it later would recompute the zoom), then the camera after the usual fit, then shading, lighting, the cut and the exploded view once those tools have taken the model. A camera whose target lies outside the model's box grown by its own size, or that is nearer than a hundredth or further than a hundred times the model's size from it, as a link made for an older version of the file can be, is skipped for the usual framing (`isUsableCamera`); a camera that is used gets a clipping range for its own distance. The app mirrors what was applied for the tools panel (`view-applied`), and saves none of it as the user's preference: `savePrefs` writes the wireframe the user chose (`ownWireframe`), not one a link showed. A link with a note opens Annotations on that note, highlighted and focused, once the shared notes have loaded, for reading: a click on the model places nothing until the user presses **Add notes**. The highlight ends when the panel closes or another model opens. A note that has been deleted, or isn't shared, is skipped.
- **Hidden parts.** `p` is `[count, run, run, …]`: how many meshes, lines and points the model has, then runs along their numbers, drawn first (`[2, 1, 1]`: one drawn, one hidden). A part's number is its place in the file's order (`partNumbers` in `src/utils/partsInView.js`), given the first time a model is asked and kept, because Parts groups an IFC model by storey when it first lists it and the light viewer never does; a path in the tree would differ between the two. Runs keep it short, since a part's meshes sit together in the file. `p` is dropped unless the runs add up to the count and hide something, past 10⁷ parts or 100,000 runs. A model with another count than the link's has changed, and its parts are left as they are. The full viewer loads Parts for a link with `p`, waits for an IFC model's naming, and rebuilds the panel's state (`applyPartsShown`): it isolates the deepest row holding every part to show, when anything outside it is hidden, and hides the rows inside with nothing to show. A mesh not drawn while parts it holds are, as isolating several of them leaves it, cannot be isolated whole: the rows inside it that hold parts to show are isolated together. A toast says some parts are hidden. The light viewer, which has no Parts panel, hides the parts itself (`hidePartsOf`, its own chunk, loaded only for such a link), with a note and Show all. Both hide through `setHiddenByViewer`, so thumbnails and exports still have every part. A mesh hidden while a part inside it is shown loses only its own geometry, as isolating does.
- **Chosen parts.** `s` is `[count, n, run, …, n, run, …]`: the model's count of parts, then each row chosen in Parts, in the order chosen, as its number of runs and its runs along the part numbers, those in it first, with no run after its last part (`[0, 3, 2]` is parts 3 and 4). `captureChosen` in `partsInView.js` writes it from each row's renderables, and leaves it out past 300 numbers (`MAX_LINKED_CHOSEN`, about 3 KB), so a link stays inside the 8 KB a web server takes in a request line and keeps the rest of its view; `usePartsTree.captureChosen()` gives it the rows, and `getViewState` the result, so Copy link and a note's link carry it; a bookmark's link deletes it. `s` is dropped unless every number is a safe integer, the count is in range, each row's runs are all there, add up to no more than the count and hold a part, past 1000 rows or 100,000 numbers. On opening, `applyView` applies it after `p` (`applyLinkedChoice`), so no hide covers a choice: `rowsChosen` finds, for each set, the outermost row whose parts are exactly it, walking out from the row of its first part (`pathTo`) while a row holds no more parts than the set (its counted `parts`, so a row around it is not walked); a set no one row is, is left out, and a model with another count chooses nothing. `usePartsTree.applyChosen` opens the rows above them, through each row's parents, and chooses them, the last as the row shown; the Parts list opens on it when it is first shown (an immediate watcher on `selectedId`). The light viewer ignores `s`; the public view link carries only the camera and `p`.
- **Comparison.** `v` is what the view is compared with: `{ s, i, o, x, t, d }`, `s` `'v'` for an earlier version, its id `i` a string of 1–20 digits (the version's timestamp), or `'f'` for another Nextcloud file, `i` its id, a positive safe integer; `o: 1` with Overlay on, `x: 1` with Changes shown or measuring, and `t` and `d`, the smallest change coloured and the far size in millimetres, when chosen and Changes is on. `decodeComparison` drops `v` when a field is malformed and keeps the rest of the view. `linkedComparisonNow` in `ThreeViewer` writes it from Compare's state (`utils/linkedComparison.js` `linkedComparison`): nothing for a model from the computer, which a link cannot name, or before the compared model has loaded. A bookmark's link deletes it, as `s`; the public link and the light viewer neither carry nor apply it. On opening, `applyLinkedView` calls `openLinkedComparison` in the full viewer, for a signed-in user with a saved file, no splat, and no comparison already open. `applyLinkedComparison` runs its steps in order: the load (a version found among `listVersions`, or a file named by the thumbnails' status, `fetchStatus`, which answers only for files the reader can read, its path from `comparedPath`), entering comparison mode and loading as the pickers do (`loadVersionComparison`, `loadFileComparison`, which wait for `addLoadedComparisonModel`'s placing and fit); the link's camera; then the saved fit, whose ask (`savedAlignmentAsked`, set by the watch that asks for it) is awaited, its failure ignored; Overlay, for a pair it is offered for, as its button is (an earlier version, or another file once aligned); the link's camera again, unless the reader has moved it since it was first put, as the answer about a saved fit may take long (`cameraMoved` in `compare/pairCamera.js`); and the link's sizes, set on `changesToleranceMm` and `changesFarMm` and not written to the reader's kept sizes (a size the reader then types is kept alone, the other as they last kept it: `linkedSizesKey`), and Changes, when Changes is offered for the pair (an earlier version, or another file once aligned). Each time the camera is put, it is right after one fit made at once (it sets how far an orthographic camera draws), and the fits the loads, Overlay and a saved fit asked for, still waiting for their frame, are dropped (`linkCameraPlaced`), so no frame shows them. A version not kept, a file the reader cannot read or a load that fails is said in a toast ("Couldn't open the comparison in this link"), comparison mode is left, and the camera is still applied; another model opened before the comparison has loaded stops it without a word, and so does Compare started by the reader while the link looks for its file (`notComparing`). A step that throws later is logged, as a failed choice of parts is.
- **A design's settings.** `d` holds an OpenSCAD design's settings that differ from the file, by name: `{"width": 60, "label": "Größe"}`. Its text may be in any language, so the JSON is written as UTF-8 before base64 (`toBase64Url`); a link without it is written byte for byte as before. On reading, `d` is dropped unless it is an object of at most 500 settings, and only those are kept whose name is OpenSCAD's (`[$\w]`, up to 200 characters) and whose value is a number, a switch, a text of up to 2000 characters or 1–64 numbers. Whether the design offers them is for the design to say once it is open: `linkedValues` in `openscad/parameters.js` keeps a setting only if the design has it and its Customizer could have set the value, of its type, one of its choices, no longer than its text may be and as many numbers as its vector; numbers are held to its limits, as typed ones are. `useScadDesign.take` then draws it with them at once, and both viewers put the link's camera and hidden parts back on the model drawn (`applyLinkedDesign`), as they were for that model and the redraw may have framed it anew. Copying writes `useScadDesign.changes()`, nothing for a design drawn with the file's own values.
- **Copying.** "Copy link to this view" in the tools panel (L) captures the camera always, the cut and exploded view only while they are on, so a link never switches on a tool its sender had off, and the parts only while some are hidden or isolated in Parts. Each saved, shared note has "Copy link to this note", and each bookmark "Copy link", with the bookmark's camera and the parts it was saved with, and no choice or comparison. A bookmark saved on a file keeps that file's id and its parts (`bookmarkParts`), since bookmarks are kept for every file together; one saved with nothing hidden shows every part again. Logged-in links point at the file in the full viewer, `/apps/threedviewer/f/{fileId}`, so Nextcloud's own access rules decide who opens them.
- **Public links.** Public share pages, and the viewer opened from Files, use the light viewer (`ViewerComponent.vue`), which has no shading modes, exploded view or annotations. It applies a link's camera, variant, edges, cut, hidden parts and a design's settings and nothing else (`publicView`), and draws in perspective only, so an orthographic link's zoom is left out. Its own "Copy link to this view" copies the page's link with the camera, the variant, a design's settings, and the cut and hidden parts as they are, whether a link or its Tools panel made them so: the share link for a visitor, the full viewer for a logged-in user (`viewerLinkBase`). In the full viewer, a user who manages a link share of the file (the shares the sharing API returns with `reshares=false`) also gets "Copy public link to this view", the share's URL with the camera, the variant, the cut, the hidden parts and a design's settings; with several unexpired shares they choose, newest first. The shares are read when the tools panel opens for a model, never on load.

## Tools in the Light Viewer

Public links and the preview in Files have a **Tools** button (`offersTools` in `ViewerComponent.vue`), and embeds don't. Its panel, `LightTools.vue`, has a tab each for measuring, the cross-section and the parts.

- **The same tools.** `src/light/lightTools.js` holds the full viewer's `useMeasurement`, `useClippingPlane` and `usePartsTree` on the light viewer's scene, and the panel shows `PartsTree.vue` and `ClippingControls.vue`, which the full viewer's tools panel uses too. It is loaded with the first press of the button, or by a link whose view is cut.
- **Which tabs.** `src/light/toolTabs.js`: the tools that are on for what is open (`offTools.js`), Parts for a model of more than one piece, no Cross-section for a flat drawing, and only that for a toolpath, whose lines are no surface to click. A splat has none, so no button.
- **Clicks and keys.** A click on the model measures in the first tab and chooses a part in the last; a drag turns the model in each. Keys pressed in the panel stop there, since Nextcloud's viewer would take the arrows for the next file, and Escape closes it.
- **Parts a link hides.** `hidePartsOf` hides them as the model opens, without the list. When the list is first made, or if it is there already, it takes them over (`takeLinkedParts`), so its count and Show all are right. For an IFC model that is after its file is read, and they stay hidden until then.
- **What stays.** Closing the panel leaves the cut, the hidden parts and the measurements on the model. A design drawn with other settings keeps the cut only (`takeModel`). Moving on to another file lets everything go (`dropTools`): there is one cut per page for picking (`utils/cutPlanes.js`), and the viewer in Files keeps the files beside the one shown.
- **Nothing is sent.** There is no request behind any of it. An IFC model's names and properties are read from its own bytes, which the viewer keeps for that format, and not in an embed.
- **View in AR** sets the cut aside in both viewers (`useClippingPlane.suspend`): its planes are in the scene's units, and AR draws the scene in metres.

## File Units

STL, OBJ, PLY, OFF and 3DS files, an FBX without a `UnitScaleFactor` and a DXF without `$INSUNITS` record no unit. People who can edit such a file choose the unit it was drawn in, and it is saved with the file for everyone who can open it. It never changes the file or the model in the scene: it changes only the numbers the viewer works out.

- **One override point.** `src/utils/sourceUnits.js` turns every format into millimetres per scene unit, and everything that shows or writes a real size reads it from there: the statistics, measurement, Print check, GLB, 3MF and USDZ export, comparison and Send to Slicer. A chosen unit (`FILE_UNITS`: `mm`, `cm`, `m`, `in`, `ft`, `us-ft`) replaces the format's default in `millimetresPerFileUnit`, `millimetresPerUnit` and `defaultDisplayUnit`, and nothing else; the viewer's own rescale is still divided out. It applies only where `isUnitChangeable` is true, so a unit stored for a file that records its own is ignored. US survey feet are shown in international feet, two parts per million apart. The measurement tool's display-unit menu is unchanged: it is the unit numbers are shown in, not the unit the file is in.
- **In the viewer.** `useFileUnit` holds the open file's unit: its format's, as soon as the model is in (`describe`), then the one chosen for it, read beside the shared notes (`load`). A file that records its unit asks the server nothing. Every load and save is tied to the model it was made for, so an answer for a model since replaced is dropped. When the chosen unit changes, `ThreeViewer` applies it again (`applySourceUnits`), Print check measures again (`unitChanged`), and a comparison with an earlier version of the file is measured in the new unit too. `FileUnitControl.vue` shows it in the statistics panel and the Print check card: a select for people who can edit the file, and the unit with where it comes from (from the file, set for this file, or assumed) for everyone else. Saves go one at a time: picks made in quick succession (an arrow key steps through the list) send only the last, once the save under way is answered. A failed save says so and leaves the unit in force, and a 403 turns the control read-only. The light viewer shows the size in the file's unit, read-only.
- **Server.** One row per file in `threedviewer_file_settings`, keyed by file id, so the unit follows the file through renames and moves; the table is for every per-file setting, a column each. `GET` and `PUT /apps/threedviewer/api/file-settings/{fileId}` (`FileSettingsController`) answer `{canEdit, unit}`; rights come from the file through `NoteAccess`, as the notes routes' do, both routes check the request token, a user who can't see the file gets 404, and one who can't edit it 403. `FileSettingsService` accepts only the six units, and only for the formats that record none; `null` goes back to the format's default, and a save without the field is a 400. Two first writes at once meet the unique index, and the second updates the row the first made. Public links read the unit through `GET /ocs/v2.php/apps/threedviewer/public/file-settings/{token}/{fileId}` (`PublicFileSettingsController`, a `PublicShareController`, so share passwords hold), for the file the share resolves to. `CleanupOrphanFileSettings` removes the rows of permanently deleted files daily; a file in the trash keeps its row.
- **Send to Slicer.** A slicer reads an STL, OBJ or PLY as millimetres with Z up, so the copy it gets is written in millimetres whatever the model was drawn in, and turned from the viewer's Y up to Z up (`src/utils/slicerExport.js`, `withMillimetres(root, mm, fn, { zUp: true })`, which premultiplies every world matrix by the scale and the turn (x, y, z) → (x, −z, y), and gives them back). What stands in the viewer stands on the bed: an STL, turned Y up by its loader, goes out with its own numbers again. Export's STL and PLY (`exportAsSTL`, `exportAsPLY`, given `millimetresPerUnit` like GLB, 3MF and USDZ) and Print check's repaired STL (`printCheck/repairedModel.js`) are written the same way, which is also how the viewer reads an STL or PLY back. Export's OBJ keeps the scene's unit and Y up, as the viewer reads an OBJ. A file on the passthrough list is sent as it is unless a unit other than millimetres was chosen for it, when it is converted instead. Nor is it when the model stands otherwise in the viewer than in the file (`placedOtherwise`, looked at as the dialog opens: turned or scaled from its own transform, or stood on Z up in Print check; not only moved, as a slicer puts it on the bed itself). The dialog then offers **As placed here**, a copy without the file's colours and print settings and the default, or **The original file**, and a 3MF stays a 3MF unless another format is picked. A slicer that does not open the original's format gets a copy standing as the file does. G-code always goes as it is.
- **Which file and which link each slicer gets.** A slicer's `linkFormats` (`useSlicerIntegration.js`) are the formats it opens from a link, and `sendFormat` picks the format sent from them: BambuStudio `3mf`, Cura `stl` (Cura names the download from `Content-Disposition` with a pattern that misses Nextcloud's `filename*=`, so it reads every file as STL), OrcaSlicer anything but PLY, Eufy Studio `stl`, `obj` or `3mf`. The extension is sent in lower case (`sentName`), and a model with no surface to convert stops with a message (`hasSurface`). `slicerLink` builds the link: `bambustudioopen://<link>` on macOS and `bambustudio://open?file=` elsewhere, both with `&name=` because BambuStudio names the download from the link; `eufystudio://open/?file=…&name=…`; `<scheme>://open?file=` for the others. PrusaSlicer downloads only from Printables, Thingiverse and Cults3D, and Simplify3D documents no link, so both are `supportLevel: 'download-only'`: the dialog downloads the file and says to open it in the slicer. A file over the 50 MB the server takes for a link is handed over the same way.

## Embedding

A public link to one model can be shown in a frame on another website, such as a shop or a blog, when the admin lists that site. Every other Nextcloud page keeps refusing to be framed.

- **Two routes.** `/apps/threedviewer/embed/{token}` (`EmbedPageController::page`) is the page the other site frames: the same empty page for every URL. It reads no share, so it reveals nothing about one, and it is the only response that lists other sites in `frame-ancestors`. Its script (`src/embed.js`) reads the token from its own URL (`embedTokenFromPath`) and asks `GET /ocs/v2.php/apps/threedviewer/public/embed/{token}` (`PublicEmbedController`, a `PublicShareController`) for `{fileId, filename, mime, shareUrl, downloadUrl}`, then mounts the light viewer as a share page does (`mountPublicViewer`). A 404 says "This model is no longer shared"; any other failure, a throttled request, a server error, the network, or an answer that is not the server's (a proxy's sign-in page), says "Couldn't load the model. Try again later.", so a live share is never reported gone (`loadEmbedTarget` resolves null only for a 404, and rejects otherwise). The split is why that message can appear in the frame at all: for a token it refuses, the share middleware answers with Nextcloud's own "not found" page, which may not be framed, so one route doing both would leave the visitor with the browser's refusal. The data route's `isValidToken` is true for any readable, unexpired link or email share (`ShareFileService::findValidLinkShare`), so `PublicShareMiddleware` throttles only what looks like guessing, recorded under `PublicEmbedController::show`: an unknown, deleted or expired token, and a share with a password, which it refuses as it refuses any request that has not given one (a frame has nowhere to give it). A share that exists but may not be embedded otherwise (embedding off, an email share, a folder, a file that is not a model, by `SupportedFormats::getModelExtensions`) passes the middleware and `show()` refuses it by throwing `NotFoundException`, which the middleware answers with the same "not found" page. The throttle's delay applies to every request from an address, valid tokens included, and embeds load on their own, several to a page: had those shares counted, a page with a few of them would slow down, then lock out, the live embeds beside them. A page that keeps embeds of deleted shares, or of shares that later got a password, still adds to it, by one attempt per embed per visit.
- **What may be embedded.** While embedding is on, a link share (not an email share) of one file the viewer supports, readable, unexpired and with no password (`EmbedService`). A frame has nowhere to ask for a password, so a share that gains one, expires, is deleted or stops being readable is gone from every page that pasted its code. Download is shown only when the share allows it (no hidden download, no `permissions.download = false` attribute). The app never makes a share.
- **Sites.** The admin lists them in Administration settings › 3D Viewer › Embedding (`AdminSettings.vue`, `PUT /apps/threedviewer/admin/embed-origins`, admins only, request token checked). Each line is an origin: `https://host[:port]`, or plain `http` to `localhost` or `127.0.0.1` for testing. `EmbedOrigins::normalize` lower-cases scheme and host and drops a trailing slash and the default port, and refuses anything else (a path, a query, a user, a wildcard, a space, `;`, a quote, or an IPv6 address, which CSP's `host-source` has no form for, so browsers would drop it unused), so nothing that could end or widen the directive reaches the header; a list with any bad line is refused whole, naming the lines. The list is the `embed_origins` app config value, checked again when read. It is not private: every embed page's `frame-ancestors` names every listed site, and the admin page's hint says so, so nobody lists an internal host thinking it hidden. An empty list, the default, turns embedding off: the page answers 404 without the listed sites, the data route refuses every token, and "Copy embed code" is not offered.
- **Headers and cookies.** The embed page sends `frame-ancestors 'self'` plus the listed sites. Nextcloud's `.htaccess` (and its nginx guide) also send `X-Frame-Options: SAMEORIGIN` on every response; browsers ignore it when `frame-ancestors` is present, which Firefox says in its console. A frame on another site carries no same-site cookie, so the page is `#[NoSameSiteCookieRequired]` (and `@NoSameSiteCookieRequired`, the annotation Nextcloud 31 to 33 read; the attribute exists from 34), and everything it calls (the data, file, dependency and file-settings routes) is an OCS route, which needs none. The app does not widen any other page's policy.
- **The route guard.** `PublicRouteGuardTest` requires every route whose URL or parameters name a token to be on a `PublicShareController`. The embed page is the one reviewed exception, on `TOKENLESS_PUBLIC_METHODS`: the token is in its URL only for its script, its method takes no parameter for it, and `EmbedPageControllerTest::testReadsNothingFromTheRequest` shows it reads nothing from the request.
- **In the frame.** `ViewerComponent` in embed mode (`getPublicShareContext().embed`) shows Full screen (where the browser allows it), Download (when the share allows it) and an "Open in Nextcloud" link to the share page, and hides Screenshot, Model info and Copy link to this view. A `?view=` on the embed URL sets the camera, hides the parts it hides and cuts the model as it is cut, as on a share page, with a note for each and its way back. There is no Tools panel in a frame.
- **Scrolling past it.** The orbit controls take the wheel and every swipe, which would hold a visitor on the frame. So in a frame the plain wheel is left to the page around it and zooms with Ctrl or ⌘ held (a pinch on a trackpad comes that way too), said once in the picture. A mouse wheel's notch with Ctrl is given to the controls with ⌘ instead: they zoom ten times as far for Ctrl, as for a pinch, unless they saw the key go down, and while the page around has the focus they don't; a swipe up or down scrolls the page (`touch-action: pan-y`), one that starts sideways turns the model, and two fingers move and zoom it. In full screen, and when the embed's address is opened by itself, the model has it all (`utils/framedScrolling.js`).
- **Copy embed code.** In the full viewer's tools panel, for a signed-in user who may share the model (WebDAV `R` permission, `canShare`) while embedding is on. `EmbedCodeControl.vue` loads as its own chunk and asks for that permission itself, so a viewer with embedding off carries none of it. It offers the model's readable file link shares without a password (`embeddableShares`), choosing among several by label and date, a width and height (640 × 480 by default, 200 to 4000) and "Show the model from this angle", which puts the camera in the URL. A size outside the range is set to the nearest one when the field is left (`embedSize`), so the field shows what is copied. With no such share it says what is needed and links to the file's Sharing sidebar. The snippet is `buildEmbedCode` in `src/utils/embedCode.js`, every value escaped for its attribute.
- **Checked in real browsers.** `scripts/live-embed-check.mjs` serves a page on `http://127.0.0.1:5555` (another site than `localhost`, so cookies are cross-site too) that frames the embed of a textured OBJ, with its MTL and texture beside it, and the share page, in Chromium and Firefox. Against Apache with Nextcloud's `.htaccess`, and behind nginx adding `X-Frame-Options: SAMEORIGIN` as Nextcloud's nginx guide does, the embed showed the model with its texture and the share page was refused, in both browsers. With nginx also adding `Content-Security-Policy: frame-ancestors 'self'`, both browsers refused the embed too, since every policy a page carries is enforced: the case the admin page's "Web server" paragraph describes.

---

This technical documentation provides comprehensive information about the 3D Viewer's architecture, performance monitoring, multi-file loading capabilities, composables API, lazy loading implementation, model loading system, advanced viewer wiring, and decoder integration. For user-facing documentation, see the main [README.md](../README.md). For implementation history and lessons learned, see [IMPLEMENTATION.md](IMPLEMENTATION.md). For testing information, see [TESTING.md](TESTING.md).

## Point Clouds

LAS, LAZ, E57, PCD and XYZ files, and a PLY with no faces, open as scans: one `THREE.Points` whose `userData.tdvPointCloud` is the one signal the viewer reads to know it has a scan (a PLY can be either). Everything lives in `src/pointclouds/`.

- **Reading.** The viewer downloads a scan as a `Blob` (`readScanBody`), refused before its body is read when it is over 2 GB (`SCAN_CEILING_BYTES`; the server's `SupportedFormats::SCAN_MAX_BYTES` lets scans past the ordinary 500 MB). A worker of its own (`pointCloud.worker.js`, started by `parsePointCloud`, ended by Cancel loading) reads it a window at a time with the format's reader in `readers/`, and sends the points back as transferables. The thumbnail worker, already off the page, reads in-line. A share page's policy has no `worker-src`, so `CspListener` adds `worker-src 'self'` beside its WebAssembly allowance, and `ResponseBuilder` adds it to the app's own pages, the embed page among them. It lets no new script run: starting a worker takes script already on the page, which `script-src`'s nonces still decide.
- **The sink.** Every reader writes into a `PointSink`, allocated once at the smaller of the file's point count and the device's budget (`limits.js`: 20M desktop, 4M tablet, 2M phone, 300k thumbnail; `budget.js` decides the device). Past the budget it thins evenly, or by a seeded reservoir when the count isn't known up front (text). Each point is re-centred on an origin in double precision before it becomes Float32, so survey coordinates in the millions keep their millimetres. A thinned cloud says `Showing 1 in {n} points`. What a file may have left blank (a LAS's colours, intensities and classes) is kept from the first point that has it, and a text scan's columns after the position are judged over the whole file (`xyzColours.js`: 0–255, 0–1, or normals, which are dropped), as the first rows often say nothing.
- **Formats.** `las.js` reads LAS 1.0–1.4, point formats 0–10, and its coordinate system's unit (`lasCrsUnit.js`, GeoKeys or WKT, judged by factor: m, ft, US survey ft). LAZ goes through the same reader: the chunk table is decoded with a port of LASzip's arithmetic decoder (`lazChunks.js`), and laz-perf decodes each chunk (formats 0–3, 6–8). `e57.js` reads E57's pages, XML and bit-packed sections, scans in Cartesian or spherical coordinates (range, azimuth from x towards y, elevation up from the xy-plane; a scan with both is read as Cartesian) placed by their poses, in metres; when only some stations have colours, the others' points are grey. `pcd.js` reads PCD ascii, binary and binary_compressed; `xyz.js` text, refusing a chemistry `.xyz` (atom count, comment, element symbols); `plyPoints.js` a PLY of vertices. Sizes a file declares are checked before anything is allocated.
- **In the viewer.** The tools panel's Scan section (`PointCloudControls.vue`, its own chunk) has Colour by (`colourBy.js`: file colours, height, intensity, classification, single colour, as the file allows; written into the colour attribute on the CPU), Point size (1–10 px) and Which way is up (`FileUpControl.vue`). Print check, shading and wireframe, export and Send to Slicer stay in place, `aria-disabled` and described by the section's "Not available for scans" lines (`unavailable.js`). Measurement and annotations snap to points within 5 px; the cross-section and the transform gizmo work as for meshes. Statistics show the points, the share shown and the attributes (`PointCloudStats.vue`). View links carry the point size and colour by.
- **Which way is up.** `+y`, `-y`, `+z` or `-z` (`upAxis.js`; LAS, LAZ and E57 default to Z up, the rest Y up) turns the model root, not the points, so notes and view-link cameras still fit. It is a second file setting beside the unit: the `up` column of `threedviewer_file_settings`, the same routes and permissions (`useFileUp`), applied by the light viewer too, on public links and embeds.
- **Units.** A scan is in metres unless its file records a unit: a LAS or LAZ whose coordinate system names one, or an E57, always metres. A recorded unit is read-only.
- **Fixtures.** `scripts/make-point-fixtures.mjs` writes most of `tests/fixtures/pointclouds/`; the real LAZ and E57 files and their licences are listed in its `SOURCES.md`.

## Gaussian Splats

`.splat`, `.spz`, `.ksplat`, a bundled `.sog` and a splat `.ply` open as Gaussian splats, drawn by Spark (`@sparkjsdev/spark`, MIT, pinned at 2.4.0 and checked by `tests/unit/splats/sparkContract.test.js`). Spark is its own chunk (`spark-*.chunk.mjs`, about 2.7 MB, with its own budget), loaded only when a splat opens. Everything else lives in `src/splats/`.

- **Reading.** Splats download as a `Blob`, held to this device's ceiling (`downloadLimit.js`; `SPLAT_CEILING` in `limits.js`: 1 GB on a desktop, the server's `SupportedFormats::SPLAT_MAX_BYTES`, 512 MB on a tablet, 256 MB on a phone). A PLY is held to it once its first 64 KB are in and its header says it is a splat (`readScanBody`'s `ceilingFor`), so a splat PLY past the ceiling stops downloading there. `loadSplat` streams the `Blob` to Spark as a `PackedSplats` (`stream` and `streamLength`), so the page never holds a copy of the whole file; the thumbnailer hands over its bytes instead, since a stream would ask the worker's loading manager for a file by URL. A `.splat` is named as one, since Spark can't tell it from its bytes; a `.ksplat` it knows by its file name, and `.spz`, `.sog` and `.ply` by their bytes. A `.sog` keeps its splats in WebP pictures, ten to twenty times smaller than they unpack to, so `sogSize.js` reads the splat count from the `meta.json` in its zip first, and `loadSplatModel` refuses one that would unpack past the device's ceiling. Spark parses in its own worker pool. Spark's worker can't be stopped from outside, so Cancel loading stops the wait at once and the splats are disposed when they arrive. A PLY is a splat when `isSplatPly` says so: the 3DGS properties `f_dc_0`, `scale_0`, `rot_0` and `opacity`, or SuperSplat's `chunk` element with `packed_position`. That test runs before the scan test.
- **Thinning.** Past the device's budget (`limits.js`: 8M desktop, 3M tablet, 1.5M phone, 500k thumbnail; the kind of device from `deviceClass` in `pointclouds/budget.js`), the splats are thinned by an even stride (`thinSplats.js`): the kept splats' rows are copied word for word from Spark's packed array, with their spherical harmonics (`extra.sh1`–`sh3`), into a new `PackedSplats`. Spark's own `extractSplats` re-encodes each splat and drops the harmonics. Spark decodes the whole file before thinning, which is why the ceilings are lower than a scan's, and lower again on a phone or a tablet. A thinned splat says `Showing 1 in {n} splats`.
- **The model.** The root is a `THREE.Group` holding the `SplatMesh` and an invisible box (`tdv-splat-bounds`, layer 31, `userData.tdvBoundsProxy`). A `SplatMesh` has no geometry, so without the box `Box3.setFromObject` would see nothing; with it the camera fit, the grid, the statistics and the thumbnail framing work unchanged. The box spans the 0.5th–99.5th percentile of up to 100,000 centres on each axis (`splatBounds.js`), so a capture's stray floaters don't decide the framing. Statistics skip the box in their counts. The root's `userData.tdvSplat` (`format`, `count`, `total`, `unit: 'm'`, `defaultUp: '+y'`, `up`) is the signal the viewer reads.
- **Drawing.** Each place that draws a scene attaches a `SparkRenderer` of its own renderer to its scene (`attachSpark` in `sparkHost.js`), never to the model root, which it would distort. Those places are the full viewer, the light viewer (public links and embeds) and the thumbnail renderer. Spark sorts the splats for the view in a worker and draws the last sort it has. A frame drawn on purpose (each turntable frame, through `useTurntable`'s `prepareFrame`, and a thumbnail) awaits the host's `prepare(camera)` first, so it is drawn in its own order: `SparkRenderer.update({ scene, camera })`, and again while a sort that was already running (for an older view) finishes, for up to 2 seconds. The page-side thumbnail capture leaves splats to the background thumbnailer, which has a model of its own to lend to the render; Spark runs inside the thumbnail worker.
- **Freeing and cancelling.** A `SplatMesh` holds its splats outside any geometry, so `disposeSplat` frees them, with the bounds box, when the splat leaves: on picking another file, on closing either viewer, and in `clearModel`. A splat keeps no copy of its file for Export, which it has none of. Spark's renderer is attached after the model is placed; a renderer that finishes attaching for a model no longer shown (another file was picked, the viewer closed, or Cancel was pressed while the viewer got ready) is disposed, so only one ever draws. When a splat opens, any tool left on from the previous model that is off for a splat (a measurement, a note, the cut, the transform gizmo, Print check, comparison, exploded view) is closed (`App.closeOffTools`).
- **Policy.** Spark starts its workers from `blob:` URLs (Vite's `?worker&inline`), so `CspListener` allows `worker-src blob:` beside `'self'` on the pages it reaches, share pages among them; `ResponseBuilder` already allowed it on the app's own pages. Only script already on the page can make a blob worker, and `script-src` is unchanged. The event fires for every page the server builds, so the two worker sources reach every app's pages.
- **The tools that are off.** `utils/offTools.js` holds the keys of the tools that are off for what is open (`POINT_CLOUD_OFF`, `SPLAT_OFF`, `offToolsFor(meta)`), read by the App's handlers and the panel's gating; the words saying why are in the async controls (`SPLAT_UNAVAILABLE` in `splats/unavailable.js`, shown by `SplatControls.vue`). For a splat these are measurement, annotations, comparison and version comparison, the cross-section, Print check, exploded view, transform, export and Send to Slicer, shading and wireframe, and VR, whose button is hidden. A view link's shading, cut and exploded view are not applied to a splat.
- **Which way is up and the unit.** As for scans: `+y`, `-y`, `+z` or `-z` turns the root, saved per file (`useFileUp`), applied by the light viewer too. Splats default to Y up. A splat records no unit and is taken as metres, which can be changed (`sourceUnits.js`, `splatOf`).
- **Fixtures.** `scripts/make-splat-fixtures.mjs` writes the same 1,000-splat grid as `.splat`, `.spz`, `.ksplat`, `.sog` and `.ply` (degree 0 and 3) into `tests/fixtures/splats/`. `scripts/live-splat-check.mjs` opens them in a running Nextcloud and fails on any policy refusal.

## DXF Drawings

A DXF file (`types/dxf.js`) opens as a drawing, or as a model when it holds one. Everything lives in `src/drawings/`; parsing and layout are [dxf-viewer](https://github.com/vagran/dxf-viewer)'s (MPL-2.0), imported module by module so that its own renderer and controls stay out of the bundle.

- **Reading** (`readDxf.js`). `dxfText.js` turns a binary DXF into the text groups the parser reads, and decodes the file as UTF-8 or, where it is not valid UTF-8, in its `$DWGCODEPAGE`. `dxfEntities.js` adds what dxf-viewer leaves out: inserts in rows and columns, splines given only by fit points, polygon mesh sizes, and formatting codes in dimension text. Model space is drawn; paper space only when model space is empty. `sheets.js` counts the sheets left out that have something on them besides viewports, for the `sheets` row among what isn't drawn (`undrawn.js`) and for the sentence (`sheetsNote.js`) in the full viewer's "Model loaded" toast and Drawing section, and in a note in the light viewer.
- **Drawing or model** (`dxfSolidModel.js`). dxf-viewer is flat, so faces, meshes and lines with heights are read separately. A file is a model when its surfaces are not flat, or when it has only lines and they are not flat. Anything with text or dimensions and no such surfaces stays a drawing, since drafts often carry a stray height.
- **Building** (`buildDrawing.js`). A group per layer, which is what Parts lists, holding one object per colour. Coordinates are centred in double precision before they become floats. A drawing writes no depth and is painted by `renderOrder`, see the next point; a model is turned from Z up to Y up and lit. `userData.tdvDrawing` on the root (`flat`, `unit`, `layers`, `segments`) is what the rest of the app reads, through `drawing.js`.
- **What lies on top** (`drawOrder.js`, `levels.js`). A drawing is painted in the file's order, or in that of its SORTENTSTABLE objects, which the parser skips and `sortHandles` reads from the text; without a table, the outline of a fill is moved to just after it. An object per entity would be too many, so each entity gets a level: a fill goes one above whatever of another colour it lies on, a line or text on that of the highest fill below it. `Levels` finds what lies on what with a grid of cells, which gets coarser when that is a lot of work, and gives at most 64 levels. `DrawingScene` puts the level in dxf-viewer's batch key; a block has levels of its own, added to the one it is placed on. Within a level the order is fills, text, lines, points. Objects that differ from another only by level are its children, marked `userData.tdvWithPart`: they have no row in Parts and no number in links (`isWithPart` in `partsTree.js`). A fill's transparency (group 440, or its layer's `AcCmTransparency`) is part of the batch key as well. 3D faces cover nothing, as CAD draws their edges. A WIPEOUT is a fill in the colour of the background, or one that clears where there is none, and is marked so too; it is built after the rest and not counted among its block's vertices, so that the parts keep their numbers. A thumbnail, which draws everything nine times for wider lines, does so one `renderOrder` at a time, and fills once.
- **Line types** (`lineTypes.js`, `dashedLines.js`). dxf-viewer batches geometry by line type but resolves none (`_GetLineType` answers 0) and drops it when it flattens a block. `LineTypeScene` resolves it: the entity's own, BYLAYER from the LAYER table, BYBLOCK from the INSERT. A key is a whole number standing for a name in the LTYPE table and a scale; 0 is continuous, as dxf-viewer gives its own dimension and hatch lines, and keys must be numbers because its batch tree compares them with `<` and `>` (a string compares equal to 0, which merged batches). A name the table lacks, CONTINUOUS, and a pattern of no length or of gaps only are continuous. In a block definition, BYBLOCK, and BYLAYER on layer 0 or on none, stay keys of their own until the block is placed, where they take the INSERT's line type and its layer's, as CAD draws layer-0 content. A placed block scales its lines' patterns by the INSERT's scale (the square root of its area scale): `_FlattenBatch` resolves the keys for a block merged into the drawing (setting the key of the one batch dxf-viewer's own asks `_GetBatch` for), and `readLineTypedPrimitives` for instances. It reads with one `SceneReader`, handed one batch at a time, an instance batch with one definition batch at a time, and, when that has a line type, one instance at a time, so each primitive comes with its own key. Nested blocks take BYBLOCK from the outermost INSERT, as dxf-viewer's colours do. `readDxf` returns each key's pattern in drawing units (`$LTSCALE` times the entity's and the block's scales). `buildDrawing` puts lines of each line type in an object of their own, with a `lineDistance` attribute that runs along each run SceneReader gives (a polyline of four points or more runs through its corners; shorter ones and LINEs restart at each vertex), and a `LineDashedMaterial` whose dash test `onBeforeCompile` replaces by the pattern (up to 16 elements, `isDrawn` in JavaScript for the tests): a dot or dash under a pixel is drawn a pixel long, and a repeat under three pixels draws the line solid. The geometry is unchanged, so measuring, snapping and the segment count see whole lines. Shapes and text inside complex line types are left out.
- **Colours** (`legibleColor.js`). Black and white mean whichever the background is not; other colours keep their hue and are darkened or lightened until they can be seen. This runs in `onBeforeRender`, so it follows the theme. A thumbnail has no background, and uses colours that can be seen on both.
- **Text** is drawn as filled letters from `fonts/DejaVuSansCondensed.ttf` (copied by `copy-decoders.mjs` from `dejavu-fonts-ttf`), fetched only when a file has text. If it can't be loaded the drawing opens without text.
- **Chinese, Japanese and Korean** come from Noto Sans SC, JP and KR, in `fonts-cjk/`: 275 slices of 2 to 56 KB, cut as Google Fonts serves them, a character taken from the first of the three that has it, and each slice without the characters it is therefore never asked for (`scripts/woff-lib.mjs`). They are committed rather than installed (its README says where they come from and how to update them). `drawingFonts.js` reads the characters of the drawing's text before it is laid out (`textChars`: TEXT, MTEXT, ATTRIB, ATTDEF and DIMENSION, in the drawing and its blocks, through dxf-viewer's own `ParseSpecialChars` and `MTextFormatParser`; for any dimension also the digits of a measured value and every DIMPOST suffix, since a dimension drawn from its points has no text in the file), loads DejaVu, and passes the characters DejaVu lacks to the loader's `loadFallback`. That looks them up in `cjkSlices.js`, a chunk of its own imported only then, and fetches the slices holding them together. dxf-viewer is given the fonts loaded, DejaVu first, since it would otherwise fetch them one by one, in order, until one has the character. A slice that fails is logged, and its characters are drawn as question marks; so are characters no slice has (the rarer Han of the extension blocks, about 2% of common Traditional characters, conjoining Hangul jamo, emoji). Kanji and Traditional characters SC has are drawn in its forms. Text that is never drawn (hidden, on a frozen layer) still has its slices fetched.
- **In the viewer.** A flat drawing is fitted from the front (`computeCameraFit` with `facing`), with the grid standing behind it. `raycastIntersection` snaps a click to the end of a line or the centre of a circle or arc within 10 px, the nearest of them, or else to the line within 6 px. dxf-viewer hands every curve over as straight segments with no word of what it was, so `drawings/curveCentres.js` tells curves by their shape: four segments or more of one length, each turning the same way by 0.5° to 25° (dxf-viewer draws a curve 5° a segment, a full circle in 16 at least), their ends all as far from one point and in one plane, within a millionth of the drawing's size, which is what its 32-bit vertices hold. `buildDrawing` records each line object's centres, and which of its vertices lie inside a curve, beside the object (not in `userData`, which an export writes and a clone copies through JSON); those vertices are no ends, so a click on a curve lands on it. A polygon of few sides, an ellipse and a spline have no centre. Measured in Node, warmed up, on 10,000 circles and 200,000 other lines it took about 12 ms. Tools that need a surface are off (`DRAWING_OFF` in `utils/offTools.js`, reasons in `drawings/unavailable.js`). Thumbnails draw the lines thicker (`renderBold`).
- **Moving about it.** A flat drawing is slid and never tilted, in both viewers (`drawings/drawingControls.js`): the left button and one finger pan, and the wheel and a pinch zoom on what is under them. `steerAsDrawing(controls, plane)` sets the OrbitControls for it at the fit, and `steerAsModel` gives the next model what they had before. It also listens to the controls' `change` event and puts the camera in front of the sheet again whatever moved it (a view link or bookmark of a tilted drawing, a snap), and the target back on the sheet: zooming to the pointer leaves the target short of it, so later steps would stop before the sheet. The near plane follows the camera in. In the full viewer the controller pans only (`panOnly`), without Rotate mode or the cube. Auto-rotate still turns a drawing while it is on, and comparing with a model that is not flat gives the turning back (`steerBeside`). The transform gizmo turns a drawing in its own plane only (`useTransformGizmo`), as one turned out of it would be stuck edge-on.
- **DWG** (`types/dwg.js`, `libredwg.js`, `dwgConverter.js`). A DWG is turned into DXF by [LibreDWG](https://www.gnu.org/software/libredwg/) (GPL-3.0), compiled to WebAssembly by `@mlightcad/libredwg-web`, and then read as a DXF is, so everything above applies to it. `DwgLoader` extends `DxfLoader` and imports `libredwg.js` only when a DWG opens. The package exports only its own wrapper, which turns a drawing into objects, so `vite.config.js` aliases the bare emscripten glue (`wasm/libredwg-web.js`), which is bundled into a chunk of its own (about 22 KB gzip), and `scripts/libredwg-no-eval.mjs` replaces its `new Function` sites as it is bundled, with rhino3dm's rewrite (both are emscripten embind builds); the build fails if the glue was never seen. The 7.9 MB WASM (1.1 MB brotli, 2.0 MB gzip) is copied to `libredwg/` by `copy-decoders.mjs`, with its README and licence beside it, and the thumbnail worker may fetch it from there (`DECODER_DIRS`). As published it starts with 1 GB of memory, which a browser must reserve before the module runs and a phone may not have; `scripts/libredwg-memory.mjs` lowers the memory section's minimum to 16 MB as it is copied (its data and stack end below 7.4 MB, and the heap grows up to the 4 GB maximum), written in the same three bytes, and refuses a build whose WASM is laid out otherwise. `libredwg.js` fetches and compiles it once (`compileStreaming` when it is served as `application/wasm`, from its bytes otherwise, so it is downloaded once either way), and a fetch that fails is thrown as a `TypeError` "Failed to fetch …", which the loader passes on as it is and the thumbnail worker counts as the environment's failure, not the file's. `dwgConverter` writes the file into the module's file system, calls `dwg_write_dxf` and reads the DXF back, removing both files. LibreDWG answers with bit flags: below 128 (a wrong checksum, an unhandled class, a value out of bounds) it read the file and skipped what it couldn't, and the DXF is drawn; from 128 the file couldn't be read, and 8192 means it ran out of memory, which the viewer reports as too large. Every file gets a module of its own, instantiated from the compiled WASM through the glue's `instantiateWasm`, so the memory one file grew to, or a module LibreDWG aborted in, goes with it; what is thrown about the file starts with "LibreDWG", and anything else (the chunk or the WASM not fetched, an instance that couldn't be made) is passed on as it is.
- **Fixtures.** `tests/fixtures/drawings/`, described in its `info.txt`.

## OpenSCAD Designs

A `.scad` file is a program that makes a model. `types/scad.js` has it drawn by OpenSCAD's own web build, which ships in `openscad/` (its README says where each file comes from, and how to update it). The code is in `src/openscad/`.

- **Running** (`drawDesign.js`). OpenSCAD runs in a worker of its own (`runDesign.js`, `scad.worker.js`), or inside the thumbnail worker. It sees a file system in memory with the design, the files it names, and the fonts and libraries it asks for; it can reach nothing else. Every run has a new engine, from a module compiled once per page. The build's 64 KB stack is replaced by one of 16 MB, so that what ends a design calling itself without end is the browser's own limit, about 300 calls deep. Cancelling ends the worker.
- **Output.** Solids come back as OFF with a colour per face (`readOff.js`: one mesh per colour, turned from Z up to Y up). A flat design comes back as DXF and opens as a [drawing](#dxf-drawings). A design stopped by `assert()` or endless recursion is an error, although OpenSCAD writes what it had drawn until then. Other errors and warnings leave a shape out, or draw it wrong, and the rest comes back: `drawDesign` passes them on as `problems` (without the missing files, which have a notice of their own, and those that change nothing), kept with the model in `designs.js`. Both viewers say so in a notice when it opens, and the settings list them, for each drawing its own.
- **The files a design names** (`scadCompanions.js`). What `include`, `use`, `import()` and `surface()` name is fetched first, beside the file that names it, following included designs, 256 files at most. The viewer reads them over WebDAV (`fetchCompanions.js`), since a design may import files of any kind; background thumbnails use `api/files/find`. On a public link to a folder (`isSingleFile: false` in the share's state) they are read from the folder it shares, through Nextcloud's public WebDAV (`/public.php/dav/files/{token}/…`, `davFiles.publicFilesUrl`), the path being the design's folder within the share; Nextcloud checks the link, a password given on the share page holds for the session, and a path out of the folder is refused, as it is before any request by `fetchScadDependencies`. A link to the design alone shares nothing beside it, and the embed page shows one file, so neither asks for anything. What is missing is told by OpenSCAD's messages, not guessed from the text.
- **Settings** (`parameters.js`, `useScadDesign.js`, `ScadControls.vue`). OpenSCAD lists the design's parameters as JSON (`--export-format param`), and a changed one is passed with `-D`. A change is drawn 250 ms after the last; a newer one ends the drawing under way. The new model takes the old one's place without a load (`showRedrawn` in both viewers), so the camera stays unless the size changes a lot. The design is never changed, but a [view link](#view-links) carries the settings changed.
- **Parameter sets** (`parameterSets.js`). OpenSCAD's Customizer saves settings under a name in a JSON file named after the design, beside it: `{"parameterSets": {"name": {"width": "10", …}}, "fileFormatVersion": "1"}`, every value as text (`"true"`, `"[1, 2, 3]"`, a text as it is). The viewer reads it when a design with settings opens, from the same place as the files the design names (`fetchCompanions.filesUrl`), and a set's values go through `linkedValues` as a view link's do, so a setting the design no longer has, or a value it could not take, is left out. Saving writes every setting, as OpenSCAD does, into that file over WebDAV: it is read again first, and written with `If-Match` on the ETag it had (`If-None-Match: *` when there was none). That is Nextcloud's `OC-ETag`: Apache's mod_deflate adds `-gzip` to the `ETag` of an answer it compressed, which then never matches, so one changed since gets 412 and is read again, three times at most; all else in the file is kept, and a file that is not a JSON object with an object of sets is never written. "Save as a set" shows only in the user's own files, where the file's permissions have `W`, or with no file the folder's have `C`; never on a public link.
- **Download STL** (`designStl.js`) writes millimetres with Z up. It is offered where the share offers downloads: `canDownload` in the share's initial state, `mayDownload()` in `usePublicShare.js`.

## Parts

The Parts section of the tools panel lists the model's parts. The design and the choices behind it are in [the Parts spec](superpowers/specs/2026-11-13-parts-list-design.md).

- **The tree.** `utils/partsTree.js` builds it from the model root as rows are opened (`createPartsModel`). A row stands for a chain of single-child nodes, and a model whose top is one mesh lists that mesh's children as its first rows. `components/PartsTree.vue` draws only the rows in view, as a WAI-ARIA tree, and `composables/usePartsTree.js` holds its state. All three are chunks that load when the section is first opened.
- **Hiding and isolating.** `createPartsVisibility` sets each part's own `visible` flag and remembers what the file had, so Show all restores the file's own hidden bodies, as FreeCAD stores them. To isolate a part inside a mesh, that mesh stays `visible` but its own geometry moves to layer 31 (`NOT_DRAWN_LAYER`), which no camera draws and ray casts skip; layers do not pass to children. Exports and thumbnails show every part through `suspend()`/`resume()`. The viewer records such a mesh with `setOwnGeometryOff` in `utils/viewerHidden.js`, beside `setHiddenByViewer`.
- **Choosing.** A chosen part is tinted with a translucent copy of its mesh, so materials are never swapped and render modes and Exploded view are left alone. Past `MAX_TINTED` (400) meshes the copies would be that many draw calls, so `partHighlight.js` draws one `BatchedMesh` instead: each distinct geometry once (as float positions and an index, whatever the source stores), an instance per mesh, culling and sorting off, each instance's matrix copied from its mesh in `onBeforeRender` when it changed, and visibility set by `refresh()`. The batch owns its copy and is disposed with the tint. Past `MAX_BATCHED_BYTES` (64 MB: 12 bytes a point and 4 a triangle corner, which a phone holds in memory and on the GPU), or when the batch throws on a shape, a `Box3Helper` around what is drawn of the part stands in, recomputed on `refresh()` but not as parts move, and not drawn while it is empty. See [the spec](superpowers/specs/2026-12-05-batched-part-tint-design.md). A click in the viewport goes through the same ray cast as measurement.
- **Choosing several.** `usePartsTree` keeps the chosen rows in `selectedIds`; `select(id, mode)` chooses one (`'only'`), adds or takes out one (`'toggle'`, Ctrl/⌘-click on a row or the model, Ctrl+Space; Shift+arrows only add) or a run of the rows as listed (`'range'`, Shift-click, Shift+Space), from the last row chosen or added. `chosen` is what the buttons act on; `selection`, one part's details and properties, is there only while one part is chosen. `createPartsVisibility.isolate` takes several rows: it keeps them and every row above them, hides every sibling of a kept row that is not kept, and is undone as one isolation. A row inside another one chosen is part of it. See [the spec](superpowers/specs/2026-12-05-parts-multi-select-design.md). On a touch screen `PartsTree.vue` has a mode instead of the keys: `useLongPress` (`composables/useLongPress.js`) times a touch hold on a row (500 ms, 10 px of slop; a mouse or pen is never held, a scroll or `pointercancel` ends it, and the row's `contextmenu` is stopped only while a finger is down). A hold sets `choosingSeveral` and adds the row; in that mode a click is `select(id, 'toggle')`, and the click a hold leaves when the finger lifts is dropped (`takeClick()`). the row's `contextmenu`, which Android Chrome sends before our 500 ms, starts the hold at once (`now()`). While the mode is on, `usePartsTree.setAdding(true)` makes a tap on the model add or take out a part, as a Ctrl-click does. Done, an empty choice or another model ends the mode. A hint shows on a coarse pointer until a hold has been used (`localStorage` `threedviewer.partsHoldLearned`). See [the touch spec](superpowers/specs/2026-12-05-parts-touch-select-design.md). `selectAll()` chooses every row as listed (a filter's matches, or the open tree's rows; none inside a closed row), with the Shift anchor at the first and no row to scroll to. A filter's list stops at `SEARCH_LIMIT` (300) matches so typing stays quick; when it did, `selectAll()` searches again without a limit and chooses every match. Taking a row out moves the Shift anchor to the last row still chosen that is listed, so a range runs through rows the user can see. See [the spec for every match](superpowers/specs/2026-12-07-choose-every-match-design.md). The tree takes Ctrl+A and ⌘+A for it before its guard that leaves other Ctrl keys to the page, so the page's text is not selected; the filter box keeps Ctrl+A for its own text. The touch mode's bar has a Select all button. See [the spec](superpowers/specs/2026-12-07-parts-select-all-design.md).
- **IFC.** The loader keeps each mesh's express ID and nothing else, so opening an IFC costs no more than before. When Parts is first shown for an IFC, `loaders/ifcStructure.js` opens the file once and names and groups the elements by storey. `loaders/ifcProperties.js` reads an element's property sets when it is chosen, and its material, listed after its attributes. Materials come from `IfcRelAssociatesMaterial`. For a chosen element, its own relations are asked for as web-ifc's inverse attributes (`GetLine(…, true, 'HasAssociations')`, and its type by `IsTypedBy` in IFC4 or `IsDefinedBy` in IFC2X3), so the first click on a building of 100,000 elements answers in about 10 ms rather than going through every relation in the file. An element whose own material lists nothing takes its type's (`fromType`). What a relation names is read as rows by its fields, not its class: a layer or profile set's use is followed to its set (at most two steps, so a set that names itself gives nothing), and a tapered member's (`ForProfileEndSet`) to both its sets, its rows named "… at the start" and "… at the end" where the two differ; `MaterialLayers` gives a row per layer, named by the layer or `Layer n`, valued by its material and its `LayerThickness` with the file's length unit; `MaterialProfiles` a row per profile with its material and the profile's `ProfileName`; `MaterialConstituents` a row per constituent, named by it or its category; a layer, profile or constituent given alone one row of the same; `Materials` one row of the list; a material one row of its name. The file's units are read once, by kind (`UnitType`): those `IfcProject.UnitsInContext` assigns, and only in a file whose project assigns none, those of the other `IfcUnitAssignment`s (an IFC4 project library assigns its own, which are not the project's, so a kind the project leaves out has no unit). `unitSymbol` writes an `IfcSIUnit` with its prefix ("mm", "m²", "kg", "kPa") and an `IfcConversionBasedUnit` by its name ("ft", "ft²", "lb", "°"); a derived unit, an `IfcContextDependentUnit`, or one not known, has none. Only a number takes a unit, so a yes or a label with a `Unit` stays as it is, and a range with one bound is written "≥ 1 ft" or "≤ 10 ft". A property's or quantity's value takes the unit of its own `Unit`, or else the file's unit for its measure's kind, which `measureUnitType` reads from the type web-ifc keeps on the value (`IFCPOSITIVELENGTHMEASURE` is a `LENGTHUNIT`; counts, ratios and labels have no unit). A list of numbers of one measure takes its unit once, after the last ("1, 2 mm"); an enumerated value takes its enumeration's `Unit`. `withUnit` writes it after the value with a space, or none before a degree of angle ("15°"). A layer's thickness takes the file's length unit the same way. Each material's rows, and each material line, are read once however many elements share them, a reference that is not there is never asked for (web-ifc logs an error for one), and at most 50 rows are listed. An element's classification is listed after its material, from the `IfcRelAssociatesClassification` relations among its `HasAssociations`, and its type's in the systems it has none of its own in, as a second set (`fromType`): a code of the element's own stands for its type's in that system only. A click asks web-ifc for each inverse attribute once (the element's `HasAssociations` serve both material and classification, and its type is looked for in `IsDefinedBy` only when `IsTypedBy` names none), and does not look for the type's classification in a file with no `IfcRelAssociatesClassification`. Each reference is a row named by its system, the `IfcClassification` found by following `ReferencedSource` up at most 8 sources ("Classification" when the chain ends elsewhere or goes round), and valued by its code, `Identification` in IFC4 or `ItemReference` in IFC2X3, and its `Name`, joined by " – " (once, when they are the same). An IFC2X3 `IfcClassificationNotation` gives its facets' values, a reference with neither code nor title its `Location`, which does not stand for its type's code in that system, and an element classified by a whole system gives that system's name. Repeated references are listed once, at most 20 per element. The groups an element is assigned to (`IfcRelAssignsToGroup` and `…ByFactor`, from its `HasAssignments`, asked only in a file that has either) follow as **Groups**: a row per group, named by its kind from its class (`GetNameFromTypeCode`: System for `IfcSystem`, `IfcDistributionSystem`, `IfcBuildingSystem` and IFC4X3's `IfcBuiltSystem`; Circuit for `IfcDistributionCircuit` and IFC2X3's `IfcElectricalCircuit`; then Zone, Asset, and Group for any other) and valued by its `Name`, with its `LongName` in parentheses when that differs; by kind, systems first, and within a kind by the group's place in the file, so the panel and the filter list and cut the same; each group once, at most 20. A type's groups are not read. The index gives every element in the same groups one shared list of rows, so a system of 100,000 ducts holds its row once. The filter's index reads the file's material, classification and group relations once each, in the slices that give the browser a turn, takes each element's type from the type relations it already reads, and adds each element's material, classification and group rows after its sets.
- **IFC wholes and pieces.** A curtain wall, a stair, a roof or a steel assembly is in its storey through `IfcRelContainedInSpatialStructure`, and its panels, flights and members are its pieces through `IfcRelAggregates` (or `IfcRelNests`), with no storey of their own. For a drawn element no container lists, `describe` follows those relations up (`wholesOf` in `src/loaders/ifcWholes.js`, at most 16 deep and never round), and `applyIfcStructure` makes a group for each whole, under its storey or, with none, beside the storeys. The group has the whole's own name, type and Global ID, so it is found, counted by type and shows its properties; its pieces keep their rows inside it and take its storey. A whole with one piece keeps a row of its own too, where the tree otherwise joins a node and its only child (`isIfcWhole` in `utils/partsTree.js`). A whole with a shape of its own is one group with that shape in it, a piece a storey does list stays directly in the storey, and a space with geometry goes under the storey it is a piece of. The relations are read only when some element has no container. Nothing here changes a view link: its numbers are given before the grouping.
- **IFC types.** `ifcTypesOf` in `utils/partsTree.js` lists an IFC model's elements by type once Parts has named them: a node whose `userData.ifc` has a `globalId` (an element, never a storey or a building), its group when the element has several meshes. A curtain wall and its panels are each counted under their own type. `usePartsTree` reads each type's count and how many are shown from the elements' own `visible` flags on every change, so there is no separate record of hidden types to keep in step with Show all, view links or exports. A switch hides or shows them all through `setNodesHidden`, which hides as a row's Hide does; an element inside a hidden storey stays hidden by the storey. See [the IFC types spec](superpowers/specs/2026-12-05-ifc-type-visibility-design.md).
- **Rhino layers.** For a model with no IFC types, the same list holds a Rhino model's layers (`rhinoLayersOf`, and `typesKind` `'layers'`, which names the list "Layers"). Rhino3dmLoader puts the file's layer table on the node it marks `objectType: 'File3dm'` and each object's layer in `userData.attributes.layerIndex`; an object is the outermost node with one, so a block instance counts once, under its own layer. A layer is listed by its full path (`::` shown as ` › `) and holds the objects on it and on every layer beneath it: each object is added to its layer and to each layer its path names above it, so a parent with no objects of its own is listed for those beneath it, and its switch hides them all. The list is sorted a path layer at a time, so a sub-layer comes right under its parent even where a sibling's whole label ("Furniture - old") would sort between them. A sub-layer keeps its own switch; visibility stays on the objects, so a parent's switch shows every object beneath it, not only those of sub-layers that were on (Rhino keeps a sub-layer's own state). A layer the file hides lists with its switch off, since the loader hides its objects; the loader reads only an object's own layer, so a parent the file hides, over a sub-layer it shows, lists as on and partly shown. Rhino3dmLoader builds a block instance as a bare `Object3D`, without the instance's attributes, and puts a block inside another block on its own in the model, once. The app's subclass, `RhinoLoader` (`src/loaders/rhinoLoader.js`), does not give it the instances, and `placeBlocks` (`src/loaders/rhinoBlocks.js`) places them: each with its `attributes`, `objectType` `'InstanceReference'`, name and its layer's visibility, holding copies of its definition's objects and, inside it, the blocks its definition places, within a limit. They come last and in the loader's order (for each definition, each reference that places it), which a view link's part numbers rely on. An instance with nothing to draw (text, which the worker drops) is left out. A row holding an instance is described by the instance in properties (`partPropertiesOf`), not by the one object inside it. See [the block layers spec](superpowers/specs/2026-12-05-rhino-block-layers-design.md). See [the Rhino layers spec](superpowers/specs/2026-12-05-rhino-layers-design.md) and [the parent layers spec](superpowers/specs/2026-12-06-rhino-parent-layers-design.md).
- **How a Rhino model looks.** Also in `RhinoLoader`, with `src/loaders/rhinoColours.js`. A surface with no render material is drawn in the `drawColor` the file gives it (its layer's, its own, or inside a block the instance's), one material per colour, light grey for pure black; the loader's own is white metal. Material, line and point colours are read as sRGB, which the loader takes as linear. An object or instance saved hidden starts hidden, unless that leaves nothing to see. Rhino saves exact surfaces with the triangles it drew them with, or without any ("Save small"), and rhino3dm cannot make them: such objects are counted from the worker's `missing mesh` warnings (without those its author hid, themselves or by their layer, which the app's copy of the loader adds to the warning), and the loader returns `leftOut: { withoutDisplayMesh }` for the notice (`utils/leftOutToast.js`), or throws an error that says how to save the file when there is nothing else in it.
- **Properties beyond IFC.** A chosen part of a glTF/GLB, Rhino 3DM, dotbim, FreeCAD or STEP model shows what its file says about it; see [the part properties spec](superpowers/specs/2026-12-05-part-properties-design.md). The glTF loader (`loaders/gltfExtras.js`) and the FreeCAD loader (`describeShapeFiles` in `loaders/types/fcstd.js`) record raw values in `utils/fileProperties.js`, a `WeakMap` beside the scene: not `userData`, which the GLB export writes into its file. 3DM (`userData.attributes`, `objectType`) and dotbim (`userData.dotbim`) are read where their loaders put them. `utils/partProperties.js`, in the Parts chunk, turns the innermost node of the chosen row that has anything into facts and groups of text when the row is chosen (`selection.file`), with IFC's limits: six significant figures (whole numbers as they are), 500 characters a value, 200 properties a part. FreeCAD bodies are named by their object's label; the solid of a PartDesign Body's tip is the Body. Only drawn bodies are described, and a `Document.xml` that cannot be read leaves the bodies their file names. Hidden FreeCAD properties (status bits 3 and 26, `hide="1"`) are left out, as FreeCAD's property view leaves them out, and so are quantities whose internal unit is not mm, mm², mm³, ° or %.
- **STEP product data.** A chosen STEP part shows its product's id (as "Part number"), description and revision, and its user-defined attributes. OCCT passes on names and colours only, so `loaders/stepProducts.js` reads the file's text as well, once, in the CAD worker after OCCT has read the model: `readStepProducts` reads the file's statements in one pass (`statementReader`), jumping from one `'`, `;` or `/` to the next and passing over each string and comment whole, so a `;` or an instance's text inside a string is never taken for one, and no file, however it is crafted, takes longer than its length to read (a single regex over whole instances backtracked exponentially on a run of quotes, and quadratically on instances with no `;`). Statements that are not instances, the header's among them, are passed over, so the DATA section is not looked for. The file is decoded 8 MB at a time (`TextDecoder` with `stream`) and handed to the reader in those pieces. The reader carries where it is (in a statement, a string or a comment, or on a quote, `*` or `/` the next piece decides) from one piece to the next, so every character is read once however the pieces fall, and it keeps the text of a statement only while it may be an instance of a wanted type (its `#n=TYPE` is known within 4 KB) and only up to 16 MB: a 500 MB file is never one string, which would take up to 1 GB for text with any character past Latin-1, and a string or comment that never ends is neither rescanned nor kept. It parses the parameters of only `PRODUCT`, `PRODUCT_DEFINITION_FORMATION` (and `_WITH_SPECIFIED_SOURCE`), `PRODUCT_DEFINITION` (and `_WITH_ASSOCIATED_DOCUMENTS`, read as one), `PRODUCT_DEFINITION_SHAPE`, `SHAPE_DEFINITION_REPRESENTATION`, `PROPERTY_DEFINITION`, `PROPERTY_DEFINITION_REPRESENTATION`, `REPRESENTATION`, `DESCRIPTIVE_REPRESENTATION_ITEM`, `VALUE_REPRESENTATION_ITEM`, and the measure items and units below (`MEASURE_REPRESENTATION_ITEM`, `SI_UNIT`, `CONVERSION_BASED_UNIT`, `CONTEXT_DEPENDENT_UNIT`, `DERIVED_UNIT`, `DERIVED_UNIT_ELEMENT`, and complex instances of units and measure items); an instance it cannot parse is skipped. Strings are decoded as Part 21 encodes them (`\X2\`, `\X4\`, `\X\`, `\S\`, `\\`; `\P…\` dropped). A product's attributes are the representations of its property definitions whose `definition` is its `PRODUCT_DEFINITION`, that definition's `PRODUCT_DEFINITION_SHAPE` or its version (`PRODUCT_DEFINITION_FORMATION`), grouped by the definition's name, without validation properties. Measure items (`MEASURE_REPRESENTATION_ITEM`, simple, or complex with `MEASURE_WITH_UNIT` and `REPRESENTATION_ITEM` parts) are kept as `{number, unit}`, the unit's symbol worked out from its instances: `SI_UNIT` with its prefix (mm, kg, kPa, °C), `CONVERSION_BASED_UNIT` by its name (INCH in, FOOT ft, POUND lb, DEGREE °, any other as written), `CONTEXT_DEPENDENT_UNIT` by its name, and `DERIVED_UNIT` from its elements' symbols and powers (kg/m³, m², s⁻¹), an element whose symbol has words, units or powers of its own put in brackets before it is raised or combined ((US gallon)/s); a measure whose unit cannot be read is left out, not shown bare. Units are mostly complex instances, which the reader keeps only when the first part's name ends in `_UNIT` or is `MEASURE_REPRESENTATION_ITEM`: Part 21 lists a complex instance's parts in alphabetical order, so the B-spline complex instances most of a file is made of are still passed over unparsed. A simple named unit's leading dimensions parameter is dropped so it reads as the complex part. A derived unit is read to 4 levels deep, of at most 16 elements and a symbol of at most 64 characters, each unit's symbol worked out once for each depth (a crafted file of units referring to each other sixteenfold would otherwise cost 65,536 lookups a measure). `partProperties` writes a measure as the number, to six significant figures, and its unit, with no space before °, ′ and ″. A product's revision and attributes are those of its definition with a shape (the `PRODUCT_DEFINITION` whose `PRODUCT_DEFINITION_SHAPE` a `SHAPE_DEFINITION_REPRESENTATION` names, which is the version OCCT draws), or of its first definition when none has one; a product with no definition takes the first version id it has that is not empty, and the attributes of any of its versions. OCCT names a product's node after its name, or its id when the name is empty, so `attachStepProducts` keeps each product's data (`setFileProperties`, kind `step`) on every node of that name, and on none for a name two products share. Inside an assembly OCCT flattened, a mesh is a component named after its product and gets that product's data; a single-solid part's mesh is named after the part too, and the solids of a part of several come back unnamed or as "SOLID", so a solid never takes another product's data by its name. The thumbnail worker (`context.thumbnail`) reads no products. Decoding and reading 100 MB takes about 260 ms, against OCCT's tens of seconds for such a file; any failure is caught where it is read (`occtReader.js`), and the model is then shown without the data. Parts OCCT names after a shape ("SOLID") match no product. See [the spec](superpowers/specs/2026-12-06-step-product-data-design.md).
- **Searching properties.** The filter matches what the panel would show of a part as well as its name: `searchParts` (`utils/partSearch.js`) runs the name search, then walks the tree for rows whose properties hold the text in "name: value" (lower case with every dash, the minus sign and the small and full-width hyphen-minus a hyphen, by `partsTree.matchable`, as the query and the name search are, made once per property by `searchable`), names first and at most `SEARCH_LIMIT` (300) of both; a row found by a property carries it as `matched`, which the row shows in place of its path, as text: `t()` is called with `escape: false, sanitize: false`, since its defaults would turn "&" into "&amp;" and DOMPurify would drop a value such as "<Unnamed>", and Vue escapes what it draws. `usePartsTree.propertiesOf` hands a row's properties over: for a non-IFC part the facts and groups of `partPropertiesOf`, worked out the first time a search reaches the row; for an IFC element its Global ID, and once read, the lists `ifcProperties.index` returns. That reads the whole file's `IfcRelDefinesByProperties` and `IfcRelDefinesByType` relations once, on the first search of a model, each set and each property line once however many elements share it (an element holds the shared lists), skipping relations of nothing the model drew, with its attributes and, as `read` keeps them, the first 40 of the element's own sets and of its type's (a set with nothing to show counted, as `read` slices before it drops one), giving the browser a turn every 12 ms and stopping when the model is closed. The mesh rows inside an element drawn with several meshes carry its express ID and are not found by its properties; its own row is. A shared list is looked through once a search (`seen` in `searchParts`). While it reads, the count says "searching properties…"; if it fails, names still match and the count says the properties could not be searched. The filter keeps the text typed (`filter`) apart from the text searched (`query`): once a search of the model has taken longer than 16 ms, every later one waits for a 150 ms pause in typing (a quick one, such as one stopped by the limit, does not end that), and emptying the filter or a new model's first search never waits. See [the spec](superpowers/specs/2026-12-05-search-property-values-design.md).
- **Exporting only the parts showing.** While Parts hides or isolates something, the Export section offers **Only the parts showing** (`utils/shownOnlyOffer.js`; never for a ZIP, which is the source files). Ticked, Export, Save next to the model and Send to Slicer write what is on screen: nodes that are not `visible` (hidden by Parts or by the file) and the own geometry of a mesh recorded with `setOwnGeometryOff` are left out, and the Parts panel is not suspended. `utils/shownForExport.js`, loaded only for such an export, lists those nodes (`planShownOnly`) before `withExportState` shows the panel's hidden parts again, and takes them out of the model only for the one synchronous call in which an exporter reads it (`withPlan`): spliced from their parent, and a geometry-off mesh replaced in place by an `Object3D` with its name, matrices and children; everything goes back in `finally`, so a thumbnail or the statistics never see the model changed. STL, OBJ and PLY apply it innermost, inside `withExportState` (and the slicer's `withMillimetres`), so Exploded view's parts are already together; the 3MF writer takes it as `scope` around `placements`. Three's GLTFExporter and USDZExporter read the scene across `await`s, so they are given `copyShown(root)`: a copy made inside the same call with `SkeletonUtils.clone` (skinned meshes bound to the copied bones), sharing geometry, materials and `userData`. A material showing a value the viewer set (Wireframe, a cut's two sides, G-code's single colour; `setForViewer`) is replaced in the copy by a clone with its own values (`giveOwnMaterialCopies`), and a whole-model GLB or USDZ is written from such a copy too whenever one is shown (`showsViewerValues`). An export with nothing left that the format holds fails with `NothingToExportError` instead of writing an empty file. Send to Slicer never sends the file as it is then, since the file holds every part. See [the spec](superpowers/specs/2026-12-05-export-shown-parts-design.md).
- **Exporting only the parts chosen.** While Parts has parts chosen, the Export section also offers **Only the parts chosen** (`offersChosenOnly`; never for a ZIP). The panel emits `chosenOnly` beside `shownOnly`; the viewer reads `partsApi.chosenNodes()` (each chosen row's outermost node) when the export starts, before Parts is suspended, and App reads it when the slicer dialog opens (its `chosenParts` prop). `planExport(root, { shown, chosen })` generalises `planShownOnly`: a node outside every chosen subtree and above none is left out; a node above a chosen one is kept to place it, and if it draws itself (a mesh, line or points) it is stood in for, as an isolated mesh's parent is. The bones a chosen skinned mesh is bound to are kept the same way, so a GLB copy still binds it; what else hangs off them is left out unless chosen. The slicer's nodes are kept raw (`markRaw` in App, `toRaw` in the dialog): proxies of them would match none of the model's own. `exportScope({ shown, chosen })` returns the module's four calls bound to that plan, and the exports and the slicer take it where they took the module, so every format leaves out the same parts. With `shown` too, the hidden parts in the choice are left out as well. A choice is never sent to a slicer as the file. See [the spec](superpowers/specs/2026-12-07-export-chosen-parts-design.md).
- **Each chosen part to a file of its own.** With **Only the parts chosen** on and two or more parts chosen, the panel also offers **Each to its own file** (`offersEachFile`; never for a ZIP) and emits `eachFile`; App passes it to `handleExport` for Export and Save, not to Send to Slicer. The viewer reads `partsApi.chosenParts()` with `chosenNodes()`, before Parts is suspended: each chosen row's outermost node and label, leaving out a row inside another chosen row. `utils/eachPartExport.js` (loaded on first use) names the files `<model> - <label>.<ext>` (`partFileNames`: characters a file name cannot hold become `-`, a label is cut at 80 characters, an empty one is `part <n>`, and a name already in the set gets ` (2)`, compared without case), then runs the format's own export once per part with `chosen: [node]`, catching each file through its `onFile` hook (`exportPartsEach`). A part with nothing the format holds (`NothingToExportError`) is left out of the set; with none left the set fails with that error, so the toast is the chosen export's. The files are then saved one by one through the save's `onFile` (a save failing part-way carries `saved` and `total`, and `exportSaveErrorMessage` says how many were saved before the reason), or zipped with fflate into `<model>-parts.zip` and downloaded once, since browsers stop a page that downloads many files. The export state (render mode, explosion, Parts) is set aside once, around the whole set. Each file is written with `paced: false`: GLB, STL and OBJ otherwise pause about 0.9 s per file so one export's progress can be read (`useExport`'s `pause`). `exportEach` gives the browser a turn (`setTimeout` 0) before each part instead, so the export's progress is drawn and the page answers while STL and OBJ, each written in one call, are written part after part. Each part's export turns `useExport`'s overlay state on and off, so the set keeps its own: `exportPartsEach` tells `onProgress` each step (`{ step: 'part', index, total, label }` before the part's turn, `{ step: 'save', index, total }` before each file is saved, `total` the files written, `{ step: 'zip' }`, and `{ step: 'done', total }` once the files are saved or downloaded), the viewer keeps it in `eachPartStep` until the export's `finally`, and the overlay shows while `isExporting || eachPartStep`. `exportProgressShown` gives the overlay the set's text ("Writing part 2 of 5: Bolt", "Saving file 2 of 5", "Packing the files into a ZIP") and one bar (`eachPartPercentage`): the parts fill it to 80 %, each its share, moved by its own export's progress only while that export runs, so the last part's 100 % is never read as the next one's; each save fills its share of the rest, the ZIP stands at 90 %, and `done` fills it, with "Export complete", held for `SET_DONE_MS` (500 ms) before the toast and the overlay closing, as a single export holds its 100 %. See [the spec](superpowers/specs/2026-12-07-export-each-part-design.md) and [the progress spec](superpowers/specs/2026-12-07-each-part-progress-design.md).

## View in AR

"View in AR" puts the open model in the room at its real size. The design is in [the View in AR spec](superpowers/specs/2026-11-13-view-in-ar-design.md).

- **Which way.** `utils/viewInAr.js` picks AR Quick Look where `document.createElement('a').relList.supports('ar')`, then WebXR `immersive-ar` where `navigator.xr.isSessionSupported` says so. On an iPhone or iPad with neither (Brave, Chrome, Firefox and in-app browsers; `isIosDevice`, which counts an iPad asking for desktop pages as a Mac with a touch screen), the way is `needs-safari`: the button is shown, and a press only says to open the page in Safari (`runViewInAR` returns `needs-safari` before the size guard). On any other device with neither, the button is not shown. Scale is metres per scene unit, from the file's unit (`useFileUnit`).
- **iPhone and iPad.** `ar/quickLook.js` writes a USDZ in metres (`utils/usdz.js`, shared with the USDZ download) and opens it through an off-screen `<a rel="ar" href="blob:…#allowsContentScaling=0">` holding an `<img>`. If Safari no longer counts the tap by the time the file is ready, the button becomes "Open in AR" and the next tap opens it.
- **Android.** `ar/session.js` starts `immersive-ar` with `hit-test` and a DOM overlay. It scales and moves the viewer's scene, not the model, and puts back the scene and the viewer's camera when the session ends. Chrome sends a `select` when the finger lifts and has that finger's hit test result (`requestHitTestSourceForTransientInput`, `generic-touchscreen`) only in the next frame, so a tap waits up to three frames for it, then falls back to the ring at the centre. The viewer is handed back on the task after `end`, once three.js has stopped presenting; a frame drawn before that would put the camera back at the phone.
- **Limits.** `ar/limits.js`: a warning past 250k triangles on iOS (1M on Android), and a refusal past 1M (3M). Scans and splats are off (`offTools.js`).
- **Light viewer.** `ViewerComponent` (public links, the Files preview) runs the same flow with its own renderer, scene, camera and model; see [the light viewer spec](superpowers/specs/2026-11-13-ar-light-viewer-design.md). The button is first in `.viewer-bottom-actions`, shown where `lightViewerOffersAr` says (a way, and not the embed page, whose frame would need `allow="xr-spatial-tracking"` from the site that frames it). The scale is `millimetresPerUnit` with the unit chosen for the file, read through the public file-settings route on a share; a press waits for that request. `renderFrame` is `drawFrame({ controls: false })`; on `end` the page's `requestAnimationFrame` loop restarts if the renderer is still the session's. No toast reaches a share page, so `notify` writes to two live lines above the buttons (`role="status"`, `role="alert"`).

## VR

The Enter VR button shows where `navigator.xr.isSessionSupported('immersive-vr')` says so (`useWebXR.checkSupport`).

- **Its own chunk.** Starting and leaving a session are in `xr/vrSession.js`. `checkSupport` imports it once the browser says it can show VR, and sets `isSupported`, which shows the button, only after that, so a click calls `requestSession` at once: a load after the click could outlast the click's permission to start a session. If the load fails, the button still shows and Enter VR tries it again. The viewer sends `vrSupportChanged` when `isSupported` changes: the page reads the viewer's flags once after the model loads, which can be before the chunk has.
- **The frames.** `startVrSession` sets the renderer's loop before three.js takes the session, and the loop draws only while presenting, so three.js's own `sessionstart` handler stops the loop it runs on the page's frames. On the renderer's `sessionend`, which three.js sends after it has stopped presenting and restarted that page loop, the loop is cleared and the viewer's `onEnd` fits the canvas to its container again (three.js puts back the size it had when VR started, so a window resized meanwhile would not fit) and restarts its own `requestAnimationFrame` loop, once. Leaving the loop set made three.js call `animate` on the page's frames, and `animate` asks for a frame itself outside VR, so a new chain started on every frame.
- **The person is put in the scene, not the scene round them.** A headset works in metres and the scene in the file's units. `xr/vrView.js` runs before the viewer draws each frame of the headset and carries three.js's eye cameras (`renderer.xr.getCamera()`) from metres to the place and units of the scene (`carry` in `xr/vrPlace.js`): the eyes' positions are multiplied by scene units per metre, their rotations kept, and element 14 of their projections multiplied by the same, so the space the shaders work in is in scene units too. The scene is not scaled or moved, unlike in View in AR, so the cross-section's planes and the tools that run on every frame stay right. The camera's `near` and `far` are lent to three.js in metres while a frame is drawn, and are the viewer's own between frames.
- **Size and place** (`placeModel`). Real size from 5 cm to 30 m. A smaller model is shown at the largest of 10:1, 20:1, 50:1 … that keeps it within 50 cm, a larger one at the largest of 1:20, 1:50, 1:100 … that keeps it within 2 m. Up to 50 cm as shown it stands 90 cm up and 70 cm away; anything larger stands on the floor. At table height the viewer's grid and axes are left out of the frame when they would reach the person (`reachesPerson`): their size is a number of units, so under a small model in metres they are 10 m wide. It is in front of the head on the first frame with a pose, again on the first one with the session `visible` if it started otherwise (the headset not yet on), again after the headset is recentred (the reference space's `reset`), and once a model still loading when VR started is in.
- **Controllers** (`xr/vrControllers.js`). Read from `session.inputSources` on each frame, by the `xr-standard` mapping: the left stick walks, the right one turns by 30°, one controller alone does both, and button 5 (B or Y) ends the session. A touchpad counts while it is pressed. Hands, and controllers without that button, leave through the headset's own menu. The sign to the left (`xr/vrSign.js`), the only thing added to the scene, says the scale and what the controllers in hand do; its shader has no clipping, so an open cross-section leaves it whole.
- **The camera.** three.js copies the headset's pose onto the viewer's camera on every frame, and when the session ends it puts back only a perspective camera's fov and zoom. The camera's position, rotation, scale, fov and zoom are kept at the start and put back before `onEnd`, so the view after VR is the one before it.
- **A start that fails.** It is told in a toast titled "Enter VR". A refusal (`NotAllowedError`, `SecurityError`) asks to check that the site may use the headset. Anything else asks to check that the headset is connected: `NotSupportedError` (no headset to start), a renderer that cannot take the session, or a session that ends while three.js is taking it, after which `isPresenting` is set back to false. A second click while a start is pending joins it. The button follows the session however it ends (`vrStateChanged`).

## Link Previews

Links to a model show as a card in apps that draw link previews. The design is in [the link previews spec](superpowers/specs/2026-11-13-link-previews-design.md).

- **Provider.** `Reference/ModelReferenceProvider` is an `ADiscoverableReferenceProvider`, `ISearchableReferenceProvider` and `IPublicReferenceProvider`. It claims the app's viewer links (`/apps/threedviewer/f/{id}`, with or without `index.php`, under the instance's web root, with a view-link query or not) and leaves Files links to core's provider. It resolves the id in the reader's own user folder, and anything that isn't a readable model file resolves to nothing.
- **Share links.** It also claims share links (`/s/{token}`, with or without `index.php`, a token of 1 to 32 letters, digits and `-`, then nothing or a query or fragment) when the token is a share `ShareFileService::findValidLinkShare` accepts (core's lookup also refuses link shares while link sharing is off) and the shared node is a model file; anything else is left to whichever provider had it, and so is a password share for anyone but a signed-in reader whose own files hold the model. The lookup runs once a request per token and reader, and anything it throws leaves the link unclaimed. A visitor who is not signed in waits out their address's brute-force delay before each lookup, and a token that is no share is a failed attempt (`threedviewerShareLinkCard`), a budget of its own beside the share page's; someone signed in may look up 10 tokens that are no share an hour (`ILimiter`, per account), after which their lookups stop until the hour is out (the end is kept in their preferences, `share_link_refused_until`, so it holds on every server of a cluster), and nothing counts against their address, so the dead share links on pages they read slow no one. A share link resolves for anyone, signed in or not (`resolveReferencePublic`, always as nobody, so the owner's card is never the public one). Its card links to the share link, leaves the file id out, and takes its thumbnail from `files_sharing.PublicPreview.getPreview`, and none when the share forbids downloads; a password share's card is the reader's own file's. Viewer links resolve to nothing on public pages. See [the share link cards spec](superpowers/specs/2026-12-06-share-link-cards-design.md).
- **Cache.** The prefix is the file id, as core's Files provider uses it, so what core clears on delete, rename and share clears these cards too. The key is the reader plus the link; for a share link, also the share's password hash and whether it allows downloads, since core does not clear cards when a share changes. On a public page the reader is "public" and the language the card is worded in. The cards are also cleared when the model is written and when its thumbnail is stored (`ModelCards::forget`), by the browser or by the server.
- **Picture.** Nextcloud's preview of the file, or the share's own. A model with no stored thumbnail that the server may make one for (`ServerThumbnails::mayMake`) has it too: the card's request is what makes the picture, not resolving the link, which would hold up a chat for as long as the drawing takes. The widget draws its cube when none comes. `imageUrl`, which apps with a preview of their own show, is set only once a thumbnail is stored.
- **Card.** `src/reference.js` builds `js/threedviewer-reference.mjs`, a plain-DOM widget loaded by a `RenderReferenceEvent` listener. It has its own budgets: 4500 B raw for the script, and 2800 B raw for the stylesheet, which uses Nextcloud's CSS variables and draws no frame, since `NcReferenceWidget` draws one.
- **Smart Picker.** "3D models" searches the reader's model files by name through `ModelSearchProvider`, which is not listed in the unified search bar.

## The Files Sidebar Tab

A "3D" tab in the Files app's right sidebar shows what a model measures: format, size in the file's own unit, triangles, vertices, parts, materials, textures, a scan's points, a splat's splats, a toolpath's layers and print time, surface area and volume, how many notes it has and an Open in 3D Viewer button. The numbers are measured in the browser, wherever a model is loaded anyway, and kept per file version.

**Registering the tab.** The two sidebars Nextcloud has take a tab differently, and one script, `src/files-sidebar.js` (entry `files-sidebar`, `js/threedviewer-files-sidebar.mjs`), serves both. `LoadSidebarListener` adds it as an init script (and its stylesheet) on `OCA\Files\Event\LoadSidebar`, the event the Files app dispatches wherever the sidebar renders; the Files app's own Versions tab loads the same way. It registers at `DOMContentLoaded`, when the legacy sidebar exists:

| Server | Sidebar | Registration |
|---|---|---|
| 31, 32 | Vue 2 `OCA.Files.Sidebar` | `registerTab(new OCA.Files.Sidebar.Tab({ id, name, iconSvg, mount(el, fileInfo), update, setIsActive, destroy, enabled }))`; the tab is mounted into an element by `stats/legacyMount.js` (a Vue 3 app of its own). `setIsActive` can arrive before the tab's code has loaded, so the entry remembers it |
| 33, 34, 35 | Vue 3, tabs are web components (`@nextcloud/files` 4.x `registerSidebarTab`) | `{ id, displayName, iconSvgInline, order, tagName, enabled({ node }), onInit }`; `onInit` defines the element (`stats/tabElement.js`, `defineCustomElement(..., { shadowRoot: false })`, as the Versions tab does), and the sidebar sets `node`, `folder`, `view` and `active` on it |

The entry takes the legacy path when `OCA.Files.Sidebar` has `registerTab` and `Tab`, and the web-component path otherwise. It does not import `registerSidebarTab` from `@nextcloud/files`: the package puts about 139 KB (with Node polyfills for one of its dependencies) into a script every Files page loads, and the function only writes the tab to a registry the library keeps on `window` (`window._nc_files_scope.v4_0.filesSidebarTabs`), which `stats/registerSidebarTab.js` writes to. `tests/unit/stats/registerSidebarTab.test.js` reads the tab back through the real library, so it fails if the library moves its registry. The tab is enabled for a file whose extension is a model format and only for a signed-in user, so a public share page, which has no session for the routes, shows no tab. Budgets: the entry is 5.9 KB raw (3 KB of it the app's icon, `stats/tabIcon.js`, in `currentColor`), the tab's chunk 12.7 KB (`scripts/check-bundle-size.mjs`).

**What was read to decide this** (server branches `stable31` to `stable35`): in 31 and 32 `apps/files/src/sidebar.ts` creates `OCA.Files.Sidebar` and `apps/files/src/views/Sidebar.vue` mounts each enabled tab with `tab.mount(el, fileInfo, context)`; from 33 `apps/files/src/store/sidebar.ts` lists `getSidebarTabs()` of `@nextcloud/files` and `FilesSidebarTab.vue` renders the tab's `tagName`, after `onInit`. The CI workflow (`test-e2e-nextcloud.yml`) runs one server, the newest the app supports (`branches-max` from `info.xml`), so the web-component path is the one run against a real server there; the legacy path is covered by `tests/unit/stats/filesSidebarEntry.test.js` and by reading the server code above.

**The tab.** `components/sidebar/ModelStatsTab.vue` (props: `fileId`, `name`, `dir`, `active`, and from the sidebar of 33 and later `node`, `folder` and `view`, for opening the model in Nextcloud 36's viewer). It does nothing until it is the tab showing (the legacy sidebar mounts every tab of a file), then `stats/loadTabState.js` decides: `GET /api/stats/{fileId}` and, when the version has numbers, show them; otherwise measure in the browser (`stats/measureModel.js`), show the result and, when the user can edit the file, store it. Someone who can only read the file sees the same numbers, measured in their own browser each time, and stores nothing. Nor is anything stored of a model measured with files that others may not see (`companions`, see [which named files may show](#thumbnail-generation-system)). A file that changed meanwhile is measured again, once. Phases: `ready`, `idle` (a `.nc` or `.g` file waits for "Measure this file", since other programs use those extensions), `too-large`, `failed`, `unavailable`. Colours come from the design-system tokens, which the tab's entry points import because the Files page does not load them. "Open in 3D Viewer" is a link to `/apps/threedviewer/f/{fileId}` that opens the viewer's modal when there is one (`viewer/sidebarOpen.js`: Nextcloud 36's Files action for the handler, which reports a viewer that fails to load itself, or the Viewer app's `OCA.Viewer.open` on 31-35, which goes to the link when it throws) (and the click carries no modifier key); the notes link goes to `?note=<first note id>` and always follows the link.

**Measuring in the browser.** `stats/extractStats.js` measures a loaded model and is plain (no Vue, no DOM) because the thumbnail worker runs it: size from the bounding box, divided by the loader's own rescale (`viewerScale`) so it is the file's numbers; triangles, vertices, parts, materials and textures with the functions the statistics panel uses (`utils/modelMeasures.js`, moved out of `useModelStats`); surface area and volume (`computeMeshStats`) up to 2 million triangles, where the volume is left out for a mesh found open and flagged `watertight: null` when it could not be checked (an STL has no shared vertices); the unit from `millimetresPerFileUnit` and whether the format records it (`isUnitChangeable`); the direction of a scan or splat. It runs inside `withOwnDisplayState`, so Exploded view, the gizmo, a render mode's stand-in materials or a hidden G-code layer never change the numbers. It does not take a unit chosen for the file: the numbers are the file's own, and `stats/describeStats.js` reads the chosen unit and direction every time they are shown (a scan turned to another up swaps depth and height). Three places measure:

1. The background thumbnail worker: `renderInWorker` takes `measure: true` and `onStats`, and the worker (`thumbnail.worker.js`) measures before it draws; `backgroundQueue` asks for it when the status says `hasStats: false` and stores the numbers after the thumbnail, whether or not the thumbnail itself was stored (it only renders for files the user can edit, so it stores under the same rule). It only measures the files it renders: a model whose thumbnail exists is measured by the viewer or the tab, not by a new download.
2. The open viewer: `captureForCurrentVersion` stores the numbers when the status says the version has none and the user can edit the file, a splat included (its thumbnail the viewer leaves to the background worker).
3. The tab: for a version with no numbers, `measureInWorker` (a `statsOnly` worker job, which needs no WebGL), through `loadModelForBackground` and the user's thumbnail limits (`maxFileSizeMB`, `timeoutSeconds`, `folderBudgetMB`). Nothing is downloaded for a file over the size limit or larger than a whole allowance; a time-out, XML past the parser's limit or companions past the allowance say "too large to measure here". A load missing a companion the model declares is shown but not stored, as the thumbnail rule is, since the stored count would be wrong for good.

**Server.** One row per file in `threedviewer_model_stats` (`Version031400Date20261125000001`: `file_id` unique, `etag`, `stats` JSON text, `created_by`, `created_at`). The row names the ETag it was measured from; `ModelStatsService::get($fileId, $etag)` returns nothing for another version, and a newer version's write replaces the row, so the table holds one version per file. The first measurement of a version is kept (409 for a later one). `v` is raised when the browser measures differently (`STATS_VERSION` and `ModelStatsService::VERSION` together): a row of an earlier `v` reads as not measured, is left out of `measured()`, and is replaced by the next measurement. 2 joins corners by their place before it looks for open edges (`printCheck/closedMesh.js`, as Print check does), so a box or a STEP part, which a file stores with a corner per face, is closed and has a volume.

- `GET /api/stats/{fileId}` (`ModelStatsController::show`): for anyone who can read the model, `{ fileId, name, size, etag, canEdit, stats, companions, settings: {unit, up}, notes: {count, open, firstId} }`. `stats` is null when this version has none.
- `POST /api/stats/{fileId}` with `{ etag, stats }` (`store`): stored by someone who can edit the file, like a thumbnail (`NoteAccess::forUser(...)->canEdit`), because what is stored is shown to everyone who can open that version. 201 stored, 403 for someone who can only read (nothing is stored), 409 exists, 412 when the ETag is not the file's current one, 400 for what `ModelStatsService::normalize` does not accept, 413 over 8 KB, 404 for a file the user cannot read or a file that is not a model (the same answer for each). Rate limited to 120 requests a minute per user; the request token is required.
- What is stored is never the request: `normalize` accepts exactly the fields it names (`v`, `kind`, `size`, `unit`, `up`, the counts, `area`, `volume`, `watertight`, `layers`, `printSeconds`), type by type and within bounds (lengths up to 1e12, counts up to 1e12, a unit between 1e-6 and 1e9 mm), rejects any other key, and rebuilds the array; the stored JSON is checked again on read. Even an editor cannot store an absurd value or a large payload: every number is finite, non-negative and bounded, the first write for a version is kept, and the numbers are only ever drawn as numbers (`Intl.NumberFormat`), never as markup.
- Cleanup: `ModelStatsInvalidationListener` drops the row on `NodeWrittenEvent` and `NodeDeletedEvent` of a model file, `CleanupOrphanModelStats` (daily) drops rows whose file is gone from `filecache`, as `CleanupOrphanFileSettings` does. The same job takes such files out of the users' lists of models and deletes their thumbnails; `UserDeletedListener` deletes the list of a deleted account.
- `GET /api/thumbnails/status` gained `hasStats`, one query for all of up to 200 files (`ModelStatMapper::findEtags`).

**Tests.** `tests/unit/stats/*` (extraction, wording, the tab's states, the measuring limits, the entry for both sidebars, the registry), `tests/unit/Service/ModelStatsServiceTest.php` and `tests/unit/Controller/ModelStatsControllerTest.php` (validation, permissions, versions), `tests/integration/ModelStatsStoreTest.php` (the database, version keying, listener, orphan cleanup; SQLite, MySQL and PostgreSQL in CI), `tests/http/ModelStatsHttpTest.php` (real middleware: a stranger gets 404, a read-only recipient is refused and an editing one may store, the request token, WebDAV writes and deletes drop the row), `tests/playwright/thumbnail-worker.spec.ts` (every format is measured in a real worker), `tests/e2e-nextcloud/files-sidebar.spec.ts` (the tab in a real Files app).

## Note Notifications and Activity

Adding, changing and deleting shared notes now notifies people and is recorded in the Activity stream. The design is in [the notifications spec](superpowers/specs/2026-11-13-notes-notifications-design.md).

- **Publishing.** `Service/NoteChangePublisher` runs after a note is saved and can never fail the request: each channel and each recipient is in its own try/catch.
- **Who.** `Service/NoteRecipients`: the file's owner and earlier note authors are notified, minus the author and anyone `NoteAccess` no longer lets open the file. Stream entries go to the file's access list (`IShareHelper::getPathsForAccessList`). Past 500 users, an entry goes only to the owner and the author.
- **Bursts.** Notes by one author on one file, each within 10 minutes of the last, are one notification, worked out from the notes themselves (`NoteMapper::findRecentByAuthor`). The notification's object is the burst's first note.
- **Wording.** `Notification/Notifier` and `Activity/Provider` build every subject when it is read, in the reader's language, from stored ids and a count. A note's text is never stored with them. The link is `/apps/threedviewer/f/{fileId}?note={noteId}`, which `viewLink.js` reads as a view with that note in focus.
- **Settings.** The `Activity/Setting` is on for the stream and off for email by default. `Activity/Filter` adds the "3D Viewer" filter.

## Note Review

Notes carry a state and a thread, and can name people. The routes keep the notes' own rules: whoever `NoteAccess` says may edit the model may use every one of them, the rights are read from the file on every request, no route opts out of the CSRF check, and a user who cannot see the file gets 404.

- **Data.** `Version031400Date20261125000000` adds `state` (`open`|`resolved`, NOT NULL, default `open`, so existing notes are open without being touched), `resolved_by` and `resolved_at` to `threedviewer_notes`, and creates `threedviewer_note_replies` (`note_id`, `file_id`, `text`, `author_uid`, `created_at`, `updated_at`; indexes on `note_id`, which is how a thread is read, and `file_id`). Replies are a table of their own, not notes with a parent, so the note list, the 1000-note limit and "everyone who has written a note" stay what they were, and a client that predates this sees nothing new in `notes`. Reopening clears `resolved_by` and `resolved_at`; resolving does not touch `updated_at`, which belongs to the note's text.
- **Routes** (`NotesController`): `PATCH /api/notes/{fileId}/{noteId}/state` (`{state}`), `POST /api/notes/{fileId}/{noteId}/replies` (`{text}`), `PATCH` and `DELETE /api/notes/{fileId}/{noteId}/replies/{replyId}`, and `GET /api/notes/{fileId}/people?search=`. Notes come back with `state`, `resolvedBy`, `resolvedAt`, `mentions` (written id → display name) and `replies`. A viewer-only user gets 403 on every write and on the people search; resolving to the state a note already has changes and announces nothing. `PATCH /api/notes/{fileId}/{noteId}` takes `{payload, baseText}`: `baseText` is the text the edit started from, and when the note has another by then the answer is 409 with `code: note_changed` and the note as it is, and nothing is written; without it, as from an older viewer, the edit is saved. Reply text is 1 to 2000 characters, a thread holds 200 replies (409 past that), and a reply id from another thread or model is 404. Deleting a note deletes its replies in one transaction; `CleanupOrphanNotes` removes the replies of the notes it removes, and any a failed delete left behind (`NoteReplyMapper::deleteDangling`). A reply to a resolved note is allowed and leaves it resolved.
- **Mentions.** The stored text holds the id, in the form Nextcloud's rich text writes: `@alice`, or `@"alice smith"`. `Service/NoteMentions` reads it: an `@` not after a letter, digit or underscore (so an email address is not one), then a quoted id or a bare one of `[A-Za-z0-9_\-@.']`, with trailing punctuation given back until it names an account. An id counts only if the account exists, can open the file (`NoteAccess`) and is one the reader's people search finds (`NotePeople::matching`, the same `ISearch` the share dialog uses, so `shareapi_allow_share_dialog_user_enumeration`, `shareapi_restrict_user_enumeration_to_group`/`_to_phone` and `shareapi_only_share_with_group_members` apply); the reader is always resolved to themselves. Every other id stays plain text, identically for an account that does not exist and one that may not be shown, so a mention is not a way to enumerate users or learn who can open a file. A note's text is saved as it is typed, so for notes a bare id at the very end of the text is not yet a mention (`uids($text, settledOnly: true)`); a reply is sent whole. On an edit only the people the new text names and the old did not are told.
- **Who is told.** `NoteChangePublisher::added/changed/replied/replyChanged` find the mentioned accounts and `NoteNotificationPublisher::mentioned` tells those `NoteRecipients::forMention` allows: they can open the file now (`NoteAccess`), they are not the writer, and there are at most ten. For a new note, whoever is mentioned is left out of the regular "added a note" notification (`noteAdded(..., $except)`): the mention is the more specific news. A mention notification (`threedviewer_note_mention`, one per person per note, replaced by a newer mention) carries the actor, file and note ids and never text; `Notifier` words it and links `/f/{fileId}?note={noteId}`, and withdraws it when the reader can no longer open the file. Deleting a note dismisses both kinds. Resolving, reopening and replying are Activity events only (`note_resolved`, `note_reopened`, `note_replied`, filed under the same setting and filter as the others).
- **People to offer.** `Service/NotePeople` runs Nextcloud's collaborator search (`OCP\Collaboration\Collaborators\ISearch`, users only), so the administrator's user-enumeration rules apply as they do in the share dialog, then keeps only those who can open the file and are not the searcher.
- **Public links.** `PublicNotesController` serialises with no authors (`NotesService::serialize($note, false)`): state and `resolvedAt` are there, `resolvedBy` and every reply author are null, `mentions` is empty and every mention-shaped `@word` in a text becomes `@someone` without any lookup (so neither names nor which accounts or access exist can be told), and a link names nobody. It has no write route.
- **Notes in the light viewer.** It shows none, on a public link either: notes are often written for colleagues, so showing them needs a choice by whoever shares the model.
- **In the viewer.** `useSharedNotes` keeps each note's review data in `meta` (`state`, `resolvedBy`, `resolvedAt`, `replies`, `mentions`) and draws it from the server's answers. The panel hands out read-only views of the list, so what it passes back is mapped to the live entry before a change (`live()`). When another file is opened, `ThreeViewer` calls `leave()` before it loads the file: it moves the generation on, sends any text edit still waiting to the file it was typed on, clears both tools silently and turns adding off until the next file's list says who may. The last file's notes go at once, even when the next file cannot be opened, and a list or a failed save that answers for a file already left neither draws nor speaks. While a file's notes load, annotating is off (`setCanAdd(false)`) but Measure may still be on from the last file; a distance or angle taken then (or an annotation imported from JSON, which `canAdd` does not stop) is `local` until the list arrives, and is created once it says the person may edit, through the api, model root and model-space place recorded when it was taken. A resolved note's marker is hidden or, with "Show resolved", dimmed (`utils/noteReview.js`, `setMarkerLook` on both tools). The label in the scene shows names (`setLabelFormatter`). Resolve, reply and people search live in `noteReviewActions.js` and `notesReviewApi.js`, loaded on first use, and `NoteReviewBar`, `NoteThread` and `NoteMentionField` are async components, which keeps the app chunk's growth to about 7 KB. The mention field is a plain input or textarea: the person is shown as `@Display Name` and stored as `@id` (`utils/mentionText.js`). Nextcloud's own rich text field was tried first, and it pulls its emoji, Markdown and link-picker code into the shared `@nextcloud/vue` chunk that every page load fetches, which grew by 0.4 to 0.9 MB depending on how the chunks were cut.
- **Where a measurement lands.** `useMeasurement.handleClick` asks `snapToSurface` (`utils/surfaceSnap.js`) before it casts a ray: the nearest corner of a surface within 10 px of the click, or else the nearest edge within 6 px (16 and 10 for a finger). An edge is one whose faces meet at more than 35° or that has one face, a corner is where three of them meet or two turn by more than 35°, so the triangles a flat face or a cylinder is cut into are neither. One pass over each mesh whose bounding sphere the pointer is near keeps the triangles reaching into the few pixels round it (four planes, tested on the mesh's own numbers, about 10 ms for a million triangles), and `utils/surfacePatch.js` joins those alone; anything that hides a corner within reach is among them, so no second ray is cast. Over 6,000 triangles there, or a mesh with bones or shape keys, gives no snapping. Hidden parts and what the cross-section cuts away are left out. `utils/snapHover.js` asks for the marker (`previewSnap`) once a frame, or 120 ms after the pointer rests where the last look took over 8 ms; not for touch, a drag, or while a click is for something else. Shift gives the point itself. Notes use `raycastIntersection` and do not snap.
- **A diameter.** `roundAt` finds the round hole or shaft a click is on (`utils/roundFeature.js`), as no mesh says which of its triangles were a cylinder. An edge within reach is followed both ways while it bends by at most 46° a side and stays on one circle; failing that, the wall is: the triangle clicked and each neighbour it bends to give an axis and a circle, which are fitted again as the wall grows. Triangles are taken from a box round the click, twice as large each time until the whole feature is in it or it holds 60,000. `utils/circleFit.js` has the last word: at least four sides, 60° of arc and every corner within 0.2% of the radius, or the panel says nothing round is there. On a drawing the run of segments clicked goes to `curvesInRun`. It is kept as three points of the circle, the first two opposite each other, in a note type of its own (`diameter`) and under `diameters` in the JSON file, so a viewer from before diameters skips it. All three follow the part the first is on (`pointFollowers.track`, `like`), as a point opposite may lie a little off the surface. A diameter's centre is a point to snap to, as a corner is.
- **A note's place.** It is kept in model space, taken once when it is first saved or drawn from a stored note, and sent with every later save of its text or retry: the transform gizmo, Reset, Print check's "Lay on a face" and a scan's "Which way is up" move the model root, and the markers live under the scene. Each tool follows the root (`followModel`, `utils/rootFollower.js`): `ThreeViewer` calls `follow()` on both every frame, and each calls it itself before it adds an item, so every point, marker, leg and label moves by the root's change since it was placed (`now · before⁻¹`), a distance is read again from its moved points in place, and a note drawn through the root as it already is is not moved again. In Exploded view each point follows the part it is on instead (`utils/pointFollowers.js`): `useExplodedView` calls `onBeforeMove` before it moves the parts, and `followParts(explodedView.parts())` matches every point not yet on a part to the part whose surface it lies on, within 0.1% of the parts' size (`utils/closestPart.js`: boxes first, then that part's triangles). A point on no part as the parts are now is matched against the parts as they are together, and then moved onto its part where the part is: a stored note drawn while the parts are apart. A point on no part keeps following the root. Points stay in scene space, which saving, the JSON export, focusing and readings read. The place is still kept rather than taken again from the scene point, so a save never depends on the marker having caught up. `useMeasurement` recalculates readings for a new unit or scale in place, so each list entry stays the one `useSharedNotes` knows it by (`liveItems`, `itemApi`). A scan or splat with a saved up has its notes drawn only once that up is applied, as they were before markers followed the root: `ThreeViewer` passes the turn as `load(api, { ready })`, the list is asked for at once, and the notes are placed once both have settled (a failed turn still lets them be drawn).

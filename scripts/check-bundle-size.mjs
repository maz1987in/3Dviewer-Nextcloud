#!/usr/bin/env node
/**
 * Bundle size budget checker with historical tracking.
 * Scans ./js build output for key bundles and enforces raw + gzip thresholds.
 * Records historical size trends in bundle-sizes.json artifact.
 */
import { createGzip } from 'zlib';
import { promisify } from 'util';
import { pipeline } from 'stream';
import fs from 'fs';
import path from 'path';

const pipe = promisify(pipeline);

// Comprehensive budget thresholds (in bytes)
// Based on current build sizes with reasonable headroom for growth
const BUDGETS = [
  // Entry point. 5400 since the thumbnail worker's test hook: its dynamic import lists the
  // module's chunks for preloading, ~500 B the page never loads outside a test harness.
  // 5700 since the Files app's background thumbnails. Only filesPage.js, a small gate, is
  // imported from here; the rest is not loaded until a folder shows a model. The bytes are
  // its import and preload entries: filesPage, plus dependencyCache, thumbnailApi and
  // errors, which Rollup now splits out of the viewer's chunks because filesQueue.js
  // shares them. 5800 and 2100 since version comparison: the viewer chunk names one more
  // dependency in its preload list, which this file carries (+13 B raw at the time).
  // 5900 raw since the viewer's warnings are shown in Files and on public links (#377): the
  // share page loads the toasts with the first one, an import this file lists with its
  // preloads; with the skipped-files notice of #376 it came to 5,803 B, 1.8 KB gzip.
  // 6000 raw since .bgcode: one more MIME type for the Files viewer (+23 B, to 5,905 B).
  // 6100 raw since .dxf: two more MIME types (+34 B, to 6,0xx B).
  // 6200 raw since .scad: one more MIME type, to 6,115 B.
  // 6500 raw since Nextcloud 36's viewer: the MIME list and the Viewer app's registration
  // became modules shared with the viewer-init entry, which main imports (6,278 B).
  // 6900 raw since numbers and dates are written for the reader's region, and models are drawn
  // with their edges: three more chunks both viewers use, and their names in the list of chunks
  // to load ahead (6,739 B raw, 2,085 B gzip).
  // 7200 raw since the light viewer has tools: measuring, the cut and a switch are chunks both
  // viewers use, and the list has their names (7,072 B raw, 2,137 B gzip). App is 26 KB less.
  { pattern: /^threedviewer-main\.mjs$/, name: 'main', maxRaw: 7200, maxGzip: 2200 },
  // The embed page's entry: the token, one request, then the light viewer the share page
  // mounts. No more than main's, which does the same and more.
  { pattern: /^threedviewer-embed\.mjs$/, name: 'embed', maxRaw: 5800, maxGzip: 2100 },
  // The card for a link to a model, loaded on every page that can show link previews (Talk,
  // Text, Collectives, Files). Plain DOM and no imports: 2.9 KB raw / 1.3 KB gzip when
  // added. The budget is tight on purpose, so pulling in Vue, the l10n library or three.js
  // fails the build instead of landing on every chat page.
  { pattern: /^threedviewer-reference\.mjs$/, name: 'reference', maxRaw: 4500, maxGzip: 2000 },
  // The card's stylesheet: css/threedviewer-reference.css and every file it @imports,
  // counted together, since a page loads them all. Its own rules on Nextcloud's variables,
  // 2,482 B raw / 840 B gzip; it used to import the app's design system, 13.1 KB raw /
  // 2.8 KB gzip in all. The budget stops that coming back.
  { css: 'threedviewer-reference.css', name: 'reference-css', maxRaw: 2800, maxGzip: 1000 },
  // The "3D" tab's registration, an init script on every page that renders the Files sidebar
  // (LoadSidebarListener). It holds the tab's name, its icon (3 KB of path data, the app's
  // logo) and the two ways Nextcloud 31 to 35 take a tab; the tab itself is the chunk below.
  // 5.8 KB raw / 2.6 KB gzip when added. Importing `@nextcloud/files` for its
  // `registerSidebarTab` made this 139 KB, hence stats/registerSidebarTab.js.
  // 7500 raw since Nextcloud 36's viewer: no code of its own changed, but the list of chunk
  // names it carries for preloading grew with the new entry's chunks (7,154 B).
  { pattern: /^threedviewer-files-sidebar\.mjs$/, name: 'files-sidebar', maxRaw: 7500, maxGzip: 3000 },
  // The model handler of Nextcloud 36's viewer, an init script on every page of a 36 server
  // (ViewerInitListener; 31 to 35 never load it). Mostly @nextcloud/viewer/register itself,
  // which the handler cannot do without; the element and the viewer load when a model is
  // first opened. 24.1 KB raw / 6.6 KB gzip when added, and 14.3 KB gzip in all beyond
  // what main already loads on those pages, most of it @nextcloud/files' action registry.
  { pattern: /^threedviewer-viewer-init\.mjs$/, name: 'viewer-init', maxRaw: 26000, maxGzip: 7500 },
  // The tab itself (its component, the numbers' wording and the code that reads and stores
  // them), loaded when the sidebar first shows it. The code that measures a model that has no
  // numbers yet is a chunk of its own, loaded only then. 12.3 KB raw / 4.0 KB gzip when added.
  // 15000 since drawings, whose size has no depth and a note of its own (+530 B raw).
  // 15600 / 4800 since "Open in 3D Viewer" runs Nextcloud 36's viewer action
  // (viewer/sidebarOpen.js, +330 B raw): 15.2 KB raw / 4.7 KB gzip with it.
  { pattern: /^ModelStatsTab-.*\.chunk\.mjs$/, name: 'files-sidebar-tab', maxRaw: 15600, maxGzip: 4800 },
  // GLTF loader chunk (includes decoder worker pool tuning via setWorkerLimit, and specular-glossiness
  // materials). 7100 gzip since the Files viewer rebuilds a GLB with only its images as data: URIs
  // (#466): 21.7 KB raw / 6.8 KB gzip with it, which CI's gzip put just over 6800.
  { pattern: /^gltf-.*\.chunk\.mjs$/, name: 'gltf-loader', maxRaw: 22000, maxGzip: 7100 },
  // Main app component. Bumped 360 KB → 370 KB in v3.3.0 for the 9 new viewer-config
  // entries, and unchanged by the redesign: replacing every emoji control with a Material
  // Design icon left this chunk at 354.0 KB raw / 97.8 KB gzip against 353.6 / 98.0
  // before. Importing the icons as components would not have — ten of them cost 9.5 KB
  // raw and put this over on their own. They are path data in src/config/icon-paths.js
  // drawn by one component instead, which costs 3.4 KB for the same ten and lands the
  // emoji it replaces back on the credit side. Bumped again to 380 KB raw / 104 KB gzip
  // for shared annotations and measurements (useSharedNotes, the notes API client and the
  // panel's author/retry UI), which put it at 362.0 KB raw / 100.3 KB gzip. Gzip raised
  // to 108 KB for view links (reading, checking and applying a view, and copying links to
  // notes, bookmarks and public shares), which put it at 367.4 KB raw / 102.8 KB gzip
  // with the rest of that feature still to come. Raw raised to 384 KB for "Copy embed
  // code": the control and its helpers load as their own chunks, only while embedding is
  // on, but the panel's slot for it, the copy handler and the two chunks' preload entries
  // stay here, and put this at 381.7 KB raw / 104.3 KB gzip against 379.7 before. Raised
  // to 397 KB raw / 112.5 KB gzip, by the size of the chunk that moved in, for
  // @nextcloud/dialogs 8: its file picker uses the breadcrumbs and empty state
  // FileBrowser does, so the 12.8 KB raw / 4.4 KB gzip chunk they had of their own, which
  // this one imported and loaded with it every time, is now built into this one. The page
  // loads no more than before; the picker itself loads only when it opens. Raw raised to
  // 399 KB for the Parts panel: its state, its tree and the IFC properties reader are
  // three chunks of their own (usePartsTree, PartsTree, ifcProperties) that load when the
  // section is first opened, so what is left here is the section's slot in the panel, the
  // viewer's click and export hooks and two icons, 2.8 KB raw / 0.8 KB gzip.
  // Raised to 402 KB raw / 114 KB gzip for View in AR, which came in beside Parts: its
  // button, state, the check of which way the device has and the help entry stay here
  // (+3.2 KB raw / +1.0 KB gzip); the Quick Look file, the WebXR session, the size limits
  // and every message load as their own chunks when the button is pressed. With both, this
  // was 400.9 KB raw / 113.3 KB gzip.
  // Raised to 410 KB raw / 117 KB gzip for note review (resolving, replies, @mentions): the
  // filter, the thread, the mention field, the review calls and the routes they use are
  // chunks of their own (NoteReviewBar, NoteThread, NoteMentionField, noteReviewActions,
  // notesReviewApi), loaded when a notes panel opens or a note is resolved or replied to.
  // What stays here is what every model needs to draw its notes: each note's state and
  // thread as the server sent them, the marker of a resolved note, the names in a label,
  // and the slots for the three components. That took the chunk from 392.2 KB to 399.0 KB raw
  // (112.9 KB gzip), against the 392.6 KB / 111.3 KB the budget allowed before.
  // Raw raised to 413 KB for Compare's "Changes" (colouring what changed since an earlier
  // version): the measuring and colouring (useVersionChanges) and the key to the colours
  // (VersionChangesKey) are chunks of their own, loaded at the first click, and the
  // measuring itself runs in the print-check worker. What stays here is the button, the
  // loader, the watcher that clears the colours when the comparison changes, and the unit
  // the key's lengths are written in: 399.5 KB → 402.2 KB raw, 113.6 KB gzip.
  // Raw raised to 416 KB for hidden parts in view links and bookmarks: the numbering, the
  // runs and rebuilding the Parts panel's rows (utils/partsInView.js) load with the Parts
  // panel, and in the light viewer only for a link that hides something. What stays here is
  // reading and writing the parts in a link, loading the panel for a link that needs it, and
  // a bookmark's parts: 402.2 KB → 403.5 KB raw, 114.0 KB gzip.
  // Gzip raised to 118 KB for exporting only the parts showing: what leaves the hidden
  // parts out of a file (utils/shownForExport.js) and three's SkeletonUtils load when such
  // an export starts. What stays here is the switch and when it is offered, and the option
  // carried from the panel through the viewer, App and the slicer dialog to each of the six
  // formats: 403.6 KB → 406.1 KB raw, 114.1 KB → 115.1 KB gzip.
  // Raw raised to 416.5 KB for adding lists one item at a time (`pushAll`): the file
  // browser and its navigation failed on a folder or a year of more than about 120,000
  // models, whose spread push passed each as an argument. 152 B.
  // Raised to 420 KB raw, 119.2 KB gzip for comparing scans: an earlier version of a scan,
  // or one picked from the files, read as a Blob within the scan ceiling and stopped when
  // cancelled; its origin allowed for in Overlay; a ghost of points; the table's Points row;
  // and the scan compared turned with the open one. Turning the scan and its budget load
  // with the scan modules. 416.0 KB → 419.3 KB raw, 117.4 KB → 118.94 KB gzip.
  // Raised to 428 KB raw, 122 KB gzip for Align: its button, stopping and taking it away,
  // the panel's line, and the placing it gives Overlay and Changes. The sampling and the fit
  // load on first use and run in the print-check worker. 419.3 KB → 423.8 KB raw,
  // 118.9 KB → 120.2 KB gzip.
  // Raw raised to 431 KB for saving an alignment: the routes and asking for, laying, saving
  // and forgetting a pair's fit (alignmentsApi, useSavedAlignment) load with the first
  // comparison. What stays here is laying a fit from millimetres, the panel's Save and Forget,
  // and loading them: 416.3 KB → 418.7 KB raw, 118.2 KB → 118.8 KB gzip.
  // Gzip raised to 123 KB for exporting each chosen part to a file of its own: naming,
  // writing and zipping the set (eachPartExport.js) load when such an export starts. What
  // stays here is the switch and when it is offered, the option carried through App and the
  // viewer, the parts read with their labels, and the toasts for a set saved and a set that
  // stopped part-way: 419.0 KB → 420.0 KB raw, 118.9 KB → 119.2 KB gzip.
  // Raw raised to 435 KB for keeping the Changes sizes per pair compared: reading and writing
  // them in localStorage (changesSizes.js) and naming the pair (comparedPair.js, split out of
  // alignmentsApi so the fit's API still loads with the first comparison), read when a pair
  // is compared: 420.2 KB → 421.5 KB raw, 119.2 KB → 119.7 KB gzip.
  // Raw 435 KB → 440 KB, gzip 123 KB → 124.5 KB: a view link names the comparison in view and
  // opens it again (utils/linkedComparison.js and the viewer's steps, which must be in the
  // chunk that reads the link), on top of the fixes of #350: 421.5 KB → 424.9 KB raw,
  // 119.7 KB → 120.8 KB gzip.
  // Gzip 124.5 KB → 125 KB: a loose USD stage that names more files than the viewer fetches
  // says the rest were not loaded, apart from the files it could not find (skippedFiles and
  // utils/skippedFilesToast.js), on top of the reference-loop guard of #375:
  // 427.8 KB raw, 121.6 KB gzip, 0.1 KB over the old limit.
  // Gzip 125 KB → 126 KB: shared notes save a measurement taken while a file's notes load
  // (#402), and the annotations JSON file is written and read on the model (notesFileSpace.js,
  // useSharedNotes.placeOnModel): 428.9 KB raw, 122.1 KB gzip, 4 B over the old limit.
  // Raw 440 KB → 445 KB: annotations and measurements move with the model root
  // (utils/rootFollower.js and each tool's follow, which run every frame and so stay here):
  // 429.3 KB → 431.6 KB raw, 122.3 KB → 123.0 KB gzip.
  // Raw 445 KB → 450 KB, gzip 126 KB → 127.5 KB: annotations and measurements follow the part
  // they are on in Exploded view (utils/pointFollowers.js, utils/closestPart.js). Each point is
  // matched to its part as the parts are about to move, at once, so the matching cannot wait
  // for a chunk to load: 431.6 KB → 434.9 KB raw, 123.0 KB → 124.4 KB gzip.
  // Gzip 127.5 KB → 128.5 KB: the sample model and the rating prompt. Their cards, the saving
  // and the counting load on first use (components/ViewerNudges.vue); what stays is the hook
  // that counts a model opened and the file navigation's "Open a sample model", which shows
  // before anything else loads: 433.4 KB → 434.8 KB raw, 123.7 KB → 124.1 KB gzip here (CI's
  // gzip reads about 0.5 KB more, which left main 0.3 KB under the old line).
  // Raw 450 KB → 455 KB, gzip 128.5 KB → 130 KB: toolpath colours by type with their legend, and
  // the plate picker of a sliced 3MF, all in the tools panel and the viewer's load. The
  // types and what reads them are a chunk of their own (gcode/features.js): 435.4 KB → 438.9 KB
  // raw, 124.7 KB → 125.8 KB gzip on CI, 0.3 KB over the old limit. Node 26's gzip reads 0.5 KB less than CI's Node 22, so a build
  // that passes there can still fail on CI.
  // Raw 455 KB → 460 KB, gzip 130 KB → 131.5 KB: an OpenSCAD design's settings. Drawing it,
  // the panel's controls and the STL are chunks of their own; what stays here is the panel's
  // section, when to draw again (useScadDesign.js) and putting the new model in the old one's
  // place: 456.1 KB raw, 129.9 KB gzip here.
  // Raw 460 KB → 495 KB, gzip 131.5 KB → 144 KB for 3.28.0: snapping and diameters, the edges'
  // switch, keeping unsaved notes, Compare in either camera and unit, and the phone layout.
  // Walking, the edges and reading CAD files are chunks or workers of their own: 485.4 KB raw,
  // 140.4 KB gzip here.
  { pattern: /^App-.*\.chunk\.mjs$/, name: 'app', maxRaw: 495000, maxGzip: 144000 },
  { pattern: /^three-core-.*\.chunk\.mjs$/, name: 'three-core', maxRaw: 800000, maxGzip: 210000 }, // Three.js core
  // Three chunks are named index-<hash>: the main one, a ~280 KB one and a 250-byte one.
  // This used to separate them with /^index-[A-Z][a-z]/, written to exclude one specific
  // hash — which made the match depend on the shape of a content hash, so whether the
  // megabyte chunk was checked at all changed from build to build, and a build where the
  // 250-byte chunk matched instead would have passed without looking at it. `largest`
  // says what was meant. The gzip ceiling is raised from 285000, which the chunk was
  // 81 bytes over the first time this actually matched it.
  { pattern: /^index-.*\.chunk\.mjs$/, name: 'index', largest: true, maxRaw: 1080000, maxGzip: 295000 },
  { pattern: /^NcSelect-.*\.chunk\.mjs$/, name: 'nc-select', maxRaw: 1250000, maxGzip: 320000 }, // Nextcloud Select component
  // The print-check worker: the closed-model test and the wall-thickness check, with
  // three-mesh-bvh and the parts of three.js they use. Loaded only when someone opens Print
  // check. 142.1 KB raw / 41.3 KB gzip when added, budgeted at that plus 10%. 168000 and
  // 51000 since mesh repair: the mesh analysis and the repair itself (src/printCheck/mesh*.js)
  // run in this worker, 153.3 KB raw / 46.5 KB gzip with them. 172000 and 53000 for
  // Changes between two scans: its k-d tree and both-way measure (src/compare/pointTree.js,
  // cloudChanges.js) run here beside the mesh Changes, 164.8 KB raw / 50.9 KB gzip with them.
  // 180000 and 56500 for Align: its fit (src/compare/align.js, trimmed ICP from 170 starts
  // and Horn's method) runs here on the same k-d tree, 174.9 KB raw / 54.7 KB gzip with it.
  // 184000 raw once a scan's points left out as too far from a mesh are sent back to be drawn
  // grey (src/compare/versionChanges.js), 180,130 B raw / 55.9 KB gzip with them. 57000 gzip
  // once the SPDX headers of its 15 files are legal comments (`/*!`, from eslint-config 9.1),
  // which the minifier keeps: 1.6 KB raw, about 0.2 KB gzip, 56.6 KB gzip on CI.
  // 192000 and 60500 since meshes that make up one surface are found and mended as one part
  // (src/printCheck/partGroups.js), and faces two solids share no longer hide the holes and
  // the inside-out parts around them: 188.9 KB raw / 59.1 KB gzip with them.
  // 204000 and 65000 for Changes measured between a mesh's vertices and in both directions,
  // which cuts the faces finer to do it (src/compare/fineCut.js), and Align's last step, which
  // fits a round part to the other's surface (src/compare/alignSurface.js): 199,680 B raw /
  // 63.2 KB gzip with them.
  { pattern: /^print-check-worker-[\w-]+\.mjs$/, name: 'print-check-worker', maxRaw: 204000, maxGzip: 65000 },
  // The point-cloud worker's entry: it picks a reader for the file and sends the points
  // back. Each reader is a chunk of its own, loaded for its format only.
  { pattern: /^point-cloud-worker-[\w-]+\.mjs$/, name: 'point-cloud-worker', maxRaw: 40000, maxGzip: 14000 },
  // OpenSCAD's worker: its JavaScript, the ZIP reader and what turns its output into
  // triangles. 78 KB raw. OpenSCAD itself is openscad/*.wasm, not built here.
  { pattern: /^openscad-worker-[\w-]+\.mjs$/, name: 'openscad-worker', maxRaw: 90000, maxGzip: 32000 },
  // The CAD worker: OCCT's glue, the STEP product reader and what flattens a result into
  // typed arrays; no three.js. 76,180 B raw / 27,831 B gzip when added, plus 5 percent.
  { pattern: /^cad-worker-[\w-]+\.mjs$/, name: 'cad-worker', maxRaw: 80000, maxGzip: 29300 },
  // The worker that finds a model's edges: src/edges/featureEdges.js and what it welds
  // vertices with, and nothing of three.js.
  { pattern: /^edges-worker-[\w-]+\.mjs$/, name: 'edges-worker', maxRaw: 6000, maxGzip: 3000 },
  // Spark (@sparkjsdev/spark 2.4.0), the Gaussian splat renderer, with its WebAssembly and
  // workers inlined. Loaded only when a splat opens, and by the thumbnail worker for one.
  // 2,698,993 B raw / 950,652 B gzip (page) and 2,672,666 / 944,150 (worker) when added,
  // budgeted at that plus 5 percent.
  { pattern: /^spark-[\w-]+\.chunk\.mjs$/, name: 'spark', maxRaw: 2834000, maxGzip: 999000 },
  { pattern: /^thumbnail-worker-spark\.module-[\w-]+\.chunk\.mjs$/, name: 'thumbnail-worker-spark', maxRaw: 2807000, maxGzip: 992000 },
  // LibreDWG's glue (@mlightcad/libredwg-web 0.9.16), which turns a DWG into DXF; its 7.9 MB
  // of WebAssembly is served from libredwg/ and not counted here. Loaded only when a DWG
  // opens, and by the thumbnail worker for one. 66,091 B raw / 22,670 B gzip (page) and
  // 66,150 / 22,686 (worker) when added, budgeted at that plus 5 percent.
  { pattern: /^libredwg-[\w-]+\.chunk\.mjs$/, name: 'libredwg', maxRaw: 69400, maxGzip: 23800 },
  { pattern: /^thumbnail-worker-libredwg-[\w-]+\.chunk\.mjs$/, name: 'thumbnail-worker-libredwg', maxRaw: 69500, maxGzip: 23800 },
];

const buildDir = path.resolve(process.cwd(), 'js');
const cssDir = path.resolve(process.cwd(), 'css');

/**
 * A CSS entry and every file it pulls in with `@import './file.css'`, as the browser loads
 * them: the entry vite writes is only a list of imports of the real chunks.
 */
function cssWithImports(file, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  const full = path.join(cssDir, file);
  const content = fs.readFileSync(full);
  const imports = [...content.toString('utf8').matchAll(/@import\s+(?:url\()?['"]\.\/([^'"]+)['"]/g)].map(m => m[1]);
  return [content, ...imports.flatMap(f => cssWithImports(f, seen))];
}
const historyFile = path.resolve(process.cwd(), 'bundle-sizes.json');

if (!fs.existsSync(buildDir)) {
  console.error('[size-check] build dir not found:', buildDir);
  process.exit(1);
}

async function gzipSizeSync(buf) {
  return await new Promise((resolve, reject) => {
    try {
      const gz = createGzip();
      const chunks = [];
      gz.on('data', c => chunks.push(c));
      gz.on('end', () => resolve(Buffer.concat(chunks).length));
      gz.on('error', reject);
      gz.end(buf);
    } catch (e) { reject(e); }
  });
}

function loadHistory() {
  if (!fs.existsSync(historyFile)) {
    return { entries: [], lastUpdated: null };
  }
  try {
    const content = fs.readFileSync(historyFile, 'utf8');
    return JSON.parse(content);
  } catch (e) {
    console.warn('[size-check] Failed to load history, starting fresh:', e.message);
    return { entries: [], lastUpdated: null };
  }
}

function saveHistory(history, currentSizes) {
  const entry = {
    timestamp: new Date().toISOString(),
    commit: process.env.GITHUB_SHA || 'local',
    sizes: currentSizes,
  };
  
  history.entries.push(entry);
  history.lastUpdated = entry.timestamp;
  
  // Keep last 50 entries
  if (history.entries.length > 50) {
    history.entries = history.entries.slice(-50);
  }
  
  try {
    fs.writeFileSync(historyFile, JSON.stringify(history, null, 2) + '\n');
    console.log(`[size-check] History saved to ${path.basename(historyFile)}`);
  } catch (e) {
    console.warn('[size-check] Failed to save history:', e.message);
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function run() {
  const files = fs.readdirSync(buildDir).filter(f => f.endsWith('.mjs'));
  const history = loadHistory();
  const currentSizes = {};
  let failed = false;
  const results = [];
  
  // Check all budgets
  for (const budget of BUDGETS) {
    if (budget.css) {
      // A named stylesheet the build must produce: missing is a failure, not a skip
      const parts = fs.existsSync(path.join(cssDir, budget.css)) ? cssWithImports(budget.css) : null;
      const raw = parts ? parts.reduce((sum, b) => sum + b.length, 0) : Infinity;
      const gzip = parts ? await gzipSizeSync(Buffer.concat(parts)) : Infinity;
      const result = { file: budget.css, name: budget.name, raw, gzip, maxRaw: budget.maxRaw, maxGzip: budget.maxGzip, passed: raw <= budget.maxRaw && gzip <= budget.maxGzip };
      results.push(result);
      if (!result.passed) {
        failed = true;
        console.error(`[size-check] FAIL css/${budget.css} (${budget.name}) ` + (parts
          ? `raw: ${formatBytes(raw)} (max ${formatBytes(budget.maxRaw)}), gzip: ${formatBytes(gzip)} (max ${formatBytes(budget.maxGzip)}), from ${parts.length} file(s)`
          : 'not built'));
      } else {
        currentSizes[budget.name] = { raw, gzip };
        console.log(`[size-check] OK   css/${budget.css} (${budget.name}) raw=${formatBytes(raw)} gzip=${formatBytes(gzip)}, ${parts.length} file(s)`);
      }
      continue;
    }
    let matched = files.filter(f => budget.pattern.test(f));
    if (matched.length === 0) continue;

    // A budget for "the big one" among several chunks sharing a prefix. Without this the
    // loop below checks every match and records only the last into currentSizes, so the
    // history and the trend report describe whichever file the filesystem listed last.
    if (budget.largest) {
      matched = [matched.reduce((a, b) =>
        fs.statSync(path.join(buildDir, a)).size >= fs.statSync(path.join(buildDir, b)).size ? a : b
      )];
    }

    for (const file of matched) {
      const full = path.join(buildDir, file);
      const raw = fs.statSync(full).size;
      const gzip = await gzipSizeSync(fs.readFileSync(full));
      
      const result = {
        file,
        name: budget.name,
        raw,
        gzip,
        maxRaw: budget.maxRaw,
        maxGzip: budget.maxGzip,
        passed: raw <= budget.maxRaw && gzip <= budget.maxGzip,
      };
      
      results.push(result);
      currentSizes[budget.name] = { raw, gzip };
      
      if (!result.passed) {
        failed = true;
        console.error(
          `[size-check] FAIL ${file} (${budget.name})\n` +
          `  raw: ${formatBytes(raw)} > ${formatBytes(budget.maxRaw)}\n` +
          `  gzip: ${formatBytes(gzip)} > ${formatBytes(budget.maxGzip)}`
        );
      } else {
        console.log(
          `[size-check] OK   ${file} (${budget.name}) ` +
          `raw=${formatBytes(raw)} gzip=${formatBytes(gzip)}`
        );
      }
    }
  }
  
  // Save history
  if (Object.keys(currentSizes).length > 0) {
    saveHistory(history, currentSizes);
  }
  
  // Report summary
  const passed = results.filter(r => r.passed).length;
  const total = results.length;
  
  if (failed) {
    console.error('\n[size-check] ❌ Bundle budget exceeded!');
    console.error(`[size-check] ${total - passed}/${total} bundles failed budget checks.`);
    console.error('[size-check] Adjust code or update thresholds consciously.');
    
    const skip = process.env.SKIP_SIZE_CHECK === '1';
    const soft = process.env.SIZE_CHECK_SOFT === '1';
    const ci = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
    
    if (skip) {
      console.warn('[size-check] SKIP_SIZE_CHECK=1 set, not failing build.');
      return;
    }
    if (soft && !ci) {
      console.warn('[size-check] SIZE_CHECK_SOFT=1 (non-CI), not failing build.');
      return;
    }
    
    // Show trend if available
    if (history.entries.length > 1) {
      const prev = history.entries[history.entries.length - 2];
      console.error('\n[size-check] Size trend (vs previous):');
      for (const [name, sizes] of Object.entries(currentSizes)) {
        const prevSizes = prev.sizes[name];
        if (prevSizes) {
          const rawDiff = sizes.raw - prevSizes.raw;
          const gzipDiff = sizes.gzip - prevSizes.gzip;
          const rawSign = rawDiff > 0 ? '+' : '';
          const gzipSign = gzipDiff > 0 ? '+' : '';
          console.error(
            `  ${name}: raw ${rawSign}${formatBytes(rawDiff)}, ` +
            `gzip ${gzipSign}${formatBytes(gzipDiff)}`
          );
        }
      }
    }
    
    process.exit(2);
  } else {
    console.log(`\n[size-check] ✅ All ${total} checked bundles within budget.`);
    
    // Show trend if available
    if (history.entries.length > 1) {
      const prev = history.entries[history.entries.length - 2];
      console.log('\n[size-check] Size trend (vs previous):');
      for (const [name, sizes] of Object.entries(currentSizes)) {
        const prevSizes = prev.sizes[name];
        if (prevSizes) {
          const rawDiff = sizes.raw - prevSizes.raw;
          const gzipDiff = sizes.gzip - prevSizes.gzip;
          const rawSign = rawDiff > 0 ? '+' : '';
          const gzipSign = gzipDiff > 0 ? '+' : '';
          console.log(
            `  ${name}: raw ${rawSign}${formatBytes(rawDiff)}, ` +
            `gzip ${gzipSign}${formatBytes(gzipDiff)}`
          );
        }
      }
    }
  }
}

run().catch(err => {
  console.error('[size-check] error', err);
  process.exit(1);
});

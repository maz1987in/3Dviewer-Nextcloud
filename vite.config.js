import { fileURLToPath } from "node:url";
import { createAppConfig } from "@nextcloud/vite-config";
import { occtNoEval } from "./scripts/occt-no-eval.mjs";
import { libredwgNoEval } from "./scripts/libredwg-no-eval.mjs";

// The workers that bundle no loader with emscripten glue to rewrite: print check, point clouds, OpenSCAD, edges
const NO_GLUE_WORKERS = /[\\/]src[\\/](printCheck[\\/]printCheck|pointclouds[\\/]pointCloud|openscad[\\/]scad|edges[\\/]edges)\.worker\.js$/;
// And the CAD worker, which bundles OCCT's glue but not LibreDWG's
const NO_DWG_WORKERS = /[\\/]src[\\/](printCheck[\\/]printCheck|pointclouds[\\/]pointCloud|openscad[\\/]scad|edges[\\/]edges|cad[\\/]cad)\.worker\.js$/;

// Every file of a worker's bundle (see `worker` below): the background thumbnail worker's,
// the print-check worker's, the point-cloud worker's, OpenSCAD's, the CAD worker's and the one that finds edges
const WORKER_FILE = /^js\/(thumbnail|print-check|point-cloud|openscad|cad|edges)-worker-/;

// Which worker a bundle file belongs to: the file holding the print-check or point-cloud
// worker's entry is that worker's, and every other worker file keeps the thumbnail worker's
// names (the G-code loader the thumbnail worker bundles imports from src/printCheck/ too,
// and its scan loaders read with the same readers the point-cloud worker does)
const holds = (chunk, file) => [chunk.facadeModuleId, ...(chunk.moduleIds || [])].some((id) => id && id.endsWith(file));
const workerPrefix = (chunk) => (
  holds(chunk, '/src/printCheck/printCheck.worker.js')
    ? 'print-check-worker'
    : holds(chunk, '/src/pointclouds/pointCloud.worker.js')
      ? 'point-cloud-worker'
      : holds(chunk, '/src/openscad/scad.worker.js')
        ? 'openscad-worker'
        : holds(chunk, '/src/cad/cad.worker.js')
          ? 'cad-worker'
          : holds(chunk, '/src/edges/edges.worker.js') ? 'edges-worker' : 'thumbnail-worker'
);

const appConfig = createAppConfig(
  {
    main: 'src/main.js',
    'settings-personal': 'src/settings-personal.js',
    'settings-admin': 'src/settings-admin.js',
    embed: 'src/embed.js',
    // The card for a link to a model, loaded where apps render link previews (no three.js)
    reference: 'src/reference.js',
    // The "3D" tab of the Files sidebar: its registration, loaded as an init script where the
    // Files app asks for sidebar scripts. The tab itself is a dynamic import (see the entry)
    'files-sidebar': 'src/files-sidebar.js',
    // The model handler of Nextcloud 36's viewer, which replaced the Viewer app: an init
    // script on every page (see ViewerInitListener). Nextcloud 31-35 register from main.
    'viewer-init': 'src/viewer-init.js',
  },
  {
    createEmptyCSSEntryPoints: true,
    extractLicenseInformation: true,
    thirdPartyLicense: false,
    inlineCSS: false,
    // Replaces @nextcloud/vite-config's default, so it repeats `protocolImports`.
    // `crypto` is left unpolyfilled: its only importer is the OCCT glue, which calls
    // `require("crypto")` inside a Node-only branch, and the polyfill (crypto-browserify,
    // bn.js, elliptic, asn1.js, readable-stream...) was most of the occt-runtime chunk.
    nodePolyfills: {
      protocolImports: true,
      exclude: ['crypto'],
    },
    // Decoder assets are now copied by scripts/copy-decoders.mjs via prebuild script
    config: {
      resolve: {
        alias: {
          // LibreDWG's bare emscripten glue (src/drawings/libredwg.js). The package exports only
          // its own wrapper, which turns a drawing into objects the app would not use.
          "@mlightcad/libredwg-web/wasm/libredwg-web.js": fileURLToPath(new URL("./node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.js", import.meta.url)),
        },
      },
      // The OCCT glue compiles its bindings with `new Function`, which Nextcloud's CSP
      // blocks; rewrite it to closures as it is bundled (#169).
      // LibreDWG's glue (DWG drawings) is the same kind of build, and gets the same repair.
      plugins: [occtNoEval(), libredwgNoEval()],
      // The background thumbnail worker (src/thumbnails/thumbnail.worker.js), the
      // print-check worker (src/printCheck/printCheck.worker.js), the point-cloud worker
      // (src/pointclouds/pointCloud.worker.js), OpenSCAD's (src/openscad/scad.worker.js), the
      // CAD worker (src/cad/cad.worker.js) and the one that finds a model's edges
      // (src/edges/edges.worker.js) are each bundled on their own, with none of the main build's plugins or output names. It is a module
      // worker, because the loader registry code-splits, and its files go under js/ like
      // every other chunk. The OCCT glue it bundles needs the same rewrite as above.
      worker: {
        format: 'es',
        // Only the thumbnail worker bundles the OCCT and DWG loaders, and the CAD worker OCCT's
        // glue, so the others have none to rewrite
        plugins: () => [occtNoEval({ exemptEntry: NO_GLUE_WORKERS }), libredwgNoEval({ exemptEntry: NO_DWG_WORKERS })],
        rollupOptions: {
          output: {
            entryFileNames: (chunk) => `js/${workerPrefix(chunk)}-[hash].mjs`,
            chunkFileNames: (chunk) => `js/${workerPrefix(chunk)}-[name]-[hash].chunk.mjs`,
            assetFileNames: 'dist/[name]-[hash][extname]',
          },
        },
      },
      build: {
        target: 'es2022', // Support top-level await
        chunkSizeWarningLimit: 600, // Increase limit to 600kB (gzipped sizes are reasonable)
        esbuild: {
          target: 'es2022' // Override esbuild target specifically
        },
        rollupOptions: {
          output: {
            manualChunks: {
              // Three.js core (large but commonly used)
              'three-core': ['three'],

              // Spark, the Gaussian splat renderer: loaded only when a splat opens
              spark: ['@sparkjsdev/spark'],
              
              // Three.js loaders (split by type for better caching)
              'three-loaders': [
                'three/examples/jsm/loaders/GLTFLoader',
                'three/examples/jsm/loaders/DRACOLoader',
                'three/examples/jsm/loaders/KTX2Loader',
              ],
              
              // Three.js controls
              'three-controls': ['three/examples/jsm/controls/OrbitControls'],
              
              // Vue runtime (separate chunk)
              'vue-runtime': ['vue'],
              
              // Nextcloud Vue components (already split by default, but ensure separation)
              // Note: NcSelect is large but used sparingly, so it will lazy load
            }
          }
        }
      }
    }
  }
);

// @nextcloud/vite-config resolves every built URL in JS through `window.OC.filePath`, which
// a worker does not have: three's DRACO and KTX2 loaders build their decoder URLs at module
// load, so the worker would die importing them. Inside the worker's own files, resolve
// URLs relative to the importing chunk instead. All of it sits under js/ and dist/ of the
// app, so that holds wherever the app is served from (apps/ or custom_apps/).
export default async (env) => {
  const config = await appConfig(env);
  const renderBuiltUrl = config.experimental.renderBuiltUrl;
  config.experimental.renderBuiltUrl = (filename, context) => (
    WORKER_FILE.test(context.hostId) ? { relative: true } : renderBuiltUrl(filename, context)
  );
  return config;
};

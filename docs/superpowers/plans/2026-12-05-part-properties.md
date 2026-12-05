# Part Properties Beyond IFC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Choosing a part of a glTF/GLB, Rhino 3DM, dotbim or FreeCAD model in Parts shows what the file says about it, and FreeCAD parts are named by their labels.

**Architecture:** The glTF and FreeCAD loaders record raw per-node data in a `WeakMap` registry (`utils/fileProperties.js`); 3DM and dotbim data is already in `userData`. `utils/partProperties.js` (Parts chunk) turns a row into `{facts, sets}` of text when it is chosen, `usePartsTree` exposes it as `selection.file`, and `PartsTree.vue` draws it with the IFC markup.

**Tech Stack:** Vue 3, three.js (GLTFLoader, Rhino3dmLoader), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-part-properties-design.md`

## Global Constraints

- Nothing new in `userData`; registry is a `WeakMap` keyed by `Object3D`.
- Loaders store raw values only: no `@nextcloud/l10n` import in `fileProperties.js`, `gltf.js` or `fcstd.js` (the thumbnail worker runs them).
- Numbers to six significant figures (`Number(v.toPrecision(6))`); booleans "Yes"/"No"; values cut at 500 characters (ending "…"); at most 200 properties per part.
- FreeCAD units: Length/Distance → mm, Area → mm², Volume → mm³, Angle → °, Percent → %. Placement angle stored in radians, shown in degrees.
- FreeCAD skipped properties: status bit 3 or 26, `hide="1"`, and `Label`, `Label2` (→ Description fact), `Visibility`, `ExpressionEngine`, `Proxy`, `Shape`, `AddSubShape`, `SuppressedShape`, `Group`, `Origin`.
- Every string through `t('threedviewer', …)`; every value rendered as text (`{{ }}`), never `v-html`.
- FreeCAD XML is read only through `firstChild`/`nextSibling`/`nodeType`/`nodeName`/`getAttribute`/`getElementsByTagName` (the worker's DOMParser supports only these).

## Review Focus

- A glTF whose extras hold a deep or huge structure (a 10,000-item array, nested objects): shown cut, never freezing the panel. → Task 2 test "cuts long values and stops at 200 properties".
- A FreeCAD document whose `Document.xml` names no object for a body file (exported by another tool): body keeps the file name, no properties. → Task 3 test.
- A FreeCAD label with XML-escaped characters (`&amp;`, `<`): shown decoded, as text. → Task 3 test.
- Choosing a row, then hiding parts (revision bumps): properties are not re-formatted each time. → Task 4 test.
- A 3DM object whose `layerIndex` is out of range or whose root has no `layers`: no Layer fact, no throw. → Task 2 test.

---

### Task 1: Registry and glTF extras

**Files:**
- Create: `src/utils/fileProperties.js`
- Modify: `src/loaders/types/gltf.js` (after `parseModel` in `loadModel`)
- Test: `tests/unit/loaders/gltfExtras.test.js`

**Interfaces:**
- Produces: `setFileProperties(node: Object3D, data: object): void`, `fileProperties(node: Object3D): ?object`.
- Produces: glTF data shape `{ kind: 'gltf', node: ?object, mesh: ?object }` (raw extras objects by reference; `mesh` without `targetNames`, null when empty).
- Produces: `recordGltfExtras(gltf): void` exported from `gltf.js`'s helper (put it in `src/loaders/gltfExtras.js` so it is testable without the loader's decoders).

- [ ] Test: parse a glTF JSON with node extras `{ partNumber: 'B-12', torque: 4.5 }`, mesh extras `{ material: 'steel', targetNames: ['a'] }` and a node without extras, using three's `GLTFLoader.parse`; after `recordGltfExtras(gltf)`, the Bolt node maps to `{ kind: 'gltf', node: {partNumber, torque}, mesh: { material: 'steel' } }`, the plain node to `null`; a file without extras records nothing.
- [ ] Run `npx jest tests/unit/loaders/gltfExtras.test.js` — fails.
- [ ] Implement: traverse `gltf.scene`; `gltf.parser.associations.get(object)?.nodes` gives the node index; read `gltf.parser.json.nodes[i].extras` and `json.meshes[node.mesh]?.extras`; only plain non-empty objects count. Call it in `loadModel` right after `parseModel`.
- [ ] Run — passes. Commit `feat(parts): keep a glTF node's extras for the Parts panel`.

### Task 2: Formatting (`partProperties.js`)

**Files:**
- Create: `src/utils/partProperties.js`
- Test: `tests/unit/utils/partProperties.test.js`

**Interfaces:**
- Consumes: `fileProperties` (Task 1); FreeCAD data shape (Task 3): `{ kind: 'freecad', type: string, description: string, groups: [{ name: ?string, properties: [{ name, value }] }] }` where `value` is `{ text }`, `{ number, unit? }`, `{ bool }`, `{ list: string[] }`, `{ vector: [x,y,z], unit? }`, or `{ placement: { position: [x,y,z], angle: radians, axis: [x,y,z] } }`.
- Produces: `partPropertiesOf(record: PartRecord): ?{ facts: {name, value, mono?}[], sets: {name, properties: {name, value}[]}[] }` — null when the file says nothing.

- [ ] Tests (one `it` each):
  - glTF: node extras → set "Custom properties"; mesh extras → "Mesh custom properties"; a nested object value → its own set named by key; arrays of scalars joined ", "; deeper values as compact JSON; `null` and `''` left out; `true` → "Yes".
  - 3DM: mesh with `userData.objectType: 'Brep'`, `attributes: { layerIndex: 1, url: 'https://x', userStrings: [['Part', 'A1']], geometry: { userStrings: [['Mass', '2']] } }` under a root with `userData: { objectType: 'File3dm', layers: [{name:'0'}, { name: 'Walls', fullPath: 'Level 1::Walls' }] }` → facts Type "Brep", Layer "Level 1::Walls", Hyperlink "https://x"; sets "User text", "Geometry user text". Out-of-range `layerIndex` or no `layers` → no Layer fact.
  - dotbim: `userData.dotbim = { type: 'Plate', guid: 'g', info: { Name: 'P1' } }` → facts Type, GUID (mono); set "Info".
  - FreeCAD: `{ number: 40, unit: 'mm' }` → "40 mm"; placement `[10,0,5]`, angle π/2, axis `[0,0,1]` → "10, 0, 5 mm, turned 90° about 0, 0, 1"; zero angle → "10, 0, 5 mm"; group `null` → "Properties", named group keeps its name; description → fact "Description".
  - Innermost node of `record.chain` with data wins.
  - Cuts long values and stops at 200 properties (across sets).
  - A plain mesh → `null`.
- [ ] Run `npx jest tests/unit/utils/partProperties.test.js` — fails.
- [ ] Implement. Copy is: "Custom properties", "Mesh custom properties", "User text", "Geometry user text", "Info", "Properties", "Type", "Layer", "Hyperlink", "GUID", "Description", "Yes", "No", "{position} mm", "{position}, turned {angle}° about {axis}".
- [ ] Run — passes. Commit `feat(parts): describe a part from its glTF extras, Rhino user text, dotbim info or FreeCAD properties`.

### Task 3: FreeCAD labels and properties

**Files:**
- Modify: `src/loaders/types/fcstd.js`
- Test: `tests/unit/loaders/fcstdLoader.test.js` (new `describe('names and properties')`)

**Interfaces:**
- Consumes: `setFileProperties` (Task 1).
- Produces: body groups named by the owner's `Label`, and registered with the FreeCAD data shape from Task 2. Exported `describeShapeFiles(doc: Document): Map<string, {label: string, data: object}>`.

- [ ] Tests (extend the test file's `documentXml` helper to take `properties` XML per object):
  - A `Part::Box` labelled "Bracket" with Length 40 (`App::PropertyLength`), a `Bool`, a `String`, a `PropertyPlacement`, a hidden property (`status="8"`), `Visibility` and `Label2` "Main bracket" → group named "Bracket"; data type `Part::Box`, description "Main bracket", Properties holds Length `{number: 40, unit: 'mm'}`, the bool, the string and the placement (angle in radians as saved), nothing hidden.
  - An added property (`group="Base" hide="0"`) goes in group "Base"; `hide="1"` is left out.
  - A `Link` shows the target's label; a custom enumeration shows its name; a built-in enumeration and a `LinkList` are left out.
  - PART_DESIGN fixture: the drawn "pocket result" body is named after the Body's label, with the Body's type.
  - `Document.xml` `<Document/>` keeps `PartShape` names (existing test) and registers nothing.
  - A label `A &amp; B` reads as `A & B`.
  - Same names with `WorkerDOMParser`.
- [ ] Run `npx jest tests/unit/loaders/fcstdLoader.test.js` — new tests fail.
- [ ] Implement: parse `Document.xml` and `GuiDocument.xml` once in `loadModel`; `visibleShapeEntries(entries)` stays exported as a wrapper over the parsed docs. Owner of a file = object with a `<Part file>` property naming it; if a `PartDesign::Body`'s `Tip` links to it, the Body. In `addBody`, take label and data from the map.
- [ ] Run — all fcstd tests pass. Commit `feat(parts): name FreeCAD parts by their labels and keep their properties`.

### Task 4: Panel

**Files:**
- Modify: `src/composables/usePartsTree.js` (`selection`), `src/components/PartsTree.vue`
- Test: `tests/unit/composables/usePartsTree.test.js`, `tests/playwright/parts-list.spec.ts`

**Interfaces:**
- Consumes: `partPropertiesOf` (Task 2).
- Produces: `selection.file: ?{ facts, sets }` (null for IFC elements and parts with nothing).

- [ ] Unit tests: a part with registered glTF data → `selection.file.sets[0]` is "Custom properties"; a plain part → `selection.file` null; an IFC element → `selection.file` null and `selection.ifc` unchanged; `partPropertiesOf` called once per chosen row through a hide and show (spy via `jest.mock` of `partProperties.js` with `requireActual`).
- [ ] Run — fails. Implement: cache by record id, cleared in `init`/`clear`. Template: facts after Storey; one sets block fed by a computed (`ifc` sets when ready, else `file` sets).
- [ ] Playwright: add `extras: { partNumber: 'B-12', supplier: { name: 'Acme' } }` to the Bolt node of `assemblyGltf()`; new test chooses Bolt and sees "Custom properties" with `partNumber`/`B-12`, and a "supplier" set with `Acme`; choosing Housing shows no sets and no "no properties" line.
- [ ] Run `npx jest tests/unit/composables/usePartsTree.test.js` and `npx playwright test tests/playwright/parts-list.spec.ts` — pass. Commit `feat(parts): show a part's properties for glTF, Rhino, dotbim and FreeCAD models`.

### Task 5: Docs, changelog, checks

- [ ] `docs/TECHNICAL.md` Parts section: a "Properties beyond IFC" bullet (registry, sources, formatting, spec link). Parts-list spec follow-up line marked done with link. `CHANGELOG.md` `[Unreleased]` → Added entry.
- [ ] `npm run lint`, `npx jest`, `npm run build`, bundle-size check (`node scripts/check-bundle-size.mjs` or the npm script) — clean. Commit `docs(parts): part properties beyond IFC`.

# 3D Viewer for Nextcloud

[![Version](https://img.shields.io/badge/version-3.30.0-blue)](https://github.com/maz1987in/3Dviewer-Nextcloud/releases)
[![License](https://img.shields.io/badge/license-AGPL--3.0-orange)](LICENSE)
[![Nextcloud](https://img.shields.io/badge/Nextcloud-31--36-0082c9)](https://nextcloud.com)
[![Update nextcloud/ocp](https://github.com/maz1987in/3Dviewer-Nextcloud/actions/workflows/update-nextcloud-ocp-matrix.yml/badge.svg)](https://github.com/maz1987in/3Dviewer-Nextcloud/actions/workflows/update-nextcloud-ocp-matrix.yml)
[![Release](https://github.com/maz1987in/3Dviewer-Nextcloud/actions/workflows/release.yml/badge.svg)](https://github.com/maz1987in/3Dviewer-Nextcloud/actions/workflows/release.yml)

A comprehensive 3D model viewer application for Nextcloud that supports multiple 3D file formats with advanced features like dynamic grid sizing, model comparison, and real-time streaming.

![A folder of 3D files with thumbnails in Nextcloud Files. A car is opened and turned, pulled apart with Exploded View, and then a sliced print is gone through layer by layer](docs/media/3d-viewer-demo.gif)

<sub>Models in the clip: [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) and [Chronograph Watch](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ChronographWatch), © Darmstadt Graphics Group GmbH, by Eric Chadwick, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The other glTF models are CC0.</sub>

## 📸 Screenshots

<table>
  <tr>
    <td align="center">
      <img src="img/screenshots/01-main-viewer.png" alt="The viewer with a model open: the draggable 3D controller at the top left and the performance readout at the bottom left" width="400"/><br/>
      <b>Main Viewer</b><br/>
      Orbit, pan and zoom from the ring controller, with a live frame-rate readout
    </td>
    <td align="center">
      <img src="img/screenshots/02-files-integration.png" alt="A model previewed inside the Nextcloud Files viewer, with an Open in 3D Viewer button" width="400"/><br/>
      <b>Files Integration</b><br/>
      Models preview in place in the Files app, one click from the full viewer
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="img/screenshots/03-tools-panel.png" alt="The tools panel open beside the model, showing the View, Scene and Analyze sections" width="400"/><br/>
      <b>Tools Panel</b><br/>
      Every tool in one panel, grouped and collapsible, with its keyboard shortcut
    </td>
    <td align="center">
      <img src="img/screenshots/04-dark-theme.png" alt="The same model on the dark theme, with light controller and performance panels floating over the dark scene" width="400"/><br/>
      <b>Light and Dark</b><br/>
      Auto follows the instance; choosing a theme moves the whole viewer, and the panels floating on the render take the opposite shade so they keep an edge against it
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="img/screenshots/05-help-and-shortcuts.png" alt="The help dialog listing the controller and view controls, among them Copy link to this view, each with the icon its control uses" width="400"/><br/>
      <b>Help and Shortcuts</b><br/>
      Every control explained, each row drawn with the icon that control uses
    </td>
    <td align="center">
      <img src="img/screenshots/06-send-to-slicer.png" alt="The Send to Slicer dialog with an STL/OBJ/PLY format selector and a list of slicer applications" width="400"/><br/>
      <b>Send to Slicer</b><br/>
      Hand a model to Cura, BambuStudio, OrcaSlicer and others over a temporary share link
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="img/screenshots/07-parts-panel.png" alt="The Parts section of the tools panel filtered to 'Rim', listing the four wheel rims of a concept car, with the front-left rim chosen and isolated so it is the only part drawn" width="400"/><br/>
      <b>Parts</b><br/>
      Find a part by name, then hide it, show only it or zoom to it; IFC elements list by storey with their properties
    </td>
    <td align="center">
      <img src="img/screenshots/08-link-preview.png" alt="A Text document in Nextcloud with a link to CarConcept.glb shown as a card: the model's thumbnail, its name, GLB and 11.2 MB, and an Open in 3D Viewer button" width="400"/><br/>
      <b>Link Previews</b><br/>
      A link to a model in Text, Talk, Collectives or Deck shows as a card for everyone who can open it
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="img/screenshots/09-gcode-by-type.png" alt="A sliced print cut open at layer 62 of 110, its outer walls orange, inner walls yellow, infill red and solid infill purple, with the legend and the layer slider in the tools panel" width="400"/><br/>
      <b>G-code as your slicer shows it</b><br/>
      Walls, infill and supports in their own colours, layer by layer, from PrusaSlicer, OrcaSlicer, Bambu Studio and Cura
    </td>
    <td align="center">
      <img src="img/screenshots/10-dwg-drawing.png" alt="A DWG floor plan of a small house open in the viewer, with its walls, windows, doors, furniture, room names and dimensions, and its layers listed under Parts in the tools panel" width="400"/><br/>
      <b>DWG and DXF Drawings</b><br/>
      Open a drawing in the browser, show or hide its layers, and measure it in its own unit
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="img/screenshots/11-measuring.png" alt="A STEP bearing flange with its edges drawn, the diameters of its bore and two of its holes measured, and 40 mm between the centres of the two holes" width="400"/><br/>
      <b>Edges and Measuring</b><br/>
      CAD files show their edges. Measuring snaps to corners and edges, and reads a hole's diameter and centre
    </td>
    <td align="center">
      <img src="img/screenshots/12-walk.png" alt="Inside the living room of an IFC house: a sofa, a bookcase and garden doors, with the Walk card's direction buttons and speed at the bottom right" width="400"/><br/>
      <b>Walk</b><br/>
      Look around a building, a scan or a splat from inside
    </td>
  </tr>
</table>

<sub>Car Concept by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, from the <a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept">Khronos glTF Sample Assets</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. The potted plant is <a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DiffuseTransmissionPlant">Diffuse Transmission Plant</a>, from the same collection and under the same licence.</sub>

## 📚 Documentation

- **[User Guide](docs/README.md)** - Complete installation, usage, and feature documentation
- **[Technical Documentation](docs/TECHNICAL.md)** - Architecture, API, and implementation details
- **[Troubleshooting Guide](docs/TROUBLESHOOTING.md)** - Common issues and solutions
- **[Testing Guide](docs/TESTING.md)** - Testing procedures and guidelines
- **[Contributing Guide](CONTRIBUTING.md)** - How to contribute to the project

## ✨ Key Features

- **Thumbnails in Files** - Models get a thumbnail while you browse a folder, without being opened. Your browser renders them in the background, one file at a time, within per-user limits on file size, time and download per folder. A thumbnail is kept per file version and shown to everyone who can see the file, including share recipients and public links. G-code, 3MF and FreeCAD files that carry their own picture show it at once, and the server draws STL files, most GLB models with their textures, OBJ models in the colours and textures of their MTL file, and simple PLY and 3MF models itself, so they have one in the mobile apps too
- **3D tab in Files** - Open a model's details in the Files sidebar and the 3D tab shows its size in the file's own unit (and says when the unit is a guess), triangles, vertices, parts, materials, textures, notes and an Open in 3D Viewer button. The numbers are measured in your browser, within your size and time limits, and, when you can edit the file, kept per file version for everyone who can open it
- **Multi-Format Support** - 50 extensions across 36 formats: GLB, GLTF, OBJ (+MTL), STL, PLY, FBX, 3MF, 3DS, DAE, X3D, VRML, OFF, AMF, USDZ (phone captures and AR models), USD (`.usd`, `.usda`, `.usdc`, with the layers and textures beside them), 3DM (Rhino), BIM (dotbim), IFC, STEP, IGES, BREP, FCSTD (FreeCAD), G-code (`.gcode`, `.bgcode`, `.gco`, `.nc`, `.acode`, `.g`, `.gx`, `.g3drem`, `.makerbot`, `.thing`), DXF and DWG drawings, OpenSCAD designs (`.scad`), the scan formats LAS, LAZ, E57, PCD and XYZ, and the Gaussian splat formats SPLAT, SPZ, KSPLAT and SOG (and splat PLY)
- **OpenSCAD Designs, with a Customizer** - `.scad` files are drawn by OpenSCAD itself, in the browser. The settings a design offers show as sliders, lists and switches: change one, see the model, and download the STL, also on public links and in embeds. The design's parameter sets, saved beside it in OpenSCAD's own JSON file, can be chosen from a list, and the settings saved as a new set. A view link carries the settings you changed, so whoever opens it sees the design as you made it. The BOSL2 and MCAD libraries come with the app
- **DXF Drawings** - The files laser cutters, CNC shops and CAD programs exchange open from the front, like the sheet they are: lines, arcs, splines, text, dimensions, hatches and blocks, in the file's colours and its own drawing order, on a light or a dark background. Its layers are in Parts, to show or hide, measuring snaps to corners, the ends of lines and the centres of circles and arcs, and sizes are in the unit the file names. A DXF that holds a 3D model opens as one. AutoCAD's own DWG files open the same way, converted by LibreDWG
- **Model Variants** - A glTF file that comes in several looks, such as a product's colours or fabrics (`KHR_materials_variants`), has a picker for them in both viewers; links, public links and embeds open in the one chosen
- **Point Clouds** - Laser, drone and phone scans open as points: coloured by the file's colours, height, intensity or classification, with a point size slider. Large scans are thinned to what the device can draw (a note says how much is shown), survey coordinates keep their millimetres, and "Which way is up" is saved with the file. Measurement snaps to points, and the cross-section cuts them
- **Gaussian Splats** - The photo-real captures phone apps make (`.splat`, `.spz`, `.ksplat`, `.sog` and splat `.ply`) open as they were captured, drawn by [Spark](https://sparkjs.dev/). Orbit, bookmarks, view links, snapshots, turntable videos, thumbnails, public links and embedding all work; large captures are thinned to what the device can draw, with a note, and "Which way is up" is saved with the file. The tools that need a surface are off for a splat, each saying why
- **G-code Toolpath Visualization** - View 3D printer and CNC toolpaths, from PrusaSlicer, OrcaSlicer, Bambu Studio, Cura and others, including binary `.bgcode` and sliced `.gcode.3mf`, with smooth rainbow gradient coloring, intelligent travel/retraction filtering, a slicer's colours by type (walls, infill, supports) with a legend, a plate picker for sliced 3MF files, and a layer slider to step through the print
- **Enhanced File Loaders** - Significantly improved FBX, VRML, and DAE loaders with better material and texture support
- **Multi-File Models** - Full support for OBJ+MTL+textures and GLTF+bins+images
- **Personal Settings** - User-specific preferences and settings page integrated with Nextcloud personal settings
- **Mobile-Optimized UI** - Responsive toolbar with icons-only on small screens, full-screen help panel with sticky header, and performance stats hidden by default on screens ≤768px
- **Measurement & Annotation Visual Controls** - Customizable sizing controls (point size, line thickness, label height) for measurements and annotations
- **Animation Controls** - Play/pause, loop toggle, timeline scrubber with frame stepping for animated models
- **Cross-Section Tool** - Interactive clipping plane to slice models along X/Y/Z axes for interior inspection
- **Tools on Public Links** - Whoever opens a public link, or the preview in Files, can measure the model, cut it open, and hide, isolate or look up its parts with the Tools button; nothing they do is saved
- **Lighting Presets** - Quick-switch between Default, Studio, Outdoor, Dramatic, and Flat lighting setups
- **View Bookmarks** - Save and restore camera positions with display state (grid, axes, wireframe, background)
- **Exploded View** - Animate multi-mesh models outward from centroid with adjustable factor slider for assembly inspection
- **Parts Panel** - A tree of the model's parts: hide a part, show only one, zoom to it, and click a part in the model to find it in the list. IFC elements are listed by storey, choosing one shows its type, its material or layers, its classification, the systems and zones it is in, and its property sets, and a switch per IFC type hides every Space, Slab or Furnishing at once, as a switch per layer does a Rhino model's objects. A glTF, Rhino, dotbim or FreeCAD part shows the custom properties, user text or parameters its file holds, a STEP part its part number, description, revision and attributes, and FreeCAD parts carry their FreeCAD names. The filter finds parts by name or by any property value, such as every element with a FireRating of 2HR. Ctrl- or ⌘-click and Shift-click choose several parts to hide, isolate or frame together; on a touch screen, press and hold a part. Ctrl+A (⌘+A) chooses every part listed, such as all of a filter's matches. Works from the keyboard, and opens large assemblies and buildings without drawing every row. Export can write only the parts showing, to pull one part out of an assembly
- **Performance Scaling** - A large model that draws slowly on your device is drawn less sharply, a step at a time, so it moves more smoothly. If you chose a performance mode yourself, it is kept, and a lower one is suggested
- **Cache Insights** - Live dependency cache statistics (size, entries, hit rate) visible in viewer and tools panel
- **Enhanced Security** - Every action that changes data checks Nextcloud's request token, password-protected shares stay protected (checked by a test over every public route), and slicer temp files have size limits, MIME validation and rolling expiration
- **Bundle Budget Enforcement** - Automated bundle size checking with historical tracking and CI integration
- **Smart File Browser** - Toggle between Viewer, Folders, Type, Date, and Favorites modes with breadcrumbs, Nextcloud-style navigation, lazy loading, and customizable default view (Grid/List)
- **Dynamic Grid System** - Automatically adapts to model size and position
- **Model Comparison** - Side-by-side model viewing with synchronized controls, against another file or an earlier version of the same file
- **Compare with an Earlier Version** - Pick one of the versions Nextcloud kept and see it beside the current model with what changed, or as a see-through ghost over it; Changes colours the model where material was added or taken away, and by how much, from a smallest change you can set, kept for the next time the same pair is compared. Scans compare too: last week's survey beside this week's, laid under it as a ghost of points, or with what is new and what is gone coloured
- **Align Two Models** - Find where a compared model fits the open one, by turning and moving it, so a scan lies on its CAD model or an STL on one exported with another origin; Overlay and Changes then work for another file too, and Changes colours a scan's points where they stand off the CAD model, and by how much, leaving out the bench or the hand past a distance you set, drawn grey so you see what went; a fit can be saved with the model, and comparing the same file or version again lays it there
- **Print Check** - See whether a model fits your printer's build volume (common printers or your own size), which surfaces overhang past an angle you choose (and a Lay on a face that turns the model so a face you click lies on the bed, or Lay on the best side, which lays it on the flat side that overhangs least), roughly how much filament it needs, and which walls are thinner than a minimum you set, and what is wrong with the mesh (holes, flipped faces, inside-out parts, duplicate or zero-area faces, parts that touch along an edge) with a Repair that fixes it and saves the repaired STL or 3MF next to the model; for G-code, the print time and filament the slicer worked out
- **View in AR** - On an iPhone or iPad in Safari (AR Quick Look) or an Android phone with Chrome (a live camera view), put the open model in your room at its real size, from the file's unit: a 100 mm part is 100 mm on your table. The button shows only on phones and tablets (in Brave, Chrome or Firefox on an iPhone or iPad it says to open the page in Safari): in the full viewer's toolbar and its tools panel, and beside Screenshot in the viewer that public links and the Files preview open, so someone you share a model with can see it in their room without an account (not in embeds on other websites). It is off for scans and splats, and refuses models too heavy for a phone
- **Turntable Video** - Record one full turn around the model (4–15 s, at 720p, 1080p or your window's size) and download it as WebM or MP4, or save it next to the model in your Nextcloud
- **Links to a View** - "Copy link to this view" (or the L key) copies a link that reopens the model as you see it: the same camera, shading, lighting, cross-section and exploded view, the same parts hidden, isolated or chosen, the same settings of an OpenSCAD design, and the same comparison, with an earlier version or another file, its Overlay and its Changes. Notes and bookmarks have links of their own. The link points at the file, so only people who can open it see it
- **Link Previews** - A link to a model in Talk, Text, Collectives or Deck shows as a card with its thumbnail, name, format and size and an "Open in 3D Viewer" button, for people who can open the file. A share link to a model shows one too, on public pages as well. "3D models" in the Smart Picker finds a model by name and inserts its link
- **Embed on Other Websites** - Once an admin lists the sites allowed (Administration settings › 3D Viewer › Embedding), "Copy embed code" copies a frame that shows a public link's model on such a site, with full screen, a download when the link allows it and a link to open it in Nextcloud. If the link later gets a password, expires or is deleted, the frame says so
- **Snapping and Diameters** - Measuring a 3D part snaps to its corners and edges, with a marker that shows where the point will land; Diameter reads a round hole or shaft and its centre. Hold Shift to place a point freely
- **Edges** - Outlines drawn over the shading, on by default for STEP, IGES, BREP and FreeCAD files
- **Walk** - Look around a building, a scan or a splat from inside, with the keyboard, the mouse or touch
- **Shared Notes** - Annotations, distance and angle measurements are saved with the model and shown to everyone signed in who can open it; anyone who can edit the model can add or change them
- **Note Notifications** - A note added to a model notifies its owner and the people who have written notes on it, one notification for a run of notes, opening the model at the note. Adding, changing, resolving, replying to and deleting notes shows in the Activity stream of everyone who can open the model, under a "3D Viewer" filter. Neither says what a note says
- **Note Review** - Resolve a note and open it again, filter the list by All, Unresolved and Resolved, reply to a note in a thread, and type @ to mention a colleague, who is notified and taken to the note. A resolved note stays in the list and its marker is hidden or dimmed. Public links open the model without its notes
- **Measurements in Real Units** - Distances, areas, volumes and exports use the unit of the format the model came from: metres for glTF, IFC and X3D, millimetres for STL, 3MF, OBJ and CAD formats, and the file's own unit for Rhino, 3MF, FBX and USD. STL and 3MF exports and Send to Slicer are written in millimetres with Z up, so a model stands on the slicer's bed as it stands in the viewer
- **File Units** - Mark a file that records no unit (STL, OBJ, PLY, OFF, 3DS, and FBX without one) as millimetres, centimetres, metres, inches, feet or US survey feet. The unit is saved with the file for everyone who can open it, and sizes, measurements, Print check and Send to Slicer follow it
- **3D Camera Controller** - Enhanced intuitive circular controller for precise camera navigation with improved controls
- **Face Labels** - Orientation markers (TOP, BOTTOM, FRONT, BACK, LEFT, RIGHT) on model faces
- **Screenshot Capture** - Take high-quality PNG/JPEG screenshots of 3D models
- **Export Functionality** - Export models to GLB, STL, OBJ, 3MF, PLY and USDZ formats, as a download or saved next to the model in your Nextcloud (a STEP file saved as STL beside it, say); only the parts showing, or only the parts chosen in Parts, if you like, and each chosen part to a file of its own
- **Render Modes** - Clay, Normals and X-ray shading to inspect surface form, flipped faces and assembly interiors
- **Slicer Integration** - Send models directly to Cura, BambuStudio, OrcaSlicer, Eufy Studio and AnycubicSlicer, each in a format it opens, or download them for PrusaSlicer and Simplify3D, which cannot open a file from a link; with enhanced security (file size limits, MIME validation, rolling expiration)
- **Camera Projection Toggle** - Switch between perspective and orthographic views
- **Enhanced Camera Controls** - Improved camera composable with additional functionality and better user experience
- **Progressive Texture Loading** - Background loading for improved performance
- **Dependency Caching** - IndexedDB caching for faster multi-file model loading with live cache statistics (size, entries, hit rate)
- **Model Statistics Panel** - Size, surface area, volume, and mesh, vertex, face, material and texture counts for the loaded model, in its real unit
- **Help Panel** - Comprehensive in-app documentation and controls guide, with links to rate the app, star it on GitHub and report a problem
- **Performance Optimized** - Code splitting, dynamic imports, quality modes with visual overlay, and automatic performance suggestions for large models
- **Theme Integration** - Respects Nextcloud light/dark themes with RTL support
- **Languages** - Complete in Arabic, Chinese (Simplified and Traditional), Dutch, French, German (informal and formal), Italian, Japanese, Korean, Polish, Brazilian Portuguese, Russian, Spanish and Turkish, laid out right to left in Arabic and other right-to-left languages
- **Sample Model** - With no model open, open a toy rocket made of named parts, saved to `3D Viewer samples` in your files, to try the tools on
- **Accessibility** - Every control in the tools panel works from the keyboard and tells a screen reader its name and state, with High Contrast support
- **Compression Support** - DRACO and Meshopt geometry and KTX2/Basis texture compression
- **Live File Indexing** - Database-backed index updates automatically via filesystem events with CLI/REST helpers for bulk reindexing

## 🚀 Quick Start

### Installation

#### From Nextcloud App Store (Recommended)

1. Open your Nextcloud instance
2. Go to **Apps** (top-right menu)
3. Search for "**3D Viewer**"
4. Click **Download and enable**

MIME types are registered automatically during installation!

#### Manual Installation

```bash
# Clone or download the app
git clone https://github.com/maz1987in/3Dviewer-Nextcloud.git
cd 3Dviewer-Nextcloud

# Install dependencies and build
composer install --no-dev
npm install
npm run build

# Deploy to Nextcloud
cp -r . /path/to/nextcloud/apps/threedviewer/

# Enable the app
php occ app:enable threedviewer
```

**Post-Installation:** If you uploaded 3D files before installing the app, rescan them:

```bash
php occ files:scan --all
```

### Basic Usage

1. **Upload** 3D files to your Nextcloud Files
2. **Click** on any 3D file (`.glb`, `.gltf`, `.obj`, `.stl`, etc.)
3. **Navigate** using mouse/touch:
   - **Rotate**: Left click + drag (or one finger)
   - **Zoom**: Mouse wheel (or pinch)
   - **Pan**: Right click + drag (or two fingers)
   - **Reset**: Double-click (or double-tap)

For detailed usage instructions, see the [User Guide](docs/README.md).

### Rebuilding the 3D File Index

The new navigation views are powered by a dedicated `tv_file_index` table. Newly uploaded, edited, or deleted 3D files are indexed automatically, but if you install the app on an instance that already contains models you can rebuild the index with:

```bash
php occ threedviewer:index-files          # Reindex all users
php occ threedviewer:index-files alice    # Reindex a single user
```

The UI will also call `POST /apps/threedviewer/api/files/index` the first time it notices an empty index, so admins rarely need to run the command manually.

Models in hidden folders (a name starting with a dot) are left out of the index, and so is every model in a folder that holds a file named `.no3d`, and in the folders below it. Add an empty `.no3d` file to a folder to keep its models out of the app's views; delete it to bring them back.

When a folder is copied, restored or moved out of a hidden folder, its models are listed while the request waits, up to 1000 folders and models; a bigger folder is finished by the next background job run (use system cron for folders of tens of thousands of models). To change the limit: `php occ config:app:set threedviewer index_inline_limit --type=integer --value=5000`.

## 📦 Supported Formats

### 3D Model Formats

| Format | Extension | Multi-file Support | Notes |
|--------|-----------|-------------------|-------|
| GLTF   | `.gltf`, `.glb` | Yes (bins, images) | Preferred format; Draco, Meshopt and KTX2 compression, and the older specular-glossiness materials of many Sketchfab downloads |
| OBJ    | `.obj`    | Yes (MTL, textures) | Requires MTL for materials |
| STL    | `.stl`    | No | 3D printing format |
| PLY    | `.ply`    | No | Point cloud support |
| FBX    | `.fbx`    | Limited | Autodesk format |
| DAE    | `.dae`    | Limited | Collada format |
| 3DS    | `.3ds`    | Limited | 3D Studio format |
| 3MF    | `.3mf`    | No | 3D Manufacturing format |
| X3D    | `.x3d`    | Limited | Web3D standard |
| VRML   | `.wrl`, `.vrml` | Limited | Legacy format |
| OFF    | `.off`    | No | Geomview Object File Format (plain-text, COFF vertex colors) |
| AMF    | `.amf`    | Yes (ZIP-compressed) | Additive Manufacturing Format (XML, ISO/ASTM 52915) |
| USDZ   | `.usdz`   | No (one package) | Universal Scene Description, as phones, Reality Composer and Blender save it for AR: text or binary USD with its textures and animations, at the stage's unit and upright |
| USD    | `.usd`, `.usda`, `.usdc` | Yes (referenced layers, PNG and JPEG textures) | A loose USD stage, as Blender, Houdini, Maya and Omniverse save one: opened with the layers it references and the textures they name, found in its folder or beside it, at the stage's unit and upright; on a public link, with the textures it names itself, but not the layers it references, which are models that are not shared |
| 3DM    | `.3dm`    | No | Rhinoceros (WASM, ~4 MB lazy-loaded) |
| BIM    | `.bim`    | No | dotbim (JSON-based BIM, zero WASM) |
| IFC    | `.ifc`    | No | Industry Foundation Classes (BIM, web-ifc WASM ~5 MB lazy-loaded) |
| STEP   | `.step`, `.stp` | No | CAD NURBS (OCCT WASM ~7 MB, shared across STEP/IGES/BREP/FCSTD) |
| IGES   | `.iges`, `.igs` | No | Legacy CAD NURBS (shared OCCT WASM) |
| BREP   | `.brep`, `.brp` | No | OpenCascade native B-Rep (shared OCCT WASM) |
| FCSTD  | `.fcstd`  | No | FreeCAD document (ZIP containing BREP bodies, shared OCCT WASM); draws the objects FreeCAD shows |
| DXF    | `.dxf`    | No | 2D drawings and 3D faces and meshes, as text or binary, from R12 on. Lines are drawn in their line types (dashed, centre, dotted), and solids (ACIS) can't be read: save those as STEP |
| DWG    | `.dwg`    | No | AutoCAD drawings, drawn as a DXF is once LibreDWG (WASM 1–2 MB compressed, lazy-loaded) has turned them into one. LibreDWG reads R13 on; AutoCAD 2000, 2007 and 2018 files are tested. What it can't read yet, such as some objects of the newest versions, is left out |
| OpenSCAD | `.scad` | Yes | Designs written as programs, drawn by OpenSCAD itself (WASM ~11 MB, lazy-loaded), with the settings they offer to change. The designs, models and pictures they name are read from your folders, and on a public link to a folder from that folder; BOSL2 and MCAD come with the app. A link to the design alone shares only the design |
| G-code | `.gcode`, `.bgcode`, `.gco`, `.nc`, `.acode`, `.g`, `.gx`, `.g3drem`, `.makerbot`, `.thing` | No | 3D printer and CNC toolpaths, with a layer slider; Prusa's binary G-code, and the sliced `.gcode.3mf` of Bambu Studio and OrcaSlicer, plate by plate |
| LAS    | `.las`    | No | LiDAR and survey point clouds, 1.0–1.4, point formats 0–10; the unit comes from the coordinate system |
| LAZ    | `.laz`    | No | Compressed LAS (laz-perf WASM ~210 KB lazy-loaded), point formats 0–3 and 6–8 |
| E57    | `.e57`    | No | Laser scans (ASTM E57), several scans placed by their poses, in Cartesian or spherical coordinates |
| PCD    | `.pcd`    | No | Point Cloud Library point clouds: ASCII, binary and binary_compressed |
| XYZ    | `.xyz`    | No | Point clouds as text, with colours or an intensity; chemistry `.xyz` files are left alone |
| SPLAT  | `.splat`  | No | Gaussian splats in antimatter15's layout (Spark ~2.7 MB lazy-loaded) |
| SPZ    | `.spz`    | No | Compressed Gaussian splats (Niantic's SPZ) |
| KSPLAT | `.ksplat` | No | Gaussian splats as the GaussianSplats3D web viewer packs them |
| SOG    | `.sog`    | No (one bundle) | Gaussian splats compressed as pictures (PlayCanvas's SOG), as SuperSplat exports them |

> A PLY with no faces opens as a point cloud, and a PLY with Gaussian splat properties (`f_dc_0`, `scale_0`, `rot_0`, `opacity`, or SuperSplat's compressed layout) as a splat. Scans are read in a background worker and thinned to the device's point budget (20 million on a desktop, 4 million on a tablet, 2 million on a phone); files up to 2 GB open. Splats are thinned to 8 million splats on a desktop, 3 million on a tablet and 1.5 million on a phone; files up to 1 GB open on a desktop, 512 MB on a tablet and 256 MB on a phone.

> WASM loaders are lazy-chunked — the 3–7 MB runtime only downloads when a user opens a file of that format.

> Every format gets a thumbnail in Files. The XML formats (3MF, AMF, DAE, X3D) and FreeCAD files are parsed in the background worker too; `.nc` and `.g`, whose extensions other software also uses, get theirs when opened in the viewer.

### Supporting File Types

**Material & Dependency Files:**
- `.mtl` - Material definitions for OBJ files
- `.bin` - Binary data for GLTF models

**Texture Formats** (for multi-file models):
- `.png`, `.jpg`/`.jpeg` - Standard web formats
- `.tga` - Targa image format
- `.bmp` - Bitmap format
- `.webp` - Modern web format

> **Note**: Supporting files (MTL, BIN, textures) are automatically loaded when present in the same directory as the main model file. A texture named by a full path or a path above the model's folder (`C:\…\wood.jpg`, `..\..\textures\wood.jpg`) is found by its file name beside the model.

## 🤝 Contributing

Contributions are welcome! Please see our [Contributing Guide](CONTRIBUTING.md) for:
- Code standards and best practices
- Development environment setup
- Pull request process
- Testing requirements

## 📄 License

Copyright © 2025-2026 Mazin Al Saadi. Licensed under AGPL-3.0-or-later.

This project is licensed under the **AGPL-3.0 License**. See [LICENSE](LICENSE) for details.

## 🔗 Links

- **GitHub**: [github.com/maz1987in/3Dviewer-Nextcloud](https://github.com/maz1987in/3Dviewer-Nextcloud)
- **Changelog**: [CHANGELOG.md](CHANGELOG.md)
- **Issues**: [GitHub Issues](https://github.com/maz1987in/3Dviewer-Nextcloud/issues)
- **Discussions**: [GitHub Discussions](https://github.com/maz1987in/3Dviewer-Nextcloud/discussions)

## 📊 Version

**Current Version**: 3.30.0
**Released**: January 2, 2027
**Requires**: Nextcloud 31 -- 36

### What's New in 3.30.0

- Large DXF and DWG drawings open faster, about as fast as before 3.29.0, and look the same
- Gaussian splats in version 3 of the SOG format open as they were captured
- On Nextcloud 31 to 33, clicking a model's name in a notification about a note opens the model at the note
- The app package is about 3.6 MB smaller

### What's New in 3.29.0

- A Tools button on public links and in the preview in Files: measure the model, cut it open, and hide, isolate or look up its parts, with nothing saved or sent
- A link to a view that is cut open keeps the cut on public links and in embeds too
- DXF and DWG drawings are painted in the order the CAD program shows them, masks hide what is under them, and see-through fills stay see-through
- A column break in a drawing's text starts a new line
- View in AR shows the whole model when the cross-section is on

### What's New in 3.28.1

- The preview in Files fills the window, its previous and next arrows can be seen, and a warning about one file goes when you move on to the next
- Messages such as "Model loaded" come up where they cover no panel or button
- The frame rate no longer stays on a low number after a large model has loaded
- A link with only a file's id opens every format, CAD files included

### What's New in 3.28.0

- Models open as bright as they are coloured, and STEP, IGES, BREP and FreeCAD files show their edges; an Edges switch does the same for any model
- Measuring snaps to corners and edges, and a new Diameter measurement reads holes and shafts
- Walk looks around a building, scan or splat from inside, and VR shows models at their real size, with controllers
- 3MF projects from Bambu Studio, OrcaSlicer and PrusaSlicer open in the colours of their filaments, and FreeCAD, Rhino, FBX, OBJ, X3D and DAE models look closer to the program they came from
- Large CAD files no longer freeze the page while they are read, and a model left standing still uses less battery
- On phones the Tools panel leaves the model in view, and the comparison and measuring cards no longer cover each other
- A link to a single model no longer gives out files beside it that not everyone may see: share the folder to include its textures

### What's New in 3.27.1

- A drawing opened from Files is shown whole, where the preview cut off its edges on Nextcloud 31 to 35
- The preview follows its size when a window is resized, a phone is turned or the sidebar opens
- The progress of a model loading on a public link can be read

### What's New in 3.27.0

- AutoCAD DWG drawings open in the viewer and get a thumbnail in Files, with their layers, text, dimensions and hatches
- DXF drawings show dashed, centre and dotted lines as drawn, and Chinese, Japanese and Korean text in its own letters; measuring snaps to the centres of circles and arcs
- An OpenSCAD design's saved parameter sets can be chosen from a list, and its settings saved as a new set
- E57 laser scans stored in spherical coordinates open
- OBJ models with their MTL colours and textures, and GLB models with cut-out materials such as leaves and fences, get their thumbnail from the server, so the mobile apps show them too
- Server thumbnails of finely patterned textures are as light as in the browser, with much less moiré, and black or pure-coloured OBJ parts are no longer drawn white

### What's New in 3.26.0

- Nextcloud 36: models open in the server's own viewer, which replaced the Viewer app, from Files, folders shared by link and the 3D tab, with the same controls
- On a public link to a folder, an OpenSCAD design is drawn with the files it includes or imports from that folder, also behind a password
- Opening Print check no longer stops the page while its overhang shading is prepared

### What's New in 3.25.0

- A view link of an OpenSCAD design carries the settings you changed, so whoever opens it sees the design as you made it, also on public links and in embeds
- A model too large for the browser says so, with what to try, instead of an unexpected error

### What's New in 3.24.1

- STL files from Export, Send to Slicer and Print check's repair stand on the slicer's bed the way the model stands in the viewer, in millimetres
- Copies Send to Slicer leaves behind, and models in hidden or `.no3d` folders, stay out of the app's file browser
- three.js 0.188, with fixes for AMF, 3DS, VRML, Collada and USD files

### What's New in 3.24.0

- OpenSCAD designs (`.scad`) open in the viewer and get a thumbnail in Files, drawn by OpenSCAD itself in the browser
- Change the settings a design offers, see the model drawn again, and download the STL, also on public links and in embeds

### What's New in 3.23.0

- GLB models with textures get their thumbnail from the server, so the mobile apps and folders nobody has opened in a browser show them too
- Thumbnails the server draws of shiny metal show the same reflections as those of the browser

### What's New in 3.22.0

- glTF models that come in several variants, such as a product's colours or fabrics, have a picker for them in both viewers; links, public links and embeds open in the one chosen
- "Open in 3D Viewer" and "View in AR" look like the buttons they are in the viewer inside Files
- The dropdowns in Tools show their arrow again

### What's New in 3.21.0

- DXF drawings open in the viewer, with their layers, text, dimensions and hatches, and get a thumbnail in Files
- glTF models with older Sketchfab materials open in their own colours and textures instead of plain white, and files with Meshopt compression or KTX2 textures open
- The app's file browser follows models and folders that are moved, renamed, deleted, copied or restored
- STEP, IFC, Rhino and other CAD files keep their thumbnails when the app is updated, and lost ones come back

### What's New in 3.20.1

- Metal no longer looks almost black: gold, steel, chrome and metallic paint have a room to reflect, in the viewer and in thumbnails
- Folders open faster in the app's file browser, however many folders are below them

### What's New in 3.20.0

- Simple OBJ, PLY, GLB and 3MF models get their thumbnail from the server, as STL files do, so the mobile apps and folders nobody has opened in a browser show them too

### What's New in 3.19.0

**3D printing:**
- G-code can be coloured by type, as slicers show it: walls, infill, supports and more, with a legend
- A plate picker for sliced 3MF files with several plates
- Large prints from Bambu Studio turn smoothly: 60 frames a second where a 433-layer print had 8

**Files:**
- STL files get their thumbnail from the server, so the mobile apps show them too
- Thumbnails are brighter, and STL files without normals are no longer black
- Files opened one after another no longer pile up in memory

### What's New in 3.18.0

**3D printing:**
- G-code from PrusaSlicer, OrcaSlicer and Bambu Studio is drawn whole: moves with relative extrusion, long walls and arcs were missing
- Prusa's binary G-code (`.bgcode`) and the sliced `.gcode.3mf` of Bambu Studio and OrcaSlicer open as toolpaths

**Files:**
- G-code, 3MF and FreeCAD files that carry a picture of themselves show it as their thumbnail without being opened first
- The app's file browser lists every format the viewer opens, STEP, IFC, scans and splats included

**Languages:**
- The viewer is complete in Russian and Turkish

### What's New in 3.17.5

- The viewer is complete in Polish

### What's New in 3.17.4

- The viewer is complete in Japanese, Korean and Dutch

### What's New in 3.17.3

- The viewer is complete in Brazilian Portuguese, Simplified Chinese and Traditional Chinese

### What's New in 3.17.2

- The viewer is complete in Italian

### What's New in 3.17.1

- The viewer is complete in French, in the vous form, with French typography

### What's New in 3.17.0

**Getting started:**
- No 3D files yet? Open a sample model (a toy rocket made of parts) from the empty viewer or the sidebar
- The App Store listing says what the app does at a glance, and how to move over from 3D Model Viewer or files_3d

**Languages:**
- Complete German (informal and formal), Spanish and Arabic, down to the performance overlay
- Arabic and other right-to-left languages are laid out right to left: panels and messages open inside the viewer, and Arabic text joins as it should

**Also:**
- The Help panel links to rating the app, starring it on GitHub and reporting a problem, and admins are asked once, after 5 models, to rate it
- "No 3D files found" shows again in an empty folder, and messages close when you come back to the viewer

### Recent releases

- **3.16.0:** USD and USDZ files, choosing several parts and their properties, aligning and colouring a comparison, and exporting only the chosen parts
- **3.15.0:** Repair separates parts that touch along an edge, and every slicer is sent a file it opens
- **3.14.1:** Print check looks for mesh problems on a large model as soon as it opens, beside the measurements
- **3.14.0:** note review (resolve, reply and @mention), repair for printing from Print check, and a 3D tab in the Files sidebar
- **3.13.0:** save an export next to the model in Nextcloud, and a View in AR button in other iPhone browsers that points to Safari
- **3.12.0:** View in AR on public links and in the Files preview, an AR button in the phone toolbar, Print check that opens at once on large models, and in-app help for the tools added since 3.8
- **3.11.0:** a Parts panel with IFC properties, View in AR, link previews in Talk, Text, Collectives and Deck, and notifications for notes
- **3.10.0:** point clouds (LAS, LAZ, E57, PCD, XYZ) and Gaussian splats, links to a view, file units, embedding on other websites, and "Which way is up"
- **3.9.0:** compare with an earlier version of a file, Print check, and turntable video
- **3.8.1:** thumbnails show the model as its file has it, every tools panel control works from the keyboard, textures named by a path above the model's folder are found, and every write route checks the request token
- **3.8.0:** angle measurement, a G-code layer slider, Clay, Normals and X-ray shading, export to 3MF, PLY and USDZ, and measurements in each model's real unit
- **3.7.1:** background thumbnails for 3MF, AMF, DAE and X3D, and FreeCAD files drawn as FreeCAD shows them
- **3.7.0:** thumbnails made while browsing Files, shared by everyone who can see the file
- **3.6.0:** annotations and measurements become shared notes, and Nextcloud 35 support

See [CHANGELOG.md](CHANGELOG.md) for detailed release notes and complete version history.

---

For detailed technical information, API documentation, and architecture details, see the [Technical Documentation](docs/TECHNICAL.md).

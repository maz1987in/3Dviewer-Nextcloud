# 3D Viewer for Nextcloud

Copyright © 2025 Mazin Al Saadi. Licensed under AGPL-3.0-or-later.

A comprehensive 3D model viewer application for Nextcloud that supports multiple 3D file formats with advanced viewing capabilities.

## 📚 Table of Contents

- [Quick Start](#-quick-start)
- [Features](#-features)
- [Installation](#-installation)
- [User Guide](#-user-guide)
- [Developer Guide](#-developer-guide)
- [API Reference](#-api-reference)
- [Troubleshooting](#-troubleshooting)
- [Contributing](#-contributing)

## 🚀 Quick Start

### For Users
1. **Install the app** in your Nextcloud admin panel
2. **Upload 3D files** to your Files app (GLB, GLTF, OBJ, STL, PLY, FBX, 3MF, 3DS, DAE, X3D, VRML)
3. **Click any 3D file** to open it in the viewer, or open the sample model from the empty viewer
4. **Navigate** using mouse/touch controls

### For Developers
1. **Clone the repository**: `git clone https://github.com/maz1987in/3Dviewer-Nextcloud.git`
2. **Install dependencies**: `composer install && npm install`
3. **Build the frontend**: `npm run build`
4. **Deploy to Nextcloud**: Copy to `/path/to/nextcloud/apps/threedviewer/`
5. **Enable the app**: `php occ app:enable threedviewer`

## ✨ Features

### Core Capabilities
- **Multi-format support**: 50 extensions across 36 formats, from meshes (GLB, GLTF, OBJ, STL, PLY, FBX, 3MF, USDZ, USD…) to CAD (STEP, IGES, BREP, FreeCAD) and DXF and DWG drawings, OpenSCAD designs, BIM (IFC, dotbim, Rhino 3DM), G-code, point clouds (LAS, LAZ, E57, PCD, XYZ) and Gaussian splats; the full list is in the [main README](../README.md#-supported-formats)
- **Dynamic grid system**: Automatically adapts to model size and position
- **Model comparison**: Load a second model or an earlier version of the file, position side-by-side or overlay it, align it on the open model, and colour where they differ; scans compare too, with each other or with their CAD model
- **Measurement and annotations**: Distance and angle measurements and text notes, saved with the model as shared notes
- **Parts**: A tree of the model's parts to hide, isolate, zoom to and find by name or property, one or several at a time; IFC elements by storey with their properties, material, classification and groups, a switch per IFC type or Rhino layer, and the properties glTF, Rhino, dotbim, FreeCAD and STEP files give their parts
- **3D Camera Controller**: Intuitive circular controller for precise camera navigation
- **Face Labels**: Orientation markers on model faces (TOP, BOTTOM, FRONT, BACK, LEFT, RIGHT)
- **Print check and repair**: Fit to a printer, overhangs, a filament estimate and wall thickness, and the mesh problems that stop a model printing (holes, flipped faces, inside-out parts, duplicate or zero-area faces, parts that touch along an edge), with a repair that saves the repaired STL or 3MF next to the model, and a lay on a face or on the best side
- **Export functionality**: Export models to GLB, STL, OBJ, 3MF, PLY and USDZ formats, as a download or saved next to the model in Nextcloud; the whole model, only the parts showing or chosen, or each chosen part to a file of its own
- **View in AR**: Put the model in your room at its real size on an iPhone, iPad or Android phone, also from a public link
- **Camera projection toggle**: Switch between perspective and orthographic views
- **Performance optimization**: Dynamic imports, decoder auto-detection (DRACO/Basis)
- **Theme integration**: Works with light/dark themes, ARIA roles
- **Languages**: Complete in Arabic, Chinese (Simplified and Traditional), Dutch, French, German (informal and formal), Italian, Japanese, Korean, Polish, Brazilian Portuguese, Russian, Spanish and Turkish, with right-to-left layout

### Advanced Features
- **Dual-mode architecture**: Quick preview (Files app) + Full-featured standalone viewer
- **Multi-file loading**: Automatic MTL/texture loading for OBJ models
- **Performance monitoring**: Real-time FPS, memory usage, quality settings
- **Slicer Integration**: Open models directly in desktop slicing software (Cura, BambuStudio, OrcaSlicer, etc.), each sent in a format it opens; PrusaSlicer and Simplify3D, which cannot open a file from a link, get a download
- **Link previews**: Links to a model, and share links to one, show as a card in Talk, Text, Collectives, Deck and Mail, and the Smart Picker can insert one
- **Note notifications**: The owner and earlier note authors are notified of a new note, and the Activity stream records note changes
- **Personal Settings**: Customize appearance, controls, and performance preferences
- **Mobile support**: Touch gestures, responsive design
- **Error handling**: Graceful degradation, retry mechanisms

### Supported File Formats

| Format | Extension | Multi-file Support | Notes |
|--------|-----------|-------------------|-------|
| GLTF   | `.gltf`, `.glb` | Yes (bins, images) | Preferred format |
| OBJ    | `.obj`    | Yes (MTL, textures) | Requires MTL for materials |
| STL    | `.stl`    | No | ASCII or binary |
| PLY    | `.ply`    | No | ASCII or binary |
| FBX    | `.fbx`    | Limited | Autodesk format |
| DAE    | `.dae`    | Limited | Collada |
| 3DS    | `.3ds`    | Limited | 3D Studio |
| 3MF    | `.3mf`    | No | 3D Manufacturing |
| X3D    | `.x3d`    | Limited | Web3D standard |
| VRML   | `.wrl`    | Limited | Legacy format |
| USDZ   | `.usdz`   | No (one package) | Phone captures and AR models, with their textures |
| USD    | `.usd`, `.usda`, `.usdc` | Yes (referenced layers, textures) | Loose USD stages, with the layers and textures beside them |

## 📦 Installation

### Prerequisites
- **Nextcloud**: Version 30–32
- **PHP**: Version 8.1 or higher
- **Node.js**: Version 22+ (for development/build)
- **Memory**: Minimum 512MB RAM (1GB+ recommended)

### Method 1: App Store Installation (when published)
1. Go to Nextcloud Admin Panel → Apps
2. Search for "3D Viewer"
3. Click "Install" or "Download and enable"

### Method 2: Manual Installation
1. **Download the App**
   ```bash
   git clone https://github.com/maz1987in/3Dviewer-Nextcloud.git
   cd 3Dviewer-Nextcloud
   ```

2. **Install Dependencies**
   ```bash
   composer install --no-dev --optimize-autoloader
   npm install
   ```

3. **Build the Frontend**
   ```bash
   npm run build
   ```

4. **Deploy to Nextcloud**
   ```bash
   cp -r . /path/to/nextcloud/apps/threedviewer/
   chown -R www-data:www-data /path/to/nextcloud/apps/threedviewer/
   chmod -R 755 /path/to/nextcloud/apps/threedviewer/
   ```

5. **Enable in Nextcloud**
   - Go to Apps section in admin panel
   - Find "3D Viewer" and click "Enable"

### Post-Installation Setup

#### ✅ Automatic MIME Type Registration
MIME types are registered automatically when you enable the app:

```bash
php occ app:enable threedviewer
```

**Expected output:**
```
threedviewer enabled
...
Register 3D model MIME types and create config files (threedviewer)
  ✓ Registered: .glb => model/gltf-binary
  ✓ Registered: .gltf => model/gltf+json
  ✓ Registered: .obj => model/obj
  ✓ Registered: .stl => model/stl
  ✓ Registered: .ply => model/ply
  ✓ Registered: .dae => model/vnd.collada+xml
  ✓ Registered: .3mf => model/3mf
  ✓ Registered: .fbx => model/x.fbx
  ✓ Registered: .3ds => application/x-3ds
  ✓ Updated: /path/to/config/mimetypemapping.json
  ✓ Updated: /path/to/config/mimetypealiases.json
  ✓ Regenerated JavaScript MIME type mappings
...done. MIME types registered successfully.
```

#### Rescan Existing Files (if applicable)
If you already have 3D model files uploaded before installing the app:

```bash
php occ files:scan --all
```

## 👤 User Guide

### Opening a 3D Model

1. **Navigate to Files** - Open Nextcloud Files app
2. **Browse to your 3D model files**
3. **Click on any supported 3D file** (`.glb`, `.gltf`, `.obj`, `.stl`, etc.)
4. **The 3D viewer will open automatically**

### Navigation Controls

#### Mouse Controls
| Action | Control | Description |
|--------|---------|-------------|
| **Rotate** | Left click + drag | Orbit around the model |
| **Zoom** | Mouse wheel | Zoom in/out |
| **Pan** | Right click + drag | Move the view |
| **Reset View** | Double-click | Return to initial view |

#### Touch Controls (Mobile)
| Action | Gesture | Description |
|--------|---------|-------------|
| **Rotate** | One finger drag | Orbit around the model |
| **Zoom** | Pinch | Zoom in/out |
| **Pan** | Two finger drag | Move the view |
| **Reset** | Double-tap | Return to initial view |

### Toolbar Features

#### Main Toolbar
- **Reset View** (🔄) - Return to initial camera position
- **Fit to View** (📐) - Frame the model optimally
- **Grid/Axes** toggles - Show/hide reference helpers
- **Wireframe** toggle - Switch between solid and wireframe rendering
- **Face Labels** toggle - Show/hide orientation markers
- **3D Controller** toggle - Enable/disable circular camera controller
- **Camera Projection** toggle - Switch between perspective and orthographic views
- **Export** button - Export model in various formats
- **Comparison mode** (⚖️) - Load and compare two models
- **Performance** (⚡) - Adjust rendering quality with visual overlay
- **Background** - Change background color
- **Help** (❓) - Open comprehensive help panel

#### Comparison Mode
1. **Enable Comparison** - Click the comparison button
2. **Select Model** - Choose from your Nextcloud files
3. **Toggle Visibility** - Show/hide original and comparison models
4. **Fit Both** - Position models side-by-side and frame both

### Performance Settings

The viewer includes intelligent performance monitoring with 5 quality presets and visual overlay:

| Mode | Pixel Ratio | Shadows | Antialias | Target FPS | Use Case |
|------|-------------|---------|-----------|------------|----------|
| **Auto** | Detected | Detected | Detected | 60 | **Default** - Smart detection |
| **Low** | 0.5x | ❌ | ❌ | 30 | Old hardware, mobile devices |
| **Balanced** | 1.0x | ✅ | ✅ | 60 | Mid-range systems |
| **High** | 1.5x | ✅ | ✅ | 60 | Good desktops (recommended) |
| **Ultra** | 2.0x | ✅ | ✅ | 120 | High-end gaming PCs |

### 3D Camera Controller

The circular controller provides intuitive camera navigation:

#### Controller Features
- **Circular Interface**: Drag around the circle to rotate the camera
- **Zoom Control**: Use the center wheel or scroll to zoom in/out
- **Directional Nudging**: Click directional arrows for precise positioning
- **View Snapping**: Quick access to predefined views (Front, Back, Left, Right, Top, Bottom)
- **Smooth Animations**: Eased transitions between camera positions
- **Persistence**: Controller position and visibility preferences are saved

#### Usage
1. **Enable Controller**: Click the controller toggle button in the toolbar
2. **Rotate**: Drag around the circular interface
3. **Zoom**: Use the center wheel or mouse scroll
4. **Snap Views**: Click the directional arrows for quick positioning
5. **Customize**: Right-click for additional options

### Face Labels

Display orientation markers on model faces:

#### Features
- **Automatic Positioning**: Labels appear on each face of the model's bounding box
- **Clear Markers**: TOP, BOTTOM, FRONT, BACK, LEFT, RIGHT labels
- **Styled Display**: Semi-transparent background with white text and green border
- **Toggle Control**: Show/hide labels as needed
- **Performance Optimized**: Uses CSS2D rendering for crisp display

#### Usage
1. **Enable Labels**: Click the face labels toggle in the toolbar
2. **View Orientations**: Labels automatically appear on visible faces
3. **Toggle Off**: Click again to hide labels

### Export Functionality

Export models in various formats:

#### Supported Formats
- **GLB**: Binary glTF format (recommended)
- **STL**: 3D printing format
- **OBJ**: Wavefront format with materials
- **3MF**: For slicers, with the model's unit
- **PLY**: For scans, with vertex colours
- **USDZ**: Apple's AR format

#### Usage
1. **Open Export**: Open the tools panel (Tools) and its Export section
2. **Select Format**: Choose a format from the list
3. **Download**: Press Export and the file downloads

#### Save Next to the Model
To keep the export in Nextcloud instead, press **Save {format} next to the model** under the format list (for example "Save STL next to the model"). The file is written into the model's own folder, so your desktop sync client brings it to the computer running your slicer, and others who can open the folder find it there. If a file of that name is already there, the copy is called "bracket (2).stl" and nothing is replaced.

The button is shown only when you are logged in and may add files to the model's folder; on a public link, or in a folder shared with you read-only, Export downloads as before. If the save fails (no space left, say), the viewer says why, and Export still downloads.

### Parts

The Parts section of the tools panel lists the model's parts as a tree. Parts without a name are called "Mesh 3" or "Group 2", with their material's name beside them when they have one.

- **Choose** a row to tint that part in the model. Clicking a part in the model chooses it in the list.
- **Hide** a part or show it again; a hidden part cannot be measured or clicked, but exports and thumbnails still show every part.
- **Isolate** shows only the chosen part. **Zoom to** moves the camera to it, and **Show all** brings everything back.
- **Filter** finds parts by name anywhere in the tree.
- From the keyboard: the arrow keys move, Right and Left open and close a row, Enter chooses, and H, I and Z hide, isolate and zoom.
- **IFC files** list their elements under the storey, building or space that holds them. Choosing one shows its type, storey, property sets and quantities.

Scans and Gaussian splats have no parts, and their Parts row says so.

### View in AR

On a phone or tablet that can do it, the **AR** button in the viewer's toolbar (or **View in AR** in the tools panel's Export section) puts the open model in your room at its real size, taken from the file's unit: a 100 mm part is 100 mm on your table. On a public link and in the Files preview, **View in AR** is the first of the buttons at the bottom right, so someone you share a model with can see it in their room without an account.

- **iPhone and iPad (Safari):** the model opens in AR Quick Look. Use Safari: other iPhone browsers, Brave, Chrome and Firefox among them, cannot open AR Quick Look from a web page. In them the button still shows, and pressing it says to open the page in Safari. If preparing a large model takes long enough that Safari no longer counts your tap, the button changes to **Open in AR**; tap it again.
- **Android (Chrome):** point the phone at the floor and move it slowly until it says "Tap to place the model". Tap the floor to place the model, tap somewhere else to move it, and press **Exit AR** to go back to the viewer.

The button is not shown on desktops, and it is off for scans and splats. A model over a million triangles on an iPhone (three million on Android) is turned down with a message. A model embedded on another website does not offer View in AR, because the website would have to allow it; the frame's **Open in Nextcloud** link leads to the share page, which does.

### The 3D Tab in the Files Sidebar

In the Files app, open a model's details (the **Details** action, or the sidebar button) and choose the **3D** tab. It shows:

- **Format** and **Size**: width × depth × height in the unit the file is in. When the format records no unit (STL, OBJ, PLY, OFF, 3DS) the tab says the unit is a guess; once someone who can edit the file has set it in the viewer's Model Statistics, it says the unit was set for the file, and every reading follows. A format that records its own unit (glTF, STEP, IFC, a Rhino file...) is shown in it with no remark.
- **Surface area** and **Volume**, where the model has them (the volume says when it assumes the model is closed), **Triangles**, **Vertices**, **Parts**, **Materials** and **Textures** for a mesh; **Points** for a scan, **Splats** for a splat, **Layers** and **Print time** for G-code (the slicer's own estimate, when the file has one).
- **Notes**: how many the model has, and a link that opens the model at the first one.
- **Open in 3D Viewer**, which opens the model over the Files list (or on its own page where there is no Viewer app). Hold Ctrl, Cmd or Shift to open it in a new tab.

The numbers are measured by your browser, never the server: while a thumbnail is made, when the viewer opens the model, and by the tab itself when nobody has measured this version yet. The tab then loads the model the way a background thumbnail does, within your limits (**Personal Settings › Thumbnails**: largest file, time per file, download per folder), and, when you can edit the file, keeps the result for everyone who can open it (as a thumbnail is kept); if you can only read the file you see the same numbers, measured in your own browser each time. A model over the limits is called too large to measure here, and the button opens it. The numbers belong to one version of the file: when the file is edited the tab measures again, and a deleted file's numbers are removed. A `.nc` or `.g` file, which other programs use too, is measured only when you press **Measure this file**.

The tab is for signed-in users on Nextcloud 31 to 36, and not on public links. It works with the keyboard (the tab list, the notes link and the button), follows the theme and right-to-left layouts.

### Link Previews and the Smart Picker

Paste a link to a model into Talk, Text, Collectives, Deck or another app that shows link previews, and it shows as a card: the model's thumbnail, its name, format and size, and an **Open in 3D Viewer** button. A link made with "Copy link to this view" opens at that view. Only people who can open the file see the card; for anyone else the link stays a plain link.

To insert a model without copying its link, choose **3D models** in the Smart Picker and search by name.

### Note Notifications and Activity

When someone adds a note to a model, the model's owner and everyone who has written a note on it before get a notification, which opens the model at that note. A run of notes by one person on one model, each within ten minutes of the last, is one notification that counts them. Nobody is told about their own notes.

Adding, changing, resolving, replying to and deleting notes also shows in the Activity stream of everyone who can open the model, under the **3D Viewer** filter and on the file's Activity tab. Notifications and stream entries name the person and the file, never what the note says. Under **Settings › Notifications**, the 3D Viewer activity can be turned off in the stream or turned on for email.

### Reviewing Notes

Notes work as a review of the model. Everything here is for people who may add notes to it; people who can only view the model see the same states and threads but cannot change them. A public link opens the model without its notes.

- **Resolve and reopen.** **Resolve** on a note marks it resolved, with who did it and when; **Reopen** puts it back. Every note starts open, those made before this feature included. A resolved note stays in the list, marked as resolved, and its marker in the scene is hidden. Tick **Show resolved notes in the scene** to draw them dimmed. Measurements and angles are notes too and can be resolved.
- **Filter.** **All**, **Unresolved** and **Resolved** above the list each show how many notes they hold. A link to a note shows it whatever the filter says.
- **Replies.** Under a note, **Reply** adds to its thread. Replies are text only, shown oldest first with who wrote them and when. Anyone who may add notes may edit or delete any reply, as they may any note; deleting a note deletes its replies. A reply to a resolved note leaves it resolved.
- **Mentions.** Type **@** in a note's text or a reply and pick someone from the list, which offers the people who can open the model. They are shown by name everywhere, including the note's label in the scene. An @ only becomes a person if they can open the model and Nextcloud's people search would show them to you, under the administrator's sharing and user-enumeration settings; otherwise it stays plain text. A person you mention gets a notification, "*Name* mentioned you in a note on *file*", that opens the model at the note. Someone who cannot open the model is never told, you are never told about yourself, and someone who would also have been told that a note was added gets the mention alone. A note's text is saved as you type, so a name at the very end of it counts once something follows it; a reply counts at once.

### Camera Projection Toggle

Switch between camera projection modes:

#### Projection Types
- **Perspective**: Natural 3D view with depth perception
- **Orthographic**: Technical view without perspective distortion

#### Usage
1. **Toggle Projection**: Click the projection button in the toolbar
2. **Perspective Mode**: Default view for general viewing
3. **Orthographic Mode**: Better for technical analysis and measurements

### Visual Features

#### Grid System
- **Dynamic sizing**: Grid adjusts based on model dimensions
- **Smart positioning**: Appears at the bottom of the model
- **Professional appearance**: Clean, subtle styling
- **Toggle control**: Can be hidden/shown as needed

#### Lighting
- **Multi-light setup**: A main light, a weaker one from the other side, and ambient light; see `src/utils/viewerLights.js`
- **Shadow mapping**: Enabled for realistic depth perception
- **Performance aware**: Adjusts based on device capabilities

#### Background
- **Theme integration**: Automatically matches Nextcloud theme
- **Custom colors**: Choose from preset background colors
- **Gradient options**: Smooth gradient backgrounds available

## 👨‍💻 Developer Guide

### Prerequisites

- **PHP**: 8.1 or higher
- **Node.js**: 22 or higher
- **Composer**: Latest version
- **Git**: For version control
- **Nextcloud**: 30–32 (for testing)

### Development Environment Setup

1. **Clone Repository**
   ```bash
   git clone https://github.com/maz1987in/3Dviewer-Nextcloud.git
   cd 3Dviewer-Nextcloud
   ```

2. **Install Dependencies**
   ```bash
   composer install
   npm install
   ```

3. **Build/Watch Frontend**
   ```bash
   # Build once (Vite)
   npm run build

   # Watch mode during development
   npm run watch
   ```

4. **Set Up Nextcloud**
   ```bash
   # Symlink to Nextcloud apps directory
   ln -s /path/to/3Dviewer-Nextcloud /path/to/nextcloud/apps/threedviewer
   ```

5. **Enable App**
   ```bash
   php occ app:enable threedviewer
   ```

### Project Structure

#### Backend Structure
```
lib/
├── Controller/
│   ├── ApiController.php          # OCS endpoints: /api, /api/files, /api/file/{id}
│   ├── FileController.php         # App routes: /file/{id}, /files
│   ├── PublicFileController.php   # Public share routes: /public/file/...
│   └── BaseController.php
├── Service/
│   ├── ModelFileSupport.php       # Supported extensions/MIME mapping
│   ├── FileService.php
│   ├── ShareFileService.php
│   └── ResponseBuilder.php
├── Repair/
│   ├── RegisterThreeDMimeTypes.php     # Install: Register MIME types
│   └── UnregisterThreeDMimeTypes.php   # Uninstall: Clean up MIME types
└── AppInfo/
    └── Application.php
```

#### Frontend Structure
```
src/
├── components/
│   └── ThreeViewer.vue            # Main viewer (measurement, annotation, comparison)
├── composables/                   # useScene, useCamera, useModelLoading
├── loaders/
│   ├── registry.js                # Extension -> loader module mapping
│   └── types/                     # gltf, obj, stl, ply, fbx, 3mf, 3ds, dae, x3d, vrml
├── utils/
│   └── error-handler.js
├── viewer-entry.js                # Entry point mounted by Nextcloud
└── main.js
```

### Development Workflow

#### Available Commands
```bash
# Development
make dev          # Start development server
make watch        # Start development server with watch mode
make build        # Build the application

# Testing
make test         # Run all tests
make test-unit    # Run PHP unit tests
make test-e2e     # Run end-to-end tests
make test-smoke   # Run smoke tests

# Code Quality
make lint         # Run all linting
make lint-fix     # Fix linting issues
make psalm        # Run static analysis
make rector       # Run code modernization

# Maintenance
make clean        # Clean build artifacts
make ci           # Run CI pipeline locally
```

#### Code Style

**PHP Code Style:**
```bash
composer cs:check
composer cs:fix
```

**JavaScript Code Style:**
```bash
npm run lint
npm run lint:fix
```

### Testing

#### PHP Tests
```bash
# Run unit tests
composer test:unit

# Run with coverage
composer test:coverage
```

#### JavaScript Tests
```bash
# Run Jest tests
npm test

# Run with watch mode
npm run test:watch

# Run with coverage
npm run test:coverage
```

#### End-to-End Tests
```bash
# Run Playwright tests
npm run test:e2e

# Run with browser UI
npm run test:e2e:headed

# View test report
npm run test:e2e:report
```

### Adding New Features

#### Adding a New 3D Format

1. **Backend Support**
   ```php
   // lib/Service/ModelFileSupport.php
   public function getSupportedExtensions(): array
   {
       return [
           'glb', 'gltf', 'obj', 'stl', 'ply',
           'fbx', '3mf', '3ds', 'vrml', 'x3d',
           'newformat' // Add new format
       ];
   }
   ```

2. **Frontend Loader**
   ```javascript
   // src/loaders/types/newformat.js
   import * as THREE from 'three';
   import { NewFormatLoader } from 'three/examples/jsm/loaders/NewFormatLoader';
   
   export async function loadNewFormat(arrayBuffer, options = {}) {
     const loader = new NewFormatLoader();
     const result = await loader.parseAsync(arrayBuffer);
     
     return {
       scene: result.scene,
       animations: result.animations || [],
       metadata: result.metadata || {}
     };
   }
   ```

3. **Register Loader**
   ```javascript
   // src/loaders/registry.js
   import { loadNewFormat } from './types/newformat.js';
   
   const loaders = {
     'newformat': loadNewFormat,
     // ... other loaders
   };
   ```

### Building and Deployment

#### Development Build
```bash
npm run dev
```

#### Production Build
```bash
npm run build
```

#### Build Verification
```bash
# Check for uncommitted changes after build
make build
git status  # Should show no changes
```

## 🔌 API Reference

### Base URLs
- **OCS base**: `/ocs/v2.php/apps/threedviewer`
- **App base**: `/apps/threedviewer`

### Authentication
All API endpoints require authentication. Include the following headers:
```http
OCS-APIRequest: true
Accept: application/json
X-Requested-With: XMLHttpRequest
```

### File Management

#### List Files (OCS)
```http
GET /ocs/v2.php/apps/threedviewer/api/files
OCS-APIRequest: true
```

Response body is a JSON object with `files: [{ id, name, path, size, mtime, mimetype }]`.

#### Stream File (App Route)
```http
GET /apps/threedviewer/file/{fileId}
```

Responses: 200 stream, 401 unauthorized, 404 not found, 415 unsupported.

#### Public Share Streaming
```http
GET /ocs/v2.php/apps/threedviewer/public/file/{token}/{fileId}
GET /ocs/v2.php/apps/threedviewer/public/file/{token}/{fileId}/dep/{name}
GET /ocs/v2.php/apps/threedviewer/public/file/{token}/{fileId}/mtl/{mtlName}   # deprecated alias of /dep/
```

`/dep/{name}` streams a companion file (material, texture, glTF buffer) for the model
identified by `{fileId}`, and only when that model declares the name. Responses: 200
stream, 404 not declared or not found, 415 unsupported.

### Frontend Component API

#### Vue Component Events
The `ThreeViewer` component emits the following events:

```javascript
<ThreeViewer @model-loaded="onModelLoaded" @error="onError" />
```

**Available Events:**
- `model-loaded` - Emitted when model loads successfully
- `model-aborted` - Emitted when loading is cancelled
- `error` - Emitted when an error occurs
- `reset-done` - Emitted when camera reset completes

#### Component Methods
```javascript
// Load a 3D model by file ID
this.$refs.viewer.loadModel(123);

// Cancel current loading operation
this.$refs.viewer.cancelLoad();

// Reset camera to initial position
this.$refs.viewer.resetCamera();

// Toggle grid visibility
this.$refs.viewer.toggleGrid();

// Toggle axes visibility
this.$refs.viewer.toggleAxes();

// Toggle wireframe mode
this.$refs.viewer.toggleWireframe();

// Fit model to view
this.$refs.viewer.fitToView();
```

### Configuration API

#### Environment Variables
| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `THREEDVIEWER_MAX_FILE_SIZE` | integer | 104857600 | Maximum file size in bytes |
| `THREEDVIEWER_ENABLE_COMPRESSION` | boolean | true | Enable DRACO/KTX2 support |
| `THREEDVIEWER_DEBUG_MODE` | boolean | false | Enable debug logging |
| `THREEDVIEWER_GRID_SIZE` | integer | 10 | Default grid size |
| `THREEDVIEWER_GRID_DIVISIONS` | integer | 10 | Default grid divisions |

## 🐛 Troubleshooting

### Most Common Issues

#### ❌ 3D Files Download Instead of Opening in Viewer

**This is the #1 most common issue!** If clicking a 3D file downloads it instead of opening the viewer, your MIME types are not configured correctly.

**Solution:**
1. Verify MIME types are registered: Check if `config/mimetypemapping.json` exists
2. Update MIME type database: `php occ maintenance:mimetype:update-db`
3. Rescan existing files: `php occ files:scan --all`
4. Clear browser cache and reload Nextcloud Files app

#### Viewer Not Loading

**Symptoms:**
- Blank screen when clicking 3D files
- Error message "Viewer failed to load"
- Browser console shows JavaScript errors

**Solutions:**
1. **JavaScript Bundle Not Loading:**
   ```bash
   cd /path/to/nextcloud/apps/threedviewer
   npm install
   npm run build
   ```

2. **Permission Issues:**
   ```bash
   chown -R www-data:www-data /path/to/nextcloud/apps/threedviewer/
   chmod -R 755 /path/to/nextcloud/apps/threedviewer/
   ```

3. **Missing Dependencies:**
   ```bash
   composer install --no-dev --optimize-autoloader
   npm install
   ```

#### Models Not Displaying

**Symptoms:**
- Viewer loads but shows empty scene
- Error message "Model failed to load"
- Loading spinner never stops

**Solutions:**
- **Unsupported Format**: Convert to supported format (GLB, GLTF, OBJ, STL, PLY, FBX)
- **File Too Large**: Compress the model or increase PHP memory limit
- **Corrupted File**: Re-upload the file

#### Performance Issues

**Symptoms:**
- Slow loading times
- Choppy animation
- Browser becomes unresponsive
- High memory usage

**Solutions:**
- **High Memory Usage**: Close other browser tabs, reduce model complexity
- **Slow Loading**: Use compressed formats (GLB with DRACO), optimize model geometry
- **Choppy Animation**: Reduce model complexity, lower render quality

### Debug Mode

Enable debug mode for troubleshooting:

1. **Check Logs**
   ```bash
   # Check Nextcloud logs
   tail -f /path/to/nextcloud/data/nextcloud.log
   
   # Check web server logs
   tail -f /var/log/apache2/error.log
   # or
   tail -f /var/log/nginx/error.log
   ```

2. **Browser Console**
   - Open browser developer tools
   - Check console for JavaScript errors
   - Check network tab for failed requests

### Getting Help

1. **Check Documentation**: Review this guide and other docs
2. **Search Issues**: Check [GitHub Issues](https://github.com/maz1987in/3Dviewer-Nextcloud/issues)
3. **Create Issue**: Provide detailed error information
4. **Community Support**: Ask in [GitHub Discussions](https://github.com/maz1987in/3Dviewer-Nextcloud/discussions)

## 🤝 Contributing

### Code Standards
- Follow **PSR-12** for PHP code
- Use **ESLint** configuration for JavaScript/TypeScript
- Follow **Stylelint** rules for CSS/SCSS
- Write **comprehensive tests** for new features
- Update **documentation** for new features

### Pull Request Process
1. **Fork** the repository
2. **Create** a feature branch
3. **Make** your changes
4. **Add tests** for new functionality
5. **Update documentation** if needed
6. **Run** the full test suite
7. **Submit** a pull request

### Commit Message Format
Use conventional commits:
```
feat: add new feature
fix: fix bug
docs: update documentation
style: format code
refactor: refactor code
test: add tests
chore: maintenance tasks
```

## 📊 Performance Metrics

### Bundle Size Limits
| Bundle | Raw (bytes) | Gzip (bytes) |
|--------|------------:|-------------:|
| `threedviewer-main.mjs` | 950,000 | 260,000 |
| `gltf-*.chunk.mjs` | 120,000 | 40,000 |
| `FBXLoader-*.chunk.mjs` | 120,000 | 50,000 |

### Supported File Sizes
- **Small models**: < 1MB (instant loading)
- **Medium models**: 1-10MB (fast loading with progress)
- **Large models**: 10-100MB (streaming with abort support)
- **Very large models**: > 100MB (progressive loading)

## 📄 License

This project is licensed under the AGPL-3.0 License. See [LICENSE](../LICENSE) for details.

## 📞 Support

- **Issues**: [GitHub Issues](https://github.com/maz1987in/3Dviewer-Nextcloud/issues)
- **Documentation**: This documentation directory
- **Community**: [GitHub Discussions](https://github.com/maz1987in/3Dviewer-Nextcloud/discussions)

---

For specific technical details, see the [Technical Documentation](TECHNICAL.md) and [Implementation Guide](IMPLEMENTATION.md).
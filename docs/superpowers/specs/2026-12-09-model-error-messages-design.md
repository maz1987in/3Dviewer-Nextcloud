# Say why a model did not open, in the viewer's language

## Why

When a model does not open, the full viewer shows a box with a headline, details and suggestions, and App shows a toast with the error's message.

- The headline and suggestions come from the error's `type` (`utils/error-handler.js`). The loaders' errors carry none. `handleLoaderError` guesses one by looking for English words such as "parse" or "format" in the message. Most messages match none, so the headline is "An unexpected error occurred. Please try again." and the suggestions are "Try refreshing the page" and "Check the browser console".
  - For an empty STL, a damaged OFF or a binary G-code file, both are wrong: trying again does not help.
- The details, and the toast, are the loader's English message with a `[LoaderName]` prefix:
  - "[StlLoader] No valid geometry found in STL file"
  - "[OffLoader] OFF parse error at token 12: expected integer, got "x""
  - A person using the viewer in German, Spanish or Arabic reads them in English.
- The few messages that are translated (point clouds, splats) still get the prefix and the generic headline.

## Goals

- A model that does not open because its file is empty, damaged, of a variant the viewer cannot read, missing or not the person's to open says so in the viewer's language, with a headline and suggestions that fit.
- The loader's original English text is kept as the error's `cause`, so the console and logs keep it.

## Non-goals

- Errors raised inside three.js or other libraries outside the parse call a loader wraps. They keep today's path: the general headline, and their English text as details.
- Errors a person cannot cause with a file, such as a loader that does not implement a method or a blocked blob URL.
- Companion files (textures, materials, USD layers) that fail to download. A missing companion is already reported by the skipped-files notice and does not stop the model opening.
- The Files app's viewer (`ViewerComponent`), which hands the error to Nextcloud's viewer.

## Approach

**Chosen: typed errors at the throw.** `utils/error-handler.js` (a chunk the loaders already share) makes an error with a `type` from `ERROR_TYPES`, a translated message, and the original as its `cause`:

- `noGeometry(format, cause)` → `EMPTY`: "No geometry was found in this {format} file."
- `unreadable(format, cause)` → `PARSING`: "This {format} file couldn't be read. It may be damaged or incomplete."
- `modelError(type, message, cause)` for the rest, with a message translated where it is thrown.

`handleLoaderError` is left as it is: it is reached only through `BaseLoader.load`, which the registry does not call. `createErrorState` leaves out details that only repeat the headline. App's toast shows a typed error's message as it is, without its English keyword matching.

The alternative was to translate by mapping each English message to a translated one where it is shown. That keeps the loaders untouched, but the mapping goes stale silently as messages change, and the keyword guess keeps picking headlines from English words.

## The errors

| Where | Kind | Message |
|---|---|---|
| STL, PLY, OBJ, OFF (no faces, or a header that declares none), FBX, AMF, 3DS, 3DM, X3D, DAE (no scene), dotbim (no elements), IFC, FCStd (no BREP, or nothing tessellated), STEP/IGES/BREP (OCCT gives no meshes), USD/USDZ, G-code (empty or no moves), 3MF (no models) | `EMPTY` | No geometry was found in this {format} file. |
| OFF that is not OFF, or breaks mid-file; dotbim that is not JSON or lacks its arrays; VRML that does not parse; X3D whose XML does not parse; 3MF that is not a ZIP or does not parse; 3DM that rhino3dm cannot decode (a decoder that cannot be downloaded keeps its own error); OCCT import failure; STL, DAE, AMF, FBX, glTF and GLB that their three.js loader cannot parse (a file a glTF names that cannot be fetched keeps its own error) | `PARSING` | This {format} file couldn't be read. It may be damaged or incomplete. |
| Binary OFF | `FORMAT` | Binary OFF files can't be opened here. Save the model as a text OFF file. |
| Binary G-code | `FORMAT` | Binary G-code can't be opened here. Export plain .gcode from your slicer. |
| FBX in a version FBXLoader does not read, or a 6.1 file that still does not parse once its version is patched | `FORMAT` | This FBX file is in a version the viewer can't open. Save the model as FBX 7.0 or later, or as glTF, from Blender or another 3D tool. |
| glTF 1.0 (binary, or JSON that declares 1.x) | `FORMAT` | glTF 1.0 files can't be opened here. Save the model as glTF 2.0 from Blender or another 3D tool. |
| A PLY mesh over 500 MB, a scan over 2 GB, a splat over the device's ceiling | `MEMORY` | Their messages, which say the size and the limit |
| The model's own download: 404 | `NOT_FOUND` (new) | This file could not be found. |
| The model's own download: 403 | `PERMISSION` | You do not have permission to access this file. |
| Point clouds and splats (already translated) | `PARSING`, or `FORMAT` for an .xyz of atoms | Their messages, unchanged |

New headline and suggestions:

- `EMPTY`: "This file has no model to show." Suggestions: "Check that the model was saved with its geometry", "Try re-exporting the file from the original application", "Try opening the file in another 3D application".
- `NOT_FOUND`: "This file could not be found." Suggestions: "Reload the page: the file may have been moved or deleted", "Ask its owner whether it is still shared with you".

Format names (STL, OFF, G-code) are not translated.

Retry is offered only where trying again could help: not for `EMPTY`, `NOT_FOUND`, `FORMAT`, `PARSING` or `PERMISSION`.

## Left to the implementer

Which format name each loader passes, and the wording of log lines.

# OpenSCAD, as the app ships it

What draws `.scad` files (`src/openscad/`). Nothing here is built by this repository; each file is what its project publishes, unchanged unless said so. It is committed rather than installed because none of it is on npm in this version.

| File | What it is | Version | Licence |
|---|---|---|---|
| `openscad.js`, `openscad-2026.12.19.wasm` | [OpenSCAD](https://openscad.org/)'s official build for the web, from [files.openscad.org](https://files.openscad.org/snapshots/) (the `WebAssembly-web` snapshot). The wasm is renamed, so a browser never keeps an older one | 2026.12.19 | GPL-2.0-or-later (`COPYING`) |
| `fonts.zip.wasm` | The four Liberation Sans fonts, which `text()` is drawn in | [2.1.5](https://github.com/liberationfonts/liberation-fonts) | OFL-1.1 (in the ZIP) |
| `BOSL2.zip.wasm` | The [BOSL2](https://github.com/BelfrySCAD/BOSL2) library: its `.scad` files, without examples and tests, and without most of their comments (see below) | 2.0.794, commit `e3d33174a6c971cccd78fd3d7913c18387b89a43` | BSD-2-Clause (in the ZIP); the snap pin in `joiners.scad` is based on others' work under CC BY-SA, as it says there |
| `MCAD.zip.wasm` | The [MCAD](https://github.com/openscad/MCAD) library: its `.scad` files | commit `bd0a7ba3f042bfbced5ca1894b236cea08904e26` | LGPL-2.1, some files under their own terms (in the ZIP) |

The three archives are plain ZIP files. They are named `.wasm` because Nextcloud's rules for Apache and nginx answer 404 for an app's file with an extension they don't list, and `.zip` is not on the list.

BOSL2's comments are its manual, and more than half of its size. `node scripts/pack-scad-library.mjs <zip> openscad/BOSL2.zip.wasm` takes them out of a ZIP of its `.scad` files and licence, except those that name a source, an author or a licence. Every line stays where it was, as OpenSCAD's messages name lines. The code itself is unchanged; the documented files are in its repository, at the commit above.

OpenSCAD's source for this build is at <https://github.com/openscad/openscad>, and the build's dependencies are listed in its `wasm` scripts.

SHA-256:

```
971690156a8af87b8dad9634bf8b4a46fbe456fc7651ccbf8601cfa35339250d  openscad.js
e6e7911a9e5e150231c566f6a3d9b0b545de591397b6920d4dbdeeb558405287  openscad-2026.12.19.wasm
0a131a13ad91542f4f14dbbbfa5941c1162f5746f9e91ffaa35202d26babe6e5  fonts.zip.wasm
dec941b49d2d8e08a504c9ede2a71fd99e1b876a7c8bdb33be1fd220a9dd0074  BOSL2.zip.wasm
51f7387d21b06667255e99be071cac83a390d50347b12be15c10b89a5673b560  MCAD.zip.wasm
```

The snapshot's ZIP was `3237b4953980c930c219d3697ea5fadd4d28001d99eb18543afdc2c858d6df3e`, signed with OpenSCAD's release key (`8B4F96F272252957684748770097B274E9D1428A`).

## Updating OpenSCAD

1. Download the snapshot's ZIP and its `.asc`, and check the signature.
2. Replace `openscad.js` and the wasm, named with its version, and set `ENGINE` in `src/openscad/limits.js`.
3. Run `npx jest tests/unit/openscad`. The viewer gives the engine a larger stack than it is built with, through two functions whose short names change from build to build (`ENGINE_EXPORTS` in `src/openscad/drawDesign.js`). `engine.test.js` reads them out of `openscad.js` and says when they are no longer right.
4. Update this file.

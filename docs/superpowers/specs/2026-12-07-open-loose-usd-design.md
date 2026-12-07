# Open loose USD files (.usd, .usda, .usdc) — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

USDZ opens since the last release. A USD scene is just as often saved loose, as a stage file
with its layers and textures in folders beside it:

- Blender's USD export writes a `.usdc` (or `.usda`) with its images in `textures/`.
- Houdini, Maya, Omniverse and Pixar's own samples (Kitchen Set) split a scene into a root
  layer that references one layer per asset, often each with textures of its own.

Uploaded to Nextcloud, these files cannot be opened, have no thumbnail and do not show in the
3D views. The USDZ design left them for later because they are a multi-file format.

## Goals

- A `.usd`, `.usda` or `.usdc` file opens in the viewer wherever a model opens, for a user
  who is signed in. It opens with every layer it references and every texture they name,
  upright and at its real size.
- It gets a thumbnail and a 3D tab in Files, as other models with companion files do.
- It works with the mesh tools, Compare, and Export, as a USDZ does. Export's **ZIP** writes
  the stage and the files it was opened with.

## Non-goals

- Public shares: the root layer opens on its own there, without the layers and textures it
  names. The server serves a shared model's companions only when it can read the model's
  declarations, and it cannot yet read USD's. That, and whether a referenced layer, which is
  itself a model, may be served by being named, is the next change.
- `subLayers`, `inherits`, `specializes` and variant choices: three's composer does not use
  them, so nothing they name is fetched.
- Textures in formats a USDZ cannot carry in three (EXR, TGA, TIFF and WebP). three's
  package reader keeps PNG, JPEG and AVIF; AVIF is left out too, because the server does not
  serve it as a model's companion (review finding, builder's call).

## Anti-goals

- A request for anything outside the user's own files. A path a stage names becomes a file
  in the user's folder, or nothing.
- Fetching above the model's folder. A path that climbs out of it (`../../x.usdc`), or is
  absolute (`/Users/bob/x.png`, `C:\x.png`), is looked for by its name beside the model, as
  the other formats do.
- A model that fails to open because a layer or texture is missing. It opens without it,
  and the viewer's missing-files notice names what was not found, as for an OBJ.

## Approaches

| | How | Why not / why |
|---|---|---|
| A | Give three's `USDLoader` the loose root and let it fetch what it names by URL. | three requests textures relative to the page, which the request guard turns away, and it composes no referenced layer outside a package. |
| B | **Fetch the root's companions, pack them with it into a USDZ in memory, and open that with the USDZ loader.** | Chosen. three composes a package's layers and textures, the USDZ loader already handles unit, up axis, animation and the guard against outside requests, and nothing in three is patched further. |
| C | A loader of our own that composes layers across files. | Much more code than B, for what three already does inside a package. |

## Decisions

- **Types:** `usda` is `model/vnd.usda`, IANA's registration. `usd` (text or binary) and `usdc`
  have none: `model/x-usd` and `model/x-usdc`, after the app's other unregistered types
  (`model/x-spz`). Registered in every list the parity check keeps in step, with an icon each.
- **Multi-file:** the three are `multiFile` in `viewer-config.js`. The viewer, the Files
  viewer and Compare all decide multi-file loading from that one list (`MULTI_FILE_FORMATS`),
  not from lists of their own. Before, the viewer and Compare left X3D out, and an X3D's
  textures were not loaded on the app's own page or in Compare.
- **What a stage names** (`src/loaders/usdCompanions.js`): each layer is read with three's own
  `USDAParser` or `USDCParser`. Every value in its specs is looked through, `subLayers` left
  out, for paths to a layer (`.usd`, `.usda`, `.usdc`) or an image (`.png`, `.jpg`, `.jpeg`),
  the `@` marks and a `<prim>` path removed. A fetched layer that three's parser cannot read is
  not packed and is reported missing, since three would fail to open the whole package.
- **Where a companion goes in the package:** under the key three's composer looks it up by,
  worked out with three's own `LoaderUtils.resolveURL` from the folder of the layer that names
  it, `./` removed and `.` and `..` folded (`parts/../textures/a.png` is `textures/a.png`).
  three does not fold them, so the USDZ loader teaches its composer to
  (`USDComposer._resolveFilePath`, wrapped once). Unfolded, two layers that name each other
  through `..` made a longer key on every turn and the search never ended, and every spelling
  of one file was another copy in the package (review finding).
- **Where it is in the user's files:** the same path resolved against the layer's folder, `.`
  and `..` folded. A path that leaves the root model's folder, or is absolute, is the name
  beside the model. A path not found is tried by its name beside the model too.
- **How many:** the stage and what it names are read breadth-first, each file once, at most
  256 files. A layer's own companions are found after it is fetched.
- **Packing:** the root first, under its own name, then each companion under its key, with
  `fflate`'s `zipSync` and no compression. The USDZ loader opens it. The root is the first
  entry, as AOUSD's package rules and three expect.
- **Unit:** as for USDZ: the stage's `metersPerUnit`, centimetres when it gives none. The unit
  code reads `usd`, `usda` and `usdc` as it reads `usdz`.
- **Thumbnails:** the background worker finds the companions the same way, through the file
  lookup it uses for other formats and within its download budget.
- **Public shares:** the viewer does not look for a USD file's companions on a public share,
  so it makes no request the server would refuse.

## Left to the builder

- Fixtures: written with OpenUSD (`usd-core`): a USDA root that references a USDC part, whose
  texture is in a sibling folder named through `..`.

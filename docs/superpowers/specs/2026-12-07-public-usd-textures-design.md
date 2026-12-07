# A loose USD stage's textures on a public link — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).
Follows [open loose USD](2026-12-07-open-loose-usd-design.md), which left public links out.

## Why

On a public link a loose USD stage opened alone, untextured. The most common loose stage is
a Blender export: one `.usdc` with its images in `textures/` beside it. Shared by link, it
should look as it does for its owner.

## Goals

- A stage shared by link opens with the PNG and JPEG textures it names itself, text
  (`.usda`, text `.usd`) or binary (`.usdc`, binary `.usd`).

## Non-goals

- The layers a stage references, and their textures. A layer is a model, and the server
  never serves a model because the shared one names it: being named is not being shared.
  Changing that rule is the owner's call, not this change's.
- AVIF, EXR and the other image formats the viewer leaves out signed in.

## Anti-goals

- A name the stage does not declare being served (the name-guessing oracle the resolver
  exists to prevent).
- A crafted stage costing the server more than a small, bounded amount of time and memory
  per request: the route has no rate limit and parses the model on each.

## Approaches

| | How | Why not / why |
|---|---|---|
| A | **The resolver reads the stage's own declarations: `@…@` values in text, the crate's token table in binary.** | Chosen. The same rule as every other format; the crate's tokens hold every asset path once, so no value decoding is needed. |
| B | Serve any image in the stage's folder. | The oracle the resolver exists to prevent. |
| C | Decode the crate's fields and values to find only asset-typed values. | Several times the code (the value representations, integer compression), for what the token table already gives. |

## Decisions

- **Text:** a forward `strpos` scan for `@…@` values on one line in the first 16 MiB, at
  most 64 images and 100,000 marks; not `preg_match_all`, which builds every match of a
  crafted layer into an array first.
- **Binary:** bootstrap → table of contents → TOKENS, with seeks (the bounded buffer when
  the storage cannot seek, as for FBX). Uncompressed before crate 0.4.0, one LZ4 block since
  (TfFastCompression's leading 0; more chunks only past 2 GB, not read). At most 4 MiB
  decompressed, and a compressed length within LZ4's bound for that, checked before it is
  read (review finding: bounded only by the file, each request read the whole model); 32
  sections, 64 images; the last TOKENS entry, as three reads it.
- **Which tokens:** those ending in `.png`, `.jpg` or `.jpeg` once trimmed, as the viewer's
  reader takes them, whichever field holds them; and of those, only the ones whose path
  names an image once normalised (a `file:` URL loses its query and fragment).
- **Client:** on a public share only images are asked for, each once by name; a layer is
  not asked for and is reported missing.

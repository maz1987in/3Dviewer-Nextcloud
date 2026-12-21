# Large GLB files in the viewer modal (#466)

## Why

A 160 MB GLB from OpenDroneMap fails to open in the Files viewer modal in Firefox with
"InternalError: allocation size overflow". In the modal, where the page's Content Security
Policy refuses `blob:` URLs, the glTF loader rewrote every GLB as a .gltf whose binary chunk
and images are base64 `data:` URIs, then handed three.js that JSON as one string. For 160 MB
that is a 224-million-character data URI inside a JSON string: Firefox cannot allocate it
(reproduced: the template literal and `JSON.stringify` throw exactly that error), and
Chromium makes several copies of the file as strings before parsing it back.

## Goal

Open a GLB of any size in the modal as it opens in the standalone viewer, with its embedded
images still loaded without `blob:` URLs.

## Approaches

1. **Rewrite only the images** (chosen). three reads a GLB's binary chunk straight from the
   ArrayBuffer; only images held in buffer views go through `blob:` URLs. So the GLB stays a
   GLB: each image named by a buffer view becomes a `data:` URI in a new JSON chunk, and the
   binary chunk is copied over as bytes. A GLB without such images is handed over unchanged.
2. Encode the base64 in pieces, or stream it: still a string the size of the file in the JSON
   three parses, so the limit only moves.
3. Allow `blob:` in the modal's policy: the policy is Nextcloud's and the viewer app's to set,
   and an app adding `blob:` to `connect-src` for every page is broader than this needs.

## Behaviour

- `embedGlbImages(arrayBuffer)` returns the ArrayBuffer itself when no image is held in a
  buffer view, else a new GLB: same header, the JSON with those images as `data:` URIs (their
  `bufferView`, `mimeType` removed), padded with spaces, then the original binary chunk.
- An unreadable GLB still says it could not be read (`unreadable('GLB')`).
- The image bytes stay in the binary chunk, unused: copying them out would mean rewriting
  every buffer view's offset, for no gain.
- Only a glTF 2.0 GLB is rewritten. glTF 1.0 and JSON text named .glb go to the loader as
  they are, which says what they are or opens them, as it does outside the modal.
- An image whose buffer view is in another buffer than the binary chunk's is left to three.

## Limits left

Measured in review: one image of about 130 MB or more is still too long a data: URI for
Firefox, and images adding up to about 400 MB make a JSON chunk longer than Chromium's
strings. Both are far past what drone and scan textures weigh; lifting them would mean
loading the images without data: URIs at all.

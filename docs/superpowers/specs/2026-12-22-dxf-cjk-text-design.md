# Chinese, Japanese and Korean text in DXF drawings

## Why

DXF text is drawn as filled letters from DejaVu Sans Condensed, which has no Chinese, Japanese or Korean. A drawing from a Chinese, Japanese or Korean CAD user, whose notes, titles and dimensions are in their own language, shows each of those characters as a question mark. The README lists this as a limitation. The viewer is translated into Simplified and Traditional Chinese, so the people it fails are among the app's users.

## Goals

- Han characters (Simplified and Traditional), kana and Hangul in a DXF's text, attributes and dimensions are drawn as letters, in the viewer and in its thumbnails.
- A drawing downloads only the part of the font its own text needs, and a drawing without such text downloads nothing more than before.
- Latin, Greek and Cyrillic text looks as it does now: DejaVu stays the first font.

## Non-goals

- Characters outside the shipped slices: the rarer Han of the extension blocks, about 2% of common Traditional characters (Big5 level 1), conjoining Hangul jamo, emoji. They stay question marks.
- Kanji in their Japanese forms, or Traditional characters in Taiwanese forms. A character Noto Sans SC has comes from it, so a few differ in a stroke from what a Japanese or Taiwanese font draws.
- OpenSCAD's `text()`, which draws in its own Liberation Sans.
- Fonts a drawing names (SHX or TrueType styles). dxf-viewer draws all text in the fonts it is given.

## Anti-goals

- A drawing in English downloading megabytes of font.
- Text vanishing because the fallback could not be loaded: the drawing then shows what DejaVu can draw, as now.
- A font fetched from outside the user's Nextcloud.

## Approaches

1. **Noto Sans SC, JP and KR, in Google's slices, picked per drawing (chosen).** Fontsource publishes each font cut into about a hundred files by how often characters are used, the slices Google Fonts serves. A character is taken from SC, else JP, else KR, and a slice is shipped only when it is the first to have some character: 94 SC slices (Han, kana, CJK punctuation), 76 JP (kanji and half-width katakana SC lacks) and 105 KR (Hangul, Hanja, unit symbols). 8.1 MB, which takes the package from 22.5 MB to about 30 MB. A drawing's text usually falls in a handful of slices of 3 to 62 KB each.
2. **One whole font.** Simplest to load, but every drawing with one Chinese character downloads 5 to 10 MB, and parsing it takes a noticeable moment.
3. **The browser's own fonts, drawn into a canvas.** No download, but dxf-viewer builds text from glyph outlines, which a page can't read from system fonts. Text would have to become pictures on planes, unlike every other line of the drawing, and look different on each computer.

The user chose the scope: Chinese, Japanese and Korean. A first version shipped SC and the Hangul of KR (4.4 MB); see "After review".

## Design

- **Vendored slices.** `fonts-cjk/` holds the slices as WOFF, named `sc-<n>.woff`, `jp-<n>.woff` and `kr-<n>.woff` after Fontsource's slice numbers, with the OFL licence and a README giving the versions and checksums. They are committed, as `openscad/` is, rather than installed: the three Fontsource packages are over 200 MB of other weights and formats. The script checks each download against the integrity pinned for it, and replaces the folder only once every slice is written. opentype.js 1.3.4 can't inflate Fontsource's WOFF tables, so `scripts/update-cjk-fonts.mjs` inflates and deflates them again with Node's zlib; the files grow 1.5%. Nextcloud serves `.woff` from an app's folder; it would answer 404 for `.json`.
- **Which slice holds a character** (`src/drawings/cjkSlices.js`, data in the generated `cjkSlices.data.js`). Each slice's ranges, as deltas in hexadecimal: 48 KB, 18 KB gzipped. The ranges are read from each slice's own character map, not from Fontsource's `unicode-range`, which names characters a slice doesn't have. It is imported only when a drawing has characters DejaVu lacks, so it is a chunk of its own. A character in several fonts belongs to the first.
- **Which characters a drawing has** (`textChars` in `src/drawings/drawingFonts.js`). The text of TEXT, MTEXT, ATTRIB, ATTDEF and DIMENSION entities, in the drawing and in its blocks, read as dxf-viewer reads it (`ParseSpecialChars`, which turns `\U+4E2D` into 中, and `MTextFormatParser` for MTEXT). A dimension drawn from its points has no text in the file, so any dimension adds what dxf-viewer writes its value with (digits and both decimal separators) and every DIMPOST suffix the file, its dimension styles or the dimension's overrides give. Taking a few characters too many, such as a font name in an MTEXT code or text on a frozen layer, costs at most a slice.
- **Loading** (`drawingFonts`). No text: nothing is loaded, as now. Otherwise DejaVu is loaded; the characters it lacks go to the fallback, which fetches the slices holding them, all at once. dxf-viewer is then given the fonts already loaded, DejaVu first, so it takes each character from the first font that has it. DejaVu failing leaves the text out, as now. A slice failing is logged, and its characters stay question marks.
- **`readDxf(buffer, loadFont, loadFallback)`.** `loadFallback(chars)` resolves to the fonts for those characters. The DXF loader passes one that fetches slices from `fonts-cjk/`; OpenSCAD's drawings, which have no text, pass none.

## Testing

- `japanese.dxf` (three kanji in code page 932) draws them as letters, not as three question marks, and asks the fallback for exactly those three characters.
- `plate.dxf` (Latin, Greek, ø and ß) never calls the fallback.
- A fallback that fails leaves the DejaVu text drawn, and warns.
- Every character the map gives a slice is in that slice's font, read from `fonts-cjk/`.
- The DXF loader fetches DejaVu and then only the slices the drawing needs.

## After review

A review of the first version found:
- **A regression.** A drawing whose only text was a dimension's measured value lost it: `textChars` read only `entity.text`, which a dimension drawn from its points leaves empty, so no font was loaded. Any dimension now adds the characters of a measured value and the DIMPOST suffixes.
- **Gaps in the shipped font.** Google's Noto Sans SC lacks 18 of the 63 half-width katakana common in Japanese CAD text (ﾅｯﾄ), kanji such as 楕, and 6% of common Traditional characters; KR's slices without Hangul held the Hanja EUC-KR files decode to, and ㎥. The user chose to add Noto Sans JP and every KR slice that adds a character (8.1 MB rather than 4.4). Noto Sans TC was measured too: about 20 more common Traditional characters for 1.8 MB, left out.
- **The generator** deleted the slices before downloading, and did not check the downloads. Both are fixed.
- Deferred: text that is never drawn (hidden, on a frozen layer) still has its slices fetched; conjoining Hangul jamo is in none of the fonts.


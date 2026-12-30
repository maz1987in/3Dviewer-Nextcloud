# The font for Chinese, Japanese and Korean, as the app ships it

What DXF text falls back to for the characters DejaVu Sans lacks (`src/drawings/drawingFonts.js`). Nothing here is drawn by hand; `scripts/update-cjk-fonts.mjs` writes every file from the packages below, with `src/drawings/cjkSlices.data.js`, the map of which slice holds which character.

| Files | What they are | From | Licence |
|---|---|---|---|
| `sc-<n>.woff` (94) | [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC) Regular: Simplified and most Traditional Han, kana and CJK punctuation | `@fontsource/noto-sans-sc` 5.3.2 | OFL-1.1 (`LICENSE`) |
| `jp-<n>.woff` (76) | [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) Regular: its slices with kanji and half-width katakana SC lacks | `@fontsource/noto-sans-jp` 5.3.2 | OFL-1.1 (`LICENSE`) |
| `kr-<n>.woff` (105) | [Noto Sans KR](https://fonts.google.com/noto/specimen/Noto+Sans+KR) Regular: its slices with Hangul, and Hanja and symbols the others lack | `@fontsource/noto-sans-kr` 5.3.2 | OFL-1.1 (`LICENSE`) |

Each file is one of the slices Google Fonts cuts the font into, by how often characters are used, numbered as [Fontsource](https://fontsource.org) numbers them. A drawing downloads only the slices its text needs, 2 to 56 KB each. A character is taken from SC, else JP, else KR, and a slice is kept only when it is the first to have some character.

The files differ from Fontsource's in two ways (`scripts/woff-lib.mjs`):

- Each table is inflated and deflated again with Node's zlib, because opentype.js 1.3.4 can't inflate Fontsource's.
- A slice has only the characters the map gives it. Those an earlier slice is asked for instead are taken out of its character map, and their outlines are emptied: half of the characters of the JP slices and a quarter of those of the KR ones. The others are drawn and spaced exactly as before. This makes the folder 2.3 MB smaller.

The packages, as `npm pack` downloaded them:

```
@fontsource/noto-sans-sc@5.3.2  sha512-xtDKISO6CeW/gY7TlhAl6DGonszf4cxSqUyqeEOev+JjnKyJBVvnGq9ldXCyypcO3np86qI48Y8EYSwQ++sj2w==
@fontsource/noto-sans-jp@5.3.2  sha512-u0L7ctzYPVNcNXSgnclPMaf/VTTmT5bE4FucRZFpQKnezCx9Q2HNFBgMGy6U6FfYkxdymu5WWstp3dxicyRsnA==
@fontsource/noto-sans-kr@5.3.2  sha512-gCoLi2nOiym9pniPK9UQXMHZmRu8ZNJgn72DU7hfOXPtTmiz81cBUWZkxCJtbpU5zPiHXzoLmjRRsrgUXPUtCg==
```

What the script wrote from them (SHA-256 of `shasum -a 256 *.woff`, run in this folder, and of the map):

```
91914fb06f2acbe6f4e6af8425c23931c82109817e7be36ed3bb29fd4c03a53e  shasum -a 256 *.woff
92d516ab16d2c8493fea9dbc48a8729c1a9ccf74fa13fc9687f966896023498d  src/drawings/cjkSlices.data.js
```

## Updating

1. Set the versions in `FONTS` in `scripts/update-cjk-fonts.mjs`, with the integrity `npm view <package>@<version> dist.integrity` gives, and run `node scripts/update-cjk-fonts.mjs`. It refuses a download that does not match, and prints what this file records.
2. Run `npx jest tests/unit/drawings`. `cjkSlices.test.js` checks that every character the map gives a slice is in that slice's font.
3. Update this file.

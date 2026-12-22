# The font for Chinese, Japanese and Korean, as the app ships it

What DXF text falls back to for the characters DejaVu Sans lacks (`src/drawings/drawingFonts.js`). Nothing here is drawn by hand; `scripts/update-cjk-fonts.mjs` writes every file from the packages below, with `src/drawings/cjkSlices.data.js`, the map of which slice holds which character.

| Files | What they are | From | Licence |
|---|---|---|---|
| `sc-<n>.woff` (94) | [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC) Regular: Simplified and most Traditional Han, kana and CJK punctuation | `@fontsource/noto-sans-sc` 5.3.2 | OFL-1.1 (`LICENSE`) |
| `jp-<n>.woff` (76) | [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) Regular: its slices with kanji and half-width katakana SC lacks | `@fontsource/noto-sans-jp` 5.3.2 | OFL-1.1 (`LICENSE`) |
| `kr-<n>.woff` (105) | [Noto Sans KR](https://fonts.google.com/noto/specimen/Noto+Sans+KR) Regular: its slices with Hangul, and Hanja and symbols the others lack | `@fontsource/noto-sans-kr` 5.3.2 | OFL-1.1 (`LICENSE`) |

Each file is one of the slices Google Fonts cuts the font into, by how often characters are used, numbered as [Fontsource](https://fontsource.org) numbers them. A drawing downloads only the slices its text needs, 3 to 62 KB each. A character is taken from SC, else JP, else KR, and a slice is kept only when it is the first to have some character.

The files differ from Fontsource's in one way: each table is inflated and deflated again with Node's zlib, because opentype.js 1.3.4 can't inflate Fontsource's. The fonts themselves are unchanged.

The packages, as `npm pack` downloaded them:

```
@fontsource/noto-sans-sc@5.3.2  sha512-xtDKISO6CeW/gY7TlhAl6DGonszf4cxSqUyqeEOev+JjnKyJBVvnGq9ldXCyypcO3np86qI48Y8EYSwQ++sj2w==
@fontsource/noto-sans-jp@5.3.2  sha512-u0L7ctzYPVNcNXSgnclPMaf/VTTmT5bE4FucRZFpQKnezCx9Q2HNFBgMGy6U6FfYkxdymu5WWstp3dxicyRsnA==
@fontsource/noto-sans-kr@5.3.2  sha512-gCoLi2nOiym9pniPK9UQXMHZmRu8ZNJgn72DU7hfOXPtTmiz81cBUWZkxCJtbpU5zPiHXzoLmjRRsrgUXPUtCg==
```

What the script wrote from them (SHA-256 of `shasum -a 256 *.woff`, run in this folder, and of the map):

```
f59ce3ece6d1d2b8060cfc7b3f6dc2abf5bf99db1d3ea1deb10de2eb3aef0d6f  shasum -a 256 *.woff
7125aab9c4aff77a6e66f50d389f7620b6d7cf6315e72282c636d7157a4a1161  src/drawings/cjkSlices.data.js
```

## Updating

1. Set the versions in `FONTS` in `scripts/update-cjk-fonts.mjs`, with the integrity `npm view <package>@<version> dist.integrity` gives, and run `node scripts/update-cjk-fonts.mjs`. It refuses a download that does not match, and prints what this file records.
2. Run `npx jest tests/unit/drawings`. `cjkSlices.test.js` checks that every character the map gives a slice is in that slice's font.
3. Update this file.

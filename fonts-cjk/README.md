# The font for Chinese, Japanese and Korean, as the app ships it

What DXF text falls back to for the characters DejaVu Sans lacks (`src/drawings/drawingFonts.js`). Nothing here is drawn by hand; `scripts/update-cjk-fonts.mjs` writes every file from the packages below, with `src/drawings/cjkSlices.data.js`, the map of which slice holds which character.

| Files | What they are | From | Licence |
|---|---|---|---|
| `sc-<n>.woff` (94) | [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC) Regular: Simplified and Traditional Han, kana and CJK punctuation | `@fontsource/noto-sans-sc` 5.3.2 | OFL-1.1 (`LICENSE`) |
| `kr-<n>.woff` (86) | [Noto Sans KR](https://fonts.google.com/noto/specimen/Noto+Sans+KR) Regular: its slices that hold Hangul | `@fontsource/noto-sans-kr` 5.3.2 | OFL-1.1 (`LICENSE`) |

Each file is one of the slices Google Fonts cuts the font into, by how often characters are used, numbered as [Fontsource](https://fontsource.org) numbers them. A drawing downloads only the slices its text needs, 15 to 55 KB each. A character both fonts have is taken from Noto Sans SC.

The files differ from Fontsource's in one way: each table is inflated and deflated again with Node's zlib, because opentype.js 1.3.4 can't inflate Fontsource's. The fonts themselves are unchanged.

The packages, as `npm pack` downloaded them:

```
@fontsource/noto-sans-sc@5.3.2  sha512-xtDKISO6CeW/gY7TlhAl6DGonszf4cxSqUyqeEOev+JjnKyJBVvnGq9ldXCyypcO3np86qI48Y8EYSwQ++sj2w==
@fontsource/noto-sans-kr@5.3.2  sha512-gCoLi2nOiym9pniPK9UQXMHZmRu8ZNJgn72DU7hfOXPtTmiz81cBUWZkxCJtbpU5zPiHXzoLmjRRsrgUXPUtCg==
```

What the script wrote from them (SHA-256 of `shasum -a 256 *.woff`, run in this folder, and of the map):

```
88cd233270f974acb10d7494fb18740f72179e9a5eeb766e7377e8cd0f833c30  shasum -a 256 *.woff
c78b5aba40f43c11fc1e64f1857705787fcf1bbc22e663fafb3a993086e90e46  src/drawings/cjkSlices.data.js
```

## Updating

1. Set the versions in `FONTS` in `scripts/update-cjk-fonts.mjs`, and run `node scripts/update-cjk-fonts.mjs`. It prints what this file records.
2. Run `npx jest tests/unit/drawings`. `cjkSlices.test.js` checks that every character the map gives a slice is in that slice's font.
3. Update this file.

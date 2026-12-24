# Models lit as brightly as they are coloured

## Why

Every model without its own look (STL, STEP, plain OBJ) opens as a near-black block, and a
white truck opens grey, in the full viewer, the preview in Files and public links alike. Its
thumbnail beside it looks right.

There are three causes:

1. **Lights in physical units.** Under three's lights, a white surface facing a light of
   intensity 1 shows 1/π of it. The thumbnails allow for this since they were first too dark;
   the viewers do not. No preset makes up for it: Flat is darker than Default.
2. **One light for the three faces one sees.** The preview lights a model from (1, 1, 1), so the
   top, front and side of anything square come out in the same grey and a cube is a flat shape.
   In the full viewer the top and the side do. From behind, three faces have no light at all.
3. **A lamp that lights nothing.** The third light is a point light 17 units away. Its light
   falls off with the square of the distance, so it adds nothing to most models, and a bright
   spot to one large enough to reach it.

## Measured

A cube of the grey an STL opens in (`#888888`) and the white body of a truck, in Default:

| | Front of the cube | White roof |
|---|---|---|
| Full viewer, before | `#333333` | `#878787` |
| Preview, before | `#404040` | the same grey |
| Thumbnail | `#5c5c5c` | about `#e1e1e1` |

## Approaches

1. **One set of three lights for both viewers, stronger by one factor (chosen).** The numbers
   of the presets, the personal settings and view links stay as they are and are multiplied
   where they reach a light.
2. Multiply the presets by π and nothing more. A white model then clips to a flat white in
   Studio, and a cube is still a flat shape in the preview.
3. Tone mapping. It keeps highlights, but shifts every colour in the file, and drawings,
   scans and G-code, which are drawn in their exact colours, with it.

## Design

- `utils/viewerLights.js` makes the lights of both viewers: ambient, main and fill, and is the
  only place an intensity becomes a light's. The fill is a directional light, so it is the same
  for a model of any size, and it follows the main light's intensity: someone who turns that off
  in the settings is not left with light from below.
- The factor is 0.9 π. At π, as in the thumbnails, the ambient light on top takes a white
  surface facing the light past white, and a white ball gets a flat patch that runs into the
  white background.
- The main light of Default stands higher than it did, (8, 12, 6) for (10, 10, 5), so that
  the top, side and front differ, in the order the thumbnail has them. Its fill comes from
  behind and below, so the other three faces differ too.
- Each preset is for something:

  | Preset | What it is | Good for |
  |---|---|---|
  | Default | A lamp above to the right, a little light from behind | Any model |
  | Studio | Soft light from both sides of the front | Showing a model |
  | Outdoor | A high sun from the left under a bright sky | Buildings |
  | Dramatic | A strong low lamp from the side, the rest in shade | Relief and engraving |
  | Flat | Nearly the same light on every face | Comparing colours |

  None of them takes a white surface past white.
- Metals reflect their room at the strength the thumbnails use, 0.25 for 0.35, now that the
  lamps are as strong as there.
- The demo scene keeps its own three weak lamps: it is seen from the front only, and is all
  blue and teal, which they do not take past its colours.
- The thumbnails keep their light, which the server's own drawing copies. It is now a constant
  of its own, as Default is no longer the same.

## What people will notice

Someone who raised the light intensities in the personal settings to make up for the dark
will find models too bright, and can reset them. Their numbers are not changed: nothing tells a
number chosen to make up for the dark from one chosen for its look.

## Out of scope

- Edges drawn over the shading.
- Shadows. Only Rhino models have them. They get a bias, or the stronger light shows the moiré
  rings of a surface that shades itself. It is one of depth, not along the normal: Rhino
  surfaces often face away from the viewer, and that would put them in their own shadow.
- Thumbnails, and the light of View in AR, which has lights of its own.
- Drawings, point clouds, splats and G-code, which are not lit.

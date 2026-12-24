# Walk: looking at a building from inside

## Why

The viewer opens IFC buildings, indoor laser scans and Gaussian splats of rooms, but can only
turn round them from outside. Zooming in stops at the point everything turns round, and turning
swings the camera round that point, through the walls, instead of looking about. Standing in a
room and looking round is the natural way to look at such a file, and there is no way to do it.

## Goals

- **Walk**, a switch in the tools panel's View section, in the full viewer.
- With a mouse: drag to look around, W A S D or the arrow keys to move, Q and E for down and up,
  Shift for faster, the wheel for a step forward or back.
- With touch: one finger looks around, two fingers move. Neither needs to be known: a card on
  the view has a button for each way to move, to press and hold, which also serve someone who
  can only point or only tab.
- A speed that suits the model, and a control to change it.
- Leaving with Escape, the card's close button or the switch. The view stays where it is, and
  a drag turns the model again: round a point a little ahead when inside it, and round its
  middle when outside.
- No bytes for anyone who does not start it, beyond the switch.

## When it is offered

For an IFC model, a scan and a splat, whatever their size: a splat's or a scan's unit is often a
guess. For any other model whose longest side is at least 3 metres, by the unit the viewer
already works out (`utils/sourceUnits.js`): a building or a room, not a chair or a printed part.
A unit chosen for the file afterwards counts. Not for a flat drawing or a toolpath, and not
while two models are compared.

## Choices

1. **OrbitControls stays, held still (chosen).** Walk sets `controls.enabled = false` and keeps
   `controls.target` a short way ahead of the camera on every step. OrbitControls' own per-frame
   `update()` then finds nothing to change, and everything that reads the camera and the target
   goes on working with no change to it: links to a view, bookmarks, markers that keep their
   size, the frame loop that slows down when nothing moves.
2. Swapping in three's `FlyControls` or `FirstPersonControls`, or Spark's `SparkControls`:
   another object where a dozen places expect a `target`, no touch, and Spark is 950 KB.
3. Pointer lock. A drag needs no permission, works the same with a finger, and leaves the
   pointer free to measure or place a note.

- **How far ahead the target is**: a twentieth of the longest side. A view link is only taken
  when its camera is between a hundredth and a hundred times the model's size from its target
  (`isUsableCamera`), and takes how far it draws from that distance, so a link copied inside a
  room opens inside it, with all of the model drawn.
- **Speed**: the longest side in ten seconds, held between 1.5 and 6 metres a second. Where the
  unit gives a size no building has (under 2 m or over 5 km), the model is walked as if it were
  20 m long. Outside the model it grows with the distance to it, so the way in from the opening
  view takes a few seconds. The card's slider goes from a quarter to four times that.
- **W goes the way one looks**, up and down included, so one can fly in from the opening view
  and go up a staircase. A and D stay level, and Q and E go straight down and up.
- **What a drag does**: the model goes with the pointer, as when it is turned.
- **What it turns round afterwards**: left where it was started, what it turned round before.
  Left inside the model's box, the point a little ahead. Left outside, the box's middle, as far
  as that is along the view: round a point close by, the model would swing out of view and the
  wheel would only creep.
- **Near and far plane**: a fit puts the near one at a hundredth of the camera's distance, which
  from outside a house cuts away the walls one stands beside. Walk brings it to 10 cm or less,
  and it stays there until the next fit. A bookmark brings both to what suits its own distance,
  so one saved inside opens with the walls beside it. A link to a detail puts the far one close,
  so Walk moves it out to a hundred times the model's size.
- **Keys**: W A S D, Q and E, or what is on those keys on another keyboard (Z Q S D, A and E on a
  French one), as the card shows them. Only some browsers can say what that is; in the others,
  and on a keyboard with no Latin letters, they are the letters W A S D, Q and E, or their
  places. What the card shows is what works, and the arrow keys work everywhere. They go before
  the tools' own shortcuts (S is Statistics) only while walking, never while typing, in a dialog
  or with Ctrl, Alt or Cmd, and the arrow keys are left to a list or a slider that has the focus.
  Keys not used here keep their tools.
- **What ends it**: anything else that moves the camera (Reset view, Fit to view, a bookmark, a
  note's card), found by comparing the camera with where the last step left it rather than
  listed one by one, and left where it was put. Also comparing, VR, AR, recording a turntable,
  Auto-Rotate, the orthographic view, moving the model, and another file. Starting it turns
  Auto-Rotate, the orthographic view and the move handles off.
- The 3D controller is hidden while walking: its ring turns the model.
- **When its code cannot be loaded**, a message says so and nothing else changes.

## Parts

- `utils/walkOffer.js`: whether to offer it. In the viewer's chunk.
- `composables/useWalk.js`: on, off and what ends it, for ThreeViewer. In the viewer's chunk;
  loads the next two when Walk is started.
- `walk/walker.js`: the camera, pointers and keys; no Vue.
- `walk/letters.js`: what is on the keys one walks by.
- `walk/pace.js`: speed, target distance and near plane from the model's size.
- `components/WalkCard.vue`: the card.

## Out of scope

Walls that stop you, gravity, stairs and eye height; a gamepad; walking in VR; the light viewer
(public links and the Files preview); saving the speed.

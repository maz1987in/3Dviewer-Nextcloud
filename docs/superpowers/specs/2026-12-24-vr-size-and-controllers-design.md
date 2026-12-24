# VR: the model in front of the person, at its size, and controllers that work

## Why

A headset reads the viewer's scene as metres. Most models here are in millimetres, so a 100 mm part is 100 m tall and the person stands inside it: they see a grey wall. A model in metres stands on their feet. The clipping range is the desktop view's, in the file's units, so for that part nothing nearer than 1.2 m is drawn. No controller does anything, so there is no way to walk round the model, and only the headset's own menu ends the session.

## Goals

- The model starts in front of the person, front towards them, and at its real size where that can be looked at.
- A model too small or too large for that is shown at a round scale, and the person is told which.
- The thumbsticks move and turn the person, and B or Y leaves VR. Both are told in the headset, only for controllers that have them.
- After VR the page is as it was, as today.

## Where the model stands

Sizes are of the model's longest side, in metres.

| Real size | Shown | Where |
|---|---|---|
| 5 cm to 30 m | real size | see below |
| under 5 cm | the largest of 10:1, 20:1, 50:1, 100:1 … that keeps it within 50 cm | see below |
| over 30 m | the largest of 1:20, 1:50, 1:100, 1:200 … that keeps it within 2 m | see below |

- **Up to 50 cm as shown:** its bottom is 90 cm above the floor and its middle 70 cm away, like something on a table. On the floor a 100 mm part would be out of reach of someone sitting, and the sticks move a person along the floor, not down to it.
- **Larger:** on the floor, its nearest side 1.5 m away, or three quarters of its longest side if that is more, so all of a house is in view before walking into it.

"In front" is from where the head is, and the way it faces, on the first frame that has one: the headset's own origin can be the middle of a room. A session that starts blurred or hidden, as when the headset is not on yet, has it again on its first visible frame. A browser that calls the session visible with the headset on a desk cannot be told from one that is worn; there, recentring helps. Recentring the headset (the reference space's `reset`) puts the person back at the start.

The viewer's grid and axes are sized in units, at least 10 and 5 of them, so under a small model in metres they are 10 m and 5 m: a floor through the waist of someone at the table. At table height each is left out of the frame when it would reach the person, 70 cm from its middle. Under a model in millimetres they are a patch on the table, and under a larger model the floor, and stay.

## Approaches

1. **Move and scale the person, not the scene (chosen).** Each frame, before the viewer draws, the headset's eye poses are carried from metres to the place and the units of the scene. The scene is not touched. The cross-section's planes, notes, measurements, Print check's overlays, the grid, fog and the ranges of lights all stay right, since they are in scene units in the world or in the eye's space, and there is nothing in the scene to put back.
2. Scale the scene by metres per unit, as View in AR does. AR hides everything but the model. VR shows the viewer's tools, and the cut's planes are in world space, so a cut model would be cut in the wrong place, and the tools that run on every frame assume a scene at scale 1.
3. Put the camera in a scaled group. The scene is left alone, but the eye's space is then in metres, so fog, point lights and shaders that measure there are wrong by the scale, and the camera's own `position`, which the viewer's labels turn to, is no longer where it is in the scene.

For 1, an eye's position is multiplied by scene units per metre and its rotation is kept. Its projection must then be for distances in units, which changes one number in the matrix (element 14, times the same factor). three.js takes the clipping range for the headset from the camera's `near` and `far`, in metres; these are set only while a frame is drawn, so whatever fits or swaps the desktop camera meanwhile keeps its own.

## Controllers

- Two controllers: the left stick moves the way the head faces, up to 1.5 m a second, and the right stick turns by 30° at a time (a smooth turn makes many people sick). One controller: forward and back move, left and right turn.
- A touchpad counts as a stick while it is pressed.
- B or Y (button 5 of the `xr-standard` mapping) leaves VR. A controller without one, and hands, use the headset's menu, as today.
- Sticks are read from `XRSession.inputSources` on every frame. No controller is drawn.

A small sign stands to the left of the start, turned to the person: the size line, and one line for each thing the controllers in hand can do. It is in the scene only during the session, and is drawn by a shader without clipping, so a cross-section does not take it away.

## Out of scope

- Grabbing, turning or scaling the model by hand, switching between real size and another, and moving up and down.
- Controller models and pointing rays, and using the viewer's tools in VR.
- Collisions: a person can walk into the model, which is how to see the inside of a house.

## Checked, and not

Unit tests use stand-in poses and gamepads, and a browser test runs three.js's own WebXR code against a stand-in headset and looks at what is drawn. There is no headset here: comfort, the text's sharpness, the speed and real controllers' mappings are not tried on a device.

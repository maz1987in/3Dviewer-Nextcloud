# Changelog

All notable changes to the 3D Viewer Nextcloud app will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [3.30.0] - 2027-01-02

Large drawings open faster, the app package is smaller, and the newest kind of splat file opens as it should.

### Added
- Gaussian splats in version 3 of the SOG format open as they were captured. They were read as version 2, which turned each splat the wrong way and made it too see-through.

### Changed
- The app package is about 3.6 MB smaller, with nothing taken out that was used. The fonts for Chinese, Japanese and Korean text in drawings no longer carry characters another of them already draws, the BOSL2 library for OpenSCAD designs comes without the manual in its comments, and the IFC reader's second build, for pages isolated from other websites, is gone: Nextcloud's pages are not.
- Large DXF and DWG drawings open faster, about as fast as before 3.29.0 and without a change in how they look. Working out what lies on top of what had made those with many fills or long lines take up to twice as long.

### Fixed
- Clicking the model's name in a notification about a note opens the model at the note on Nextcloud 31, 32 and 33 too. It only reloaded the page; the rest of the line worked.
- A model that is completely flat shows 0 for its thickness. It could show a rounding error, such as 2.2e-16 mm.

## [3.29.0] - 2026-12-29

### Added
- Public links and the preview in Files have a **Tools** button. It opens a small panel to measure (distance, angle and diameter, with snapping, in a unit you choose), cut the model open with a plane or a box, and list its parts to hide, isolate, zoom to or read their properties. Nothing a visitor does there is saved or sent, and the tools load only when the button is pressed. Embeds don't have them.
- A link to a view that is cut open keeps the cut on public links and in embeds too, with a note that says so and a **Remove cut** button. "Copy link to this view" in the preview and on public links now carries the cut and the parts you hid.

### Fixed
- DXF and DWG drawings are painted in their own order, including the one set with "Bring to front" in the CAD program. Text could disappear under a solid fill on another layer, depending on what the layers were called, and a fill never covered the lines under it. Masks (wipeouts) now hide what is under them, and fills that are see-through in the CAD program are see-through here.
- A column break in the text of a DXF or DWG drawing starts a new line. It was drawn as the letters "\N".
- View in AR shows the whole model when the cross-section is on. It was cut in the wrong place, as AR draws the model at another scale.

## [3.28.1] - 2026-12-25

Small fixes to the preview in Files, the messages in the viewer and links to a file.

### Fixed
- The preview in Files reaches the bottom of the window. Nextcloud's viewer leaves room below a file, which showed as a dark strip under a model.
- The arrows to the previous and next file can be seen on a model. They are white, and so was nearly everything behind them; they have a dark disc now, like the buttons on the model.
- The frame rate shown is the one the model is drawn at. After loading a large model it could stay at a few frames a second, in red, until the model was moved.
- A warning about one file, such as a texture that could not be loaded, no longer stays over the next one when you page through a folder in Files. It also goes when the preview is closed.
- Messages such as "Model loaded" no longer cover the title and close button of the tools panel, or the notes, measurements or buttons beside it. They come up in the nearest place where nothing stands.
- A link to the app that has a file's id but not its name (`?fileId=123`) opens CAD files and every other format, not just GLB.

## [3.28.0] - 2026-12-24

Models open brighter and with their edges drawn, measuring snaps to corners and reads diameters, you can walk through buildings and scans, and well over a hundred fixes, among them stricter rules for what a shared link gives out.

### Added
- Binary STL files that hold a colour for each face now open in those colours instead of grey.
- FreeCAD documents open in the colours FreeCAD shows them in, including colours set on single faces and transparency. They were all grey before.
- Rhino files saved without display meshes now say so, and how to save them so they can be shown. If only some of the objects shown in Rhino lack one, the model opens with a notice saying how many are missing.
- Each note and measurement has a Show on the model button that moves the view to it.
- In Files, on public links and in embedded models, the model can now be used with the keyboard: press Tab until it is outlined, then the arrow keys turn it, Shift with the arrow keys moves it, + and - zoom, and Home shows all of it.
- After aligning two models with surfaces, the comparison panel also says how close 95% of the points are, so a poor fit is easier to spot.
- While a file loads for comparing, its name and a Cancel button are shown.
- DXF and DWG drawings now show leaders and multileaders, tables, multilines, traces, and arc-length and large-radius dimensions, which were missing without a word.
- The statistics of a DXF or DWG file now say what it holds that isn't shown, such as images, solids, construction lines or other drawings it refers to by name, and how many there are.
- Gaussian splats saved as .sog (the bundled kind) and .ksplat open in the viewer and get thumbnails. A .sog too large for the device once unpacked is refused with a message that says so.
- When OpenSCAD reports errors or warnings while drawing a design, the viewer now says so in a notice and lists them in the Customize panel, instead of quietly showing a model that may be incomplete. A mistake repeated in a loop is listed once.
- The app's file browser now notices what others change: models a colleague adds, moves or deletes in a shared folder, new shares and public uploads show shortly after you open it, without re-indexing. Files put on an external storage from outside show once Nextcloud itself has seen them.
- The preview that opens when you click a model in Files now follows your personal settings for theme, field of view, texture quality, zoom and pan speed, smooth movement and light levels. If you saved any of these before, the preview may look different from now on; if you never did, only the lighting is new. The settings page says which settings apply only in the full 3D Viewer.
- 3MF projects saved by Bambu Studio, OrcaSlicer and PrusaSlicer open in the colours of their filaments, including faces painted with the multi-material brush, and Parts lists them by the names they have in the slicer. A project with a single filament is now shown in that filament's colour instead of white. Black and other very dark filaments are drawn a little lighter than they are, so the shape can be seen.
- DWG and DXF drawings now say when they also have sheets laid out for printing, where the title block and revision table usually are. Only the model is shown, not these sheets; how many there are is said as the drawing opens, in the full viewer and on public links, and can be found again in the Drawing section of Tools and in Model Statistics. Empty sheets aren't counted.
- Controllers work in VR: the left thumbstick moves you, the right one turns you, and B or Y leaves VR. With one controller, its thumbstick does both.
- Edges: a switch under Wireframe draws the outlines of each part over its shading, so pockets, steps and chamfers are easy to see. The lines are light on dark parts and dark on bright ones. It works with every shading, and view links and bookmarks keep it.
- Measuring a 3D part now snaps to its corners and edges, so an edge reads its real length instead of the distance between two approximate clicks. A marker shows where the point will land before you click; on a touch screen a tap snaps too. To place a point freely, hold Shift, or on a touch screen untick "Snap to corners and edges" in the Measurements panel. Notes are still placed exactly where you click.
- A new Diameter measurement: click the wall or the rim of a round hole or shaft (or a circle in a drawing) to read its diameter and centre. You can then measure from that centre, for example from hole to hole. Diameters are shared and exported like other measurements; earlier versions of the app leave them out.
- Walk, in the full viewer: look around a building, a scan or a splat from inside, and move through it. Turn it on under View in the tools panel, then drag to look around and move with W A S D or the arrow keys, or on a touch screen look with one finger and move with two. A card on the view has buttons for each direction and a speed control, and shows the keys to use, also on a French keyboard where the browser can tell. Esc stops. It is offered for IFC models, scans and splats, and for any other model at least 3 metres long.

### Changed
- The viewer does about half the drawing work for each picture, so large models move more smoothly and use less battery.
- A model left standing still is drawn only a few times a second, which saves battery and keeps the device cooler. Full speed returns as soon as you touch the page or something moves.
- Public links and the quick viewer draw at up to twice the screen's basic resolution on very sharp phone screens, so they run faster and use less battery.
- Turntable videos are saved as MP4 where the browser can record it, so they play on iPhones, Macs and in chat apps. Other browsers, and recordings larger than 4K, still give a WebM.
- The size of the companion file cache is no longer worked out again every two seconds, which kept the browser busy when the cache was large.
- Bookmarks remember whether the view was perspective or orthographic, and its zoom. Bookmarks you already have still open.
- Viewer, in the navigation, keeps the model you have open, or returns to it from the file lists, instead of closing it.
- Numbers in the personal settings are kept within the range each box allows. One saved outside it before is now used at the nearest allowed value.
- Models in large folders shared by link open faster, because the folder is no longer listed to find each file.
- IFC and dotbim models that use the same shape many times, such as windows or columns, take less memory and are lighter to draw.
- Choosing Z up in Print check now also applies to STL, PLY and 3MF exports, the repaired file and Send to Slicer, also after Print check is closed, so the model stands in the slicer as it stood in Print check. Before, these files ignored the choice. The Export section says when it applies.
- Note markers, measuring lines and labels stay small on the screen when you zoom in, so they no longer cover the detail they describe. Labels now sit above their marker and show the first 40 characters of a long note; the full text is in the panel.
- With Annotate on, clicking a note's marker or label on the model opens that note instead of adding another one there.
- After you place a note, its text field is in view and ready to type in. On a touch screen the keyboard stays closed.
- Deleting somebody else's note, measurement or reply, or a note that has replies, now asks first. Your own note without replies is still deleted with one click.
- On a phone, the Tools panel takes the lower half of the screen and no longer dims the model, so you can see and turn the model while you change it. It closes when you start a tool that has its own card or record a turntable, and does not reopen by itself with the next model. Close it with its X or the Tools button; a tap on the model no longer closes it.
- On a phone, starting Measurement or Annotation closes Print check, and starting any of these tools closes Model Statistics, so the new tool's card is not hidden behind the old one.
- The performance panel no longer opens by itself in windows less than 600 pixels high. Press the frame rate in the top bar to show it, now on phones too.
- While comparing, a button is filled when what it controls is on and outlined when it is off. Original and Comparison show a crossed-out eye while their model is hidden, and screen readers hear the state.
- Numbers and dates follow the region set in Nextcloud instead of the browser's language, and lengths under 1000 follow it too. In German, for example, a 250 mm measurement now reads "250,000 mm" instead of "250.000 mm". Numbers use the digits 0-9 in every region.
- Large models made of parts, such as IFC, STEP and glTF, hold up the page for a much shorter time just after they open, because their statistics are worked out several times faster.
- Drawings (DXF and DWG) now slide when you drag them, with the mouse or one finger, instead of tilting, and zooming keeps what is under the pointer in place. A drawing always faces you, also when a link or bookmark was saved from a tilted one, and the Transform tool turns it only within its own plane.
- Embedded models no longer stop the page from scrolling. The mouse wheel and a swipe up or down now move the page; hold Ctrl or ⌘ while scrolling, pinch, or use full screen to zoom the model. This also applies to models already embedded.
- Model info on public links and in Files, and the copied measurements, now give the size as width × depth × height, the same order as the 3D tab in the Files sidebar, and say which number is which. Before, the height came second.
- The G-code layer slider counts the layers that are really printed. Prints in vase mode or with scarf seams showed a layer for almost every move and were slow to open; the layer count shown for such files is now lower. A long carved 3D relief is stepped through in stretches, without a height; the passes of a pocket or a contour keep their depths.
- Browsing Files downloads less: models the server is already making a picture of are left to it where possible, and files only a browser can draw, such as STEP, IFC and FBX, get their thumbnails first.
- The background clean-up of Send to slicer's temporary copies now visits only the users who have expired ones, instead of every account on the server.
- A model the server can't draw a thumbnail of is no longer read again each time its folder is opened; the server tries again after a day. Opening the folder in a browser still makes the thumbnail.
- The Near and Far Clipping Plane settings are gone. They changed nothing in the normal view, because the viewer sets both to fit each model, but could cut a model in the orthographic view. Values saved earlier are ignored.
- A DWG or DXF whose only content is on sheets laid out for printing that can't be shown now says so, instead of that no geometry was found.
- The lighting presets are retuned so that each has its use: Default for any model, Studio for soft light from the front, Outdoor for a high sun, Dramatic for strong light from the side that brings out relief, and Flat for nearly even light to compare colours. Links to a view that name a preset still work and show its new look.
- STEP, IGES, BREP and FreeCAD files now open with their edges drawn, in the full viewer, in the preview in Files and on public links. Very large models open without them. Turn Edges off once in the full viewer and CAD files open without them in that browser. Other files open as before, and thumbnails do not change.

### Fixed
- Animations play at their real speed on every screen. They used to run too fast on many screens and with a frame rate limit, so some models will now look slower than before.
- Comparing two scans: the colours for added and removed points now lie on the scan itself. They used to appear beside it.
- View in AR on Android: larger models could be missing, or vanish when you came close. They are now drawn from up close.
- Closing a model or pressing Cancel while it is still loading now stops all its downloads, including its textures and other files. They used to continue in the background.
- Closed models no longer stay in memory until the page is reloaded, so opening many models one after another no longer slows the page down.
- A Gaussian splat no longer stays blank after the device sleeps or its graphics restart. It is drawn again without having to turn the view.
- Parts on a touch screen: pressing and holding a part to choose several now works when the device is busy. It was sometimes taken for a tap.
- On phones and portrait tablets the whole model is in view when it opens, after Fit to view and after Reset view; its sides used to be cut off. Turning the screen frames it again if you have not moved the view.
- Fit to view brings the model back to the middle after you have panned away from it.
- Auto-rotate starts from the view you have, instead of jumping.
- In orthographic view, comparing two models, Reset view and the on-screen controller's zoom work, and very large models are no longer cut away. Fit to view and Reset view now show the whole model there, so it can appear at a different size than before.
- Opening another model in the app shows its name in the top bar; the first file's name used to stay.
- The tools panel shows the tools as they are after you open another model, and opening a splat no longer switches on a tool it cannot use.
- The browser's Back and Forward buttons go between the models you opened; they used to change only the address.
- A file that cannot be opened shows only its error, below the top bar. The demo scene used to appear under the file's name with a "Model loaded" notice, and the error covered the buttons.
- Grid and Axes can be switched on when they were off as the viewer opened, a hidden grid stays hidden when a model is redrawn or turned, and changing the grid's colour no longer changes its size.
- Cross-Section no longer cuts parts away with its sliders at zero after a model is exploded, moved, laid on a face or compared. The sliders now span everything shown, so a cut already set moves when the model spreads or a second one joins it, and an older view link with both an exploded view and a cut can cut at a slightly different place.
- Models open again after the Field of View box in the personal settings was saved empty; every model used to be a blank page. An emptied number box now goes back to its default.
- Large FBX files no longer crash the browser tab while they open.
- FBX models whose textures are missing, damaged or in a format browsers can't show now show those parts in the file's own colours, and a warning says which textures could not be loaded.
- Parts of FBX models no longer turn see-through because their texture is smaller than the others. Some FBX models look more solid than before.
- COLLADA (DAE) models stand the way up their file says. Models saved as Y-up or X-up, which used to lie on their side, now open upright.
- AMF and dotbim (.bim) models now stand upright instead of lying on their back.
- OFF models with see-through colours, coloured faces or normals now open correctly and in the colours the file gives, so some shades differ from before.
- X3D models show parts that used to be missing: triangle sets, boxes and other solids, repeated copies, and colours on each corner. Numbers separated by commas are read too. Colours now match the file, so some shades differ from before.
- OBJ models with bump or normal maps are no longer drawn too dark, and maps written with options, as Blender does, are found and tiled as the file says.
- Leaves, fences and hair in OBJ models are cut out by their mask instead of showing as solid rectangles, and glass and other half-clear parts are see-through.
- X-ray no longer hides parts that are cut out by a mask, such as leaves and fences in GLB models.
- A missing texture that the model names inside a folder is counted once in the warning, not twice.
- Parts of a FreeCAD document now stand where the part, body or assembly that holds them puts them. They were drawn as if those had never been moved. Notes saved on such a model may no longer sit on the part they were made for.
- FreeCAD parts placed as links, including arrays of them, are now drawn. Parts kept in other files still can't be shown, and a notice now says how many there are.
- STEP, IGES and BREP models show the colours set on a part's individual faces, not only the part's own colour.
- Rhino models are drawn in the colours of their layers and objects instead of white. Objects on a pure black layer are light grey, so they can be seen.
- Objects hidden in Rhino are now hidden when the file opens. They are still in the Parts list, where you can show them.
- A block placed inside another block in a Rhino file is now drawn in every copy of the outer block. It used to appear once, in the wrong place.
- Colours in IFC and Rhino models, and face colours in dotbim models, are no longer washed out. These models look darker and closer to the program they came from, and previews made earlier may look different until they are made again.
- In IFC models, curtain walls, stairs, roofs and steel assemblies are now listed in Parts under their storey, with their pieces inside, even when there is only one piece. You can find them by name or property, read their properties, and hide or isolate them with their storey.
- Exports and Send to Slicer wrote rigged and morphing models in their rest pose, mirrored parts inside out, and only one of a part repeated many times. They now write the model as you see it.
- Model statistics called many closed models open, and counted a repeated part once. They now tell a closed model correctly and measure every copy, in the pose shown. Statistics saved by earlier versions are hidden until the model is measured again, once, so some numbers change.
- Print check and Changes measured mirrored, repeated and posed parts wrongly, for example with a negative volume or too small a size. They now measure them as they are drawn.
- Print check reported holes where two colours of one model meet, and Repair closed them with extra walls inside the model. Meshes that make up one surface are now checked and repaired as one part, in most compressed GLB files too.
- Repair could not mend solids that touch along a whole face, or hollow parts that are inside out, which lost their hollow. It now mends both, also when other parts in the file are fine.
- Print check kept showing the wall thickness of the old size after a model was scaled. The result is now cleared, so you can check again.
- Send to Slicer ignored turning, scaling and Lay on a face for 3MF and AMF files, and sent the original file without saying so. It now sends the model as placed, as a copy without colours or print settings, and lets you choose the original file instead, which keeps them.
- The link Send to Slicer shows stopped working after two minutes, although the dialog said 24 hours. It now works for an hour, or for 24 hours if you copy it, and the dialog says so.
- A model too large to send to a slicer by link (over 50 MB) stopped with an error. It is now downloaded, with a note to open it in the slicer.
- The message after Send to Slicer always said an STL was downloaded, whatever the format, and was only in English. It now says the file was downloaded, in your language.
- Turning the model by dragging while Annotate or Measure is on no longer adds a note or a measuring point where the drag ends.
- Notes and measurements on a scan, or on a drawing made only of lines, now have markers and labels that fit its size.
- A link to a distance or an angle now opens Measurements with it highlighted, and a link to a resolved note shows where it is on the model.
- When two people edit the same note, the later save no longer replaces the other person's text. You see both texts and choose Keep mine or Use theirs. If you have already opened another file, a message tells you and shows what you typed.
- Text you write in a note is no longer lost without a word: the panel says it is not saved until it is, what you typed last is saved when you leave the page, even on a slow server, and the browser asks before you leave if something could not be saved.
- If somebody deletes a note while you are writing in it, your text stays and you can save it as a new note.
- A reply you have started is still there after you close and reopen the panel.
- The label width settings for annotations and measurements did nothing. They are replaced by label height settings that work; a width you had set before is ignored.
- On a phone, the buttons for comparing two models are no longer hidden under the table of differences: they sit under the top bar, and the table opens from its Diff button at the bottom of the screen.
- The comparison buttons (Align, Overlay, Changes, Fit Both) are no longer hidden under the open Tools panel.
- Model Statistics can be scrolled to its last row on phones, in short windows and at 200% zoom.
- In Arabic and other right-to-left languages, Reset view no longer lies under Nextcloud's navigation button, and the comparison buttons no longer lie under the 3D controller.
- On a phone, the navigation closes once you choose By Folders, By Type or another view, instead of staying over the list.
- The Distance and Angle buttons in Measurements are readable in both the light and the dark theme.
- Print check has room to scroll on a phone held sideways, and no longer runs under the performance panel.
- A DXF or DWG drawing no longer runs off the sides when the window changes shape, for example when a phone is turned: it is fitted again, unless you have moved or zoomed it yourself.
- In the app's file browser, folders, types, years, months and models can be reached with Tab and opened with Enter, in the grid, the list and the search results. Models are links, so they also open in a new tab. In the list, the arrow keys go over folders too.
- A mesh in Model Statistics' "Per mesh" list can be picked from the keyboard; pressing it again shows all meshes.
- When a model can't be opened, screen readers announce why, and the demo scene no longer takes its place. A download announces its steps instead of every percent, and opening the viewer with no file no longer says "Loaded Demo Scene".
- Text that was hard to read on the cards over the model is now clear in the light and the dark theme: the file unit's notes, the Distance / Angle switch, "Show all", note counts, and the Scene Diff table with the key to its changes. Scene Diff now follows the theme like the other cards.
- The Distance / Angle switch no longer collapses to a thin line when the list of measurements is long.
- If you hide the original model while comparing, it comes back when you leave the comparison.
- The note filter in Measurements counts only measurements, and the one in Annotations only annotations. Before, both showed the two together.
- Lighting presets, measurement units, month names and the names given to new saved views appear in your language. Views you have already saved keep their names. In English, the unit lists now say "Millimetres", "Centimetres" and "Metres", as the file unit list already did.
- Large models stay sharp on computers that can draw them. Any model of a million faces or more used to be shown blurry and at 30 frames a second, whatever the computer. Now quality is lowered only when the model is seen to draw slowly on your device, one step at a time, and a message says so.
- The Performance mode you choose is kept. A large model no longer switches it to Low, and the models you open after it are no longer blurry too.
- A texture, material or glTF buffer you changed shows the next time you open the model. The viewer could go on showing the old one for up to a week. On public links these files are now downloaded at each open.
- Models that use other files, such as OBJ, FBX, glTF, DAE, 3DS, X3D and USD, show how much has been downloaded, as STL files do, instead of an empty bar.
- A part you picked in the model statistics stays picked while the model's textures are still loading.
- The statistics of a model whose file ends in the middle of a triangle show its surface area and volume. They could not be worked out before.
- Moving on to the next file while a model was still loading, and then back, left an empty view. The model now opens.
- Models you have paged past in Files no longer keep downloading and drawing in the background.
- On Nextcloud 31 to 35, turning a model with a finger no longer jumps to the next file. The arrow buttons and keys still change the file.
- Clicking an earlier version of a model in the Versions tab of the Files sidebar now opens that version instead of an error.
- Compare's Changes could say "Nothing changed" when a hole had been drilled, filled, widened or moved, a plate made thinner, or a boss or a whole part taken away. It now finds these, and draws what is no longer there faintly in purple where it was. The largest change shown is now measured both ways between the two models, so it can be larger than before.
- Compare's change colours could vanish when you zoomed in, and the change colours of a scan could be drawn away from it while the two scans stood side by side. They now stay on the model.
- Align could leave round parts such as flanges, knobs and covers turned the wrong way, or upside down, while reporting a near-perfect fit. It now turns them all the way. An alignment you saved earlier keeps its old position: align and save again to improve it.
- The file picker for comparing now lists every format that can be compared, including 3MF, STEP and IFC, and files uploaded before the app was installed.
- Two files with different coordinates no longer end up far apart or on top of each other when compared, and pressing Fit Both again no longer moves them.
- A file in another unit is now shown beside the open one at its true size when you compare them, and both stay in view even when one is far larger. If the unit would make one file at least a hundred times larger although their numbers are nearly the same, as when millimetres were written into a glTF, the two are shown by their numbers, as before.
- Comparing two files in the orthographic view showed an empty scene. Both files are now in view.
- Leaving Compare now puts the open model and the camera back where they were, and shows the model again if you had hidden it.
- When a file chosen for comparing cannot be opened, a message now names it and gives the reason if there is one, instead of Compare closing without a word.
- Leaving Compare while a large file was still loading, then comparing with another file, could end the second comparison. It no longer does.
- Arabic, Persian, Urdu and Hebrew text in DXF and DWG drawings is now written from right to left with its letters joined. It was drawn backwards, letter by letter.
- A DXF or DWG that holds a 3D object, such as a piece of furniture in a floor plan or a terrain in a survey, now keeps its text, dimensions, hatches and points. They used to disappear. Such a file still opens as a 3D model, and its text and points are not part of its size, of Print check, of a comparison, or of an STL, OBJ, PLY or 3MF made from it.
- Polylines with a width are now drawn that wide in DXF and DWG drawings, so arrowheads, donuts, walls and thick borders look as they should instead of being thin lines.
- Arcs, ellipses and hatches in DXF and DWG drawings that set a base angle are no longer turned the wrong way.
- Points in DXF and DWG drawings no longer disappear when the file sizes them relative to the screen; they show as dots.
- Text in the title blocks and tags of DXF and DWG drawings now has its own height, colour and layer, and is hidden when its layer is switched off.
- Curves in DXF and DWG drawings now follow their exact shape, sharp corners included. Circles and arcs stored as splines were slightly off, so measurements on them can change a little. Notes and measurements already saved stay at the same place in the drawing.
- Layers that a DXF or DWG file uses without declaring them are now listed in Parts, so they can be hidden and shown. What is on them is drawn in the usual line colour.
- In the statistics of drawings, point clouds and splats, names and values are lined up again instead of running together.
- LAS, LAZ and XYZ scans whose first points have no colour, intensity or class, or are very dark, now keep those of the rest of the scan.
- XYZ files written with decimal commas open in the right shape.
- XYZ files that hold surface directions (normals) no longer show them as false colours and are coloured by height instead. Files with a scanner's intensity before the colour now show the right colours.
- An E57 scan in which one station has no colour keeps the colours of the others and shows that station in grey. An empty station no longer stops the file from opening.
- PCD scans with extra fields the viewer doesn't use, such as a 64-bit timestamp, now open.
- Print check adds up the filament of every extruder for prints sliced with Cura; it counted only the first.
- Browsing Files: three empty or damaged models in a row (OpenSCAD library files, Git LFS placeholders, cut-off uploads), or OpenSCAD designs that include a file that is not there, no longer stop thumbnails for the rest of the page. Those files are skipped and the other models get their pictures.
- Replacing a model in the open folder now updates its thumbnail. Before, the old version's picture could stay until the page was reloaded.
- A model seen before its textures or other files had finished uploading, or an OpenSCAD design seen before the files it includes, now gets its thumbnail once they are there. Before, that browser could skip it for good. For models skipped before this update, use "Retry skipped files" in the personal settings once.
- A damaged or incomplete IFC, FreeCAD, USDZ, PLY or 3DS file now says that it couldn't be read, in your language. Before, the viewer could show a technical error in English.
- Link cards in Talk, Text and Deck now show a picture of models the server can draw itself, even if nobody has opened their folder yet.
- Models that lie directly in your home folder, outside any folder, now show under By Folders and are found by its search. Before, that view left them out.
- Models in a folder named "0" now show under By Folders. Before, that view left the folder out.
- The list of your models stays complete while it is re-indexed, and when a re-index is interrupted. Before, it was emptied first and filled again.
- Opening Favorites without a starred model no longer re-indexes all your files.
- The temporary copies that Send to slicer makes are now deleted for good, instead of piling up in Deleted files and using your storage quota.
- Thumbnails of models that were deleted with their folder or account are now removed from the server by a daily job. A model in Deleted files keeps its thumbnail.
- Turning off Enable Shadows in the personal settings now works. Only Rhino (.3dm) models have shadows, and the setting now says so.
- Choosing a theme in the personal settings did nothing once a theme had been chosen in the viewer's tools. A theme you pick and save in the settings now takes over in that browser, and the tools show the theme that is really in use. If the viewer in your browser still uses another theme than your settings, the settings page says so and lets you switch to the one in your settings with one click.
- When your personal settings could not be loaded, the page showed the defaults, and saving then erased your own. It now offers to try again instead.
- Saving the personal settings no longer undoes Print check choices, or settings changed in another tab, while the page was open.
- Re-indexing files showed a progress bar under every personal setting and hid the Clear cache and Retry skipped files buttons. There is now one bar, next to Re-index, and the buttons stay.
- The personal settings page now has a proper heading, also for screen readers.
- Modifiers, support blockers and enforcers, and negative parts in a slicer's 3MF project no longer show as solid blocks over the model. They are also no longer counted in its size, statistics and Print check, or written to exports. A link to a view that hides some parts of such a project may show all of its parts again, because the project now has fewer of them.
- Opening a large STEP, IGES, BREP, FreeCAD or IFC file no longer freezes the page while the file is read. The rest of the page keeps working, and Cancel loading or leaving the viewer stops the read.
- Enter VR no longer puts you inside a model a thousand times too big. The model now stands in front of you at its real size: small parts at table height within reach, larger models on the floor. Models under 5 cm or over 30 m are shown at a round scale, such as 1:20, and a sign beside the model tells you which.
- Models open as bright as they are coloured, in the full viewer, the preview in Files and public links: white is white, and a plain STL or STEP part is mid grey instead of nearly black. Models are now about three times brighter. If you raised the light intensities in your personal settings to make up for the dark, set Ambient Light Intensity back to 2 and Directional Light Intensity back to 1, or a white model can disappear into the white background.
- The preview in Files and public links showed the top, front and side of a box in one and the same grey, so square parts looked like a flat shape. Each side now has its own shade, and the back of a model is no longer all dark in either viewer.
- Rhino (.3dm) models no longer show rings and speckles on their surfaces in the full viewer.
- A bookmark of a view close to a wall or a detail could open with the nearest parts of the model cut away. It now opens with them drawn, also for bookmarks saved before.
- Exporting a model, or sending it to a slicer, while Compare is on wrote it shifted to the side, and some formats left it out when it was hidden. It is now written whole and in its own place.
- A model returned with Reset transform while Compare was on was moved to the side when Compare was closed. It now stays where Reset put it.
- On right-to-left pages, such as Arabic, the coordinates of notes and measurements, the size in the light viewer and the differences in Compare were shown in reverse order. They now read in the right order, with the sign before the number.
- A view link with Overlay on first showed another view, for a long time on slow devices or connections, before the one its sender chose, and pulled back a reader who had already turned the model. It now shows the sender's view as soon as the two models are side by side, and leaves the view alone once the reader has moved it.

### Security
- A public link to a single model no longer gives out the textures and materials beside it when someone else can edit that model on its own, or when the link was made by someone who has only that file. This also applies to links you have already shared: the model then opens without them. Share the folder instead to include them.
- The stored thumbnail and measured numbers of a shared model no longer include files that some of the people who can open the model cannot see. A model that names other files and is shared on its own may therefore have no stored thumbnail or numbers.
- When a colleague shares a model with downloading turned off, the viewer now respects it: Export, Save next to the model and Send to Slicer are off and say why. Models still open on Nextcloud 31, while plain images are refused there; on Nextcloud 32 and later, models are refused if the administrator does not allow viewing such files.
- Deleting an account now also deletes the app's list of its file and folder names. Before, a new account with the same user name was shown the old list.

## [3.27.1] - 2026-12-23

Drawings show whole in the Files preview, which follows the size of its window.

### Fixed
- A drawing opened from Files is shown whole. The preview drew it as tall as the window, and the title bar and the bottom edge hid the rest, on Nextcloud 31 to 35; a tall 3D model could lose its edges the same way. The preview also follows its size now, on every version and on public links and embeds: resizing the window, turning a phone or opening the sidebar cut the picture off or left part of the view empty. A drawing is fitted to the new size, unless you had moved or zoomed it.
- The progress of a model loading on a public link can be read. It was white text on a white page.

## [3.27.0] - 2026-12-23

AutoCAD DWG drawings, OpenSCAD parameter sets, and server thumbnails of textured OBJ models.

### Added
- The server draws thumbnails of OBJ models whose MTL file gives them textures, with the textures, so the mobile apps and folders nobody has opened in a browser show them too. A texture is found beside the MTL file or in a folder it names, as a PNG, JPEG or WebP picture of up to 32 MB. A model whose texture is only in a subfolder the MTL file doesn't name, whose materials have bump or specular maps the browser shows, or whose textures are larger together than four pictures of 2048 by 2048 pixels, is still drawn by the browser.
- OBJ models with an MTL file get their thumbnail from the server, in the colours their materials give, so the mobile apps and folders nobody has opened in a browser show them too. One whose materials are see-through is still drawn by the browser, as is one shared on its own, without its MTL file.
- AutoCAD DWG drawings open, in the viewer and as thumbnails in Files: lines, arcs, text, dimensions, hatches and blocks, with their layers in Parts, their line types, their unit and measuring, as a DXF has. A DWG is turned into DXF in the browser by LibreDWG (GPL-3.0), which reads AutoCAD's versions from R13 on; files from AutoCAD 2000, 2007 and 2018 are tested. Its WebAssembly, 1 to 2 MB as the server compresses it, is downloaded only when a DWG is opened, once for the page, and each drawing is converted with memory of its own, given back when it is done. What LibreDWG can't read yet, such as some objects of the newest versions, is left out of the drawing, and a file it can't read at all says so. The app package is about 8 MB larger.
- E57 laser scans stored in spherical coordinates open, in the viewer and as thumbnails. Many terrestrial scanners export them this way: each point a range and two angles from the scanner. Until now such a file was refused with "spherical E57 scans aren't supported yet". Points the scanner recorded as a direction with no range are left out, as unmeasured points already are, and no longer take a share of the points a large scan is thinned to.
- Measuring a DXF drawing snaps to the centres of its circles and arcs: a click near the middle of a hole picks its centre, though no line is there, so the distance between two holes, or from a hole to an edge, is measured as it was drawn. The centres of arcs, such as a rounded corner's or a slot's ends, are picked the same way. A click on a curve itself picks the point on it; before, it snapped to one of the short straight pieces the curve is drawn with, which is no point of the drawing. Ellipses and splines have no centre to snap to.
- An OpenSCAD design's parameter sets: the settings saved under a name in the JSON file beside it (`box.json` for `box.scad`), as OpenSCAD's Customizer keeps them. They are listed above the design's settings, and choosing one draws the design with it. "Save as a set" saves the settings as they are under a name, in that file, made if there is none; a set of the same name is replaced, and the other sets and anything else in the file are kept. The file is read again just before it is written, and one changed since, in another tab or by OpenSCAD on a synced folder, is read again rather than overwritten. Sets are read on a public link to a folder too, and saved only in your own files, where you may change that file or add one to the folder. The design itself is never changed.
- Lines in DXF drawings are drawn in their line types: hidden edges dashed, centre lines in long and short dashes, dotted lines dotted, in the viewer and in thumbnails. The line type is the line's own, its layer's or the block's it is in, scaled as the drawing says (`$LTSCALE` and the line's own scale). A pattern too fine to see at the current zoom is drawn solid, as CAD programs do. Measuring still snaps to the ends of a whole line, not of its dashes. Shapes and text inside a line type, such as the crosses of a fence line, are left out.
- The server draws thumbnails of GLB models whose materials are cut out by their texture's alpha (glTF's `MASK` mode), such as leaves, fences, hair or decals, cut out as the viewer draws them. Before, any such material left the model to the browser, so it had no thumbnail until someone opened its folder in Files in a browser, and none in the mobile apps before that. Models with see-through (blended) materials are still left to the browser.

### Fixed
- Server thumbnails of models with textures between 2048 and 4096 pixels across no longer come out darker where the texture is mostly fine print or a fine pattern, on servers whose PHP has the JIT compiler on, as Nextcloud's Docker image does. Of several such textures in a model, those there is time for: mostly the first. Without the JIT only the smaller of them are done in time, and the rest are drawn as before.
- Server thumbnails of models with finely patterned textures, such as fabric, a grille, brick or small print, show much less of the arcs that are not in the texture (moiré), and no hard edge across a face where the pattern suddenly turned grey. The server read each pixel from one smaller copy of the texture, chosen for the browser's larger thumbnail; it now blends the two closest in size, as the browser does, chosen for its own.
- A GLB model with many large textures no longer ends the server's drawing of its thumbnail with an out-of-memory error: 20 different textures of 2048 by 2048 did, with PHP's limit at 512 MB.
- Server thumbnails of models with textures no longer come out darker where a texture's pattern is finer than the thumbnail's pixels, such as fabric, fine print or a grille. The server mixed the pixels of the smaller copies it reads such a texture from as numbers, while the browser mixes their light; it now mixes their light too. Black and white stripes on a cube's top, a mid grey of 167 in the browser, were drawn at 113.
- OBJ models are drawn in the colours their MTL file gives when a colour has a 0 in it. Black parts were drawn white, and pure red, green or blue ones nearly white, because each 0 was read as 1. This is fixed in the viewer and in thumbnails drawn from now on; a thumbnail already made changes when its file does. A colour written as one number (`Kd 0.5`) is a grey, and one written with decimal commas is read. A textured material written with a colour of 0 0 0 still shows its texture as it is, and a black part with only a bump map no longer turns grey in the viewer.
- Chinese, Japanese and Korean text in DXF drawings is drawn in its own letters instead of question marks, in the viewer and in thumbnails, including half-width katakana and Korean Hanja. The letters come from Noto Sans, which the app now ships cut into slices of 3 to 62 KB: a drawing downloads only the slices its text needs, and a drawing without such text downloads nothing more. Kanji and Traditional Chinese characters are drawn as the Simplified Chinese font draws them where it has them, so a few differ by a stroke, and about 2% of common Traditional characters are still question marks. The app package is about 8 MB larger.
- On Nextcloud 36, "Open in 3D Viewer" in the "3D" tab of the sidebar opens a model as a click on it in the Files list does, so a reload or Back works the same way, and no longer goes through the viewer API Nextcloud keeps for older apps until version 39. On Nextcloud 31 to 35, a model the Viewer app fails to open goes to its page in 3D Viewer instead of the click doing nothing.

### Changed
- The app package no longer carries files a server never reads: the source the scripts are built from, the screenshots and npm's lockfile. That makes it about 3 MB smaller, and keeps it under the 30 MB the App Store accepts with the DWG converter and the fonts this version adds. The source is on GitHub, as before.

### Security
- axios 1.20.0 → 1.22.0, within its existing range, to clear `npm audit`: with an object prototype already polluted, cleaning up after a request could raise an uncaught error (GHSA-6746-99mh-37fc).

## [3.26.0] - 2026-12-22

Nextcloud 36, and OpenSCAD designs drawn with their included files on public folder links.

### Added
- Nextcloud 36. It has no Viewer app: the server shows files in a viewer of its own, which models now open in from Files, from a folder shared by link and from the "3D" tab of the sidebar, with the same controls as before. A single model shared by link opens in that viewer by itself, as Nextcloud 36 opens any shared file. Nextcloud 31 to 35 keep the Viewer app's way, from the same release. On a Nextcloud 36 page the app adds 14 KB (gzipped) of script for this, read once and cached; older servers load nothing more.
- On a public link to a folder, an OpenSCAD design is drawn with the files it includes, uses or imports from that folder, as it is for its owner, also behind a password. Before, only the design itself was read there, so a design split over several files could not be drawn. They are read through Nextcloud's own public WebDAV, which checks the link and refuses a path outside the shared folder. A link to the design alone still shares nothing beside it, and an embed reads nothing else either.

### Fixed
- Opening Print check no longer stops the page while the overhang shading's shader is compiled. It was compiled in advance only for the build plate and box, which three.js draws with another shader than a model with normals, so the shading's was compiled the first time it was drawn. Without a graphics card the page stopped for about half a second, and for seconds on a busy computer.

## [3.25.0] - 2026-12-21

View links that open an OpenSCAD design with the settings changed.

### Added
- Links to a view of an OpenSCAD design carry the settings changed in Customize, so whoever opens one sees the design drawn as it was when the link was copied, from the same angle. This works in Files, on public links, in embeds and with "Copy public link to this view". A setting the design no longer has, or a value its Customizer could not have set, is left out, and numbers are held to the design's limits. The file keeps its own values.

### Fixed
- A model too large for the browser to hold is said to be so ("Not enough memory to load this file", with what to try) instead of "An unexpected error occurred", or that the file may be damaged. This covers what Firefox, Chromium and Safari throw when they run out of room, such as Firefox's "allocation size overflow".

## [3.24.1] - 2026-12-21

STL exports that stand on the slicer's bed, in millimetres, and three.js 0.188.

### Fixed
- A large GLB file, such as a 160 MB model from OpenDroneMap, opens from Files in Firefox instead of failing with "allocation size overflow" (#466). The viewer there wrote the whole file out as text to load its embedded images; now only the images are, so it also opens with less memory in other browsers.
- With three.js 0.188, models open closer to how they were made: AMF colours are no longer too light, 3DS textures have the right colours, VRML elevation grids, texture transforms, extrusions and shared textures are right, Collada files with several polygon lists, morph controllers or nodes without an id open, and USD lights point the right way, display colours reach primitives and rotations other than XYZ are applied. Metals reflect the viewer's ambient light as well as its grey room, so new thumbnails show them slightly lighter than before.
- Copying, restoring or un-hiding a folder of thousands of models no longer keeps the move or copy waiting while the app's file browser lists them. Up to a thousand folders and models are listed at once, and the rest by the next background job run. Admins can change the number with `occ config:app:set threedviewer index_inline_limit --type=integer --value=<n>`.
- The app's file browser no longer lists the copies Send to slicer leaves in the hidden `.3dviewer_temp` folder. They stayed listed after the nightly clean-up deleted them. More generally, a model that is uploaded to, moved to, copied to or restored to a hidden folder, or to a folder with a `.no3d` file in it or above it, is left out, as a re-index already did. Adding a `.no3d` file to a folder takes its models out of the browser, and removing it brings them back. The update removes the copies already listed, and a background job after it removes models listed from `.no3d` folders.
- STL files from Export, Send to Slicer and Print check's repair now stand on the slicer's bed as the model stands in the viewer. They were written lying on their back, so a model had to be turned in the slicer, and an STL opened in the viewer and exported again no longer matched the original. OBJ and PLY sent to a slicer, and PLY from Export, are turned the same way. Export's STL and PLY and the repaired STL are also written in millimetres, as slicers and the viewer read them: a glTF, which is in metres, came out a thousand times too small.

## [3.24.0] - 2026-12-20

OpenSCAD designs, with their settings to change.

### Added
- OpenSCAD designs (`.scad`) open in the viewer and get a thumbnail in Files. The design is drawn by OpenSCAD itself, in the browser: nothing to install, and nothing is sent to another server. If it has settings for OpenSCAD's Customizer, the viewer shows them, under Customize in Tools and behind a Customize button in Files, on public links and in embeds. Change a width or a text and the model is drawn again, then download it as an STL that lies the right way up for a slicer. The file keeps its own values. Colours, `text()`, flat (2D) designs, and the files a design includes or imports from your folders all work, and the BOSL2 and MCAD libraries come with the app. Not supported: files a design names on a public link, where only the design itself is shared, and designs that call themselves hundreds of times over.

### Fixed
- Download as ZIP keeps the files of a model that uses files from a folder above its own inside the archive.

## [3.23.0] - 2026-12-20

Thumbnails from the server for GLB models with textures.

### Added
- GLB models with textures get their thumbnail from the server, so they have one in the mobile apps, and in folders nobody has opened in a browser. Only GLB models in plain colours had that. It needs PHP's GD extension, which Nextcloud asks for anyway. GLB models with see-through materials, bones or compressed geometry still get theirs from the browser.

### Fixed
- Thumbnails the server draws of shiny metal show the same reflections as those of the browser. They were blurred.
- GLB models with turned parts have the same size in thumbnails drawn by the server and by the browser.

## [3.22.0] - 2026-12-20

Switch between the colours and finishes a glTF model comes in.

### Added
- glTF models that come in several variants, such as a shoe's colours or a sofa's fabrics, have a picker for them: under Scene in Tools, and beside the buttons in the viewer Files, public links and embeds use. Links to a view, public links and embed codes open in the variant chosen, and exports, screenshots and View in AR use it too. The thumbnail stays the file's own look.

### Fixed
- The viewer inside Files has the rounded buttons and colours it has elsewhere. "Open in 3D Viewer" and "View in AR" were plain squares there, because the page did not load the styles they use.
- The dropdowns in Tools show the arrow that says they are dropdowns.

## [3.21.0] - 2026-12-20

DXF drawings, and glTF files that opened white or not at all.

### Added
- DXF drawings open in the viewer and get a thumbnail in Files: the files laser cutters, CNC shops and CAD programs exchange. A drawing opens from the front on graph paper, with its text, dimensions, hatches and blocks, in the file's colours, adjusted where they would be lost on the light or dark background. Parts lists its layers, and those switched off in the file start hidden. Measuring and notes snap to corners and the ends of lines, in the unit the file names, or one you choose when it names none. Text and binary files both open, and a DXF holding a 3D model made of faces or lines opens as a model. Not supported: DWG files, ACIS solids, dashed line types (drawn solid), and Chinese, Japanese and Korean text (drawn as question marks).

### Fixed
- Many glTF models downloaded from Sketchfab, and others with the older "specular-glossiness" materials, open in their own colours and textures. They were plain white.
- glTF files compressed with Meshopt, as gltfpack and glTF-Transform make them, open. They failed with an error.
- glTF files with KTX2 textures open. Nextcloud's security policy blocked what unpacks the textures, so the viewer stayed at "Parsing model".
- glTF files with Meshopt compression or KTX2 textures get a thumbnail in Files.
- Opening many Draco-compressed models one after another no longer leaves what unpacked each of them running until the page is closed.
- STEP, IGES, BREP, IFC, Rhino, 3DS and AMF files keep their thumbnail in Files when the app is updated. Each update gave the files already there a second type that no thumbnail is served for, until they were uploaded again. Updating to this version brings the lost thumbnails back.
- Measuring, adding notes and picking work on a model seen from more than 1,000 units away. Clicks on it did nothing before, as on an STL in millimetres that is over a metre across.
- Deleting a folder takes its models out of the app's file browser. They stayed listed there until a manual re-index, which also clears those left from before. Models in a folder that is copied, and anything restored from the trash, now appear there too.
- The app's file browser now follows models that are moved or renamed in Files. A moved model stayed listed in its old folder under its old name, and renaming a folder left every model in it behind, until a manual re-index.

## [3.20.1] - 2026-12-19

Metal that looks like metal, and a faster file browser.

### Changed
- Opening a folder in the app's file browser takes two database queries, whatever the number of folders below it. Each subfolder used to cost two queries: a folder with 930 subfolders took 1,862 queries and 0.6 to 0.9 s on SQLite, and now takes 2 queries and about 30 ms, with the same answer.
- The Files list's check of which models have a thumbnail runs about a third fewer database queries: 701 instead of 1,101 for 200 models. It now looks each model up once rather than twice.

### Fixed
- Metal no longer looks almost black. Gold, steel, chrome and metallic paint now have a room to reflect, in the viewer, when opened from Files, on shared links and in thumbnails. Models without metal look as they did. Thumbnails already made stay as they are until the file changes.

## [3.20.0] - 2026-12-19

Thumbnails of simple OBJ, PLY, GLB and 3MF models without a browser.

### Added
- OBJ, PLY, GLB and 3MF files up to 50 MB get their thumbnail from the server too, as STL files do, so the mobile apps and folders nobody has opened in a browser show them. Models with textures, others the server can't draw as the browser does, and large ones it lacks the memory for are still left to the browser.

### Fixed
- Drawing an STL made of thousands of very large triangles could run a few seconds past the server's 4-second limit. It now stops on time.

## [3.19.0] - 2026-12-19

Toolpaths in a slicer's colours, every plate of a sliced 3MF, and thumbnails of STL files drawn by the server.

### Added
- G-code can be coloured by type: outer and inner walls, infill, top surfaces, bridges, support and more, with a legend, as slicers show it. It reads the comments of PrusaSlicer, OrcaSlicer, Bambu Studio, Cura and Simplify3D. Choose it under Toolpath colors in Tools, or with the palette button.
- A sliced 3MF with several plates has a plate picker in Tools.
- STL files up to 50 MB get their thumbnail from the server, so the mobile apps and folders nobody has opened in a browser show them too.

### Changed
- Thumbnails are lit more strongly: models without colours of their own were so dark that they were hard to see on the dark theme. Thumbnails already made stay as they are until the file changes.

### Fixed
- Large prints from Bambu Studio and other slicers that lift the nozzle between moves were slow to turn (8 frames a second for a 433-layer print, now 60), and their statistics gave far too many layers.
- Files opened one after another in the same page stayed in memory, up to hundreds of megabytes for large models. Each is now freed when the next one opens.
- STL files without normals, as many programs write them, were drawn solid black.

## [3.18.0] - 2026-12-19

G-code from today's slicers opens whole, binary and Bambu files included, files show the picture their slicer saved in them, and the viewer is complete in Russian and Turkish.

### Added
- Russian and Turkish: every string of the viewer, its settings, the Files sidebar tab and its notifications.
- Prusa's binary G-code (`.bgcode`) opens as a toolpath, with the layer slider and the slicer's print time and filament.
- Sliced 3MF files (`.gcode.3mf`), as Bambu Studio and OrcaSlicer save them, open as the toolpath of their first plate, with a note when there are more.
- G-code, 3MF and FreeCAD files that carry a picture of themselves show it as their thumbnail without being opened in a browser first, so the mobile apps show it too.

### Fixed
- G-code with relative extrusion (`M83`), the default of PrusaSlicer, OrcaSlicer and Bambu Studio, lost most of its moves. Walls longer than 50 mm were left out as well, and arcs (`G2`, `G3`) were not drawn.
- G-code in inches, with relative positions, with line numbers or in CNC style (`G01`, repeated motion) is drawn where the machine would go.
- The app's file browser lists every format the viewer opens. STEP, IGES, IFC, 3DM, FreeCAD, USDZ, scans and splats were missing from its folder, type and date views.
- File and folder counts in the file browser use each language's plural forms.

## [3.17.5] - 2026-12-18

The viewer is complete in Polish.

### Added
- Polish: every string of the viewer, its settings, the Files sidebar tab and its notifications, in the informal address Nextcloud's Polish uses, worded so nothing assumes the user's gender.

## [3.17.4] - 2026-12-18

The viewer is complete in Japanese, Korean and Dutch.

### Added
- Japanese, Korean and Dutch: every string of the viewer, its settings, the Files sidebar tab and its notifications, in the form of address Nextcloud uses in each (polite です/ます; formal 합니다; informal je).

## [3.17.3] - 2026-12-18

The viewer is complete in Brazilian Portuguese, Simplified Chinese and Traditional Chinese.

### Added
- Brazilian Portuguese, Simplified Chinese and Traditional Chinese (Taiwan): every string of the viewer, its settings, the Files sidebar tab and its notifications, in the form of address and wording Nextcloud uses in each (você; 您 with mainland terms; 您 with Taiwan terms).

## [3.17.2] - 2026-12-18

The viewer is complete in Italian.

### Added
- Italian: every string of the viewer, its settings, the Files sidebar tab and its notifications, in the informal tu form Nextcloud's Italian uses.

## [3.17.1] - 2026-12-18

The viewer is complete in French.

### Added
- French: every string of the viewer, its settings, the Files sidebar tab and its notifications, in the vous form and French typography Nextcloud uses.

## [3.17.0] - 2026-12-18

Someone with no 3D files yet can open a sample model from the empty viewer or the sidebar. The viewer is complete in German (informal and formal), Spanish and Arabic, and Arabic and other right-to-left languages are laid out right to left without the panels landing on the navigation. The Help panel links to rating the app, starring it on GitHub and reporting a problem, and the App Store listing now says plainly what the app does.

### Added
- With no model open, a card offers "Open a sample model", and so does the sidebar when it finds no 3D files. It saves a toy rocket made of named parts to `3D Viewer samples/Toy rocket.glb` in your files and opens it, so Parts, Exploded view and the other tools have something to show. Pressing it again opens that copy; nothing is overwritten.
- German, in an informal (`de`, du) and a formal (`de_DE`, Sie) version, Spanish and Arabic are complete: the viewer, its settings, the Files sidebar tab and its notifications.
- The Help panel has a "Like 3D Viewer?" section with links to rate the app on the App Store, star it on GitHub and report a problem.
- After an admin has opened 5 models, a card asks them to rate the app on the App Store: Rate it, Later (asks once more 25 models on) or Don't ask again. Other users are never asked or counted. The answer is kept in the browser.

### Changed
- The App Store listing leads with what the app does, lists its formats by family (31 formats, 44 extensions), says how to move over from 3D Model Viewer or files_3d, and adds the Files and Tools categories.
- The performance overlay's labels and the name of its mode are translated, and the labels have no colon, as in the app's other overlays.
- The notes filter's "Open" now reads "Unresolved". It shared its text with the Open button, so translations read it as the verb.
- vite 7.3.8 and semver 7.8.6, for npm audit advisories in the build tools.

### Fixed
- In Arabic and other right-to-left languages, the tools panel and messages open inside the viewer instead of over the navigation, the statistics, performance and export boxes, the view cube and the Help panel's tips sit on the mirrored side, and the controller's cube stays in its ring with its + button showing. The layout had been mirrored twice.
- Arabic words no longer come apart in the Help panel's mouse labels, the hint under the controller and section headings. They were letter-spaced or set in a monospaced font, which breaks the joins between Arabic letters.
- "No 3D files found" shows again when a folder, type or date holds no models. Its heading was passed under the wrong name.
- Messages showing when you come back to the viewer from the file browser now close as they should, instead of staying on screen.

## [3.16.0] - 2026-12-13

USD and USDZ files open in the viewer. Parts chooses several parts at once and shows what a file says about a part, for IFC, glTF, Rhino, dotbim, FreeCAD and STEP models. Compare can align a model on another and colour where they differ, for scans as well as meshes. Export can write only the parts chosen, or each to a file of its own, Print check can lay a model on a face, and a share link to a model shows a card in Talk and elsewhere. Annotations and measurements now stay on the model when it is moved, and on their part in Exploded view.

### Added
- Loose USD files (`.usd`, `.usda` and `.usdc`) now open in the viewer, with the layers they reference and the textures those layers name: a Blender export with its `textures` folder, or an assembly whose root layer references one layer per part. The viewer looks for each file where the stage says it is, in the stage's folder or a folder inside it, and otherwise by its name beside the stage. A path that leaves the stage's folder, or is absolute, is looked for by its name only. Nothing is requested from anywhere else. A file that is missing leaves the model open without it, and the viewer's notice names it. A stage whose layers reference each other in a loop opens, with the reference that leads back left out, as OpenUSD leaves it out; so does a USDZ. A stage that names more files than the viewer fetches for one (256) opens with those it fetched, and the notice says the rest were not loaded rather than calling them missing. The model is drawn upright and at the stage's own unit (centimetres when it gives none), so measurements read in that unit. It gets a thumbnail and a 3D tab in Files, and works with the tools, Compare and Export, as a USDZ does. Sub-layers are not read, as three.js does not compose them, and only PNG and JPEG textures are drawn. On a public link the stage opens with the PNG and JPEG textures it names itself, as a Blender export does, but not with the layers it references: a layer is a model, and the server never serves a model because the shared one names it.
- USDZ files now open in the viewer: the models iPhone apps such as Object Capture, Polycam and Scaniverse save, and those Reality Composer, Blender and other tools export for AR. A USDZ opens from Files, the app, public links and embeds, with its textures, upright and at its real size: a stage in centimetres measures in centimetres, and one that does not say is taken as centimetres, as USD and AR Quick Look have it. Its prims are listed by name in Parts, an animated USDZ plays, and it gets a thumbnail and the 3D tab in Files. A texture the package does not hold is not requested from anywhere. Loose `.usd`, `.usda` and `.usdc` files, which name other files beside them, are not opened yet.
- Choosing an IFC element in Parts now shows the systems, zones and other groups it belongs to, under **Groups**: "System: Supply Air 1 (SA)" for a duct, "Zone: Fire zone A" for a space, "Circuit", "Asset" or "Group" for the others, systems first. The filter finds elements by them, so typing "Supply Air 1" lists the elements of that system.
- Choosing an IFC element in Parts now shows how it is classified, under **Classification**: each code with its title, under the system it belongs to, such as "Uniclass 2015: Ss_25_10_30 – Wall systems" or "Uniformat: B2010 – Exterior Walls". Where an element has no code of its own in a system, such as OmniClass, it shows its type's, marked as from the type. The filter finds elements by them, so typing "Ss_25_10" lists every element under that code. A reference whose system the file does not name is listed under "Classification", and one that gives neither code nor title shows its location, a web address or a file name; it leaves its system to the type's code.
- An IFC element's properties and quantities in Parts now show their units: "Width: 200 mm", "NetArea: 12 m²", "NetVolume: 2.4 m³", "GrossWeight: 500 kg", "Slope: 15°", "Temperature: 20 °C". Each value is in the unit the project assigns for its kind, or in its own where a property or quantity names one, a list of numbers takes its unit once ("1, 2 mm"), and an enumerated value its enumeration's; counts, ratios and labels have none. Until now they were bare numbers, and a quantity in millimetres could not be told from one in metres. The filter finds them with their units too, such as "2.4 m³".
- Choosing an IFC element in Parts now shows what it is made of, under **Material**: a single material such as "Concrete C30/37"; a wall's or slab's layers in order, each with its material and thickness in the file's unit ("Plaster, 12.5 mm"); a steel member's material with its section ("Steel S355, HEA200"), and a tapered member's at its start and at its end; or a window's constituents. An element with no material of its own shows its type's, marked as from the type. The filter finds elements by it, so typing "concrete" lists every element made of concrete. The file's material relations are read once, when the first element is chosen or the filter first searches.
- **Copy link to this view** now keeps a comparison. Copy it while comparing the model with an earlier version or with another Nextcloud file, and the link opens the same comparison: the same version or file, laid where its saved alignment puts it, with Overlay on if it was (over another file, once the pair is aligned, as in Compare), Changes as it was, the sizes typed in the Changes key, and your camera. Someone who cannot read the compared file, or a link to a version no longer kept, gets the rest of the view and a note that the comparison could not be opened. The sizes from a link are used for that comparison only, not kept as the reader's own; a size the reader types there is kept, alone. An Align fit travels only once it is saved. Bookmarks, public links and the viewer on public pages keep no comparison. Someone who starts Compare while the link still looks for its file keeps their own comparison.
- Compare's **Changes** now remembers the sizes typed in its key for each pair compared: the smallest change coloured and, for a scan against a mesh, how far a point may be from the mesh before it is left out. Compare the same two files again, or the file with any of its earlier versions, today or another day, and Changes starts with the sizes last typed for them. Another pair starts with its own. The sizes are kept in this browser, for up to 100 pairs; a public share keeps none.
- Changes between a scan and a mesh now shows the points it left out. With **Leave out points further than** set, each point further from the mesh than that is drawn grey, so you can see that the bench went and the part stayed, and the key's count of them has a grey swatch. They are drawn even when nothing else changed, and pointing at one reads nothing, as before.
- A view link now keeps the parts chosen in Parts. Choose a bolt, or several parts, and **Copy link to this view**: the link opens with the same parts chosen, tinted where they are in the model, their rows chosen and opened up to in Parts, and the last one's properties shown, beside any parts hidden or isolated. A file whose parts have changed since chooses nothing. A bookmark's link, and a public link, which opens in the viewer without Parts, carry no choice.
- Export can now write each chosen part to a file of its own. With two or more parts chosen in Parts and **Only the parts chosen** on, turn on **Each to its own file**: Export then downloads one ZIP, "model-parts.zip", holding a file per part in the format chosen, named after the model and the part ("model - Bolt.stl"). **Save next to the model** writes each part's file beside the model instead. Each file holds its part with everything inside it, where it is in the model. A part the format cannot hold, such as lines in an STL, is left out. A part chosen inside another chosen part is written with it, not again on its own. Each part's file is written without the pauses a single export shows its progress with, so a hundred parts take a few seconds, not a minute and a half. One progress bar runs for the whole set, saying which part is written ("Writing part 2 of 5: Bolt"), then which file is saved or that the ZIP is packed, and shows the set complete, the bar full, for a moment before it closes. Send to Slicer still sends the chosen parts together.
- Print check can now lay a model on its best side. **Lay on the best side**, beside Lay on a face, tries the model on each of its larger flat sides and the way it lies, and lays it on the one where the least of its surface overhangs, by the overhang angle set in the card, as Lay on a face would lay it there. Of sides that overhang about as little, it picks the one resting on the most area, so a plate stood on its edge is laid flat. The model stays on its floor, the card measures it again, and **Undo lay** puts it back. A model already on its best side is left, and the card says "This side already has the least overhang". The sides are found off the page, in Print check's worker. It weighs only overhang: a side chosen for its finish or its supports can still be tried with Lay on a face. If the search fails, the card says so, and an answer that arrives after the way up, the overhang angle or the unit changed is dropped.
- Compare can now save an alignment. After **Align** fits another file or an earlier version on the open model, **Save alignment** beside "Aligned: half the points within 0.12 mm" keeps that fit with the model, for that file or that version. Comparing the same pair again, the next day or by a colleague who can open both files, lays the compared model where it was saved, under Overlay, without running Align: the line says "Aligned as saved", and Changes measures the same fit each time rather than one that moves with Align's samples. **Forget** deletes it, and saving after another Align replaces it. Saving and forgetting need edit rights on the open model. A fit is for the files as they were saved: once either is uploaded again, perhaps exported with another origin, it is no longer laid, and Align can find and save a new one. A version's fit follows a unit chosen for the file later, since the version is read in that unit too; another file's fit is kept in true millimetres. A model opened from the computer and a public page have none, and a model holds at most 100.
- Changes between a scan and a mesh can now leave out the points far from the mesh, such as the bench the part sat on or a hand holding it. The key has a field, "Leave out points further than [ ] mm", in the key's unit: type a distance and press Enter, and the points further than that from the mesh, on either side, are not coloured and do not count for the largest change added or removed. The key says how many were left out. Empty leaves none out, as before. With the distance at or under the smallest change coloured, the key says that nothing can be coloured. The distance is kept while the same two models are compared.
- The smallest change Compare's **Changes** colours can now be set. The key shows it as a field, "Colour changes over 0.087 mm", in the unit the key writes lengths in: type a drawing's tolerance, such as 0.2 mm, and press Enter, and Changes measures again with it, so only what is outside it is coloured. **Automatic** puts the viewer's own size back. It works for two meshes, two scans, and a scan against a mesh, and is kept while the same two models are compared. Between two scans, a size under their point spacing colours their sampling too, which says a change that small cannot be told apart there. While the tools panel is open, the comparison's panel now stands beside it, where it can be reached.
- Export can now write only the parts chosen in Parts. Choose them, by Ctrl-clicking rows or filtering and pressing Ctrl+A, and turn on **Only the parts chosen** in the Export section: Export, Save next to the model and Send to Slicer then write those parts with everything inside them, where they are in the model, and nothing else. A mesh around a chosen part is left out but for what is chosen in it. With **Only the parts showing** on too, a chosen part Parts has hidden is left out. Nothing on screen changes while the file is written, and the parts chosen when the export starts are the ones written.
- Print check can now lay a model on a face. Press **Lay on a face** under the overhang angle and click a flat face of the model: the model turns so that face lies on the bed, about its middle, and still stands on the floor it stood on. The fit, the overhang share and its shading, and the filament estimate are measured again, so each side can be tried for a bracket exported on its side or a part that prints best on its flat back. The turn is the model's own placing, as the transform gizmo's is: Export and Send to slicer write it, and the gizmo's Reset turns it back to how it loaded. **Undo lay** puts back each lay in turn, until Print check closes or the model is moved another way, as with the gizmo. A face whose triangles are wound the wrong way is laid by the side clicked. Turning on Measure, Notes or the gizmo stops asking for a face. A drag to turn the view while a face is asked for lays nothing.
- Parts can now choose every part listed at once. Press Ctrl+A (⌘+A on a Mac) in the list, or tap **Select all** while choosing several on a touch screen. With a filter typed, that is all of its matches: type "bolt", choose them all, and Isolate, Hide or Zoom to them, or export only them. A filter with more than 300 matches lists the first 300, and Ctrl+A chooses the rest too; the panel then says how many parts are chosen. Without a filter, it is the rows of the tree as they are open. In the filter box, Ctrl+A still selects the text typed.
- Compare's **Changes** now works between a scan and a mesh: a scan of a made part against its CAD model, or the other way round. Each point of the scan is coloured by how far it is from the mesh's surface, orange where the part has material the design does not and purple where the design has material the part lacks (seen from the model that is open), and the key says the largest of each and the change under the pointer. Align the two first, or compare a PLY scan with an earlier version of it that is a mesh. Points that lie on the surface, within 0.05% of the mesh's size, stay plain. A model holding both points and meshes still has no Changes.
- Compare can now find where two models match. **Align**, in the comparison bar, turns and moves the compared model until it fits the open one best, and lays it over it as Overlay's ghost: a scan of a machined part on its CAD export, this week's survey on last week's from another scanner position, or an STL on the one it was remodelled from, exported by a tool that moved the origin. Once another file is aligned, Overlay and Changes are offered for it as they are for an earlier version, and Changes measures the two where they fit. The diff panel says how close the fit is ("Aligned: half the points within 0.12 mm"), measured to the open model's surface. A scan of half a part fits its whole CAD model whichever of the two is open, and an exploded model is fitted as it is put together. Nothing is resized: a model in inches is fitted to one in millimetres at its true size, by each file's unit. The fit runs off the page, with its progress on the button, which stops it when pressed again; it takes about 2.5 s on a desktop. A fit where fewer than half the points come within 2% of the model's size is refused with a message, and the models stay as they were. Pressing Align again takes the alignment away, as do choosing another model and changing the file's unit; turning a scan keeps it.
- Scans can now be compared, with another file or with an earlier version of the same scan, as models can. A LAS, LAZ, E57, PCD, XYZ or point-cloud PLY stands beside the earlier survey or the file picked, turned the same way up, and turns with the open scan. An earlier version can also be laid under it with **Overlay**, as a see-through ghost of blue points, each point where the file put it, so last week's survey lies on this week's. The table lists the points in each file and the size of each. The scan compared is read with a quarter of the points the device shows, so two large surveys fit side by side, and a version larger than a scan may be is refused before it is downloaded. **Changes** colours what is new since the earlier survey in orange, and draws what is gone in purple where it was. A point of the open scan with no earlier point near it is new, and a point of the earlier scan with no point near it now is gone. The further the nearest point of the other scan, the stronger the colour, and pointing at a coloured point reads how far it is. Two scans of an unchanged wall never sample it at the same points, so a change has to be larger than three times the spacing of the sparser scan's points to be coloured, and further still where the scans are sparser, as far from the scanner; the key says the smallest. A stray return far off does not make it larger. Where one survey reaches further than the other, those points are coloured too. A scan against a mesh has no Changes, and splats still can't be compared.
- Comparing a model with an earlier version of its file now offers **Changes**, which colours the model where the two differ: orange where material was added and purple where it was taken away, stronger the larger the change. The diff panel shows the largest change of each kind, and pointing at the model reads the change there. Changes smaller than 0.05% of the model's diagonal (at least 0.01 mm) are not coloured, so the small differences between two exports of the same CAD model stay plain. The colours work beside the earlier version or with Overlay on, and are measured in a background worker that can be stopped with the same button.
- View links now keep the parts hidden or isolated in Parts. Whoever opens the link sees the same parts, with the same row isolated and a note that some parts are hidden. In the full viewer, Parts shows what is hidden and can show it all again. On a public link, the note has a Show all button. A bookmark keeps the parts hidden when it was saved, on the file it was saved on, and so do public links and embed code copied from the full viewer. A link stays short however large the model: one isolated part in a 250,000-part building is a few numbers. If the file has had parts added or removed since the link was made, the link's parts are not applied and the rest of the view still is.
- Choosing a part in Parts now shows what the file says about it for glTF/GLB, Rhino 3DM, dotbim and FreeCAD models, as it already did for IFC. A glTF shows the custom properties Blender and other tools write into a node's `extras`, and those of its mesh. A Rhino model shows the object's type, layer, hyperlink and user text. A dotbim element shows its type, GUID and info. A FreeCAD part shows its type, description and the values FreeCAD's property view lists ("Length 40 mm", a placement in millimetres and degrees), with the properties a user added under their own group. FreeCAD parts are also named as in FreeCAD, by their labels, instead of by the files their shapes are stored in ("PartShape3"); a PartDesign body's solid is named after the body. STEP parts show their product data too (below).
- Export can now write only the parts showing. While Parts hides or isolates something, the Export section offers **Only the parts showing**: isolate a bolt in an assembly, and Export, Save next to the model or Send to Slicer writes just the bolt, in any of the six formats. It is off unless turned on, so an export is still the whole model by default.
- Parts now lists an IFC model's element types under **IFC types**, each with how many elements it has and a switch that hides or shows them all, so the Spaces boxing in every room, the Slabs over a floor or the Furnishing can be cleared in one go. A type that is only partly shown says so ("Window, 118 of 120 shown"). Elements hidden by type are hidden as a part's own Hide hides them: Show all brings them back, and view links, bookmarks and "Only the parts showing" exports keep them hidden.
- Parts can now choose several parts at once. Ctrl-click (⌘-click on a Mac) a row, or a part in the model, to add it or take it out, and Shift-click a row to choose every row from the last one chosen; from the keyboard, Shift with the arrow keys adds rows and Ctrl+Space adds or takes one out. On a phone or tablet, press and hold a row to start choosing several: each tap on a row, or on a part in the model, then adds it or takes it out, until Done. A one-time hint under the buttons says so. Hide, Isolate and Zoom to then act on all of them: Isolate shows only the chosen parts, even from different sub-assemblies, so two bolts can be pulled out of an assembly and exported together with "Only the parts showing". The panel lists the names of the parts chosen. A view link keeps what an isolation of several parts shows.
- Parts now lists a Rhino model's layers under **Layers**, each with how many objects it has and a switch that hides or shows them all, as IFC types are listed for an IFC model. A sub-layer is listed by its full path ("Furniture › Chairs"), right under its parent, and a parent layer counts the objects of every layer beneath it, even with none of its own, so one switch clears Furniture and everything under it, as in Rhino. A layer the file hides is listed switched off and can be switched on. A block instance lists under its own layer, as Rhino draws it, starts hidden when the file hides that layer, and shows its own type, layer and user text when chosen; three.js's Rhino loader left the instance's layer, name and visibility off it, and the app now puts them back. A layer whose objects are all inside blocks is not listed, and a block of only text or of other blocks, which the loader draws as nothing, is not counted. Objects hidden by layer are hidden as a part's own Hide hides them, so Show all, view links, bookmarks and "Only the parts showing" exports follow.

- The Parts filter now finds parts by their properties as well as their names. Type "2HR" to list every IFC element whose FireRating is 2HR, a GlobalId from a BCF issue to find that element, or a value from a Rhino object's user text or a glTF's custom properties. Parts whose name matches come first; a part found by a property shows that property ("FireRating: 2HR") under its name. A hyphen typed finds any dash shown, in a name or a property, so "Ss_25 - Walls" finds "Ss_25 – Walls". An IFC model's property sets are read from its file the first time something is typed in the filter, and the count says so while they are read. On a model large enough that a search takes longer than a frame, the filter waits until typing pauses before it searches again.
- Choosing a part of a STEP model in Parts now shows what the file says about it: its part number, description and revision, and the attributes the CAD user gave it, such as a material or a supplier. The filter finds STEP parts by them too. They are read from the file's text as it opens, which adds a fraction of a second to a large file. A part shows its product's data when OCCT names it after the product, as it does for most files. A part named after its solid ("SOLID") shows nothing, and neither do two products of the same name. For a product with several versions, the revision and attributes shown are those of the version that is drawn. Thumbnails do not read them. An attribute written as a measure shows its unit, such as "Mass: 2.5 kg", "Angle: 30°" or "Density: 7850 kg/m³", and the filter finds it by that text. A measure whose unit cannot be read is left out rather than shown as a bare number.
- A share link to a model (`/s/…`) now shows the same card as a viewer link in Talk, Text, Collectives, Deck and Mail: the model's thumbnail, name, format and size, and a button that opens the share, at its saved view if the link has one. It shows on a Text or Collectives page that is itself shared publicly too, for visitors who are not signed in. The card says only what opening the link shows: a share protected by a password shows a card only to people signed in who can open the model themselves, and a share that forbids downloads shows no thumbnail. Share links to folders and to other files keep the preview they had.

### Changed
- vue 3.5.46 → 3.5.47 and @nextcloud/vue 9.14.1 → 9.15.0. The build and test tools are updated too: @babel/core, @babel/preset-env, @babel/preset-typescript, eslint, @playwright/test, sass-embedded and stylelint-order, and @microsoft/api-extractor for an npm audit advisory in minimatch.

### Fixed
- A scan's or splat's notes no longer wait for good when the request for its saved up does not answer. They wait for it up to 10 seconds, then are drawn; if the answer comes later, the model turns and the notes turn with it.
- In Exploded view, annotations and measurements now stay on the part they are on. The parts moved apart and every marker stayed where the parts had been. A note now moves with its part, a distance from one part to another reads the distance shown, and a note opened while the parts are apart is drawn on its part where the part is.
- Annotations and measurements now stay on the model when it is moved. The transform gizmo, Reset, Print check's "Lay on a face" and a scan's "Which way is up" moved the model and left every marker, label and measurement line where it had been drawn, so after any of them the notes were shown off the model, though they were saved in the right place. They now move, turn and scale with it, and come back with Reset; a distance reads what the model now shows, as a new measurement of the same points would. A point already picked for the next measurement moves too.
- The shared notes on a point cloud or a splat whose "up" was saved for the file were sometimes drawn turned away from it, floating beside the scan, depending on which of two requests answered first. They are now drawn once the scan has turned.
- A GLB exported or saved from a model in millimetres, such as an STL, is now its real size. glTF is in metres, so a 20 mm part used to open elsewhere 20 metres long. A model in inches, centimetres or any other unit is converted the same way, as 3MF and USDZ already were; a model opened from a glTF is written in the metres it came in.
- Closing Send to Slicer while it was still opening the slicer, and opening it again within a few seconds, closed the new dialog under the person, or cleared what it showed, when the first send finished. A send the dialog was closed on now ends quietly: it opens no slicer and downloads nothing if it had not yet, and the temporary link it made is still removed after two minutes.
- Annotations and measurements exported to a JSON file are now imported where they were on the model. The file held where the viewer had drawn them, so imported into another version of the model, which the viewer centres differently, or after the model was moved, they landed off the model, and an editor's import saved them there for everyone. A file exported before this change is read as it always was.
- Retrying the save of a distance after its readings changed unit, as they do when the file's unit arrives or another unit is picked, saves it once, where it was measured. It used to save it again on every Retry, each time still showing "Not saved", and after the model had been moved, somewhere else on the model.
- Opening another file now takes the last file's annotations and measurements away at once. They stayed until the next file's notes had loaded, their distances reading in the wrong unit meanwhile, and if the next file could not be opened they stayed for good, floating with no model and listed in the panel.
- A shared note whose text was changed after the model was moved (with the transform gizmo, Reset, Print check's "Lay on a face" or a scan's "Which way is up") was saved where its marker was left on screen, so it was off the model for everyone from then on. A note now keeps the place on the model where it was made, and so does a measurement whose save is retried after such a move.
- A distance or angle measured just after opening another file, before its shared notes had loaded, is now saved once they have, for someone who may edit the file, where it was measured, even if another file was opened meanwhile. So are annotations imported from a file in that moment. It used to stay marked "Not saved", with no Retry, and was gone when the file was closed.
- A GLB exported or saved with Wireframe on now holds the model's surfaces. It used to hold only its edges, as lines. A GLB written with a cross-section open no longer makes every material double-sided, and a GLB of a G-code file shown in a single colour keeps its own colours. These are how the viewer shows the model, and the file is the model.
- A 3MF sent to a slicer, as BambuStudio always gets, now holds the whole model with its parts together, as an STL does. With Exploded view on, the slicer used to get the parts pulled apart. A part hidden in Parts was left out unless "Only the parts showing" was ticked.
- A screenshot of a model opened from the 3D Viewer's file browser is named after the model ("bracket-screenshot-….png"). It used to carry the model's folders, "Models_Sub_bracket-screenshot-….png", and its toast named a Nextcloud folder that the screenshot was never saved in.
- The OCS endpoint that lists a user's 3D files (`GET /ocs/v2.php/apps/threedviewer/api/files`) now lists every model the viewer opens. It listed only 12 formats, so USD, STEP, IFC, 3DM, OFF, AMF and G-code models, scans and splats were left out.
- A browser with 3D graphics (WebGL) turned off or not available now says so, with what to try: turn on hardware acceleration, try another browser or restart it. The 3D Viewer app says it in its error box. Files, a public link and an embed say it where the model would be. The app used to show an English error for a few seconds and then an empty viewer, Files showed "Error loading", and a public link or an embed showed an empty page.
- A model that does not open in Files, on a public link or in an embed now says why, with what to try, as it does in the 3D Viewer app. Files used to show only "Error loading" and the file's name. A public link or an embed showed an empty page with the screenshot, stats and link buttons.
- A model whose name has a % in it, such as "100% scale.stl", now opens in the full viewer. It used to fail with "URI malformed". A name such as "a%41.stl" is also no longer shown as "aA.stl", and Turntable names its recording after the model's own name.
- A model that does not open now says why in the viewer's language, with advice that fits. An empty file, a damaged one in most formats, a binary OFF or G-code file, an FBX or glTF in a version the viewer does not read, a file over the size the viewer opens, and a model that is gone or not yours to open each have their own message. Before, most of these showed "An unexpected error occurred. Please try again.", suggestions to refresh the page and check the browser console, and the loader's English message, such as "No valid geometry found in STL file". Retry is no longer offered where the same file would fail again. The full viewer says it once, in its error box: a toast no longer repeats the same message over it. Point clouds and splats, whose messages were already translated, now get a fitting headline too.
- Leaving VR no longer slows the page down. Each frame after a VR session ended, from the Exit VR button or from the headset's own menu, started another drawing loop, so a minute after leaving VR the page was running thousands of them on every frame, and they kept running after the viewer was closed. The page now goes back to one. While in VR, only the headset's frames are drawn, where a PC headset also had the page's frames drawn into it. After the headset's own menu ends a session, the button reads Enter VR again rather than Exit VR. The view after VR is the one before it: three.js left the camera where the headset was, in metres, which on a model in millimetres put the view inside it. A window resized during VR fits again afterwards. A VR start that fails now says so, and what to check, instead of the button doing nothing: whether the site may use the headset when the browser refuses, or whether the headset is connected. A second click while the headset starts no longer reports a failure. A session the browser started but the viewer could not take is now ended rather than left open in the headset.
- A file a model names under two paths is now downloaded once. A USD stage written on Windows may name one texture as `Checker.PNG` and as `checker.png`, or name it as `checker.png` where the viewer finds it in `textures/` as well as by that path, and the viewer downloaded it once for each. Background thumbnails, which find a texture named in a folder that is not there by its name beside the model, downloaded it once for each path too, and counted each against their download budget, so a model with room for it once got no thumbnail, and less of the folder's budget was left for the files after it.
- A model whose textures are looked for by name, such as an OBJ whose materials name textures kept in a subfolder, now lists each of its folders once while it opens, rather than once for every texture. An OBJ with ten textures in a `textures` folder listed its own folder ten times, and every subfolder before `textures` ten times as well. The folder fallback of COLLADA, X3D, FBX and 3DS models reuses those listings too.
- In Files, and on a public link's page or its embed, the viewer now says when a model opened without some of the files it names, as the 3D Viewer app does. The warning was raised but nothing on those pages showed it, so a model simply looked untextured. It is now shown as a Nextcloud notification. In every viewer the warning calls the files textures only when they all are: a missing material (`.mtl`) or buffer (`.bin`) is now "a file the model uses", a file is counted once, and a file name with `<` or `&` in it is shown as written. Its wording is new, so it shows in English until it is translated.
- Opening a COLLADA, X3D, FBX or 3DS model that names no PNG, JPEG, TGA, TIFF, BMP or GIF file, in the viewer or in Compare, no longer downloads every image in its folder and the folders below it. Those images were fetched in case the model used them, which such a model cannot. A model that names an image the viewer does not find by name still looks through its folder for it. An untextured FBX in a folder of images now opens in the plain grey it shows anywhere else, and a model naming only another kind of image, such as a `.psd`, says its texture was not found.
- 145 messages added since the last translation round, plurals among them, can now be translated: they were missing from the file translators work from, so they showed in English in every language.
- The viewer's buttons, menus and messages now show in German, Spanish or Arabic, as far as they are translated, for people who use Nextcloud in that language. The app shipped its translations only in the form the server reads. They reached notifications and other text the server writes, but everything in the viewer itself stayed in English. A translation Nextcloud cannot use, such as a plural missing one of the forms its language needs, shows in English instead of breaking the text it belongs to.
- The loading progress ("Downloading model…", "Parsing model…"), the message and suggestions shown when a model fails to load, the stages of an export, the warning about textures that could not be loaded, and the messages of a screenshot, of clearing the cache and of sending to a slicer can now be translated. They were written in English only, so they stayed in English while the rest of the viewer was translated.
- An X3D model's textures now load when it is opened in the 3D Viewer app or added to Compare, as they already did in Files. The app and Compare kept a list of formats with companion files of their own, which left X3D out.
- Updating the app now registers the file types its new version opens, as installing it does. A site that updated to a version with Gaussian splats or E57 scans kept treating `.splat`, `.spz` or `.e57` uploads as unknown files, which Files did not open in the viewer and gave no thumbnail, until an admin ran `occ maintenance:repair`. A type the site maps to something else on its own is still left alone.
- Exploded view now takes apart a scaled or upturned model as it takes apart any other. A large FBX, which the viewer shrinks to fit, and a Collada model, which is turned from Z-up and scaled to its unit, moved their parts a fraction of the distance or along the wrong axis.
- Pointing at the colours of Compare's Changes or of Print check's wall thickness, where a part hidden in Parts sat in front, read the hidden part, and with the model itself hidden in Compare, pointing where its colours had been still gave a reading. The reading is now of what is drawn, and so is the statistics' pick of a part inside a hidden group.
- With the cross-section on, a click to measure, to place a note, to choose a part in the model, or to lay the model on a face could land on the part of the model the cut takes away, in front of what is drawn. It now lands on the first surface drawn, as it looks. So do the readings shown when pointing at the colours of Compare's Changes or of Print check's wall thickness, and the statistics' pick of a part.
- Choosing a part with more than 400 meshes in Parts, such as a storey of a building, tinted only its first 400, so part of the storey lit up and the rest looked unchosen. The whole part is now tinted, drawn as one batch so a phone does not draw each mesh separately; the tint still follows Exploded view and hides with the part. A part too large to copy (roughly 2 million points) is shown by a box around it instead.
- The Parts filter stopped working on a model with a row holding more than about 120,000 parts, and so did the Layers list of a Rhino model with a block of that many objects. A view link that hides parts hid nothing when opened on a public link or embed of a model with a group of that many parts, such as a large IFC building. All three now go through the parts one at a time.
- Lists of more than about 120,000 items made the app fail where it added them in one go: background thumbnails stopped for a folder of that many files, the file browser and its navigation could not list a folder or a year of that many models, and FreeCAD documents, texture searches and model checks of that size failed too. They are now added one at a time.
- Opening another IFC model just as the last one's file failed to open could open the new model's file twice and keep one copy in memory until the page was closed. The new model's file is now opened once.
- Print check no longer loses a number being typed. A custom printer's width, depth or height, the infill or the minimum wall thickness went back to the stored value whenever a result arrived while it was being typed, such as the overhangs or the filament estimate just after the card opens, so the value typed was never used.

## [3.15.0] - 2026-12-04

Print check's Repair now separates the parts of a model that touch along an edge, the non-manifold edges a slicer complains about, so the saved STL reads as closed. "Send to slicer" opens BambuStudio again, and sends every slicer a file it can open: the ones that cannot open a file from a link get a download instead.

### Added
- Print check's Repair now mends edges where two parts of a model touch: an edge shared by four faces, as where two bones of a sculpted model meet at a crease, or two surfaces cross each other along an edge. Bambu Studio, PrusaSlicer and online fixers call these non-manifold edges, and until now Repair listed them as left as they were. Each part now gets that edge to itself, and its vertices there move a hair into the part (twice the distance vertices are joined by: 2 µm on a model between 10 cm and 1 m across, less on a smaller one), because an STL does not record which faces share a corner and a slicer that joins corners by place would otherwise find the shared edge again. The repair says how many it separated ("Separated 27 edges where two parts touched"), and a model whose only fault is such edges now offers Repair. Edges shared by an odd number of faces (three, five) are still left and reported. On a 245,000-triangle model with 27 such edges, Repair takes about a quarter of a second and the saved STL reads as closed.

### Changed
- vue 3.5.45 → 3.5.46, web-ifc 0.0.79 → 0.0.81 (the IFC loader) and three-mesh-bvh 0.9.18 → 0.10.0 (the ray casts behind Print check's wall thickness).

### Fixed
- "Send to slicer" opens BambuStudio again instead of only downloading the file. On macOS BambuStudio answers only its own `bambustudioopen://` link, which it was never sent, so the viewer saw no slicer open and downloaded the file. BambuStudio also opens nothing but a 3MF from a link, and names the download from the link itself, so it is now sent a 3MF, named in the link: the file as it is when it is already a 3MF, and otherwise a copy of the model in millimetres, whichever of STL, OBJ or PLY was picked. BambuStudio still asks whether to open a file that is not from MakerWorld, and saves it in its download folder.
- "Send to slicer" sends every other slicer a file it opens:
  - **Cura** saves every file from a Nextcloud link as an STL, because it does not read the name Nextcloud gives the file. It is now always sent an STL.
  - **OrcaSlicer** cannot open a PLY, so it is sent an STL instead. It is still sent an OBJ, 3MF, AMF or G-code file as it is.
  - **eufyMake Studio** opens only STL, OBJ and 3MF files, so it is sent one of those.
  - **PrusaSlicer** downloads a file from a link only when it comes from Printables, Thingiverse or Cults3D, and **Simplify3D** documents no link that opens a file. For these two, the button now reads Download: the viewer saves the file and says to open it in the slicer. Before, PrusaSlicer opened but showed an error.
  - A file's extension is sent in lower case, because eufyMake Studio does not open a `.3MF` file and BambuStudio does not open a `.3Mf` file.
  - A model with no surface to convert, such as G-code a slicer cannot open, now stops with a message instead of sending an empty file.
- A face thinner than the distance vertices are joined by (a micron, or less on a small part) but with a real area was counted as a face with no area and removed by Repair, which opened a gap that Repair then could not fill: a model a slicer reads as closed could come out of Repair with holes. A face now has no area only when it is no thicker than a tenth of that distance.
- Repair could say "Filled 7 holes" when the only way to fill them was with the same faces with no area it had just removed, and the repaired model still had the holes. Such a hole is now left, and counted as one that could not be filled without a guess.

### Security
- DOMPurify 3.4.17 → 3.5.1 ([GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q), [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j), high). The advisories cover a `SAFE_FOR_TEMPLATES` bypass when sanitized output is parsed again. The app ships DOMPurify through `@nextcloud/vue` and `@nextcloud/l10n`.
- The `minimatch` under `webdav` 11.0.3 → 11.0.10 ([GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), [GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75), high). The advisories cover slow compiling of long patterns, inexact `escape()`, and an unbounded pattern cache. The version is still within `overrides.webdav.minimatch` `^11.0.1`.
- `npm audit --omit=dev` now reports nothing.
- Only the lockfile changes. `npm audit fix` also moved create-ecdh, cross-spawn, glob and ws by a patch or minor version.

## [3.14.1] - 2026-11-25

Print check looks for mesh problems on a large model as soon as it opens, as it does on a smaller one, without holding up the measurements: a new overhang angle or up axis is answered while the check runs.

### Changed
- Print check checks a large model's mesh for problems on its own again, as it does a smaller one: "Check the mesh for problems" no longer has to be pressed on a model of more than 100,000 triangles. The check now runs beside the measurements rather than before them, so changing the overhang angle or the up axis while it works still answers at once. The button stays, to try again if a check fails.

## [3.14.0] - 2026-11-25

Notes become a design review: resolve a note when it is dealt with, answer it in a thread, and @mention a colleague, who is notified and taken straight to it. Print check now says what is wrong with a mesh (holes, faces the wrong way, inside-out parts) and repairs it, saving the mended STL or 3MF next to the model. And a model's size, triangle count, parts and notes show in a 3D tab in the Files sidebar, without opening it.

### Added
- Repair a model for printing: Print check now lists what is wrong with the mesh, in plain words (holes and their open edges, faces that point the wrong way, a part that is inside out, vertices that almost meet but do not, faces with no area, repeated faces, and edges shared by more than two faces), and when something can be mended, offers Repair. Repair joins the vertices, drops faces with no area and repeated faces, turns faces and whole parts the right way out, and fills the holes whose edge is a simple loop, then says what it did ("Joined 1,204 vertices", "Turned 36 faces the right way", "Filled 3 holes") and what it left and why ("1 hole is too large to fill", "4 edges are shared by more than two faces"). On a model of more than 100,000 triangles this is checked when you press "Check the mesh for problems", so Print check opens as lightly as before. The closed-model check runs again on the result, so the card shows the new state and a model that was open now gets its filament estimate. Vertices are joined only when they are closer than a tolerance worked out from the model's size and its unit, never more than a micron, so the fine detail of a small millimetre part is kept. It does not remove self-intersections or remesh. The repaired model never replaces the one on screen or the file: what the repair filled is drawn over the model in green, and "Undo repair" puts the card back as it was.
- Get the repaired file: "Save repaired STL next to the model" (or 3MF, as chosen) writes it into the model's own folder as "bracket (repaired).stl", numbered if that name is taken and never replacing a file, for someone logged in who may add files to the folder; otherwise, and always, "Download repaired STL" gives it as a download, wherever Export does. It is written the way Export writes the model, at the model's real size and unit. Not offered for point clouds, Gaussian splats or G-code.
- Notes can be resolved and answered, so they work as a design review. Anyone who may add notes to a model can mark a note resolved, with a note that says who resolved it and when, and open it again. A resolved note stays in the list, marked as resolved, and its marker in the scene is hidden until "Show resolved notes in the scene" is ticked, which draws it dimmed. Above the list, All, Open and Resolved show how many notes each holds. Every note on a model before this update is open. Measurements and angles can be resolved too.
- A note has a thread of replies, shown under it in the order they were written, each with who wrote it and when. Anyone who may add notes to the model can reply, and, as with the notes themselves, edit or delete any reply under it. A reply to a resolved note leaves it resolved: answering "done, thanks" is not a reason to put the note back on someone's list, and Reopen is its own button. Deleting a note deletes its replies. People who can only view the model, and visitors on a public link, read the thread but cannot change it.
- Typing @ in a note's text or in a reply offers the people who can open the model, from Nextcloud's own people search, so it follows the same rules about who may be listed to whom as the share dialog. The person you pick is shown by name, in the field, in the thread and in the label in the scene, while the note keeps their account id, so the mention still means the same person after a rename. A person who is mentioned, and can open the model, gets a notification "Someone mentioned you in a note on bracket.step" that opens the model at that note, with its thread. A name is only ever turned into a person who can open the model and whom Nextcloud's people search lets you find, so a mention cannot be used to find out who has an account or what they are called: anyone else stays plain text, the same for an account that does not exist as for one you may not see, and the administrator's sharing and user-enumeration settings (including "only share with group members") apply. Nobody who cannot open the model is told, you are never told about your own mentions, and someone who would also have been told a note was added is told of the mention only. A note's text is saved as it is typed, so a name at the very end of it counts as a mention once something follows it.
- Resolving, reopening and replying show in the Activity stream of everyone who can open the model, under the 3D Viewer filter, as adding a note does ("Omar resolved a note on bracket.step", "You replied to a note on bracket.step"). Neither the stream nor a notification says what a note or a reply says. The setting under Settings › Notifications now reads "Notes on a 3D model were added, changed, resolved, replied to or deleted".
- On a public link, notes show whether they are resolved and the replies under them, read-only. No name appears: not who wrote a reply, not who resolved the note, and every @word that reads as a mention is shown as "@someone", whether or not it names anyone, and nothing is looked up for it.
- A note's link ("Copy link to this note", and the one in a notification) opens the note with its thread, even if the list is filtered to hide it.
- A "3D" tab in the Files app's sidebar: open the details of a model (the right-hand panel) and the tab shows its format, its size as width × depth × height in the file's own unit, its triangles and vertices (a scan's points, a splat's splats, a G-code file's layers and print time), its parts, materials and textures, and how many notes it has, with a link that opens the model at the first one and an "Open in 3D Viewer" button. When the format records no unit (an STL, say) the tab says the unit is a guess, and says so no longer once someone has set it on the file; a unit chosen later is followed without measuring again. The numbers come from your browser: they are measured while a thumbnail is made, and when a model has none yet the tab measures it itself, within the size and time limits in Personal Settings (a model over them is called too large to measure here, with the button to open it), then keeps the result for everyone who can open the file, so the tab is instant the next time (the result is stored by someone who can edit the file, like a thumbnail; someone who can only read it sees the same numbers, measured in their own browser). They are kept per file version, so an edited model is never shown its older numbers, and they go with the file. It works from the keyboard, follows the theme and the right-to-left layout, and has its own small script, so the Files page loads next to nothing for it until the sidebar is opened. It shows for signed-in users on Nextcloud 31 to 35 (Nextcloud 31 and 32 take a tab one way, 33 and later another, and the app registers with whichever the server has); a public link has no sidebar tab. A `.nc` or `.g` file, which other programs use too, is measured only when you press "Measure this file".

### Fixed
- Retry on a note or measurement that failed to save sent it again but left it marked as not saved, so pressing Retry once more saved a second copy for everyone. A retried note is now marked saved, and saved once.

## [3.13.0] - 2026-11-25

An export can now be saved straight into Nextcloud, next to the model, instead of downloaded: turn a STEP file into an STL beside it for the slicer, or keep a USDZ for a colleague. On an iPhone or iPad, people in Brave, Chrome or Firefox now find the View in AR button too, and it tells them to open the page in Safari, the only browser there that can show a web page's model in the room.

### Added
- Save an export next to the model: under the tools panel's export format list, "Save STL next to the model" (or GLB, OBJ, 3MF, PLY, USDZ, ZIP, as chosen) writes the export into the model's own folder in Nextcloud instead of downloading it, so a STEP file can be turned into an STL beside it for the slicer, or a USDZ kept for a colleague. A file already there by that name is never replaced: the copy is called "bracket (2).stl". The button shows only to someone logged in who may add files to that folder, as Record turntable's save does; a public link and a folder shared read-only keep the download alone. A failed save says why (no space left, no permission any more) and Export still downloads.

### Changed
- On an iPhone or iPad, browsers other than Safari (Brave, Chrome, Firefox, and the browsers inside other apps) now show the View in AR button too, and pressing it says to open the page in Safari. Apple lets only Safari open AR Quick Look from a web page, and the button used to be missing from these browsers with nothing to say why. It is the same in the full viewer, on public links and in the Files preview.
- vue 3.5.44 → 3.5.45 and web-ifc 0.0.78 → 0.0.79 (the IFC loader), with eslint 10.15, @playwright/test 1.65, @babel/core 8.1.3, sass-embedded 1.108 and stylelint-scss 7.5 among the development tools.

### Fixed
- An export of a file with a dot in its name lost everything after the first dot: "bracket.v2.stl" was exported as "bracket.glb". It is now "bracket.v2.glb".

### Security
- fast-xml-parser 5.11.2 → 5.12.1 ([GHSA-474x-hrwr-fgx4](https://github.com/advisories/GHSA-474x-hrwr-fgx4), low: slow parsing of malformed XML), which the app ships through `@nextcloud/dialogs` and `webdav`. `npm audit --omit=dev` now reports nothing. typescript-eslint 8.74 and eslint 10.15 also move the development tools off the vulnerable minimatch ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)).

## [3.12.0] - 2026-11-13

View in AR reaches more people and is easier to find. Someone you share a model with by link can put it in their room on their phone, without an account, and the Files preview offers it too. On a phone, the full viewer has an AR button of its own in its toolbar. Print check opens at once on large models instead of freezing the page, and the in-app help now covers the tools added since 3.8.

### Added
- View in AR has a button of its own in the full viewer's toolbar on a phone or tablet that can show a model in the room, beside Help, so it is one tap from the model. It was only in the tools panel's Export section, folded away at the bottom of the panel, where it was easy to miss. It says "Preparing AR…" and "Open in AR" as the panel's does, is highlighted when a file waits for a second tap, and is not shown for scans and splats or on desktops.
- View in AR on public links: someone you share a model with by link can now put it in their room on an iPhone, an iPad or an Android phone with Chrome, without an account. "View in AR" is the first of the viewer's buttons at the bottom right, beside Screenshot, and it works the same as in the full viewer, at the real size from the file's unit (including a unit chosen for the file). The Files app's preview has it too. It shows only on phones and tablets that can do it, is off for scans and splats with a note saying why, and says on the page what is happening or why AR could not start. A model embedded on another website does not offer it, since the website would have to allow it; the frame's "Open in Nextcloud" link leads to the share page, which does.

### Changed
- The in-app help (the ? button) now covers the tools added since 3.8 that it had left out: Print check, Record turntable, Copy link to this view, Copy embed code, file units, Which way is up and link previews. Its Annotation entry says that notes are shared with everyone who can open the model and that a new note notifies its owner and earlier note authors.
- On a narrow phone the viewer's toolbar makes room so Tools is never pushed off the screen: from 480 px the frame-rate badge shows only its coloured dot (the number is in its label and in the panel it opens), from 400 px the Screenshot button is left to the tools panel's Export section (P), and from 380 px so is Fit to view (View section, F). A 360 px Android phone with View in AR and Enter VR, which already ran past its edge with Enter VR alone, now fits.

### Fixed
- Opening Print check on a large model no longer freezes the page. The card now shows at once, and the fit, overhangs and filament estimate fill in a moment later ("Measuring…" until then): the model is measured in the background, as the closed-model check already was, and the overhang shading appears once its shader is ready. On a 240,000-triangle model the page used to stop for about half a second on a fast computer, and for several seconds on a slow one; now Print check's own work holds it for a few milliseconds at most. (Where the browser draws without a graphics card, the page can still pause once, when the shading is first drawn.) Switching to Z up and moving the overhang angle no longer stop it either (Z up used to hold it for 0.8 s), and the filament estimate now follows the model when it is scaled with the transform tool.

## [3.11.0] - 2026-11-13

Models get easier to work with together and to show off. A Parts panel lists a model's parts as a tree to hide, isolate and find them, and IFC buildings show each element's properties. View in AR puts the model in your room at its real size, on an iPhone, an iPad or an Android phone. A link to a model in Talk, Text, Collectives or Deck now shows as a card, and the Smart Picker can insert one. When someone adds a note to a model, its owner and the people who wrote notes on it are notified, and the Activity stream records it.

### Added
- Parts: a new section in the tools panel lists the model's parts as a tree, so assemblies can be worked on part by part. Choose a part to tint it in the model, hide it or show it again, show only that part (Isolate), or move the camera to it (Zoom to). Click a part in the model and it is chosen in the list, with the rows above it opened. A filter finds parts by name anywhere in the tree, and Show all brings everything back. Parts with no name are called "Mesh 3" or "Group 2" (with their material's name beside them when they have one), and a chain of groups with one thing in each is one row. The list is made as it is opened and draws only the rows in view, so a building with thousands of elements opens as quickly as a bracket. It works from the keyboard as a tree: arrow keys move, Right and Left open and close, Enter chooses, and H, I and Z hide, isolate and zoom. A hidden part stays hidden through Clay, Normals and X-ray and while Exploded view moves the parts, and cannot be measured or clicked; exports and thumbnails still show every part. A scan or a splat has no parts, and its Parts row says so.
- IFC files list their elements under the storey, building or space that holds them, named as the file names them, and choosing an element shows its type, storey and property sets and quantities, read from the file when it is chosen.
- View in AR: on an iPhone or iPad, "View in AR" in the tools panel's Export section opens the model in AR Quick Look, and on an Android phone with Chrome it shows the model over the camera: point at the floor, tap to place it, tap somewhere else to move it, and Exit AR to leave. Either way the model is its real size, taken from the file's unit (a 100 mm part is 100 mm on your table, a glTF is in metres). The button shows only on phones and tablets that can do this, so desktops don't see it; it is off for scans and splats, with a note saying why, and a model past a million triangles on an iPhone (three million on Android) is turned down with a message instead of running the phone out of memory. The AR code loads only when the button is pressed. View in AR is in the full viewer; the lighter viewer that public links and the Files preview open does not offer it yet.
- Notifications and Activity for notes: when someone adds a note to a model, its owner and everyone who has written a note on it before get a notification ("Sara added a note on bracket.stl"), which opens the model with that note in focus. A run of notes by one person on one model, each within ten minutes of the last, is one notification that counts them ("Sara added 4 notes"). Nobody is told about their own notes, and someone who can no longer open the model is not told at all. Adding, changing and deleting notes also shows in the Activity stream of everyone who can open the model, under a new "3D Viewer" filter and on the file's Activity tab; an author still typing a note they have just added does not fill the stream. Notifications and stream entries name the person and the file, never what the note says. Under Settings › Notifications, the "3D Viewer" activity can be turned off for the stream, or on for email. A notification about one note goes away when the note is deleted, and any notification goes away when its model is deleted or you can no longer open it.
- Links to a model now show as a card in Talk, Text, Collectives, Deck and the other apps that draw link previews: the model's thumbnail, its name, its format and size, and an "Open in 3D Viewer" button. A link copied with "Copy link to this view" says so on its card and opens at that view. Only people who can open the file see the card; for everyone else the link stays a plain link. The Smart Picker has a "3D models" entry that finds a model by name and inserts its link.

### Changed
- three.js r186 → r187, three-mesh-bvh 0.9.16 → 0.9.18, `@nextcloud/vue` 9.13.1 → 9.14.0 and `@nextcloud/dialogs` 7.5.0 → 8.0.0. Dialogs 8's file picker uses the breadcrumbs and empty state the file browser already had in a chunk of its own, so that chunk is now part of the main app chunk; the page loads no more than before.
- Every pull request now opens STL, STEP and 3DM models, a public link, link previews and note notifications in a browser against a real Nextcloud, with the app installed in `custom_apps` as App Store installs have it, and fails on any blocked script or missing app file. This is the kind of problem behind issues #169, #188, #204 and #211.

### Fixed
- On a phone, the Export button at the end of the tools panel's export row was cut off at the panel's right edge. The row was its own padding wider than the panel.

### Security
- Cleared the `minimatch` globparts DoS ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)) from the production graph: `overrides.webdav.minimatch` moves from `^10.2.3` to `^11.0.1`, taking `npm audit --omit=dev` from six moderate to zero. `webdav` only matches globs when a directory listing is asked for with one, which neither the viewer nor `@nextcloud/files` does, and the browser bundle uses `webdav`'s prebuilt web build, whose own copy no lockfile change reaches.

## [3.10.0] - 2026-10-31

Scans and Gaussian splats open in the viewer: laser, drone and phone scans as points, and the photo-real captures phone apps make as they were captured, each thinned to what the device can draw. A link can now reopen a model exactly as you see it, or open one of its notes. Files that record no unit can be given one, saved for everyone. And once an admin lists the sites allowed, a public link's model can be shown on another website.

### Added
- Links to a view: "Copy link to this view" in the tools panel (or the L key) copies a link that reopens the model as you see it, with the same camera, shading, lighting, cross-section and exploded view. Each annotation has "Copy link to this note", which opens the Annotations panel on that note, and each bookmark has "Copy link". The link points at the file, so only people who can open it see it. On a public link, and in the viewer opened from Files, a link sets the camera, and those viewers have a "Copy link to this view" button of their own; if you manage a public link of a file, "Copy public link to this view" copies that link with the camera. The tools panel's "Copy View Link", which carried the camera only, is now this, and its links still open.
- Units for files that don't record one: STL, OBJ, PLY, OFF and 3DS files, and FBX files without a unit, can be marked as drawn in millimetres, centimetres, metres, inches, feet or US survey feet, under "File units" in the model statistics or the Print check card. The unit is saved with the file for everyone who can open it, on public links too; only people who can edit the file can change it. Sizes, measurements, Print check and Send to Slicer follow it, and the file itself is left as it is. Files that record their unit, such as 3MF, glTF or STEP, show it.
- Show a model on another website: once an admin lists the sites allowed to embed, under Administration settings › 3D Viewer › Embedding, "Copy embed code" in the tools panel copies a frame to paste into such a site, for a public link to the file without a password. It shows the model, from the current angle if you like, with full screen, a download when the link allows it, and a link to open it in Nextcloud. If the link later gets a password, expires or is deleted, the frame says the model is no longer shared. Embedding is off until a site is listed, and every other Nextcloud page still refuses to be shown in a frame.
- Point clouds: laser, drone and phone scans in LAS, LAZ, E57, PCD and XYZ, and PLY files with no faces, open as points. A Scan section in the tools panel colours them by the file's colours, height, intensity or classification, sets the point size, and says which way is up, which is saved with the file for everyone like the unit. Scans up to 2 GB open; past what the device can draw (20 million points on a desktop, fewer on tablets and phones) they are thinned evenly, with a note saying how much is shown, and survey coordinates keep their millimetres. Measurement snaps to points and the cross-section cuts them. Print check, shading, comparison and export are off for scans, each with a note saying why. LAS and LAZ files take their unit from their coordinate system; E57 is metres. A chemistry `.xyz` says it lists atoms.
- Gaussian splats: the photo-real captures phone apps make, in `.splat`, `.spz` and splat `.ply` files, open as they were captured. You can orbit them, bookmark and link views, take snapshots and record turntable videos, and they get thumbnails and work on public links and in embeds. A Splat section in the tools panel says which way is up, saved with the file for everyone like a scan's. Splats up to 1 GB open on a desktop (512 MB on a tablet, 256 MB on a phone); past what the device can draw (8 million splats on a desktop, fewer on tablets and phones) they are thinned evenly, keeping the colour that changes with the view, with a note saying how much is shown. Measurement, annotations, the cross-section, Print check, transform, exploded view, shading, comparison, export and VR are off for splats, each with a note saying why: a splat has no real surface.

### Fixed
- Cancel loading pressed while the viewer was still getting ready, before the model's download had started, did nothing: the model loaded anyway. It now stops that load, and Retry still loads the model.
- Cancel loading pressed while the viewer was still getting ready, after the model had been read, also let the model appear. It now stops it there too.
- Cancelling the load of a file picked from the file browser showed an "Aborted" error. Cancelling is no longer reported as an error.
- A file picked from the file browser that failed to open showed its error twice. It now shows it once.
- Send to Slicer sent a model's numbers as they are, which a slicer reads as millimetres: a glTF, in metres, arrived a thousand times too small, and an FBX in centimetres ten times too small. The copy it sends is now written in millimetres.
- The Print check card was hard to read: its text, the Y up/Z up switch, the warnings and the Check wall thickness button took the page's colours while the card took the colours of the panels drawn over the model, which are the reverse of the page's, so on Nextcloud's dark theme they came out light grey and pale red on a light card. The card now uses the same colours as the statistics, measurement and annotation panels throughout, and the legend's swatches match the colours on the model.

## [3.9.0] - 2026-10-28

Three new tools. Compare a model with an earlier version of the same file, side by side or as a see-through ghost over the current one. Print check tells you whether a model fits your printer, where it overhangs, roughly how much filament it needs and which walls are too thin, or, for G-code, what the slicer worked out. Record turntable makes a short video of the model turning, to download or save next to it.

### Added
- Print check, in the tools panel's Analyze section: see whether a model fits your printer's build volume (pick from common printers or enter your own size), which surfaces overhang past an angle you choose, and roughly how much filament it needs. For G-code files it shows the print time and filament the slicer worked out. A wall thickness check colours walls thinner than a minimum you set.
- Compare a model with an earlier version of the same file: pick one of the versions Nextcloud kept, and see the two side by side with what changed, or the earlier one as a see-through ghost over the current one. Supporting files such as textures are loaded as they are now.
- Record a turntable video, from the tools panel's Export section: one full turn of the camera around the model, 4 to 15 seconds at 720p, 1080p or your window's size, as the viewer draws it, with its shading, annotations and measurements (face labels aren't included). Download it as WebM (MP4 in browsers that can't record WebM, such as older Safari), or save it next to the model in your Nextcloud when you can add files to that folder.

### Fixed
- While a dialog such as Help or Send to Slicer was open, the tool shortcuts (R, F, M, S, P) and Escape still acted on the viewer behind it: a key could reset the view or take a screenshot behind the dialog, and Escape closed the tools panel along with the dialog. Keys now belong to the open dialog, wherever the focus is; `?` still closes Help.

## [3.8.1] - 2026-10-27

Thumbnails made in the viewer now show the model as its file has it, whatever wireframe, exploded view, transform or animation state the viewer was in, and exports from exploded view have the parts together. The top bar stays usable while a model loads, and every control in the tools panel works from the keyboard and is announced to screen readers. Textures named by a path above the model's folder, such as `..\..\textures\wood.jpg`, are found beside the model. Every route that changes data now checks Nextcloud's request token.

### Fixed
- A thumbnail made in the viewer could show how one user was viewing the model, and it is shown to everyone who can see the file. The viewer makes the thumbnail from the model it has open, half a second after it opens, and several tools change that model: with Wireframe on, the thumbnail was a wireframe; in Exploded view, its parts were flung apart and framed small; after the transform gizmo had turned or stretched the model, it was drawn that way; while a clipping plane or box was open, the back of an open surface showed; an animated model was caught at whatever frame its animation had reached; and a G-code file opened with Single colour picked was drawn in that colour, where the same file got the gradient when Files made its thumbnail. Each tool now keeps a record of what it changed, and the thumbnail is drawn from the model as the file has it, as it already was for Clay, Normals and X-ray: no wireframe (a material the file itself makes wireframe stays one), the parts together, the model as loaded, the pose the file opens in, and the G-code gradient. The viewer keeps showing what you chose. Thumbnails already stored are not remade; one goes when its file changes.
- Exports made in Exploded view wrote the parts where the view had moved them, so an STL, OBJ, PLY, 3MF, GLB or USDZ file, and the file Send to Slicer sends, had the parts flung apart. Exports now have the parts together, in every format; a model turned or moved with the transform gizmo is still exported as you placed it, and an animated model in the pose it is in. Exporting a GLB, USDZ or 3MF no longer drops a paused animation's parts back to where the file puts them.
- With Wireframe on, the next model you opened was drawn solid while the switch still read on, and Exploded view stayed "Active" with the next model's parts together. Both now carry on to the next model, as the Clay, Normals and X-ray shading does; Exploded view turns off for a model it cannot take apart, and the camera frames the parts as they are shown. The model statistics are those of the model with its parts together, also when it opens exploded. Wireframe also reaches the parts of a model that have more than one material, which it skipped.
- Switching G-code from Single colour back to Gradient tinted the gradient with the single colour, and a toolpath opened while Single colour was picked turned black on the switch. The gradient now comes back as it was.
- While a model loaded, the loading screen covered the top bar as well as the 3D view, so Help, the Tools button and the view actions could not be pressed until the model arrived, which for a large file is the whole wait. The loading screen now covers only the 3D view, and the bar stays usable, with Cancel loading still on the loading screen.
- Models whose textures are named by a path relative to the project rather than to the model, such as `..\..\textures\wood.jpg` or `../maps/wood.png`, opened untextured even with the texture right beside them, and got no thumbnail in Files. 3ds Max and other exporters write such paths in FBX, 3DS, DAE, X3D, OBJ/MTL and glTF files, and the app refused any path that leads out of the model's folder. Such a texture is now looked for by its file name, as one named by a full path already is since 3.8.0: beside the model, for background thumbnails and on public shares, and in the viewer also in the model's subfolders, such as `textures` or `maps`, where the viewer looks for any texture. The folders the path names are never followed, and a texture that is not beside the model still leaves the thumbnail to the viewer. Background thumbnails also read an MTL's maps relative to the MTL, as the viewer on a public share already did, so an OBJ whose MTL sits in a subfolder now gets its textures in its thumbnail.
- A DAE, X3D or glTF model whose texture path has its slashes percent-encoded, such as `..%2F..%2Fmaps%2Fchecker.png` or `C:%5Cx%5Cwood.png`, had the texture fetched but drew without it, and got no thumbnail in Files: the loaders looked for a file called by the whole path. They now find it by its file name.
- A folder holding an OBJ or MTL file made largely of blank lines could stall the Files page while background thumbnails read it. The file is now read in a time proportional to its size.
- The tools panel's Grid, Axes and Wireframe switches and the animation Loop switch could not be reached with the keyboard: Tab skipped them, and a screen reader read out neither that they were switches nor whether they were on. They are now real switches. Tab reaches each one, Space or Enter turns it on or off, a focus ring shows where you are, and a screen reader says "Grid, switch, on". They look as before, High Contrast mode included. The same pass named controls that a screen reader read as "×" or by a symbol (removing a bookmark, resetting a colour, stepping the animation), gave the animation and cross-section sliders names, and made the cross-section plane, box and axis buttons, the transform Move, Rotate and Scale buttons and the lighting presets say which one is chosen; in High Contrast mode the chosen axis and transform button are now marked. The T shortcut that opens and closes the panel no longer fires while a modifier such as Ctrl is held. Choosing a format in the Export section's format list no longer starts the export: moving through the list with the arrow keys used to write a GLB file with the first key, in Chrome and Firefox on Windows and Linux. The row is now a format list that starts on GLB and only chooses, plus an Export button that exports in the chosen format.

### Security
- Four actions could be triggered by another website while you were signed in to Nextcloud, because their routes skipped Nextcloud's CSRF check, the request token that proves a request came from Nextcloud's own pages: sending a model to the slicer (which uploads a temporary copy of it and makes a share link for that copy), deleting that temporary copy, re-indexing your 3D files, and saving the viewer's settings. Your browser's SameSite cookies, and the preflight a browser makes before it sends a PUT or DELETE from another site, stopped most of this, but they do not cover every case, such as a request from another page on the same site, so these routes now require the token like the rest of Nextcloud. The viewer sends it itself, so nothing changes in use; anything outside the viewer that called these routes with a session cookie and no token now gets a 412 and has to send the `requesttoken` header. Saving the viewer's settings also accepted any setting name and value; it now accepts only the two the viewer stores, the file-browser sort and the selected file, and refuses the whole request if either is unknown or invalid.

## [3.8.0] - 2026-10-27

New inspection tools: angle measurement, a layer slider for G-code, Clay, Normals and X-ray shading, and export to 3MF, PLY and USDZ. Measurements, statistics and exports now use each model's real unit, so a glTF figure measures in metres and an STL part in millimetres. FBX readings change: they follow the file's own unit, centimetres by default, so most FBX models read 10× larger than in 3.7.x, which is their correct size. Textures a model names by a full path from the machine that exported it, such as `C:\…\wood.jpg`, are found beside the model, and a texture that is not one of the model's files is never requested.

Four inspection tools: angle measurement, a layer slider for G-code, Clay, Normals and X-ray shading, and export to 3MF, PLY and USDZ.

### Added
- **Angle measurement.** The measurement panel has a Distance / Angle switch. In Angle mode, three clicks measure the angle at the second one, in degrees, and changing the length unit leaves it alone. A second click on the point just picked, usually a double click, is not taken, since it would leave the angle without a side. Angles are shared like distances: everyone who can open the model sees them, with their author, and anyone who can edit it can delete them. They are stored as a note type of their own, so a viewer older than this one skips them instead of drawing them as a distance. The annotations JSON export includes angles, and import restores them, whichever mode the panel is in.
- **A layer slider for G-code**, in the Analyze section of the tools panel, for files with more than one layer. It shows the print up to the chosen layer, with that layer's height, and "Only this layer" shows that layer alone. A Z-hop counts as part of its layer rather than as a layer of its own. Each step changes only the layers it passes, so dragging across a vase-mode print with tens of thousands of layers stays smooth. The slider and the switch work from the keyboard.
- **Clay, Normals and X-ray shading**, in the Scene section of the tools panel. Clay shows the shape of the surface in each part's colour, Normals shows which way each face points, which makes dents and flipped faces stand out, and X-ray makes the parts see-through to show the inside of an assembly. The model's own materials are not changed: exports use them, Send to Slicer included, and so do thumbnails, so a model opened while X-ray is on still gets a normal thumbnail. The shading stays on when you open the next model.
- **Export to 3MF, PLY and USDZ.** 3MF, which slicers open, is written with Z up, and its parts are closed solids, so a slicer does not have to repair them. PLY is binary and keeps vertex colours. USDZ opens in AR Quick Look on iPhone and iPad. Both 3MF and USDZ come out at the model's real size: glTF, IFC, COLLADA, X3D, VRML and dotbim models are taken to be in metres, Rhino, 3MF and FBX models in the unit their file says, and STL, OBJ, CAD and the other formats in millimetres. A model with no surfaces, such as a G-code toolpath, gets a message instead of an empty file. The exporters themselves load only when an export starts.

### Fixed
- Measurements and model statistics took every model to be in millimetres, so a 1.8 m glTF figure measured "1.800 mm", and its surface area and volume were a million and a billion times too small. They now use the model's own unit, the same one the 3MF and USDZ exports use: a distance, the bounding box and Copy Measurements read in metres for a glTF, IFC or COLLADA model, and areas and volumes follow as square and cubic units. STL, OBJ, STEP and the other millimetre formats read exactly as before, and angles are unchanged. Both unit pickers now start in the model's own unit (metres for a glTF, millimetres for an STL) until you pick one. Your pick is kept as you open other models in the 3D Viewer app, and is not saved: reloading the page starts again from the model's own unit. "Generic Units" shows the numbers in the model's file, unconverted. The comparison table converts each model from its own unit, so a glTF and an STL of the same part compare as the same size. Shared measurements are stored as points on the model, so they need no change and show the right reading.
- 3MF files written in a unit other than millimetres opened at the wrong size: three.js reads a 3MF file's `unit` and never applies it, so a file in metres was a thousandth of its size, measured wrong and exported wrong. The unit (micron, millimeter, centimeter, inch, foot or meter) is now read from the file, so measurements are right and a metre 3MF exports and opens again at its real size. The model is shown as before. Only the start of the file's model part is read for it, and in linear time, so a crafted file cannot stall the page.
- FBX readings now follow the file's own unit, `UnitScaleFactor`, which is centimetres when a file does not say. In 3.7.x every FBX was read as millimetres, so every FBX model, small ones included, now reads 10× larger than it did (more for a file in metres or inches): that is its correct size. FBX models larger than 50 units also measured and exported at a fraction of their size, because the viewer shrinks such a model to fit its lighting; that is now undone for measurements, statistics and export. FBX models are shown exactly as before.
- OBJ models larger than 1000 units, a metre for an OBJ in millimetres, measured, reported and exported at 1000 mm whatever their size: the viewer shrinks such a model to fit, and the shrinking was not undone. A 5 m OBJ now reads 5000 mm. Such models read differently from 3.7.x, and correctly; they are shown as before.
- G-code toolpaths drew the travel moves the parser leaves out. Each layer was drawn as a single connected line through all its moves, so a line joined the end of each move to the start of the next. Layers are now drawn as separate moves.
- Closing the measurement panel with one point picked left that point's marker in the scene. Markers were matched to measurements by their position in a list of pairs, so every later pair was off by one, and deleting a measurement could remove another one's markers. Each measurement now keeps track of what it drew, and an unused point's marker goes when the panel closes or the mode changes.
- Send to Slicer's PLY option always sent ASCII PLY: the binary option was passed where the exporter expects its callback. It now sends binary PLY.
- In Windows High Contrast mode, the tools panel's switches (Grid, Axes, Wireframe and the others) showed no difference between on and off, because their track was filled with a colour that the system palette replaces. They now have an outline, and a switch that is on is filled with the highlight colour.
- Models whose textures are named by a full path from the machine that exported them, such as `C:\Users\anna\textures\wood.jpg`, `file:///C:/textures/wood.jpg`, `\\server\share\wood.jpg` or `/home/anna/wood.jpg`, opened untextured even with the texture right beside them, and got no thumbnail in Files. SketchUp, 3ds Max and some Blender exports write such paths in DAE, FBX, 3DS, OBJ/MTL and X3D files, and the app took them for files that are not beside the model. The texture is now looked for by its file name in the model's own folder, in the viewer, for background thumbnails and on public shares. This also covers glTF, an FBX that names its texture only in a video's `Filename`, and a material map written after options such as `-bm 0.3`. The folders the path names are never searched, and a texture that is not beside the model still leaves the thumbnail to the viewer.

### Security
- Opening a DAE, 3DS, glTF or VRML model in the viewer requested any texture the model named that was not one of its own files, at the address the model gave. A texture written as `https://…`, or as a Windows network path such as `\\server\share\x.png`, which the browser turns into `http://server/…`, made your browser contact a server the model's author chose, and only Nextcloud's Content Security Policy stood in the way. Such a texture is now never requested: the model is drawn without it. Thumbnails made in the background already refused these.

## [3.7.1] - 2026-10-27

3MF, AMF, DAE and X3D files now get thumbnails while folders are browsed, like every other model. FreeCAD files show only the part FreeCAD itself shows, instead of every step of its history on top of each other.

### Added
- 3MF, AMF, DAE (COLLADA) and X3D files get a thumbnail while you browse Files, like every other model, instead of only once opened in the viewer. Their loaders read XML with the browser's `DOMParser`, which the background worker does not have; the worker now loads its own XML parser (`@xmldom/xmldom`) for these formats only, and the viewer keeps the browser's. The parser fetches nothing a file names, such as an external DTD or entity, and expands no entity a file declares, so a crafted file can neither make a request nor multiply itself. Parsing still takes memory in proportion to the file, about 31 bytes per character for a 3MF mesh, so XML longer than 16 Mi characters (roughly a 250,000-triangle 3MF, measured unzipped) is not parsed in the background: the file is skipped for its version, like one that runs out of time, and gets its thumbnail when opened in the viewer. As with OBJ, glTF and FBX, a DAE or X3D texture the file names is downloaded with it, and a file whose named texture cannot be found is left for the viewer rather than given an untextured thumbnail; a 3MF carries its textures inside it. Only `.nc` and `.g` files, which may not be G-code at all, are still left to the viewer.

### Fixed
- FreeCAD files (`.fcstd`) showed every step of a part's history on top of each other, in the viewer and in their thumbnail: a PartDesign part with a Pad and a Pocket drew the Pad's uncut solid around the finished part, and the tool the Pocket cut away sticking out of it. FreeCAD saves a shape for every feature and shows only some of them; the loader drew them all. It now draws only the objects `GuiDocument.xml` marks visible, and nothing inside a hidden Body or App::Part, which FreeCAD hides as a whole while their members stay marked visible (the tips of two Bodies combined by a Part Cut, for one). A file saved without it (by FreeCADCmd), or one where nothing visible can be drawn, is drawn whole as before. In FreeCAD's own PartDesign example this is 1 solid instead of 18; in its Part workbench engine block, 10 shapes instead of 35.

### Security
- Finding the texture and material files a COLLADA, X3D, OBJ or MTL upload names took time that grew with the square of the file's size, so a crafted upload of a few megabytes could keep the server busy for minutes. These files are now read in a single pass, on the server and in the browser.

## [3.7.0] - 2026-10-26

Models get thumbnails in Files without anyone opening them: the browser of whoever is viewing a folder renders them in the background, within limits each user sets. A thumbnail is kept once per file version and shown to everyone who can see the file, including share recipients and public links. VRML files, FreeCAD files saved by FreeCAD and FBX files with embedded textures open correctly again. Existing thumbnails turn back into icons after the upgrade and are made again as folders are browsed.

### Added
- **Thumbnails are made while you browse Files.** Models in the folder you are viewing get a thumbnail without being opened: one file at a time, while the browser is idle and the tab is visible, and not while Save-Data is on or a model is open in the viewer. Folders without models load none of this code. Each model is rendered in its own Web Worker, which is stopped the moment it runs out of time, so a large CAD file never freezes the page. Personal Settings → 3D Viewer → Thumbnails has the new options: "Create thumbnails while browsing Files" (on by default, and separate from making thumbnails in the viewer), "Skip files larger than" (50 MB), "Give up on a file after" (30 seconds) and "Download at most, per folder visit" (500 MB). A file that runs out of time or cannot be read is skipped by this browser until the file changes or you press "Retry skipped files"; network and server errors never skip a file, and a browser that cannot render in a worker downloads nothing at all. Only the companion files a model names (materials, textures, glTF buffers) are downloaded, and only while they fit in the folder budget, so a model whose textures are not named gets an untextured thumbnail. A model is never rendered without a companion it names, since a thumbnail is kept for the file's version: one that does not fit in what is left of the budget waits for your next visit to the folder, and one that cannot be found beside the model (or at the path it names) is left for the viewer, which looks further, to make the first thumbnail. In Favorites, Shares and Tags, thumbnails are made once you open a folder, not on their top-level lists. Only files you can edit get a thumbnail. 3MF, AMF, DAE and X3D files, whose loaders cannot run in a worker, and `.nc` and `.g` files, which may not be G-code at all, still get theirs when opened in the viewer.

### Changed
- One thumbnail per file version, shared by everyone who can see the file. Thumbnails were stored per user, keyed by file id alone, so each user made their own and an edited file kept its old picture. They are now stored once per version in the app data (`thumbnails-v2/<fileId>/`), dropped when the file is edited or deleted, and the old per-user thumbnails are removed on upgrade. Models that showed a thumbnail before the upgrade show their file icon again until a new thumbnail is made, by browsing their folder or opening them.
- The viewer captures a model's thumbnail with the same fixed look as every other thumbnail (transparent background, default lighting and camera framing) instead of a crop of the live canvas, and only once per file version: it asks the server first and skips files you cannot edit, files that already have a thumbnail for their current version, public shares, and opens that took a material or texture from the browser's dependency cache, which may be older than the file. It now covers every format the viewer opens, not a fixed list of 12.
- The CAD runtime chunk is 63 KB instead of 776 KB. The OCCT glue's `require("crypto")`, reached only when it runs under Node, pulled the whole browser polyfill for Node's `crypto` into the bundle: crypto-browserify, bn.js, elliptic, asn1.js and readable-stream. `crypto` is no longer polyfilled, which also removes the `vm-browserify` eval warning from the build.
- The GLB, STL and OBJ exporters load when an export starts instead of with the viewer, taking 40 KB off the main chunk. The slicer's dynamic imports of the same exporters had no effect while the export composable imported them statically.
- webdav 5.10.0 → 5.11.0 and fast-xml-parser 5.10.1 → 5.11.2, which drop a duplicate key the build warned about.
- "Retry skipped files" replaces "Clear thumbnails" in the thumbnail settings. Thumbnails are now shared, so clearing them would have removed other people's too; a thumbnail goes away when its file changes instead.
- `roave/security-advisories` is no longer a dev dependency. Its latest release declares a conflict with every PHP below 8.2.35, PHP 8.1 included, so Composer could not resolve the dev tree for the app's minimum PHP and every PHP job in CI failed at install. Advisories are still checked by `composer audit` in the security scan.

### Fixed
- IFC, FCSTD and G-code files never showed a thumbnail in Files. The preview provider registered for `model/*` MIME types only, and these three have `application/x-step`, `application/x-fcstd` and `text/x-gcode`. It now registers for the MIME type of every format that gets a thumbnail.
- Thumbnails never showed to share recipients or on public links. They were looked up for the logged-in user, so a recipient saw their own (usually none) and a public link, with no user, saw none at all. Anyone who can see a file now sees its thumbnail.
- FreeCAD files (`.fcstd`) saved by FreeCAD failed to open with "FCSTD archive contains no .brep geometry entries". FreeCAD stores each body as a `.brp` file inside the document, and only `.brep` was read; both are now.
- VRML files (`.wrl`, `.vrml`) spun for 30 seconds and then failed to open in the viewer. The loader waited for a callback three.js's VRML loader never calls; it now uses the scene the parser returns, so they open.
- FBX files with embedded textures opened untextured. The images the file carries were looked up by name among the companion files, matched nothing, and got a blank placeholder; they are now used as they are.

### Security
- A model rendered in the background loads only the files it was given. A texture or buffer it named but that was not among them was requested from the URL the model wrote, so a model in a shared folder could make the browser of anyone browsing that folder request an address of its author's choosing. The worker now refuses every URL except the model's own files and the app's decoders, before any request is made, and skips the model.
- Storing a thumbnail requires the request token (CSRF protection) and edit rights on the file. The upload route opted out of CSRF checks, and anyone who could read a file could set its thumbnail; read-only share recipients now get 403. The browser also sends the version it rendered, which it learns before it starts downloading the model, and an upload for a version that is no longer current is refused, so a thumbnail can never be filed under a newer version of the file.
- Dependencies updated within their existing ranges to clear `npm audit`: follow-redirects 1.16.0 → 1.16.2 (credential headers kept across cross-origin redirects), reached through axios's Node adapter, which the browser bundle does not use, and vite 7.3.6 → 7.3.7 (dev-server advisories). Dev-only fast-uri, brace-expansion, js-yaml, moment, pbkdf2 and qs move to patched releases as well.

## [3.6.0] - 2026-10-19

Annotations and measurements become shared notes that everyone who can open a model sees, and the app supports Nextcloud 35. CAD, BIM and 3DM files open again on App Store installs, Rhino 3DM files open at all, and the Favorites view lists starred models.

### Added
- **Annotations and measurements are shared with everyone who can open the model.** They were saved privately per user, and measurements were not saved at all. Now each model has one set of notes: share recipients and public-link visitors see it, and anyone who can edit the model can add, change or delete notes. Each note saves on its own, so two people editing at once never overwrite each other. Each note shows its author, except on public links. Existing private annotations move into the shared set the first time their author opens the model, if that user can edit it; otherwise they stay visible to that user only, marked "Private, not shared". Notes follow a model through moves and renames within the same storage; moving it to another storage, such as a group folder or external storage, gives it a new file id, and its notes are removed by the daily cleanup.
- JSON export includes measurements, and import restores them.
- Nextcloud 35 support. The app declared `max-version="34"`, so the updater listed 3D Viewer under "Apps missing compatible version" and an upgrade to 35 would have disabled it. Checked on 35.0.2 by upgrading a 34 instance in place: the app stays enabled, and models open from the Files app, the standalone viewer, the file picker and public shares, with nothing logged. Nextcloud 35 types the schema and file APIs more strictly, which surfaced three changes: the `folder_path` migration calls `modifyColumn()`, the only form 35's `ITable` declares (`changeColumn()` was a deprecated alias of it in every supported server); the slicer download endpoint no longer treats a folder ID as a file, which deleted any folder older than a day inside its temp directory; and the temp-file cleanup job skips a non-folder at the temp path instead of failing on it.

### Changed
- three.js r185 → r186. The Babel config moves from `package.json` to a project-wide `babel.config.json`: r186's CommonJS entry only re-exports the ES module build, and a `package.json` config never reaches files inside `node_modules`, so Jest could no longer load `three`.
- Babel 7 → 8 for the Jest transform. `@babel/plugin-proposal-object-rest-spread`, `@babel/plugin-syntax-dynamic-import` and `@babel/plugin-transform-runtime` are dropped: no config referenced them, and the first had no Babel 8 release. Babel 8 needs Node 22.18 or later, so `engines.node` and `.nvmrc` move to 22.18.

### Removed
- The `/api/annotations/{fileId}` endpoints, replaced by `/api/notes/{fileId}`.

### Fixed
- STEP, IGES, BREP, FCSTD, IFC and 3DM files never opened when the app was installed from the App Store, failing with `both async and sync fetching of the wasm failed`. The loaders fetched their WebAssembly runtimes from `/apps/threedviewer/…`, which exists only when the app sits in the shipped apps root; App Store installs land in the writable root, `custom_apps/` on the official image. The OCCT, web-ifc, rhino3dm, DRACO and Basis paths now resolve against the app's actual web root, which also covers instances served from a sub-directory ([#188](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/188)).
- The file browser's Favorites view was always empty. The controller read favorites through `OCP\Files\Tags\ISystemTagManager`, which does not exist, so Nextcloud injected `null`; it also looked for system tag 10, while favorites are per-user tags. It now reads the user's starred files from `ITagManager`, and the browser renders the flat Favorites list, which no view state reached before ([#205](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/205)).
- Rhino 3DM files never opened, for three reasons. The published app shipped `rhino3dm.js` but no `rhino3dm.wasm`: the wasm is git-ignored and its old source in three.js's `examples/` no longer exists, and the copy step skipped missing files silently. The runtime now comes from the `rhino3dm` package (8.32.1, the version three's loader names), and the build fails if either file is missing. Its emscripten glue compiled code with `new Function`, which Nextcloud's CSP blocks; it is rewritten as it is copied, the same repair #169 made for the CAD runtime. And a worker whose runtime failed to start never answered, so the viewer spun with no error: the decode now has a deadline, worker errors are reported by their message, and each load terminates its worker ([#204](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/204)).

### Security
- Production dependencies updated within their existing ranges to clear `npm audit`: vue 3.5.41 → 3.5.44 (`@vue/server-renderer` XSS), axios 1.19.0 → 1.20.0 (prototype-pollution gadgets), brace-expansion 5.0.9 → 5.0.12 (ReDoS), source-map-js 1.2.1 → 1.2.2 (event-loop DoS) and DOMPurify 3.4.15 → 3.4.17 (`IN_PLACE` sanitizer bypasses).

## [3.5.1] - 2026-09-21

CAD models open again on Nextcloud 34: STEP, IGES, BREP and FCSTD no longer need `'unsafe-eval'`, which the server stopped letting apps request.

### Changed
- `@nextcloud/vue` 9.9.0 → 9.13.0 and `@nextcloud/dialogs` 7.4.1 → 7.5.0.

### Fixed
- STEP, IGES, BREP and FCSTD files failed to open with `EvalError: call to Function() blocked by CSP`, and no page let the viewer compile WebAssembly at all. The OCCT runtime is rewritten at build time to stop compiling its bindings with `new Function`, and the app now adds `'wasm-unsafe-eval'` — never `'unsafe-eval'` — through Nextcloud's additive CSP event, so CAD and IFC models open from the Files app without an administrator editing the policy ([#169](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/169)).
- The release workflow reported success when nothing was published. The app store step was `continue-on-error`, so a failed publish went green at the step, the job and the run — v3.5.0 was tagged, built and released with nothing on the store and nothing anywhere to say so. That flag is gone, and a step after it asks the store whether it is serving the release, checking the platform range and download URL as well as the version.

## [3.5.0] - 2026-08-11

The viewer is redrawn on a themeable design system: the Theme control now moves the whole viewer rather than only the scene, every control is a Material Design icon instead of an emoji, and the top bar, tools panel, slicer dialog, performance HUD and the measurement and annotation surfaces follow the design sheet. Also carries three.js r185, the move to ESLint flat config, and the security fixes listed below.

### Added
- Keyboard shortcuts for six tool rows: `R` reset view, `F` fit to view, `M` measurement, `S` statistics, `P` screenshot, `?` help.
- The Playwright suite now runs in CI.
- A browser check that the design system's tokens resolve to real colours.

### Changed
- Three.js r184 → r185.
- The live loader check covers OBJ, glTF, Draco-compressed glTF, PLY and STL instead of two app-owned parsers.
- "Open in 3D Viewer" is the mockup's outlined pill, with an open-in-new icon and a tooltip saying it opens a new tab.
- The tools panel's sections are rows separated by hairlines rather than nested cards.
- The dark palette comes from the design sheet, with separate tokens for the accent as a fill and as text.
- The viewer's Theme control themes the whole viewer rather than only the scene background and grid.
- The slicer dialog follows the design sheet: 560px, one segmented format control, a lighter backdrop.
- The performance HUD and the model statistics panel follow the sheet, both drawn as canvas chrome.
- Every control is drawn with a Material Design icon instead of an emoji — 154 across nine components.
- The tools panel is redesigned as a floating card with collapsible sections.
- The viewer's top bar is redesigned: a 56px header, the filename centred with its format, an FPS pill, and Tools as the one primary button.
- ESLint moved to flat config, for `@nextcloud/eslint-config` v9. New rule families are off and newly-promoted rules are warnings, each carrying its count in the config.

### Fixed
- The antialiasing setting did nothing — the renderer hardcoded it on. It now follows the setting, applied at mount.
- The help dialog dimmed the viewer and left the rest of the page lit. The four fixed overlays are teleported to the body, past the containing block Nextcloud's `backdrop-filter` creates.
- The help panel drew different icons from the controls it describes; eight rows disagreed.
- The controller rail's full-width controls sat seventeen pixels left of centre.
- Every NcButton rendered as `secondary` whatever it declared: @nextcloud/vue 9 moved the appearance from `type` to `variant`.
- Four controls were still drawn with an arrow character instead of an icon.
- Nextcloud's navigation toggle looked disabled on the viewer's top bar.
- The browser fixture rendered the whole viewer into a zero-width column, so every geometry it measured was of that.
- A tools panel section header turned pale blue with grey writing on it under the pointer.
- The slicer's format selector rendered as three chips floating in a track.
- The 3D controller was a white ring on a white scene.
- The Send to Slicer dialog carried a hand-written dark theme that fought the tokens.
- The per-slicer Open buttons were drawn in each slicer's brand colour, down to 1.78:1.
- The browser legibility sweep mis-read every `color-mix()` surface.
- A theme chosen in the viewer was forgotten on the next load.
- The viewer's header kept its white text into the light theme.
- The measurement and annotation panels' close buttons did nothing, and no tool row ever showed it was active.
- An annotation's note could not be edited.
- Label text rendered stretched.
- A measured point landed on the transform gizmo's picker plane rather than on the model.
- The measurement reading was 1% of the model's height.
- The markers drawn into the scene were still the debug palette.
- Every label was a wide black bar with a few pixels of text in it.
- Taking a measurement filled the viewport with flat green.
- The measurements and annotations panels had never been redesigned.
- Switching measurement mode on produced no visible change — the panel opened underneath the tools panel.
- The measurements panel only appeared once there was something to list.
- The tools panel never announced the state it restored on load.
- The export format control and the slicer's format control had labels that labelled nothing.
- The viewer drew a light card and a dark card on the same rendered model.
- The performance HUD's mode chip was a pale blue pill with near-black text on a near-black panel.
- Half the model statistics panel was white text on a white panel.
- The design system had the status colours backwards: the unsuffixed token is now always the foreground.
- Every button in the viewer lost its colours the moment it was used.
- The ground grid was fluorescent green on every theme, and the setting meant to control it did nothing.
- The viewer's buttons were the wrong shape on every real Nextcloud page.
- The top bar crashed before a model was chosen.
- A "Model loaded" toast covered the Tools button on every page load.
- Ten style declarations had stopped applying, from an `rgb()` bracket a token sweep left behind.
- The watertightness badges were pale green and pale amber on white, at 1.9:1.
- The bundle size check picked which file to measure by the shape of its content hash.
- `obj-mtl.spec.ts` had been failing since before 3.4.0 with nobody to see it: its Nextcloud stub was missing `OC.filePath`.
- `--color-main-text` was written with five different fallbacks, `--color-border` with eight. All 224 references now go through the tokens.
- Dark mode asked the light theme what colour to be.
- A help icon's background tint never rendered — it mixed from a variable Nextcloud does not publish.
- The dark theme never reached the toolbar, the viewer or the toasts: ten rules keyed off a class the app never sets.
- The slicer dialog followed the theme only when opened from the standalone app.
- The viewer asked Nextcloud for the wrong primary colour in twenty-five places.
- `--color-primary` carried three different fallbacks, so an unthemed instance rendered whichever rule an element landed on.

### Security
- Cleared three advisories from the production dependency graph, lockfile only: `dompurify` 3.4.13 ([GHSA-55q2-fjhq-7xh7](https://github.com/advisories/GHSA-55q2-fjhq-7xh7)), `nanoid` 3.3.18 ([GHSA-2v37-7h3g-55p8](https://github.com/advisories/GHSA-2v37-7h3g-55p8)) and `brace-expansion` 5.0.9 under `webdav` ([GHSA-rgw5-rvv9-x895](https://github.com/advisories/GHSA-rgw5-rvv9-x895)). `npm audit --omit=dev` goes from one moderate and two high to zero. The residual 3.4.0 recorded is unchanged: `webdav` ships a prebuilt bundle with brace-expansion inlined, which no lockfile change reaches.

## [3.4.0] - 2026-07-28

Public share links now render 3D models, and every format that carries external textures resolves them there. Also carries the security fixes listed below.

### Added
- **A merge gate that treats an absent check as a failure**, as a ruleset on `main` and as `npm run pr:ready`. `gh pr checks` reports only the checks that exist, so a queued run contributes none and a pull request whose matrix has not started looks exactly like one where everything passed — which is how a broken eslint run reached `main`. The required set is the seven summary jobs: each aggregates its own matrix and reports unconditionally. Because the ruleset also covers pushes, work on `main` now goes through a pull request.
- **The integration suite now also runs on MySQL and PostgreSQL.** The version axis is covered on SQLite; this adds the database axis, which is where the queries differ rather than where the server does — `escapeLikeParameter()` picks an escape character per platform, and MySQL's default collation is case-insensitive where SQLite's and PostgreSQL's are not, so a folder listing settled on one backend is not settled on the others. Newest supported server only, rather than crossing both axes.
- **A PHP integration suite that runs against a real Nextcloud server**, covering what mocks cannot: real storage for the dependency route, and a real connection for the file browser's folder listing. Both bugs that reached production here — the `str_replace` prefix that reported folders like `modelstextures`, and `escapeLikeParameter()` called on the query builder, where the interface never declared it — are now caught, each verified by reintroducing it. The bootstrap exits non-zero when it finds no server rather than skipping, which is how the retired workflow managed to report coverage it never had.
- **FBX and 3DS textures now load on public shares**, which completes declaration-based resolution for every format carrying external textures. Both name their textures in binary structures, so they are walked — FBX node records, 3DS chunks — rather than searched for their marker bytes: a filename occurring inside vertex data is not a declaration, and treating it as one would let a crafted model name any file beside it. Walking also steps over mesh data by its declared length instead of reading it. The folder listing is now only a signed-in fallback.
- **COLLADA and X3D textures now load on public shares.** Both formats name their textures in the document, so they resolve by declaration through the existing `/dep/{name}` route, the way OBJ and glTF do — no folder listing, which is what needed a session and left them untextured. Matched with patterns rather than an XML parser: only the paths are wanted, and a parser on an uploaded document brings entity expansion with it. Signed-in sessions keep the folder-listing fallback for documents the patterns miss.
- **3D models are now viewable through public share links** ([#115](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/115)). Share pages previously rendered nothing at all: `LoadFilesListener` returns early for anonymous visitors, so the bundle never loaded. A new `LoadPublicShareListener` hooks the public template.
- **Textures load on public shares.** OBJ materials, their maps and glTF buffers are served by name through `/public/file/{token}/{fileId}/dep/{name}`. The model's own declarations are the authorisation — an undeclared name is refused, as is any path escaping the model's folder.
- **Tests for both database migrations**, which had none. The load-bearing one pins the `sha256` folder-path digest across the three places it is computed — the migration backfill, `FileIndexService` on write, `FileIndexMapper` on read. Drift there silently returns empty folder listings rather than an error.
- **Doctrine DBAL stubs in `tests/bootstrap.php`.** `IQueryBuilder` takes its `PARAM_*` constants from Doctrine, which `nextcloud/ocp` does not require, so mocking `IDBConnection` used to fatal. No database-facing class had ever been unit-tested here.

### Changed
- **A successful model load no longer fills the console with warnings.** `getFileIdByPath` logged its normal progress at `warn` — the folder listing, the name being looked for, the move to subdirectories — so a model with ten textures produced twenty-odd warnings on a load where nothing was wrong, and a real one was indistinguishable from the noise. Routine steps are now `debug`; `warn` is left for a listing that failed, a subdirectory that could not be searched, and an unexpected error. A declared file that is genuinely absent is the caller's to report, which it already does once via `missingFiles` rather than once per lookup.
- **The signed-in texture lookup no longer guesses at a name that does not match.** About 150 lines of similarity rules — singular against plural, a leading word dropped, a length-ratio partial match, and a mapping from any colour-ish filename to any body-ish one — came from making one model work and then applied to every model. A rule that matches two different filenames is a guess, and a guess that lands wrong serves the wrong texture with nothing to say so. The case it was most likely to get right, a name differing only in case, is handled before that point and on the server since `PathLocator`; what remained only fired when a model referenced a file that is genuinely absent, where rendering untextured is the honest answer. `getFileIdByPath` goes from 366 lines to 155, and the conventional-texture-directory search that was duplicated in its catch block is now one function.
- **Unblocked dependency updates and refreshed the lockfile**, superseding ten stalled dependabot PRs (#104–#114) in one pass.
- **stylelint 17 rule fallout, all resolved** — `color-function-alias-notation` rewrote 30 `rgba()` calls across four files.
- **The 3D navigation controller is now a "Split console"**: a steering annulus with its buttons on an attached rail, styled from Nextcloud tokens. The eight decorative arrows are gone; arrow keys now steer a focused ring. The 15% dead zone, 110% hit slop and hold-to-repeat behaviour are unchanged.

### Fixed
- **A texture in a subdirectory the model does not name was only found if the directory had a conventional name.** The search that walks whatever subfolders the listing reports asked for each one without `includeDependencies`, and in that mode the server filters its answer to 3D models and drops every image — so the one pass written to find textures in subdirectories could never return one. A separate pass over sixteen hardcoded names (`textures`, `maps`, `images`, and case variants) covered the common cases and hid it, leaving a texture in a folder called `skin` or `PBR` unreachable with the folder sitting right there in the listing. Signed-in sessions only.
- **"Reset" and "Fit" could not be clicked.** The viewer's top bar is `position: absolute` inside a container that was not `position: relative`, so it anchored to the wrong ancestor and sat under the app content.
- **The navigation controller was hidden behind the app navigation**, which Nextcloud renders at `z-index: 1800`. It is now anchored to `.three-viewer`.
- **The 3D file browser invented folders that do not exist.** `getFolders()` stripped the parent prefix with `str_replace()`, which removes every occurrence: with no parent the prefix was a bare `/`, so `models/textures` was reported as `modelstextures` and matched no files.
- **`FileIndexMapper` called `escapeLikeParameter()` on the query builder**, where it is not declared — it lives on `IDBConnection`. It worked only because the server's concrete class happens to carry it, the same bet that fataled the Nextcloud 34 upgrade.
- **A test file was raw binary as far as git was concerned.** `\0\x01` reached `xmlModelDependencies.test.js` as literal bytes rather than escapes, and a NUL makes git stop producing diffs for a file — it had dropped out of line-level review while passing CI. A new guard scans source for C0 control bytes.
- **`composer test:unit` ran every test under `tests/`, not the suite its config names.** It passed a positional `tests` path, which overrides the configured testsuite — the same defect that made the old integration workflow run the unit suite under another name. Retiring that workflow left this copy of it in place, where it stayed invisible until a directory appeared that the glob should not have swept up.
- **A texture declared in a different case than the file rendered as missing.** 3DS keeps map names in DOS 8.3 form, so exporters write `WOOD.JPG` beside a file saved as `wood.jpg`; MTL files written on Windows do the same with subdirectories. The declaration matched — that lookup is already case-insensitive — and the fetch then asked storage for the path exactly as written, so the model rendered untextured with its texture sitting next to it. The exact path is still tried first; only a miss walks the model's own folder, stopping at the first segment with no match. Where both cases exist, the exact name wins.
- **The merge gate blocked a ready pull request after a force-push.** Every workflow here uses a concurrency group with `cancel-in-progress`, so superseding a running job leaves a `CANCELLED` entry in the status rollup beside the `SUCCESS` of the run that replaced it — both under the same check name. The gate read every entry and reported the superseded one as a failure. It now takes the most recent entry per name. This is the second state-reading defect in that script, so the deciding logic moved to `pr-ready-lib.mjs` and gained tests; a gate that cries wolf is the one people learn to merge past.
- **The case-insensitive lookup above covered the public route only, and only its last step.** An OBJ's textures are named by its material, so the material has to be read before they are known at all — and that read still asked for the exact path, so a `mtllib CHAIR.MTL` beside `chair.mtl` left every texture in it undeclared. Signed-in sessions missed for a second reason: `/api/files/find` and `/api/files/list` resolve the declared path themselves, and both matched case exactly, so `Textures/wood.png` beside a folder saved as `textures` found nothing. All three now share one implementation.
- **A path climbing out of the user's folder returned 500 instead of 404.** `Folder::get()` raises `NotPermittedException` for a path like `../../etc/passwd`, and `/api/files/find` caught only `NotFoundException` — so probing the endpoint produced an internal error and a logged stack trace apiece, and told the caller a refused path is not the same as an absent one.
- **Every viewer session logged a `PCFSoftShadowMap has been deprecated` warning.** Three.js r184 reassigns the constant on the first shadow pass, so the app was already rendering `PCFShadowMap`.

### Removed
- **Retired the "Integration Tests" workflow, which reported coverage it did not have.** `test:integration` and `test:migration` passed a positional path that overrode their configured testsuite, so both ran the unit suite under other names — and the job had no Nextcloud server to integrate against. `test-phpunit.yml` covers those tests across the same OCP 31–34 matrix.

### Security
- **Resolved four npm advisories in production dependencies** via `npm audit fix`, lockfile only: `form-data` CRLF injection ([GHSA-hmw2-7cc7-3qxx](https://github.com/advisories/GHSA-hmw2-7cc7-3qxx)), `postcss` path traversal ([GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849)), `fast-xml-builder` sanitisation bypasses, and nine in `dompurify`.
- **Cleared the `brace-expansion` DoS** ([GHSA-mh99-v99m-4gvg](https://github.com/advisories/GHSA-mh99-v99m-4gvg) / CVE-2026-14257) from the production graph, taking `npm audit --omit=dev` from 7 high to 0. Only `brace-expansion@5.0.8` is patched, and it renamed its default export, so it cannot be forced globally; pinning `overrides.webdav.minimatch` to `^10.2.3` reaches it instead. Glob behaviour is unchanged and the advisory's proof of concept no longer exhausts the heap.
- **Capped material libraries per model** at `ModelDependencyResolver::MAX_MATERIALS`. Each `mtllib` name costs a storage lookup and ~226,000 fit in the scanned header, so one crafted model turned every `/dep/{name}` request on its public share into hundreds of thousands of lookups. The sharer can be the attacker, and the route has no rate limit.
- **Known residual: the shipped browser chunk still carries the unpatched `brace-expansion`.** Vite resolves `webdav` to a prebuilt bundle with it inlined, which no override can reach; it clears when `webdav` republishes. Unreachable in practice, since nothing here passes a `glob` to `getDirectoryContents`. The dev tree still reports the advisory through eslint 8 and jest.


## [3.3.2] - 2026-07-27

Security release. Upgrade immediately if you use password-protected link shares containing 3D models.

### Security
- **Share passwords were not enforced on the public 3D file endpoint.** `PublicFileController` extended plain `Controller` with `#[PublicPage]`, and `PublicShareMiddleware` returns early for anything that is not a `PublicShareController` — so no share authorisation ran at all. Combined with `ShareFileService::loadLinkShare()`, which only checked that `getShareByToken()` matched, anyone holding a share token could read the file regardless of its password. The token is the part of the URL people paste into chats and emails; the password exists precisely for when the token alone should not be enough. `PublicFileController` now extends `PublicShareController` and implements `isValidToken()`, `isPasswordProtected()` and `getPasswordHash()`, delegating password and token validation to the framework and picking up brute-force throttling with it. `findValidLinkShare()` additionally rejects non-link/email share types and expired shares, and treats a `ShareNotFound` from the share manager as "no share" rather than letting it escape as a 500. Present since the controller was added in `1b0ca86` (2025-09-15), so every release from v1.7.9 through v3.3.1 is affected. Verified on Nextcloud 34.0.2.1: a password-protected share now returns 404 without the password and 200 with it, ordinary public shares are unaffected, and expired shares return 404 instead of 500.

## [3.3.1] - 2026-07-27

Hotfix for Nextcloud 34. 3.3.0 is unusable on NC 34 — both the viewer page and every model download return HTTP 500, and the app cannot be upgraded or enabled. Nothing else changed.

### Added
- **Regression tests for both fatals.** `tests/unit/Service/ResponseBuilderCspTest.php` drives `addCspHeaders()` against a policy double that mirrors the NC 34 API surface with no `__call()` fallback, so it raises the same `Error` production did. `tests/unit/NoPrivateServerApiTest.php` scans `lib/` for any use of the private `\OC` container or the legacy `OC_*` static classes, stripping comments via `token_get_all()` first so documentation *about* a removed API isn't mistaken for a call to it. Both fail on the pre-fix code. Note that `composer test:unit` is not currently run by any CI workflow — `test-integration.yml` runs only `test:integration` and `test:migration` — so these are verified locally until that gap is closed.

### Changed
- **`nextcloud/ocp` dev dependency moved from `dev-stable30` to `dev-stable31`**, to match the `min-version="31"` declared in `appinfo/info.xml`; the weekly `update-nextcloud-ocp-matrix.yml` job, which had `target: ['stable30']` hardcoded and kept re-pinning it, now tracks `stable31` too. The pin deliberately follows *min*-version, not max: pinning to the oldest supported server is what stops us using APIs that don't exist there yet, and `ocp` stable33+ requires php `~8.2`, which cannot coexist with the `config.platform` php 8.1 that NC 31 support demands. Verifying against the newest branch is `psalm-matrix.yml`'s job — it already builds an ocp matrix across the full min..max range from `info.xml`. Psalm run manually against stable34 for this release confirms no further removed-API calls in `lib/` beyond the two fixed below, and flags ten `DeprecatedMethod` notices worth scheduling: `IConfig::getUserValue`/`setUserValue`/`deleteUserValue` in `PageController`, `SettingsController` and `ConfigController`, plus `IContainer::query` in `Application`. None break on 34.

### Fixed
- **App upgrade fataled on Nextcloud 34** ([#116](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/116)) with `Call to undefined method OC\Server::getDatabaseConnection()`. The `Version010903Date20251121000000` migration reached into the private `\OC` server container in its constructor; NC 34 stripped `getDatabaseConnection()` from that class, which now exposes only `getUserFolder()`, `getWebRoot()` and `getL10N()`. It now resolves the connection through the public `OCP\Server::get(IDBConnection::class)` locator. Deliberately not constructor injection: `MigrationService::createInstance()` falls back to `new $class()` when the container cannot resolve a step, and an injected dependency would turn that fallback into an `ArgumentCountError`. The stale `use OC;` import is gone and `$connection` is now typed. Reported with a patch by [@EX0l0N](https://github.com/EX0l0N); same fix independently submitted as [#117](https://github.com/maz1987in/3Dviewer-Nextcloud/pull/117) by [@coverslide](https://github.com/coverslide).
- **Every model download and viewer page render fataled on Nextcloud 34** with `Call to undefined method OCP\AppFramework\Http\EmptyContentSecurityPolicy::addAllowedChildSrcDomain()`. Nextcloud removed the legacy `child-src` helper from its public CSP class (deprecated years ago in favour of the split `worker-src`/`frame-src` directives), so the call added in commit 4e0a532 ("fix CSP") became a hard error the moment the app ran on 34 — taking down `FileController::serveFile` and both `PageController` entry points, not just the worker policy. `ResponseBuilder::addCspHeaders` now calls `addAllowedWorkerSrcDomain('blob:')`, which is the correct directive for the blob-URL Web Workers that DRACO, KTX2 and web-ifc spin up, and has existed since NC 17 — safe across the whole declared 31–34 range. Reported in [#116](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/116). The new `tests/unit/Service/ResponseBuilderCspTest.php` drives `addCspHeaders()` against a policy double that mirrors the NC 34 API surface exactly, so it reproduces the production `Error` on the old code regardless of which OCP branch happens to be vendored.

## [3.3.0] - 2026-04-20

### Fixed
- **3DS files loaded tipped on their side** when the exporter used Y-up instead of the 3ds-Max Z-up default. The loader had been hard-coded to rotate every 3DS model -90° around X (commit d8117a0, "fix: add coordinate system rotation corrections for Z-up formats"), which helped CAD-style Z-up files but silently broke Y-up exports — Cottage_FREE.3DS for example rendered with its long axis as the vertical. Dropped the unconditional rotation; 3DS files now pass through at their authored orientation. Most modern 3DS exporters (Blender, recent Maya) are already Y-up, and Z-up outliers can be fixed by orbiting or — if this becomes common — by a future user-facing orientation toggle. Other Z-up-rotating loaders (STL, PLY, 3MF, DAE) are unchanged because those formats have stronger Z-up conventions that are not affected by this fix. Reproduced and verified in the live Nextcloud container by downloading the user's 3DS via WebDAV, inspecting bbox dimensions with a new `scripts/inspect-3ds.mjs` harness (raw X=1243, Y=675, Z=1465 — Y is the height), and hard-refreshing the viewer page.
- **Standalone viewer: KTX2 loader threw on init** with `Cannot read properties of undefined (reading 'isWebGPURenderer')`, so models with Basis/KTX2-compressed textures silently fell back to placeholder textures. Root cause: the standalone `ThreeViewer.vue` never forwarded the live `WebGLRenderer` into the loading context, and Three.js r182's `KTX2Loader.detectSupport(renderer)` dereferences `renderer.isWebGPURenderer` before checking anything else. Fix: pass `renderer: renderer.value` in the context, plus a defensive guard in `gltf.js` that skips KTX2 entirely (with a warning) when no renderer is available instead of throwing. The modal viewer was unaffected — it already forwarded `this.renderer`. Live-E2E harness now also watches for KTX2/WebGPU console complaints so the regression can't sneak back in.
- **Standalone viewer: glTF models with embedded `data:` buffers failed to load** under Nextcloud's Content Security Policy. The app CSP allowed `data:` for `img-src` but not `connect-src`, so GLTFLoader's fetch() of embedded base64 buffers (the default export shape of many gltf files) was blocked by the browser. `ResponseBuilder::addCspHeaders` now also adds `data:` to connect-src. Caught end-to-end by driving Playwright against the real dev container (`scripts/live-e2e-check.mjs`).
- **Skip-to-viewer link wasn't in a usable tab position** — it was rendered inside `<NcContent>` → `<NcAppContent>`, which put it ~9 tabs deep behind Nextcloud's header, nav sidebar, and file list. Wrapped in `<Teleport to="body">` so the anchor lives at the body level regardless of where Nextcloud's chrome wraps us. DOM-verified focusable in the live container; clicking it moves focus to `#viewer-wrapper`. The CHANGELOG entry below that claims "first tab stop" was aspirational — Nextcloud's own `Skip to main content` / `Skip to navigation` links always win the first two positions, which is correct behavior we can't (and shouldn't) override.

### Added
- **Four more CAD formats via OpenCascade — STEP, IGES, BREP, FCSTD** (closes [#97](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/97)): All four formats come from the OCCT family of NURBS/B-Rep CAD files and share one WASM integration. Uses `occt-import-js` (Viktor Kovacs's purpose-built emscripten port of OpenCascade's import + tessellation) — much smaller than vanilla `opencascade.js` (~7 MB WASM vs 10+) and with a JSON-based mesh output that's a clean fit for Three.js. Architecture: one shared `src/loaders/occt-runtime.js` exposes `getOcct()` (memoized module promise so the 7 MB WASM downloads once across all 4 loaders) and `buildGroupFromOccResult()` (walks the assembly hierarchy preserving node names, transforms are already baked into tessellated vertices so we don't reapply matrices). Each format gets a thin ~25-line loader: **STEP** (`.step`, `.stp`) → `ReadStepFile`, **IGES** (`.iges`, `.igs`) → `ReadIgesFile`, **BREP** (`.brep`, `.brp`) → `ReadBrepFile`, **FCSTD** (FreeCAD document) → unzip via fflate, filter for `.brep` entries, feed each to `ReadBrepFile` — per-body failures don't take out the whole document. The resulting bundle shape: four 1 KB loader chunks + one 725 KB shared `occt-runtime-*.chunk.mjs` + 7.3 MB WASM served separately from `/apps/threedviewer/occt/`. Main/app bundles unchanged (0 B trend). Not unit-tested because the whole pipeline needs live WASM + real CAD fixtures to exercise meaningfully; covered by the existing smoke suite pattern.
- **Fifth new format — IFC (`.ifc`)** ([#97](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/97)): Industry Foundation Classes, the de-facto BIM interchange standard. Loader in `src/loaders/types/ifc.js` uses ThatOpen's `web-ifc` WASM (~5 MB, lazy-loaded on first `.ifc` open) and a hand-written Three.js bridge — `web-ifc-three` has been deprecated and its modern replacement (`@thatopen/components`) is a heavy framework we don't need just for file loading. Bridge logic: `StreamAllMeshes` walks the IFC element graph, each `FlatMesh`'s `PlacedGeometry` entries yield tessellated vertex data in interleaved `[px,py,pz,nx,ny,nz]` layout which we deinterleave into separate position/normal attributes, then apply `flatTransformation` (column-major 4×4) and per-geometry color. Express IDs (`expressID`, `geometryExpressID`) are preserved on `mesh.userData.ifc` for future property-panel tooling. Memory is carefully managed — `geometry.delete()` in a finally block releases the WASM-side handle per mesh, and `CloseModel` runs unconditionally so parse errors don't leak the full IFC model. WASM copies ship via `scripts/copy-decoders.mjs` to `/apps/threedviewer/web-ifc/` (both single-threaded `web-ifc.wasm` and multi-threaded `web-ifc-mt.wasm` — IfcAPI picks the variant based on runtime feature detection) so air-gapped Nextcloud deploys don't need CDN reachability. JS glue is lazy-chunked into a 3.4 MB `ifc-*.chunk.mjs` that only loads when a user opens a `.ifc` file; main/app bundle impact is minimal. Not unit-tested because the whole pipeline requires live WASM + real IFC fixtures; covered by the smoke spec suite instead.
- **Fourth new format — dotbim (`.bim`)** ([#97](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/97)): JSON-based BIM format from dotbim.net — simple schema (meshes + elements with `{ mesh_id, vector, rotation, guid, type, color, info, face_colors? }`). Loader in `src/loaders/types/dotbim.js` handles mesh instancing (multiple elements sharing a `mesh_id` each get their own cloned geometry), element transforms (translation vector + unit quaternion rotation), RGBA byte colors, optional per-face colors (v1.1.0 schema — unindexes geometry so each triangle's 3 verts carry the face color), and tolerates legacy exporter quirks (missing/null `rotation`, mismatched `face_colors` length). Element metadata (`guid`, `type`, `info`) is stashed on `mesh.userData.dotbim` for future inspection tooling. 10 Jest specs in `tests/unit/loaders/dotbim-parser.test.js` cover instancing, transforms, color handling, transparency, legacy-rotation fallback, orphan elements, metadata, and JSON/schema validation error paths. Zero WASM, zero external deps, ~180 lines. Like the other new loaders it's lazy-chunked via the registry's dynamic imports — 0 B impact on the main/app bundles.
- **Three new 3D formats — OFF, AMF, 3DM** (closes [#97](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/97) partially): (1) **`.off`** (Geomview Object File Format) — hand-rolled plain-text parser in `src/loaders/types/off.js` covering OFF, COFF (per-vertex colors, float or 0–255 int), N-gon fan triangulation, inline `#` comments, and binary-OFF rejection. 9-test Jest suite exercises the parse path end-to-end (tetrahedron, n-gon, comments, COFF float/int colors, degenerate inputs). (2) **`.amf`** (Additive Manufacturing Format) — wraps three.js's bundled `AMFLoader`, handles both XML and ZIP-compressed variants. (3) **`.3dm`** (Rhinoceros) — wraps `Rhino3dmLoader`, loads `rhino3dm.js` + `rhino3dm.wasm` (~4 MB) on first use from the app's bundled copy at `/apps/threedviewer/rhino3dm/` so air-gapped Nextcloud deployments don't need CDN reachability. `scripts/copy-decoders.mjs` now copies the rhino3dm assets alongside DRACO/Basis. All three formats are registered across the 5 sync points (`lib/Constants/SupportedFormats.php`, `src/config/viewer-config.js`, `src/loaders/registry.js`, `src/main.js::SUPPORTED_MIMES`, `appinfo/mimetypemapping.json`); `npm run format:check` PASS. Each loader is lazy-chunked via the registry's dynamic imports, so the main/app bundle size is unchanged (only users who open the new format pay the download cost). The 6 remaining formats from #97 (step, iges, brep, fcstd, ifc, bim) all require OpenCascade.js or web-ifc WASM (~5–10 MB each) and are deferred until demand justifies the bundle hit.
- **Forced-colors (Windows High Contrast) CSS hardening**: New central override sheet (`src/css/forced-colors.css`, imported from `main.js`) scoped entirely to `@media (forced-colors: active)` — no effect on default rendering. Addresses three patterns the a11y audit found: (1) custom badges (`.stats-badge`, `.fps-badge`, `.active-badge`, `.last-used-badge`) that rely on background-color + text-color alone collapsed into the surrounding surface once the UA repainted both with system colors; they now get a 1px `CanvasText` border so they stay visible. (2) `.filter-format-chip.active` lost its visual distinction from the inactive state because both backgrounds became `Canvas`; the active variant now uses `Highlight` / `HighlightText` with `forced-color-adjust: none` so selection state survives. (3) Focus states that suppressed `outline` and relied on `box-shadow` or colored `border-color` (`.export-select:focus`, `.annotation-text-input:focus`, `.skip-to-viewer:focus`) had no visible focus indicator; they now re-enable a 2px `Highlight` outline. Verified by a new Playwright spec (`tests/playwright/a11y-forced-colors.spec.ts`, 5 tests) that loads the real CSS file into static fixtures mirroring each component shape and asserts border/outline width > 0 under `emulateMedia({ forcedColors: 'active' })`. Caveat: Playwright's forced-colors emulation uses a neutral palette — this closes the keyboard/CSS correctness gap but an interactive Windows HC walkthrough is still the final source of truth for theme-specific contrast issues.
- **i18n parity tooling (`scripts/check-i18n.mjs`)**: Walks `src/` (`.vue`/`.js`/`.ts`) and `lib/` (`.php`) and extracts every `t('threedviewer', 'string')`, `this.t(...)`, and `->t(...)` call via regex. Diffs the extracted set against `l10n/en.json`: ERROR on source strings missing from en.json, WARN on orphan keys no source uses, per-locale coverage summary that reports missing, passthrough (value === key), and orphan counts. `--sync-en` auto-adds missing keys (value = key); `--prune` removes orphans. Wired as `npm run i18n:check` / `npm run i18n:sync`; `i18n:check` is now part of the `validate` chain. First sync closed 329 missing keys and pruned 87 orphans in en.json — ar/de/es coverage now reports accurately at ~27% (previously looked higher only because en.json itself was incomplete).
- **Export pipeline unit tests + MIME consistency fix**: Nine Jest specs in `tests/unit/composables/useExport.test.js` cover `getGeometryStats` (indexed, non-indexed, multi-mesh groups, non-geometry descendants) and `exportAsSTL`/`exportAsOBJ`/`exportAsGLB` (correct MIME — `model/stl`, `model/obj`, `model/gltf-binary` — correct byte length, null-object guards, and a multi-material OBJ scene that passes through the exporter with its material array and geometry groups intact instead of being flattened). Three.js exporters are mocked so the test runs deterministically in jsdom without pulling in Three's ESM-only subpath imports; the real exporter output remains covered by the Playwright smoke suite. Shipped alongside a MIME consistency fix in SlicerModal.vue — the slicer-export fallback path was still using `application/octet-stream` for STL and `text/plain` for OBJ even though the main Export Model path had been updated to `model/stl` / `model/obj`; both paths now agree.
- **Loader smoke-test coverage for cancel/retry/network-drop**: Two new Playwright specs in `tests/smoke/viewer.spec.ts` use `page.route()` to deterministically simulate (a) a user cancelling a hanging load and then retrying — the second fetch is fulfilled with a fixture and the viewer reaches `__LOAD_COMPLETE`, and (b) a network failure (`route.abort('failed')`) that must surface via `__LOAD_ERROR` without being misclassified as a user abort. ThreeViewer grew two tiny test hooks (`window.__LOAD_COMPLETE` on successful `model-loaded`, `window.__LOAD_ERROR` on non-abort errors) to give tests a DOM-independent signal — production code is unchanged in behavior.
- **Accessibility follow-ups**: Keyboard users now get a "Skip to 3D viewer" link as the first tab stop (visually hidden until focused, slides into view on focus) that jumps focus past the navigation directly to `#viewer-wrapper`. Both modals (SlicerModal, HelpPanel) now trap Tab/Shift+Tab inside the dialog while open and restore focus to the element that opened them on close — implemented via a dependency-free `useFocusTrap` composable. Modals also gained `aria-modal="true"` and `tabindex="-1"` on the dialog surface. Covered by a new Jest unit suite (`tests/unit/composables/useFocusTrap.test.js`) and a Playwright a11y spec (`tests/playwright/a11y-skip-link.spec.ts`) that verifies skip-link behavior under `forced-colors: active` (Windows High Contrast).
- **Transform Gizmo**: Translate, rotate, and scale models interactively with Three.js TransformControls. Mode selector (Move/Rotate/Scale) and reset button in the Analyze section. Disables orbit controls while dragging.
- **Animation clip selector**: Dropdown in the Animation panel to switch between individual animation clips (e.g., Run, Walk, Idle) for models with multiple animations
- **Texture optimization pipeline**: Quality presets (Original/High/Medium/Low) with Canvas 2D downscaling, memory tracking, and configurable setting in Personal Settings
- **X3D parser**: Full XML-based parser replacing placeholder cube — supports IndexedFaceSet geometry, materials, textures, transforms, and DEF/USE references
- **Volume & surface area measurement**: Model statistics panel now shows actual mesh surface area (sum of triangle areas) and mesh volume (signed tetrahedra method, accurate for watertight meshes), in addition to bounding box volume
- **Custom color palette editor**: Personal Settings → SlideOutToolPanel now exposes four user-overridable scene/chrome colors on top of the base light/dark theme: **background**, **grid**, **toolbar bg**, and **toolbar text**. Each has a native `<input type="color">` picker plus a per-key "×" clear button; a single "Reset all palette colors" button clears everything at once. Overrides persist to `localStorage['threedviewer:customPalette']` and are merged on top of whichever base theme (auto/light/dark) is active, so switching themes leaves your palette alone. The viewer rebuilds its `THREE.GridHelper` in place when `gridColor` changes and swaps `scene.background` when `background` changes — no reload required.
- **Decoder worker pool tuning (parallel decoding)**: `GLTFLoader`'s DRACO and KTX2 sub-loaders now call `setWorkerLimit(n)` with `n = min(hardwareConcurrency - 1, 4)` (floor 2), so GLB textures and compressed meshes decode in parallel across multiple Web Workers instead of serializing on one. Defensive feature-detection — falls through when the Three.js version doesn't expose `setWorkerLimit`. Result: GLBs with multiple KTX2 textures load noticeably faster on 4+ core machines without starving the main thread or flooding it with workers on 1-core devices.
- **Memory pressure auto-step-down**: The performance composable now samples `performance.memory.usedJSHeapSize` each frame and, when usage crosses 85 % of the configured `maxMemoryUsage` cap (default 500 MB), auto-switches to the **Low** performance mode — reducing pixel ratio, disabling shadows, and applying LOD. A one-time warning toast ("Auto-reduced quality — memory pressure") surfaces what happened; the flag clears once memory drops back below 70 % so the user can re-raise quality manually. 5-second cooldown prevents thrashing, and the check gracefully skips browsers without the non-standard `performance.memory` API (Firefox, Safari).
- **Background indexing status API + progress bar**: New `GET /api/files/index-status` endpoint backed by `ICacheFactory::createDistributed` returns `{ active, processed, total, percent, startedAt, updatedAt }` for the authenticated user. `FileIndexService.reindexUser` now pre-counts supported files (respecting `.no3d` and hidden-folder skip rules), then bumps the processed counter after each file. The Personal Settings "Re-index now" button starts a 750 ms poll in parallel with the blocking POST request and renders a live `NcProgressBar` ("142 / 284 (50 %)"), falling back to "Scanning…" until the pre-scan completes. Status TTL is 1 hour.
- **Adaptive texture streaming (visibility-aware queue)**: `useProgressiveTextures` now accepts a `(camera, scene)` streaming context and sorts its pending queue by frustum visibility before each batch — textures on meshes currently in view load first, off-screen ones are deferred. When the camera moves, the very next batch picks up the new viewpoint. `queueTexture` has a new optional `mesh` argument for visibility scoring; the signature stays backward-compatible, so existing callers are unaffected. ThreeViewer auto-registers the context on init so future loader pipelines that opt into progressive loading get adaptive scheduling for free.
- **Measurement suite upgrades**: The Statistics panel's measurement section is now a full measurement tool:
  - **Unit picker**: Choose mm / cm / m / in / ft / generic units from a dropdown; bounding box, surface area, and volume values re-render instantly with the right suffix (`mm`, `mm²`, `mm³`, etc.). Defaults to the project's configured `VIEWER_CONFIG.measurement.defaultUnit` so it matches the existing ruler tool.
  - **Per-mesh breakdown**: When a model has more than one mesh, a scrollable list shows each mesh's surface area and volume in the selected unit. Clicking a row focuses the panel on that mesh — the Width/Height/Depth/Area/Volume rows switch to its numbers and a "Focused: `mesh name`" header with a Show-all link appears. Helper meshes (transform-gizmo pickers, annotation markers) are excluded.
  - **Pick mesh in viewport**: A one-shot button arms a raycasting click handler on the canvas; the next click on a mesh focuses it in the stats panel. Works with any mesh in the loaded model, respects visibility, and skips gizmo helpers.
  - **Watertightness badge**: The section header flags each mesh as Watertight (all edges shared by exactly two triangles — volume is reliable), Not watertight (open or non-manifold edges detected — volume should be treated as approximate), or Unknown (non-indexed geometry, or >500k triangles so we skip the edge-map check for performance). Aggregated badge appears at the top of the section; per-mesh flags appear next to each row in the breakdown.
  - **Copy measurements**: A button copies a plain-text report of the current values (bounding box, surface area, mesh volume, bbox volume, watertight status, per-mesh table) to the clipboard in the selected unit. Uses `navigator.clipboard.writeText` on secure contexts with the textarea + `execCommand` fallback for legacy browsers. Success/error toast via the existing push-toast channel.
- **WebXR / VR mode**: Enter immersive VR via the 🥽 button in the top bar (only shown when the browser advertises `immersive-vr` support). Animation loop swaps to `renderer.setAnimationLoop` during XR sessions, and FPS throttling is bypassed since the headset enforces its own cadence. Testable without a headset using the Chrome WebXR API Emulator extension.
- **Annotation JSON export/import**: Save annotations as a versioned JSON document and re-import them later. The schema includes `format`, `version`, `exportedAt`, `modelFilename`, and an `annotations` array of `{ id, point, text, timestamp }`. Import/Export buttons appear in the Annotations overlay when annotation mode is active.
- **Scene comparison diff overlay**: When two models are loaded side-by-side via Comparison mode, a "Scene Diff" panel auto-appears showing original vs. comparison stats (vertex count, face count, mesh count, bounding box X/Y/Z, diagonal length) with color-coded deltas (green = increase, red = decrease). Helper meshes (transform gizmo pickers, axes/grid helpers) are excluded from stats so the diff reflects only the loaded geometry. The overlay is dismissable via × and re-openable from a "Diff" button in the comparison controls.
- **Annotations persistence (per-file backend save)**: Annotations now save automatically to your Nextcloud account, keyed by file ID, so they reappear next time you open the same model. Backed by a new `AnnotationsService` that stores one JSON document per (user, file) under app data (`appdata_*/threedviewer/annotations/{userId}/{fileId}.json`), with `GET`/`PUT`/`DELETE` routes at `/api/annotations/{fileId}` validating that you have access to the underlying file before reading or writing. Saves are debounced 600 ms after each change; clearing all annotations issues a `DELETE` so the backend doc is removed instead of storing an empty list. A small status pill ("Loading… / Saving… / Saved / Save failed") in the annotation overlay header surfaces sync state. 256 KB cap per document.
- **Shareable view link**: New "Copy View Link" button in the View section copies a URL that encodes the current camera viewpoint (position, target, zoom) as a compact `cam=px,py,pz,tx,ty,tz,z` query parameter. Opening the link reloads the model and restores the exact same angle after auto-fit runs, so you can send collaborators a link and say "check out this corner of the model" without needing a live session. Toast feedback on copy success/failure; button disabled until a model is loaded. Works on any secure context (HTTPS or localhost) via `navigator.clipboard`, with an offscreen-textarea + `execCommand` fallback for legacy environments. No backend — pure URL round-trip.
- **Clipping box (6-plane section analysis)**: The existing Cross-Section tool now has a Plane / Box mode switch. Plane mode is unchanged (single cross-section plane with axis + position slider). Box mode enables six axis-aligned clipping planes, one per face of the model's bounding box, each with an independent 0–1 offset slider that moves that face inward toward the opposite side. Setting `xMin=0.35` and `zMax=0.35`, for example, slices the leftmost 35% off along X and the nearest 35% off along Z, leaving the intersection slab visible with interior surfaces rendered via `DoubleSide`. A "Reset box" button returns all six offsets to 0. Plane and box state are kept independently so toggling between modes is non-destructive, and box offsets auto-remap when a new model is loaded.
- **File browser search & filters**: New filter toolbar in the file browser. At the Folders/Types/Dates **overview level** the search box runs a global recursive search that walks every folder, type, and date bucket and surfaces matching files as a flat results grid (each card showing its full path) — so searching `wolf` from the Folders root finds `Wolf-Blender-2.82a.glb` two folders deep without manual drilling. Inside **leaf views** (drilled into a folder, type, or month) the search filters both subfolder cards and file cards together, and unlocks two extra controls: multi-select format chips (one per extension actually present in the current view) and a size bucket dropdown (Any / < 1 MB / 1–10 MB / > 10 MB). Filters compose with AND between categories and OR within format chips, and a "Clear filters" button appears as soon as any filter is active. Filters auto-reset when navigating between folders/types/dates so a stale query never makes the next view look empty.

### Fixed
- **FBX taillight/lens transparency**: FBX post-processing was force-overriding every material to `opacity = 1.0; transparent = false`, which made authored translucent lens shells (taillights, headlights, glass) opaque and hid the coloured mesh inside — the Mercedes GLS rear lights rendered as a solid grey slab with the red only visible if the camera was pushed inside the body. Now preserves the FBX-authored opacity: materials with `0 < opacity < 1` are left transparent with `depthWrite = false` so inner meshes show through; only materials with `opacity <= 0` (which would render invisible) are still forced opaque.
- **Stats panel — File size on multi-file loads**: File Size showed "0.00 MB" for formats that come with sidecar assets (OBJ+MTL, FBX with textures, GLTF+BIN). The stats panel was reading `modelLoading.progress.value.total`, but multi-file loaders report progress as a percentage (max 100) rather than bytes, so the resulting "100 B → 0.00 MB" rounded to zero. Now reads the actual byte count from `modelSourceFiles.value[].size` (matching main filename first, else first file), with the progress-total value only used as a fallback when it looks like real byte counts (> 1 KB).
- **Stats panel — Texture memory accounting**: Textures section reported "Memory: 0.00 MB" while textures were still loading, because the loaded-image check used a 512×512 fallback that happened to resolve before decode — making tiny placeholders look real. Now distinguishes three states: loaded (dimensions ≥ 4×4 contribute to memory), pending (flagged separately so the UI can show "loading…"), and missing (1×1 placeholder or HTML `img` with empty `src` / zero `naturalWidth`). ThreeViewer polls analyzeModel once a second for up to 8 seconds after load when any texture is pending, so async decodes get picked up without the user needing to reopen the panel.
- **FBX dark rendering without textures**: When an FBX referenced textures (e.g. `texture.png`) that weren't shipped alongside the model, the loader substituted a 1×1 base64 placeholder into `mat.map`. `final = color × placeholder` then multiplied every surface down toward near-black, producing a silhouette-dark render where the Mercedes GLS looked like a blob. The loader now detects its own placeholder (1×1 image size) and nulls out `mat.map`; a new "clay mode" kicks in when *zero* textures resolved from dependencies, brightening near-greyscale dark material colours to a pleasant 0.75 clay-grey while hue-preserving the brightening on coloured materials (green license plate, red brake lights) so they still read as coloured instead of washing out to clay.
- **ZIP export — main file path**: The main model file is now packed under its basename (e.g. `eyeball.obj`) instead of its full Nextcloud path (e.g. `/3D files/Eyeball/eyeball.obj`). The leading slash is invalid in ZIP archives and broke extraction on some platforms.
- **ZIP export — preserved subdirectory layout**: Textures discovered in subdirectories (e.g. `textures/`) are now packed under their original relative paths in the ZIP instead of being flattened to the root, so the unzipped folder mirrors the original Nextcloud layout and re-imports cleanly.
- **Comparison mode loading 400 error**: `loadComparisonModelFromPath` was passing the `{ id, subdir }` object returned by `getFileIdByPath` directly into URL templates, producing `[object Object]` and a 400 from the file API. Now destructures `id` before use. (Latent regression from the earlier `getFileIdByPath` return-shape change.)

### Fixed
- **Animation playback**: Previously all animation clips played simultaneously, causing blended/static poses. Now only one clip plays at a time
- **Animation timeline seek**: Slider scrubber now correctly updates the model pose when dragged (replaced `mixer.setTime()` with `action.time` + `mixer.update(0)`)
- **Animation loop toggle**: Toggling Loop off and back on no longer leaves the animation stuck; finished LoopOnce actions properly restart
- **FBX rendering**: Fixed dark/black eyeball — upgraded Lambert to Phong materials, added SRGBColorSpace, normalized scale, detected transparent shells
- **PLY loader**: Preserved original vertex normals from file instead of always recomputing them

## [3.2.0] - 2026-04-05

### Added
- **Cross-Section tool**: Interactive clipping plane to slice models along X/Y/Z axes with position slider, flip direction, and DoubleSide rendering for visible interiors
- **Animation Timeline Scrubber**: Seek to any point in animated models with a slider, step forward/backward frame-by-frame
- **View Bookmarks**: Save and restore camera positions with display toggles (grid, axes, wireframe, background), persisted in localStorage
- **Lighting Presets**: Quick-switch between 5 lighting setups (Default, Studio, Outdoor, Dramatic, Flat) affecting ambient, directional, and point lights

- **Exploded View**: For multi-mesh models, animate parts outward from centroid with adjustable explosion factor slider
- **Slicer: Export format selector**: Choose STL, OBJ, or PLY before sending to slicer (non-passthrough formats)
- **Slicer: Upload progress bar**: Real-time progress indicator when uploading to server (XMLHttpRequest with progress events, 2-min timeout)
- **Slicer: Copy share link**: Copy the temporary Nextcloud share URL to clipboard for manual use
- **Slicer: Size validation**: Warns and blocks uploads exceeding 50MB before attempting server transfer
- **Slicer: Upload size display**: Shows file size in MB during upload for files >5MB
- **Modal viewer stats panel**: Lightweight model info overlay (meshes, vertices, faces, dimensions) accessible via bottom-right button
- **Modal viewer screenshot**: Download a PNG screenshot of the current view from the modal preview
- **Cache settings in Personal Settings**: Configurable max cache size, max file size, expiration days, enable/disable toggle, and clear cache button
- **Cache hits/misses in performance overlay**: Shows individual hit and miss counts alongside hit rate percentage
- **Cache privacy documentation**: Documented local-only storage, per-browser isolation, and user control in TECHNICAL.md
- **Multi-file matching test suite**: 48 tests covering texture/MTL name matching strategies (space normalization, prefix removal, plural handling, color/body mapping, partial matching)
- **Edge case fixtures**: mixed-case extensions, missing MTL, orphaned textures for multi-file loading tests
- **Export triangle count warnings**: Toast notifications for large models (>500K info, >2M warning) before export starts
- **Export MIME type fix**: STL exports use `model/stl`, OBJ exports use `model/obj` instead of generic types
- **Help panel refresh**: Added Slicer & Export section, cross-section, exploded view, lighting presets, bookmarks, dependency cache documentation
- **i18n audit**: Wrapped hardcoded export/error toast strings in `t()`, added 31 new keys to `l10n/en.json`, documented i18n checklist in TECHNICAL.md
- **Accessibility review**: Added `role="dialog"` + `aria-labelledby` to SlicerModal, `aria-controls` on all 6 panel section headers, `aria-label` on emoji-only buttons, `role="alert"` on texture warning, `role="region"` on stats panel
- **Format parity guard**: Build-time script (`npm run format:check`) validates that PHP, JS, loader registry, Viewer MIME list, and mimetypemapping.json stay synchronized
- **X3D/VRML MIME registration**: Added `model/x3d+xml` and `model/vrml` to Nextcloud Viewer MIME list so these formats open in the viewer
- **Slicer security documentation**: Documented full security posture — authentication, path traversal prevention, MIME validation, size limits, share expiry, and file lifecycle in TECHNICAL.md

### Fixed
- **Slicer OBJ/PLY upload**: Added `obj` and `ply` to backend upload allowlist — OBJ/PLY format selector was added to frontend but backend rejected these formats
- **EufyStudio URL parsing**: Replaced fragile regex filename extraction with proper URL parsing
- **Slicer upload timeout**: Added 2-minute timeout to XMLHttpRequest (previously no timeout — could hang forever)

### Changed
- **Tools panel redesign**: Reorganized from 4 sections to 6 (View, Scene, Analyze, Animation, Export, Settings) for clearer grouping
- **Toggle switches**: Replaced text checkmarks with custom CSS toggle switches for Grid, Axes, Wireframe, and Loop controls
- **Export section**: Screenshot, Export Model, and Send to Slicer moved from Settings to dedicated Export section
- **Animation section**: Elevated from nested group to its own collapsible section (conditional, only shown for animated models)
- **Model Statistics**: Moved from Settings to Analyze section alongside Measurement, Annotation, and Cross-Section

### Fixed
- **Theme consistency**: Unified `--color-primary-element` fallback values across all components to `#0082c9` (Nextcloud default), replacing inconsistent `#4287f5`, `#1976d2` fallbacks
- **MinimalTopBar hardcoded colors**: Replaced 7 instances of hardcoded `rgb(0 130 201)` with `var(--color-primary-element)` and related NC variables
- **Dark theme hack removed**: Deleted ~130 lines of `.dark-theme` CSS overrides (46 `!important` declarations) from SlideOutToolPanel — dark mode now works automatically via Nextcloud CSS variables
- **Cache stat colors**: Replaced hardcoded Material Design hex colors with NC semantic variables (`--color-success-text`, `--color-warning-text`, `--color-error-text`)
- **Missing panel props**: Added `wireframe`, `background-color`, `performance-mode`, `theme-mode`, `has-animations`, `is-animation-playing` props to SlideOutToolPanel binding in App.vue
- **Clipping plane Z-fighting**: Added 5% margin beyond model bounds so the slider at extremes doesn't cause Z-fighting artifacts
- **Bundle budget**: Updated app chunk thresholds for new features (+12KB raw)

## [3.0.0] - 2026-04-02

### Changed
- **Dependencies**: Updated development dependencies
  - `@babel/core`: ^7.28.6 → ^7.29.0
  - `@babel/plugin-transform-runtime`: ^7.28.5 → ^7.29.0
  - `@babel/preset-env`: ^7.28.6 → ^7.29.0
  - `@playwright/test`: ^1.56.1 → ^1.58.2
  - `jest-environment-jsdom`: ^29.7.0 → ^30.3.0
  - `vue`: ^2.7.16 → ^3.5.0
  - `@nextcloud/vue`: ^8.33.0 → ^9.5.0
  - `@nextcloud/vite-config`: ^1.7.1 → ^2.5.0
- **Vue 3 migration**: Migrated app from Vue 2 to Vue 3
  - `main.js`: `new Vue()` + `Vue.mixin()` → `createApp()` + `globalProperties`
  - `settings-personal.js`: `Vue.extend()` → `createApp()`
  - `viewer-api.js`: `new Vue()` / `$mount()` / `$destroy()` → `createApp()` / `app.mount()` / `app.unmount()`
  - `ViewerWrapper.js`: New Vue 2 bridge component — Nextcloud Viewer bundles Vue 2 internally, so a plain JS wrapper renders in Vue 2 and creates an isolated Vue 3 `createApp()` inside for the real ViewerComponent
  - Removed `@vue/vue2-jest` (Vue 2 specific)
- **Nextcloud 34 compatibility**: `min-version` 31, `max-version` 34 (`@nextcloud/vue` v9.x requires NC 31+)
- **Vue component imports**: Migrated deep imports (`@nextcloud/vue/dist/Components/...`) to barrel imports (`@nextcloud/vue`) for forward compatibility with `@nextcloud/vue` v9
- **Template modifiers**: Removed deprecated `.native` event modifiers from Vue components (compatible with Vue 2.7+, required for Vue 3)
- **@nextcloud/vue v9 API migration**: Updated all form component bindings to Vue 3 API
  - `NcCheckboxRadioSwitch`: `:checked` → `:model-value`, `@update:checked` → `@update:model-value`
  - `NcTextField`: `:value` → `:model-value`, `@update:value` → `@update:model-value`
  - `NcSelect`: `:value` → `:model-value`, `@input` → `@update:model-value`
  - `NcSettingsSelectGroup`: `:value` → `:model-value`, `@update:value` → `@update:model-value`
- **Bundle budget**: Updated index chunk thresholds in bundle size checker

### Fixed
- **npm audit**: Resolved dependency vulnerabilities via `npm audit fix` ([#77](https://github.com/maz1987in/3Dviewer-Nextcloud/pull/77))
- **npm audit**: Applied non-breaking security patches, reducing vulnerabilities from 43 to 25 (42% reduction)
- **Lint**: Fixed `one-var` error in `useThumbnailCapture.js`
- **Animation loop toggle broken**: `AnimationMixer.LoopRepeat`/`LoopOnce` are module-level constants, not static properties — `setLoop(undefined)` made loop toggling non-functional. Imported `LoopRepeat`/`LoopOnce` directly from `'three'` (`useAnimation.js`, `useComparison.js`)
- **Model load errors invisible to user**: Variable shadowing in `handleLoadError` — parameter `error` shadowed the `error` ref, so `error.value = error` was a no-op. Renamed parameter to `loadError`, fixed logger level from `info` to `error` (`useModelLoading.js`)
- **Lights leak on re-setup**: Vue 3 proxy wraps items in `ref([])` arrays — `scene.remove(proxy)` doesn't match raw Three.js objects via `indexOf`. Added `toRaw()` for light/helper removal and `instanceof` checks (`useScene.js`)
- **Toast auto-dismiss broken**: `ToastContainer` was mutating the `toasts` prop directly (setting `progress`/`paused` on prop objects), which triggers Vue 3 warnings and breaks in strict mode. Moved progress and paused state to local `data()` (`ToastContainer.vue`)
- **Mobile touch listener leak**: `setupPinchZoom()` and `setupDoubleTapReset()` added document event listeners but never stored references for cleanup. Stored refs in `eventListeners` and added removal in `dispose()` (`useMobile.js`)
- **Settings page form controls not responding**: `@nextcloud/vue` 9.x changed all form component props from `checked`/`value` to `modelValue`. Updated all bindings in `PersonalSettings.vue`
- **CSS nesting bug**: `.select-group-row` rule was nested inside `.setting-row` braces — silently dropped in browsers without CSS Nesting support. Moved to separate rule block (`PersonalSettings.vue`)
- **Viewer registration errors silent**: Both `registerViewerHandler` and `registerViewerHandlerLegacy` had empty catch blocks — any registration failure was invisible. Added `logger.error()` calls (`viewer-api.js`)
- **Loader errors invisible**: All `BaseLoader` logging methods (`logInfo`, `logWarning`, `logError`) had empty bodies. Delegated to project logger (`BaseLoader.js`)

### Technical
- PHP CS Fixer: Blank lines before returns, doc comment whitespace, type-cast spacing, removed unused imports
- OpenAPI spec: Regenerated with slicer and thumbnail controller tags and updated description
- Three.js + Vue 3 pattern: `shallowRef` for single Three.js objects, `ref` for arrays, `toRaw()` when passing proxied objects to Three.js APIs
- Vue 3 Maps pattern: Maps moved to `created()` hook as non-reactive instance properties (`this._timers`) to avoid Vue 3 proxy breaking `Map.has()`/`Map.get()`

## [2.3.4] - 2026-01-18

### Changed
- **Dependencies**: Updated development dependencies
  - `@babel/core`: ^7.28.5 → ^7.28.6
  - `@babel/preset-env`: ^7.28.5 → ^7.28.6
  - `postcss-html`: ^1.7.0 → ^1.8.1
  - `vite`: ^7.2.7 → ^7.3.1

### Fixed
- **Nextcloud Subfolder Compatibility** ([#74](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/74))
  - Fixed app not working when Nextcloud is installed in a subfolder (e.g., `https://example.com/nextcloud/`)
  - Replaced all hardcoded `/apps/threedviewer/...` paths with Nextcloud's `generateUrl()` and `imagePath()` functions
  - API endpoints, decoder paths, and static assets now correctly respect the configured webroot
  - Affected files: multiFileHelpers.js, useModelLoading.js, useComparison.js, gltf.js, ViewerComponent.vue, SlicerModal.vue, App.vue, viewer-config.js

## [2.3.3] - 2026-01-15

### Added
- **Automatic Thumbnail Generation**: 3D model thumbnails are now automatically generated when viewing files
  - Thumbnails are captured with smart cropping to focus on model content
  - Grid and axes are hidden during capture for clean previews
  - Thumbnails stored in Nextcloud app data (not in user files) to avoid cluttering recent files
  - User setting to enable/disable thumbnail generation in Personal Settings → 3D Viewer → Thumbnails
  - "Clear thumbnails" button in settings to delete all stored thumbnails
  - Works in both standalone viewer and Nextcloud Files integration modal
- **Thumbnail Settings**: New Thumbnails section in Personal Settings
  - Toggle to enable/disable automatic thumbnail generation
  - Clear thumbnails button with confirmation dialog and count of deleted files

### Changed
- Thumbnails are now stored in Nextcloud's internal app data folder instead of user folder
  - Prevents thumbnails from appearing in "Recommended files" and recent files lists
  - Improved privacy and cleaner user file space

### Technical
- New `ThumbnailService` using `IAppData` for app-internal storage
- New `ThumbnailController` with endpoints for storing and clearing thumbnails
- `useThumbnailCapture` composable with smart content-aware cropping
- Thumbnail capture integrated into both `ThreeViewer.vue` and `ViewerComponent.vue`

## [2.3.2] - 2026-01-07

### Changed
- **Dependencies**: Updated development dependencies
  - `stylelint-scss`: ^6.13.0 → ^6.14.0 (dev)
    - Enhanced `dollar-variable-no-missing-interpolation` to flag namespaced variables in custom properties
    - Extended `function-disallowed-list` to detect disallowed functions within `@return` expressions
    - Fixed false positives in `dollar-variable-no-missing-interpolation` when variables already exist inside interpolation

## [2.3.1] - 2026-01-07

### Fixed
- **"Send to Slicer" Button Always Disabled**
  - Fixed missing `modelLoaded` prop binding in SlideOutToolPanel component
  - Button now correctly enables when a model is loaded
  - Affects STL and all other 3D model formats

- **CRITICAL: Cron Job Fatal Error** ([#65](https://github.com/maz1987in/3Dviewer-Nextcloud/issues/65))
  - Fixed `foreach() argument must be of type array|object, null given` error in CleanupTempFiles cron job
  - Removed incorrect `foreach` wrapper around `callForAllUsers()` method

- **CRITICAL: Missing Exception Method**
  - Added missing `getExtension()` method to `UnsupportedFileTypeException` class
  - Fixed fatal error when attempting to access extension information from unsupported file type exceptions
  - Updated all exception throw sites to include extension parameter

- **CRITICAL: Insecure Rate Limiting**
  - Replaced insecure session-based rate limiting with distributed cache implementation
  - Uses `ICacheFactory` for thread-safe, multi-server compatible rate limiting
  - Prevents rate limit bypass by session clearing
  - Improved scalability for large installations

- **HIGH: IP Address Spoofing Vulnerability**
  - Replaced custom IP detection with Nextcloud's secure `$request->getRemoteAddress()` method
  - Prevents IP spoofing via forged X-Forwarded-For headers
  - Properly respects trusted proxy configuration

- **HIGH: Path Traversal Vulnerability**
  - Fixed path traversal vulnerability in temp folder verification (SlicerController)
  - Replaced insecure `strpos()` checks with proper `str_starts_with()` path validation
  - Prevents unauthorized file access via path traversal attacks

- **MEDIUM: HTTP Header Injection**
  - Fixed potential header injection in Content-Disposition header (PublicFileController)
  - Replaced `addslashes()` with proper RFC 2231 encoding using `rawurlencode()`
  - Prevents header injection via malicious filenames

### Improved
- **Temp File Cleanup Enhancements**
  - Added comprehensive logging for NotFoundException cases
  - Implemented cleanup statistics tracking (files deleted, shares deleted, users processed, errors)
  - Improved share deletion error handling with separate method and individual error logging
  - Added file type validation to skip directories during cleanup
  - Added progress logging every 100 users for large instances
  - Added stack traces to error logs for better debugging

## [2.3.0] - 2025-12-28

### Added
- **G-code Visualization Enhancements**
  - Smooth rainbow spectrum gradient coloring across entire model
  - Intelligent filtering of travel moves, retractions, and parking movements
  - Skip movements exceeding 50mm in XY plane to remove edge artifacts
  - Fixed vertex color handling for proper gradient display when toggling modes

- **Mobile View Optimizations**
  - Responsive MinimalTopBar with all icons visible on small screens
  - Help panel displays full-screen with sticky header on mobile
  - Smooth scrolling support for iOS devices
  - Performance stats overlay hidden by default on mobile and screens ≤768px

- **G-code Toolpath Visualization**: Added support for G-code files used in 3D printing and CNC machining
  - New G-code parser supporting G0/G1 movement commands
  - Automatic layer detection based on Z-height changes
  - Color-coded visualization with different colors per layer using HSL gradient
  - Support for multiple file extensions: `.gcode`, `.gco`, `.nc`, `.acode` (AnkerMake)
  - MIME type registration: `text/x-gcode`
  - Custom file type icon for G-code files
  - Toolpath rendered as 3D line segments with configurable transparency

- **Extended G-code Ecosystem Support**
  - Additional extensions recognized and routed to the G-code loader: `.g`, `.gx` (FlashForge), `.g3drem` (Dremel), `.makerbot`, `.thing`
  - MIME mappings added for container variants: `application/x-gcode` for `.gx`, `.g3drem`, `.makerbot`, `.thing`
  - Viewer “By Type” browser now lists these extensions via `SUPPORTED_FORMATS` config

### Changed
- **Backend Listing Filters**: Updated `FileController` filters to include G‑code-related extensions in Folders, Type, and Date views so these files surface across all navigation modes
  - Applies to folder-scoped listing, type grouping, date grouping, nested folder inclusion checks, and descendant checks
- **Slicer Handoff Options**: Simplified send-to-slicer flow by letting users pick passthrough extensions; all other formats now auto-convert to STL by default (export-format selector removed)
- **G-code Visualization Default**: Default toolpath color mode is now gradient instead of single-color orange for clearer multi-layer contrast

### Dependencies
- Updated @nextcloud/dialogs from 7.1.0 to 7.2.0

## [2.2.0] - 2025-12-17

### Added
- **Measurement & Annotation Visual Sizing Controls**: Added per-user sliders to control measurement and annotation visuals
  - New Personal Settings section for adjusting measurement point size, line thickness, and label width
  - New Personal Settings sliders for annotation point size and label width
  - Settings are stored per user via `SettingsController` and merged into `VIEWER_CONFIG.visualSizing`
  - Measurement and annotation composables (`useMeasurement.js`, `useAnnotation.js`) now derive sizes from configurable percentages of the model size
- **Animation Controls in UI**: Added animation play/pause controls to viewer interface
  - Animation play/pause button in MinimalTopBar component
  - Animation controls section in SlideOutToolPanel with play/pause and loop toggle
  - Animation state props passed through App.vue to child components
  - Integration of useAnimation composable in ThreeViewer component
  - Improved directory path extraction for multi-file model loading
- **Dependency Cache Insights**: Added live cache statistics (size, entries, hit rate) to the viewer and slide-out tools
  - Viewer performance panel now shows cache size and hit rate
  - Slide-out tools panel displays cache stats and clear-cache control with status
  - Cache stats refresh automatically during use and after model loads or cache clears
  - Cache hit/miss tracking with reset when clearing the cache
- **Performance Scaling for Large Models**: Automatic performance mode suggestions and easy mode switching
  - Configurable triangle count thresholds (warn: 500K, strong: 1M faces) for detecting heavy models
  - Automatic toast notification suggesting performance mode for models exceeding thresholds
  - Clickable performance mode label in stats overlay to cycle through modes (Auto → Low → Balanced → High → Ultra)
  - ViewerToolbar performance button now cycles through modes instead of toggling stats
  - Performance mode changes apply immediately with visual feedback
- **Slicer Temp File Security Hardening**: Enhanced security for temporary file uploads
  - File size validation: 50MB per file limit, 200MB rolling folder cap
  - MIME type validation for STL files with header checking
  - Rolling 24-hour expiration enforced on file access
  - Increased cleanup frequency from 24h to 6h for faster expiry enforcement
  - Comprehensive audit logging for creation, access, and deletion events
  - Security posture documented in TECHNICAL.md
- **Automated Bundle Budget Enforcement**: Enhanced bundle size checking with historical tracking
  - Comprehensive budget thresholds for all major bundles (main, loaders, app, three-core, index, nc-select)
  - Historical size trend tracking in bundle-sizes.json (last 50 builds)
  - CI workflow uploads bundle size history as artifact (90-day retention)
  - Size trend comparison shows changes vs previous build
  - Improved error reporting with formatted bytes and clear failure messages
  - Fails CI builds when budgets are exceeded (with environment variable overrides)
- **Vue 3 Migration Pre-Work**: Eliminated Vue 3 incompatible patterns to prepare for future migration
  - Replaced deprecated lifecycle hooks (`beforeDestroy` → `beforeUnmount` in ViewerToolbar, ToastContainer, ViewerComponent, viewer-api.js)
  - Added explicit `emits` declarations to all components (ViewerToolbar, ToastContainer, ViewerComponent, ViewerModal, FileNavigation, FileBrowser)
  - Verified no implicit `$listeners` usage (removed in Vue 3)
  - Added comprehensive migration notes to COMPOSABLES_API.md with dependency compatibility matrix
  - Audited dependencies: `vue` 2.7 → 3.x (API compatible), `@nextcloud/vue` 8.x → 9.x (requires Nextcloud 30+)

### Changed
- **Cache Statistics Updates**: Improved cache stats refresh frequency from 5 seconds to 2 seconds for more responsive UI
- **Performance Mode Controls**: Enhanced performance mode switching with clickable controls
  - Performance mode label in stats overlay is now clickable to cycle modes
  - ViewerToolbar performance button cycles modes (preserves MinimalTopBar toggle behavior)
  - All mode changes apply immediately with proper event propagation
 - **Dependencies**: Updated core runtime and build tooling
   - `three`: ^0.181.2 → ^0.182.0 (patch update)
   - `vite`: ^7.2.6 → ^7.2.7 (dev, patch update)
 - **Security Workflow**: Updated GitHub Actions CodeQL workflow to use `github/codeql-action` v4 in preparation for the v3 deprecation in December 2026

### Fixed
- **Toast Event Handling**: Fixed missing `push-toast` event handler in App.vue preventing performance suggestion toasts from displaying
- **ViewerModal Performance Mode**: Fixed performance mode cycling in ViewerModal component by adding proper prop passing and event handling
- **Model Comparison Positioning**: Fixed comparison model positioning issues where the second model's position was immutable
  - Wrapped comparison model in a Group to neutralize baked position offset from loading
  - Fixed parent-child relationship handling by using toRaw() to get actual Three.js objects instead of Vue proxies
  - Ensured matrixAutoUpdate is enabled for wrapper and all children for proper render loop updates
  - Fixed matrix validation order: validate parent matrices before child objects to prevent "Cannot read properties of undefined" errors
  - Improved scene hierarchy validation to include all objects (grid, axes, lights) not just models
  - Fixed matrix update sequence: call updateMatrix() on all objects before updateMatrixWorld() to ensure proper transformations
  - Comparison models now position correctly side-by-side with proper spacing and alignment
- **CSP Compliance for Texture Loading**: Fixed Content Security Policy violations when loading GLB/GLTF models with embedded textures in Nextcloud modal viewer
  - Patched `Image.prototype.src` setter to automatically convert blob URLs to data URIs for texture loading
  - Patched `URL.createObjectURL` to track blob-to-URL mappings for later conversion
  - Patched `fetch()` and `XMLHttpRequest` to intercept blob URLs and convert them to data URIs
  - Patched `THREE.FileLoader` to handle blob URL conversion for texture resources
  - Automatic detection of modal viewer context (iframe or Nextcloud viewer) to apply CSP workarounds only when needed
  - All patches are automatically restored after model loading completes
- **CSP Compliance for Buffer Loading**: Fixed CSP violations when loading GLTF files with external `.bin` buffer files
  - Updated `setupResourceManager` to use data URIs for buffers in modal context (instead of blob URLs)
  - Patched `fetch()` to intercept data URI requests and decode them manually, bypassing CSP restrictions
  - Supports both base64 and URL-encoded data URIs for maximum compatibility
- **Animation Support for Multi-File GLTF**: Fixed missing animation initialization for GLTF files loaded with external dependencies
  - Added animation detection and initialization to `loadModelWithFiles` function
  - Animations now properly initialize when loading GLTF files with external `.bin` files
  - Animation controls now appear correctly for animated multi-file GLTF models
- **False Texture Warning**: Removed automatic texture warning banner that was incorrectly showing for all GLB/GLTF files
  - Warning now only appears when actual CSP errors or texture loading failures are detected
  - Improved user experience by eliminating false warnings when textures load successfully
- **Slicer Upload Safety**: Hardened temporary STL upload handling with size and MIME validation
  - Reject uploads over 50 MB per file and enforce a 200 MB rolling temp folder cap
  - Validate STL MIME/header before accepting; reject invalid content
  - Enforce rolling 24h expiration on access and clean up expired shares/files
  - Use rolling +1 day expiration for generated share links
- **OBJ Texture Loading Robustness**: Improved OBJ/MTL parsing and texture handling
  - Preserve texture/MTL paths with spaces and mark materials for update after textures load
  - Use existing blob File objects for texture URLs and tighten loader logging
  - Handle texture load failures gracefully and ensure needsUpdate flags are set
- **Texture Dependency Lookup**: Skip direct “find by path” lookups for image textures to avoid unnecessary 404s; rely on directory listings for textures commonly stored in subfolders

## [2.1.0] - 2025-12-06

### Added
- **File Browser Default View Setting**: Added user preference for default file browser view mode (Grid or List)
  - New setting in Personal Settings → File Browser → Default View
  - FileBrowser component now loads and respects the default view from user settings
  - Setting takes precedence over localStorage, ensuring consistent default behavior
  - Manual view changes are still saved to localStorage for session persistence
- **Format Sync Test Suite**: Created comprehensive unit tests (`tests/unit/Service/FormatSyncTest.php`) to ensure format definitions stay synchronized across:
  - Backend PHP constants (`lib/Constants/SupportedFormats.php`)
  - Frontend configuration (`src/config/viewer-config.js`)
  - Nextcloud MIME registration (`appinfo/mimetypemapping.json`)
- **File Browser List View**: Added ability to toggle between grid and list views in file browser

### Changed
- **Format Definitions Centralized**: Consolidated all 3D model format definitions into `lib/Constants/SupportedFormats.php` as single source of truth
  - `EXT_MIME_MAP` for extension to MIME type mappings
  - `CONTENT_TYPE_MAP` for file streaming content types
  - All repair steps and services now reference centralized constants
  - Eliminates format definition divergence between components
- **File Browser Grid Padding**: Updated file grid padding to consistent 20px on all sides for better visual spacing

### Documentation
- Corrected repository URLs and upstream fork instructions in `CONTRIBUTING.md` (replaced placeholders with `maz1987in/3Dviewer-Nextcloud`).
- Updated `TECHNICAL.md` with new controllers (`SettingsController`, `SlicerController`), components (`PersonalSettings.vue`, `SlicerModal.vue`), and detailed Personal Settings + File Browser implementation sections.
- Added comprehensive "Adding a New Format" guide in `TECHNICAL.md` with step-by-step instructions and code examples
- Expanded `IMPLEMENTATION.md`: added Slicer Integration & Personal Settings System sections; reorganized and deduplicated legacy "Code Audit and Cleanup" content; refreshed Table of Contents.
- Updated `README.md` (docs version) advanced features list to include Slicer Integration and Personal Settings.
- Added troubleshooting sections for Slicer Integration and Personal Settings in `TROUBLESHOOTING.md`.
- Expanded test coverage notes in `TESTING.md` to include new controllers (Settings/Slicer) and components (PersonalSettings/SlicerModal).
- Normalized wording and removed outdated dual-mode duplication in implementation documentation.
- Documented dual-mode viewer architecture in `TECHNICAL.md` with viewer lifecycle diagram (standalone vs modal modes).

### Fixed
- Settings page image/logo path resolution: replaced hardcoded asset URL with `imagePath()` helper in `PersonalSettings.vue` to ensure correct loading under all deployment paths.
- **VRML preprocessing duplication**: Removed duplicate preprocessing code in `preprocessVrmlText()` that was applying BOM removal, line ending normalization, and null byte removal twice, causing inconsistent preprocessing behavior.
- **Flexible texture matching loop control**: Fixed nested loop control flow in texture matching logic (`multiFileHelpers.js`) by adding `foundMatch` flag to properly exit outer loop when match is found in inner loop, preventing valid texture matches from being skipped.
- **Premature texture issue check**: Moved `checkForTextureIssues()` setTimeout call in `ViewerComponent.vue` to execute after model successfully loads and is added to scene, ensuring accurate texture loading status assessment.
- **Debug logging cleanup**: Removed `console.log` statements from `FileBrowser.vue` component (viewMode watcher and setViewMode method) to improve production code quality.

## [2.0.0] - 2025-12-01

### Added
- **Standalone Advanced Viewer**: Full-featured standalone viewer mode accessible via `/apps/threedviewer/f/{fileId}`
  - Dual-mode architecture: simple modal viewer (ViewerComponent) and advanced standalone viewer (App.vue)
  - Conditional mounting in `src/main.js` for `#threedviewer` root element
  - Props-based data flow: `fileId`, `filename`, and `dir` passed via data attributes from template to App.vue
  - Loader-driven model pipeline works in both simple and advanced modes
  - Enhanced error handling with specific messages for 404, 403, network, and parsing errors
  - PageController automatically fetches filename and directory from fileId for robustness
  - User-friendly loading and error states harmonized between both viewer modes
- **Personal Settings**: Added personal settings page for user-specific preferences
  - SettingsController and PersonalSettings view for managing user preferences
  - Settings routes and configuration updates
- **Enhanced File Loaders**: Significantly improved loader capabilities
  - Enhanced FBX loader with additional features and better support
  - Improved VRML loader with expanded capabilities
  - Updated DAE loader for better compatibility
  - Enhanced multi-file loading helpers for improved dependency resolution

### Changed
- **Viewer Enhancements**: Enhanced ThreeViewer component with improved controls and features
- **Camera Improvements**: Updated camera composable with additional functionality
- **Circular Controller**: Enhanced circular controller with better user experience
- **Theme and Performance**: Updated theme and performance composables
- **Major Version Bump**: Version 2.0.0 introduces significant improvements and new features

### Technical
- Updated GitHub workflows with improved condition syntax
- Updated Dependabot timezone to Asia/Muscat
- Added change detection to prevent unnecessary PRs in workflows
- Updated stylelint to 16.26.1

## [1.9.8] - 2025-11-28

### Changed
- **Dependencies**: Updated development and runtime dependencies
  - `three`: ^0.181.1 → ^0.181.2 (patch update)
  - `stylelint`: ^16.25.0 → ^16.26.0 (dev)
  - `vite`: ^7.2.2 → ^7.2.4 (dev)

## [1.9.7] - 2025-11-27

### Added
- **Folder Exclusion**: Added support for `.no3d` marker file to exclude specific folders from 3D file scanning.
- **Hidden Folder Exclusion**: Automatically exclude hidden folders (starting with `.`) from the file index.
- **Temp File Cleanup**: Implemented background job to automatically clean up `.3dviewer_temp` files older than 24 hours.

### Fixed
- **Layout Issue**: Fixed white empty space when hiding the navigation sidebar by ensuring correct flexbox behavior and explicit slot usage.
- **Viewer Resizing**: Fixed 3D canvas visual resizing issue by syncing internal resolution with CSS dimensions (`width: 100%`).
- **App Logo**: Fixed broken app logo in demo scene by using correct asset path helper.
- **Slicer Icons**: Fixed missing slicer icons by using the correct `imagePath` helper for asset URLs.
- **"By Folder" Navigation**: improved folder indexing logic to correctly build hierarchy and handle edge cases.
- **Server Error**: Resolved persistent `preg_match` error in `PreviewManager` by disabling unused app preview provider registration.

## [1.9.6] - 2025-11-21

### Fixed
- **Preview Provider Registration**: Fixed `ArgumentCountError` during app service registration
  - `registerPreviewProvider()` requires 2 arguments (MIME type and provider class)
  - Now registers `ModelPreviewProvider` for each supported MIME type individually
  - Resolves error: "Too few arguments to function registerPreviewProvider(), 1 passed and exactly 2 expected"
- **Migration Class Declaration**: Fixed missing class declaration in migration file
  - Added `class Version010902Date20251116061241 extends SimpleMigrationStep` declaration
  - Resolves syntax error: "unexpected token \"public\", expecting end of file"
- **Folder Path Length**: Removed the 512-character limit by hashing folder paths for indexing
  - Restored `folder_path` to `TEXT` and added a `folder_path_hash` column with a new migration
  - Existing rows are backfilled automatically so deep folder structures continue to work

## [1.9.2] - 2025-11-19

### Added
- **Database-Backed File Indexing**: New `tv_file_index` database table for fast folder, type, date, and favorites navigation
  - Automatic indexing via filesystem event listeners (`NodeCreated`, `NodeWritten`, `NodeDeleted`)
  - Manual reindexing via `php occ threedviewer:index-files [userId]` command or `/apps/threedviewer/api/files/index` endpoint
  - Migration automatically creates the index table on upgrade
- **Smart File Browser**: Complete file navigation system with multiple view modes
  - Viewer mode: Opens 3D viewer by default on app load
  - Folders mode: Hierarchical folder navigation with recursive folder structure
  - Type mode: Browse files grouped by extension (GLB, GLTF, OBJ, etc.)
  - Date mode: Browse files organized by year and month
  - Favorites mode: View all favorited 3D files using Nextcloud system tags
  - Breadcrumb navigation for easy navigation back through folder/type/date hierarchies
  - Consistent card-based UI for folders, types, dates, and files
- **Per-User Configuration**: Remembers user preferences via `ConfigController`
  - Saves preferred sort mode (viewer/folders/type/date/favorites)
  - Remembers last opened file ID for session persistence
- Mobile experience: automatically hides the circular 3D controller when the viewer detects a small/mobile viewport, preventing overlap with the canvas controls.

### Changed
- Viewer opens by default on app load; the file browser now appears only when a user explicitly selects a navigation mode.
- `GET /apps/threedviewer/api/files/list` now serves hierarchical payloads from the database index (folders, types, dates, favorites) instead of scanning filesystem
  - Supports `includeDependencies=1` parameter to return all files including textures and nested subfolders for multi-file model loading
  - Dramatically reduces filesystem scans and improves performance
- Navigation data is loaded lazily per sort mode and cached so switching between viewer and browser modes no longer blocks on loading every file upfront.
- File browser UI refinements:
  - File cards now share the same compact layout as folder cards (consistent padding, thumbnail sizing, fonts, and grid spacing).
  - Type view heading and breadcrumbs no longer show a leading dot (e.g. `GLB` instead of `.GLB`).
  - Breadcrumb component now handles clicks directly via `NcBreadcrumb` to improve reliability.
- Remembered folder/type state is cleared when returning to the root via breadcrumbs to ensure a fresh reload.

### Fixed
- Newly uploaded, edited, or deleted 3D files (and favorites) appear instantly in every navigation mode because the indexing listener reacts to filesystem events instead of relying on manual rescans.
- Root breadcrumb ("Home") navigation restores the folder list correctly, even after drilling into nested folders.
- Multi-file dependency loading:
  - Backend `listFiles` now supports `includeDependencies=1` to return every file (including textures) and nested subfolders.
  - The dependency crawler recursively searches texture subdirectories so 3DS/FBX models with textured assets load successfully.
- Texture search now uses the updated backend response structure to avoid missing files and 404 fetches.

### Technical
- Created `lib/Db/FileIndex.php` and `lib/Db/FileIndexMapper.php` for database operations
- Created `lib/Service/FileIndexService.php` for indexing logic
- Created `lib/Listener/FileIndexListener.php` for automatic index updates
- Created `lib/Command/IndexFiles.php` for manual reindexing command
- Created `lib/Controller/ConfigController.php` for user preference storage
- Created `lib/Migration/Version010902Date20251116061241.php` for database schema migration
- Created `src/components/FileNavigation.vue` and `src/components/FileBrowser.vue` for new navigation UI
- Updated `lib/Controller/FileController.php` with new `listFiles()` and `indexFiles()` endpoints

## [1.9.1] - 2025-11-15

### Added
- **Preview Provider Implementation**: Implemented Nextcloud `IPreviewProvider` interface for 3D model previews
  - Admins can enable/disable via `enabledPreviewProviders` config in `config/config.php`
  - Integrates with Nextcloud's native preview system
  - When enabled, provider is registered and ready for future preview rendering implementation
  - When disabled, Nextcloud automatically uses custom filetype SVG icons

### Changed
- Updated dependencies:
  - `three`: ^0.181.0 → ^0.181.1 (patch update)
  - `@nextcloud/router`: ^3.0.1 → ^3.1.0 (minor update)
  - `vite`: ^7.1.12 → ^7.2.2 (patch update)
  - `@nextcloud/browserslist-config`: ^3.1.1 → ^3.1.2 (patch update)
- Improved duplicate registration prevention:
  - Added guards to prevent duplicate file action registration
  - Added guards to prevent duplicate viewer handler registration
  - Enhanced error handling with try-catch blocks

### Removed
- **ThumbnailController**: Removed custom thumbnail controller endpoint
  - Replaced by proper Nextcloud `IPreviewProvider` implementation
  - No longer needed as Nextcloud handles previews natively
- **Thumbnail Placeholder**: Removed dependency on `thumbnail-placeholder.png`
  - Nextcloud automatically uses custom filetype icons when previews are disabled
  - Custom icons already registered via `mimetypemapping.json`
- **CSS Thumbnail Overrides**: Removed CSS rules that forced `app.svg` background on thumbnails
  - Allows Nextcloud's preview system to work properly
  - Custom filetype icons display correctly when previews are unavailable

### Fixed
- **Duplicate Registration Warnings**: Fixed console warnings about duplicate settings/registrations
  - Added registration guards using window/globalThis flags
  - Improved handler registration checks
  - Better error handling for duplicate registrations

### Technical
- Created `lib/Preview/ModelPreviewProvider.php` implementing `IPreviewProvider`
- Registered preview provider in `Application.php` bootstrap
- Removed `THUMBNAIL` endpoint from constants and API documentation
- Updated `openapi.json` with preview provider documentation

## [1.9.0] - 2025-11-10

### Added
- **🖨️ Slicer Integration**: Send 3D models directly to slicer applications for 3D printing
  - Support for PrusaSlicer, UltiMaker Cura, BambuStudio, OrcaSlicer, Simplify3D, and Eufy Studio
  - One-click export with URL scheme integration
  - Automatic STL conversion and temporary share link creation
  - Professional slicer logos with brand-matched colors
  - Last used slicer appears first for quick access
  - Smart detection of uninstalled slicers with user-friendly error messages
  - Auto-download fallback when slicer app is not registered
  - Temporary file cleanup after 2 minutes
  - Share links expire after 24 hours for security
- **SlicerController API**: Backend controller for handling slicer exports
  - POST `/api/slicer/temp` - Upload STL and create temporary share link
  - GET `/api/slicer/temp/{fileId}` - Download temporary file
  - DELETE `/api/slicer/temp/{fileId}` - Delete temporary file and share
  - Automatic cleanup of old temporary files
  - Proper filename sanitization for paths and special characters
  - CORS headers for slicer application compatibility

### Changed
- Updated app version to 1.9.0
- Enhanced toolbar with "Send to Slicer" button
- Added slicer integration to slide-out tools panel
- Improved error handling with toast notifications
- Updated translations for all supported languages

### Technical
- Created `appinfo/routes.php` for route registration
- Added `@NoCSRFRequired` annotations for API endpoints
- Implemented Nextcloud native share system for temporary URLs
- Fixed filename handling for files with paths and special characters
- Added proper authentication and cleanup mechanisms

## [1.8.0] - 2025-01-05

### Added
- **Screenshot Feature**: Capture high-quality screenshots of 3D models directly from the viewer
  - PNG and JPEG format support with configurable quality
  - Automatic filename generation with timestamp
  - Accessible from toolbar and tools panel
  - Download screenshots directly to local device
  - Fixed WebGL renderer configuration to enable screenshot capture (`preserveDrawingBuffer: true`)
- **Billboard Text Labels**: Annotation and measurement text now always faces the camera
  - Text remains readable from any viewing angle
  - No more reversed/mirrored text when viewing from behind
  - Smooth rotation as camera moves around the model
  - Improved user experience for annotations and measurements

### Changed
- Updated app version to 1.8.0
- Enhanced info.xml with new feature descriptions
- Updated English translations for screenshot and billboard features

## [1.7.13] - 2025-01-05

### Fixed
- **CSP Conflicts**: Removed global CSP listener that was breaking other Nextcloud apps (Memories, etc.)
- **File Icons**: Fixed custom file type icons not displaying by copying them to correct location
- **App Compatibility**: CSP modifications now only apply to 3D viewer routes, allowing other apps to function normally

### Changed
- CSP headers now scoped to specific 3D viewer routes instead of globally
- Added automatic icon copying during build process (scripts/copy-icons.mjs)
- Removed `lib/Listener/CspListener.php` (no longer needed)

## [1.7.12] - 2025-01-04

### Fixed
- **Viewer Integration**: Fixed `files()` method not storing files list, causing "No files provided, skipping update" error
- **File Loading**: Fixed `TypeError: Cannot read properties of undefined (reading 'filename')` when opening 3D files
- **Static Assets**: Fixed 500 error when loading app-color.svg due to route conflicts
- **Route Structure**: Changed viewer route from `/{fileId}` to `/f/{fileId}` to prevent conflicts with static assets
- **Axes Positioning**: Axes helper now positioned at bottom center of models, aligned with grid
- **Axes Scaling**: Made axes size dynamic (25% of model's largest dimension, minimum 5 units)
- **Logo Loading**: Fixed app logo path in demo scene to use generateUrl() for correct URL resolution

### Changed
- Enhanced `files()` method in ViewerComponent with fallback logic to create synthetic file from props
- Simplified PageController by removing unnecessary `is_numeric()` checks
- Updated URL structure for better RESTful design: `/apps/threedviewer/f/{fileId}`
- Axes now recreate on model load to ensure proper sizing and positioning

## [1.7.11] - 2025-01-04

### Fixed
- **Dark Theme Support**: Fixed slide-out toolbar panel not responding to theme changes
- **Theme Switching**: Implemented reactive theme binding using Vue computed properties
- **CSS Integration**: Converted base styles to use Nextcloud CSS variables for better theme integration
- **UI Consistency**: Toolbar panel now properly switches between Light, Dark, and Auto themes

### Changed
- Improved maintainability by using Nextcloud's standard color system throughout the toolbar
- Enhanced theme responsiveness with component-level class binding

## [1.7.10] - 2025-11-04

### Fixed
- **Dark Theme Support**: Fixed slide-out toolbar panel not responding to theme changes
- **Theme Switching**: Implemented reactive theme binding using Vue computed properties
- **CSS Integration**: Converted base styles to use Nextcloud CSS variables for better theme integration
- **UI Consistency**: Toolbar panel now properly switches between Light, Dark, and Auto themes

### Changed
- Improved maintainability by using Nextcloud's standard color system throughout the toolbar
- Enhanced theme responsiveness with component-level class binding

## [1.7.9] - 2025-10-28

### Added
- **3D Camera Controller**: New circular controller interface for intuitive 3D model navigation
- **Camera Control Methods**: Advanced camera manipulation including rotation, zoom, and directional nudging
- **View Snapping**: Animated camera transitions to predefined views (Front, Back, Left, Right, Top, Bottom)
- **Controller Persistence**: Save and restore controller position and visibility preferences
- **Smooth Animations**: Eased camera transitions with customizable duration and easing functions
- **Face Labels**: Orientation markers (TOP, BOTTOM, FRONT, BACK, LEFT, RIGHT) on model faces
- **Export Functionality**: Export models to GLB, STL, and OBJ formats
- **Camera Projection Toggle**: Switch between perspective and orthographic views
- **Progressive Texture Loading**: Background texture loading for improved performance
- **Dependency Caching**: IndexedDB caching system for faster multi-file model loading
- **Model Statistics Panel**: Detailed information about loaded models
- **Help Panel**: Comprehensive in-app documentation and controls guide
- **Theme Customization**: Enhanced theme switching with RTL support
- **Performance Overlay**: Visual performance stats display with real-time monitoring
- **KTX2 Texture Support**: GPU texture compression for better performance

## [1.7.7] - 2025-10-11

### Added
- Comprehensive development tooling and configuration
- Jest testing framework for JavaScript unit tests
- Enhanced GitHub Actions workflows with security scanning
- Improved code quality tools (Stylelint, Psalm enhancements)
- Development documentation and contribution guidelines
- Git hooks for automated code quality checks
- VS Code workspace configuration
- Makefile for common development tasks
- App store marketing materials and screenshots

### Changed
- Enhanced package.json with additional scripts and dependencies
- Improved composer.json with security auditing and additional test configurations
- Updated stylelint configuration with comprehensive CSS/SCSS rules
- Enhanced psalm.xml with better static analysis settings
- Updated app metadata for Nextcloud app store publication

### Security
- Added security scanning workflows (CodeQL, npm audit, composer audit)
- Enhanced dependency vulnerability scanning
- Added security advisories configuration

## [1.0.0] - 2024-01-XX

### Added
- Initial release of 3D Viewer Nextcloud app
- Support for multiple 3D file formats (GLB, GLTF, OBJ, STL, PLY, FBX, 3MF, 3DS)
- Dynamic grid system that adapts to model size
- Model comparison functionality with synchronized controls
- Real-time streaming with authentication
- Performance optimizations with code splitting and dynamic imports
- Theme integration respecting Nextcloud light/dark themes
- Accessibility features with ARIA labels and keyboard navigation
- Bundle size monitoring and optimization
- Comprehensive documentation and user guides
- PHPUnit testing for backend components
- Playwright testing for end-to-end scenarios
- Smoke tests for critical functionality

### Technical Features
- Vue.js 2 + Three.js frontend implementation
- Secure file streaming endpoints
- Dynamic loader imports for format-specific code
- DRACO and KTX2/Basis decoder support (with asset copying)
- Abortable model loading with progress feedback
- Camera state persistence and restoration
- Error handling with user-friendly notifications
- Public share support for anonymous access
- MIME type registration and cleanup
- Centralized model file support logic

### API Endpoints
- `GET /apps/threedviewer/file/{fileId}` - Stream authenticated model files
- `GET /apps/threedviewer/file/{fileId}/mtl/{mtlName}` - Stream MTL files for OBJ models
- `GET /apps/threedviewer/public/file/{token}/{fileId}` - Stream public share model files
- `GET /apps/threedviewer/asset/{type}/{filename}` - Serve static assets
- `GET /apps/threedviewer/decoder/{filename}` - Serve decoder files

### Supported Formats
- **Frontend & Backend**: GLB, GLTF, OBJ (+ MTL), STL, PLY, FBX, 3MF, 3DS
- **Compression**: DRACO (geometry), KTX2/Basis (textures)
- **Materials**: Full MTL support for OBJ files with automatic sibling resolution

### Performance
- Bundle size budget enforcement (950KB main, 120KB chunks)
- Dynamic imports for format-specific loaders
- Code splitting for optimal loading
- Abortable loading for large files
- Progress feedback during model loading

### Testing
- PHPUnit unit tests for controllers and services
- Playwright end-to-end tests
- Smoke tests for critical functionality
- Bundle size monitoring
- Abort behavior testing

### Documentation
- Comprehensive README with technical details
- Installation and user guides
- Developer documentation
- API reference
- Troubleshooting guide
- Technical architecture documentation

---

## Version History

### Development Milestones

- **v0.1.0** - Initial prototype with basic GLTF support
- **v0.5.0** - Added multiple format support and streaming
- **v0.8.0** - Performance optimizations and accessibility features
- **v0.9.0** - Public share support and enhanced error handling
- **v1.0.0** - Production-ready release with comprehensive testing

### Breaking Changes

None in v1.0.0 (initial release)

### Migration Notes

For users upgrading from development versions:

1. **Decoder Assets**: Ensure `draco/` and `basis/` directories are present
2. **MIME Types**: Run the repair step to register missing MIME mappings
3. **Browser Compatibility**: Requires modern browser with WebGL 2.0 support
4. **Nextcloud Version**: Requires Nextcloud 30+ for optimal compatibility

---

## Legend

- **Added** for new features
- **Changed** for changes in existing functionality
- **Deprecated** for soon-to-be removed features
- **Removed** for now removed features
- **Fixed** for any bug fixes
- **Security** for vulnerability fixes

## Links

- [GitHub Repository](https://github.com/your-username/3Dviewer-Nextcloud)
- [Nextcloud App Store](https://apps.nextcloud.com/apps/threedviewer)
- [Documentation](docs/)
- [Issue Tracker](https://github.com/your-username/3Dviewer-Nextcloud/issues)
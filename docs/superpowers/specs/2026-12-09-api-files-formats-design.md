# The Files List Endpoint Names Every Model

## Why

`GET /ocs/v2.php/apps/threedviewer/api/files` lists a user's 3D files for clients outside the app. It kept its own list of 12 extensions, written when the viewer opened only those. The viewer now opens more than 30. A USD, STEP, IFC, 3DM, OFF, AMF or G-code model, a scan or a splat was missing from the list.

## What changes

- **The list.** The endpoint takes its extensions from `SupportedFormats::getModelExtensions()`, the list that the Files app's MIME types and thumbnails already use. It leaves out companion files such as an OBJ's MTL, as before.
- **The comparison.** The extension check is strict. No extension in the list looks like a number, so this changes no result today. It keeps the check exact if one ever does.

## Approaches

- **Add the missing extensions to the controller's list.** Rejected: it would drift again with the next format.
- **Use `SupportedFormats` (chosen).** `FormatSyncTest` already keeps that list in step with the frontend's.

## Not changed

The endpoint still walks the user's whole folder tree on each call, and its response shape is the same.

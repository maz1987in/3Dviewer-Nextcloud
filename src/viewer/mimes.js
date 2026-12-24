/**
 * The model types the viewer opens from Files: the Viewer app's handler on Nextcloud 31-35,
 * and the server viewer's on 36 and later.
 */

export const SUPPORTED_MIMES = [
	'model/gltf-binary', // .glb
	'model/gltf+json', // .gltf
	'model/obj', // .obj
	'model/stl', // .stl
	'application/sla', // .stl alternative MIME
	'model/vnd.collada+xml', // .dae
	'model/x.fbx', // .fbx
	'model/3mf', // .3mf
	'application/x-3ds', // .3ds
	'model/ply', // .ply
	'model/x.ply', // .ply alternative MIME
	'model/x3d+xml', // .x3d
	'model/vrml', // .vrml, .wrl
	'text/x-gcode', // .gcode, .gco, .nc, .acode, .g
	'application/x-bgcode', // .bgcode — Prusa's binary G-code
	'application/x-gcode', // .gx, .g3drem, .makerbot, .thing
	'model/off', // .off — Geomview OFF (plain-text mesh)
	'application/x-amf', // .amf — Additive Manufacturing Format
	'model/amf', // .amf alternative MIME
	'model/3dm', // .3dm — Rhinoceros
	'application/dotbim+json', // .bim — dotbim (JSON-based BIM)
	'application/x-step', // .ifc — Industry Foundation Classes (also STEP-based)
	'application/ifc', // .ifc alternative MIME
	'model/step', // .step, .stp — STEP (ISO 10303)
	'application/step', // STEP alternative MIME
	'model/iges', // .iges, .igs — IGES
	'application/iges', // IGES alternative MIME
	'model/brep', // .brep, .brp — OpenCascade native B-Rep
	'application/x-brep', // BREP alternative MIME
	'application/x-fcstd', // .fcstd — FreeCAD document
	'application/x-xyz-pointcloud', // .xyz — point cloud as text
	'application/x-pcd', // .pcd — Point Cloud Library point cloud
	'application/vnd.las', // .las — LiDAR and survey point cloud
	'application/vnd.laszip', // .laz — compressed LiDAR and survey point cloud
	'model/e57', // .e57 — laser scan
	'model/x-gaussian-splat', // .splat — Gaussian splat
	'model/x-spz', // .spz — compressed Gaussian splat
	'model/x-ksplat', // .ksplat — Gaussian splat
	'model/x-sog', // .sog — Gaussian splat in pictures
	'application/dxf', // .dxf — CAD drawing
	'image/vnd.dxf', // .dxf registered MIME
	'application/acad', // .dwg — AutoCAD drawing
	'image/vnd.dwg', // .dwg registered MIME
	'application/x-openscad', // .scad — OpenSCAD design
	'model/vnd.usdz+zip', // .usdz — Universal Scene Description package
	'model/x-usd', // .usd — Universal Scene Description, text or binary
	'model/vnd.usda', // .usda — Universal Scene Description, text
	'model/x-usdc', // .usdc — Universal Scene Description, binary
]

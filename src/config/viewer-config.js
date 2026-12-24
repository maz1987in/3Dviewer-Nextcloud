/**
 * Viewer configuration and settings
 */
import { imagePath as routerImagePath } from '@nextcloud/router'
import { DEFAULT_CAMERA_FOV } from './cameraDefaults.js'
import { LIGHT_LAYOUT } from './lightingPresets.js'

/**
 * Format icon URL. Empty in the thumbnail worker, which loads this module through the
 * loaders but has no page to resolve the app's web root from, and shows no icons.
 *
 * @param {string} app - App id
 * @param {string} file - Image path under the app's img/ directory
 * @return {string} The icon URL
 */
const imagePath = (app, file) => (typeof window === 'undefined' ? '' : routerImagePath(app, file))

/**
 * Default material settings
 */
export const MATERIAL_DEFAULTS = {
	standard: {
		color: 0x888888,
		metalness: 0.1,
		roughness: 0.8,
		side: 'FrontSide',
	},
	basic: {
		color: 0x666666,
		transparent: true,
		opacity: 0.6,
	},
	wireframe: {
		color: 0x00ff00,
		wireframe: true,
		transparent: true,
		opacity: 0.8,
	},
}

/**
 * Geometry settings
 */
export const GEOMETRY_SETTINGS = {
	box: {
		width: 1,
		height: 1,
		depth: 1,
	},
	sphere: {
		radius: 1,
		widthSegments: 32,
		heightSegments: 16,
	},
	plane: {
		width: 1,
		height: 1,
	},
}

/**
 * Camera settings
 */
export const CAMERA_SETTINGS = {
	fov: DEFAULT_CAMERA_FOV,
	near: 0.1,
	far: 1000,
	// Orthographic camera settings
	orthographic: {
		zoom: 1,
		frustumSize: 10, // Controls the viewing volume size
	},
	defaultProjection: 'perspective', // 'perspective' or 'orthographic'
	position: {
		x: 5,
		y: 5,
		z: 5,
	},
	lookAt: {
		x: 0,
		y: 0,
		z: 0,
	},
}

/**
 * Grid settings
 */
/**
 * The ground grid, per theme.
 *
 * A neutral that reads as a rule under the model rather than as part of it. This was
 * `#00ff00` on both themes — a value picked to be unmissable while the grid was being
 * built, declared separately in six places that then drifted apart, including a settings
 * swatch showing `#888888` for a grid that was rendering green.
 *
 * Declared once here and read by everything else, so a change to it is a change to the
 * grid rather than to one of the six.
 */
export const GRID_COLORS = {
	light: '#c8c8c8',
	dark: '#3c3c3c',
}

/**
 * The measurement and annotation markers the viewer draws into the scene.
 *
 * The design system's canvas-chrome accents, in the form a WebGL material and a 2D canvas
 * can use — the HUD's own greens and ambers, not the CSS tokens, which nothing in the
 * scene can read. They are deliberately fixed rather than themed, for the same reason the
 * HUD is: a marker has to stay legible against the model, and the model is not the
 * instance's colour scheme.
 *
 * Before this table there was no table. The measurement line was `#00ff00`, its two end
 * markers `#ffff00`, the annotation dot and its label `#ff0000` — a different saturated
 * primary at each of the nine places that drew something, so a single measurement was two
 * colours and a single annotation clashed with it. See `GRID_COLORS` above, which is the
 * same story with six copies of one value.
 *
 * The two modes differ on purpose: a measurement and an annotation on the same model have
 * to be tellable apart at a glance, which a shared accent would prevent.
 */
export const MARKER_COLORS = {
	measurement: '#5ad471',
	annotation: '#ffc95c',

	/* Labels are drawn on the HUD's surface, so they read as the same chrome as the
	   panel listing them. Opaque here rather than the HUD's 85%: a label sits on the model
	   rather than on the page, and there is nothing behind it worth showing through. */
	labelSurface: '#181818',
	font: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
}

export const GRID_SETTINGS = {
	defaultSize: 10,
	defaultDivisions: 10,
	color: GRID_COLORS.light,
	colorCenterLine: GRID_COLORS.light,
	colorGrid: GRID_COLORS.light,
	opacity: 1.0,
	transparent: false,
	visible: true,
}

/**
 * Axes settings
 */
export const AXES_SETTINGS = {
	size: 2,
	visible: true,
}

/**
 * Performance settings
 */
export const PERFORMANCE_SETTINGS = {
	maxFrameRate: 60,
	targetFrameRate: 30,
	enableShadows: true, // Master toggle for shadows
	enableAntialiasing: true, // Toggle for MSAA
	memoryWarningThreshold: 100 * 1024 * 1024, // 100MB
	maxRetries: 3,
	retryDelay: 1000,
	timeout: 30000, // 30 seconds
}

/**
 * When a large model counts as drawing slowly (useSlowModel.js)
 */
export const PERFORMANCE_SCALING = {
	watchFromFaces: 500_000, // a smaller model is not measured
	minFrameRate: 24, // frames a second; under 30, which a device saving its battery is held to
	settleMs: 1000, // not measured, just after a model is in or its quality changed
	measureMs: 2000,
	minFrames: 6, // however long they take
	suggestionCooldownMs: 5 * 60 * 1000, // avoid spamming suggestions
}

/**
 * Animation settings
 */
export const ANIMATION_SETTINGS = {
	autoRotate: {
		enabled: false,
		speed: 2.0,
	},
	presets: [
		{
			name: 'front',
			position: { x: 0, y: 0, z: 5 },
			target: { x: 0, y: 0, z: 0 },
		},
		{
			name: 'back',
			position: { x: 0, y: 0, z: -5 },
			target: { x: 0, y: 0, z: 0 },
		},
		{
			name: 'left',
			position: { x: -5, y: 0, z: 0 },
			target: { x: 0, y: 0, z: 0 },
		},
		{
			name: 'right',
			position: { x: 5, y: 0, z: 0 },
			target: { x: 0, y: 0, z: 0 },
		},
		{
			name: 'top',
			position: { x: 0, y: 5, z: 0 },
			target: { x: 0, y: 0, z: 0 },
		},
		{
			name: 'bottom',
			position: { x: 0, y: -5, z: 0 },
			target: { x: 0, y: 0, z: 0 },
		},
	],
}

/**
 * Mobile settings
 */
export const MOBILE_SETTINGS = {
	touchSensitivity: 1.0,
	pinchSensitivity: 1.0,
	doubleTapDelay: 300,
	gestureHints: {
		show: true,
		duration: 3000,
	},
}

/**
 * Loading settings
 */
export const LOADING_SETTINGS = {
	showProgress: true,
	showSkeleton: true,
	skeletonCubes: 8,
	progressUpdateInterval: 100,
	estimatedTimeThreshold: 1000,
}

/**
 * Error handling settings
 */
export const ERROR_SETTINGS = {
	showDetails: true,
	showSuggestions: true,
	maxRetries: 3,
	retryDelay: 1000,
	errorDisplayDuration: 5000,
}

/**
 * Theme settings
 */
export const THEME_SETTINGS = {
	mode: 'auto', // 'auto', 'light', 'dark'
	light: {
		background: '#ffffff',
		gridColor: GRID_COLORS.light,
		axesColor: '#ff0000',
		toolbarBg: '#f0f0f0',
		toolbarText: '#333333',
	},
	dark: {
		background: '#1a1a1a',
		gridColor: GRID_COLORS.dark,
		axesColor: '#ff0000',
		toolbarBg: '#2a2a2a',
		toolbarText: '#ffffff',
	},
}

/**
 * Where the browser keeps the theme last chosen in the viewer's tools. It wins over the
 * setting, so choosing a theme in the personal settings takes it away.
 */
export const THEME_CHOICE_KEY = 'threedviewer:theme'

/**
 * Comparison settings
 */
export const COMPARISON_SETTINGS = {
	defaultComparisonColor: 0x007acc,
	indicatorSize: 0.1,
	indicatorOpacity: 0.8,
	sideBySideOffset: 2.0,
	overlayOpacity: 0.5,
}

/**
 * Demo scene settings
 */
export const DEMO_SCENE_CONFIG = {
	enabled: true,
	autoRotate: true,
	objects: [
		{ type: 'torusKnot', color: 0x4287f5, position: [0, 1, 0] },
		{ type: 'sphere', color: 0xff6b6b, position: [-1.5, 0.5, 0] },
		{ type: 'box', color: 0x4ecdc4, position: [1.5, 0.5, 0] },
		{ type: 'cone', color: 0xffe66d, position: [0, 0, -1.5] },
	],
}

/**
 * Cache settings
 */
export const CACHE_SETTINGS = {
	enabled: true,
	expirationDays: 7,
	maxSizeMB: 100, // Maximum total cache size
	maxFileSizeMB: 10, // Maximum individual file size to cache
	autoCleanup: true,
	dbName: '3DViewerCache',
	dbVersion: 1,
}

/**
 * Slicer/export settings
 */
export const SLICER_SETTINGS = {
	passthroughFormats: ['gcode', 'bgcode', 'gco', 'nc', 'g', 'gx', '3mf', 'amf'], // These extensions are sent as-is to slicer
	exportFormat: 'stl', // Default export format for conversion: 'stl', 'obj', or 'ply'
}

/**
 * Thumbnail generation settings.
 * Controls automatic thumbnail capture when viewing 3D models.
 */
export const THUMBNAIL_SETTINGS = {
	enabled: true, // Whether to automatically generate thumbnails
	background: true, // Whether to create thumbnails while browsing Files
	maxFileSizeMB: 50, // Background work skips files larger than this
	timeoutSeconds: 30, // Background work gives up on one file after this long
	folderBudgetMB: 500, // Background work stops for a folder visit after downloading this much
	width: 512, // Thumbnail width in pixels
	height: 512, // Thumbnail height in pixels
	format: 'png', // Image format: 'png' or 'jpeg'
	quality: 0.9, // Quality for jpeg format (0.0 to 1.0)
}

/**
 * Visual sizing settings for measurements and annotations.
 * Values are expressed as percentages of the model's maximum dimension. Near a detail they
 * are held to a size on the screen, in proportion to these (utils/markerScale.js).
 * These act as defaults and can be overridden by per-user preferences.
 */
export const VISUAL_SIZING_SETTINGS = {
	measurement: {
		// Approximate radius of measurement points (e.g. 1.5% of model size)
		pointSizePercent: 1.5,
		// Approximate radius of measurement lines (tube thickness), 0.8% of model size
		lineThicknessPercent: 0.8,
		// Height of the label, as a percentage of model size. Width follows the text.
		labelHeightPercent: 4,
	},
	annotation: {
		// Approximate radius of annotation points, 1.5% of model size
		pointSizePercent: 1.5,
		// Height of the label, as a percentage of model size. Width follows the text.
		labelHeightPercent: 4,
	},
}

/**
 * Progressive loading settings
 */
export const PROGRESSIVE_LOADING_SETTINGS = {
	enabled: true,
	textureBatchSize: 3, // Load 3 textures at a time
	textureDelay: 100, // 100ms delay between batches
	showProgress: true, // Show texture loading indicator
}

export const COMPRESSION_SETTINGS = {
	ktx2Enabled: true, // Enable KTX2 texture compression support
	dracoEnabled: true, // Enable DRACO geometry compression support
	// Decoders are served statically from the app's draco/ and basis/
	// directories; GltfLoader resolves them with generateFilePath().
}

/**
 * File size categories and limits
 */
export const FILE_SIZE_CATEGORIES = {
	small: {
		maxSize: 10 * 1024 * 1024, // 10MB
		description: 'Small files load quickly',
	},
	medium: {
		maxSize: 50 * 1024 * 1024, // 50MB
		description: 'Medium files may take a moment to load',
	},
	large: {
		maxSize: 100 * 1024 * 1024, // 100MB
		description: 'Large files may take longer to load',
	},
	'very-large': {
		maxSize: 500 * 1024 * 1024, // 500MB
		description: 'Very large files may take several minutes to load',
	},
}

/**
 * Supported file formats with metadata
 *
 * This is the SINGLE SOURCE OF TRUTH for all supported 3D model formats.
 * All other format lists (loaders, PHP backend, help text) are derived from this.
 *
 * @typedef {object} FormatMetadata
 * @property {string} name - Display name (uppercase)
 * @property {string} description - Human-readable description
 * @property {string} mimeType - Primary MIME type for backend
 * @property {string[]} features - Capabilities/features of this format
 * @property {boolean} multiFile - Whether format supports external dependencies (MTL, textures, etc.)
 * @property {number} displayOrder - Sort order for UI display
 * @property {string} icon - Path to format-specific icon SVG
 */
export const SUPPORTED_FORMATS = {
	glb: {
		name: 'GLB',
		description: 'Binary glTF format',
		mimeType: 'model/gltf-binary',
		features: ['materials', 'animations', 'compression'],
		multiFile: false,
		displayOrder: 1,
		icon: imagePath('threedviewer', 'filetypes/glb.svg'),
	},
	gltf: {
		name: 'GLTF',
		description: 'JSON-based glTF format',
		mimeType: 'model/gltf+json',
		features: ['materials', 'animations', 'compression'],
		multiFile: true,
		displayOrder: 2,
		icon: imagePath('threedviewer', 'filetypes/gltf.svg'),
	},
	obj: {
		name: 'OBJ',
		description: 'Wavefront OBJ format',
		mimeType: 'model/obj',
		features: ['materials', 'mtl-support'],
		multiFile: true,
		displayOrder: 3,
		icon: imagePath('threedviewer', 'filetypes/obj.svg'),
	},
	stl: {
		name: 'STL',
		description: 'Stereolithography format',
		mimeType: 'model/stl',
		features: ['geometry-only'],
		multiFile: false,
		displayOrder: 5,
		icon: imagePath('threedviewer', 'filetypes/stl.svg'),
	},
	ply: {
		name: 'PLY',
		description: 'Polygon File Format',
		mimeType: 'model/ply',
		features: ['point-clouds', 'colors'],
		multiFile: false,
		displayOrder: 8,
		icon: imagePath('threedviewer', 'filetypes/ply.svg'),
	},
	fbx: {
		name: 'FBX',
		description: 'Autodesk FBX format',
		mimeType: 'application/octet-stream',
		features: ['materials', 'animations', 'bones'],
		multiFile: true,
		displayOrder: 4,
		icon: imagePath('threedviewer', 'filetypes/fbx.svg'),
	},
	'3mf': {
		name: '3MF',
		description: '3D Manufacturing Format',
		mimeType: 'model/3mf',
		features: ['materials', 'colors'],
		multiFile: false,
		displayOrder: 9,
		icon: imagePath('threedviewer', 'filetypes/3mf.svg'),
	},
	'3ds': {
		name: '3DS',
		description: '3D Studio format',
		mimeType: 'application/octet-stream',
		features: ['materials', 'animations'],
		multiFile: true,
		displayOrder: 7,
		icon: imagePath('threedviewer', 'filetypes/3ds.svg'),
	},
	dae: {
		name: 'DAE',
		description: 'Collada format',
		mimeType: 'model/vnd.collada+xml',
		features: ['materials', 'animations', 'bones'],
		multiFile: true,
		displayOrder: 6,
		icon: imagePath('threedviewer', 'filetypes/dae.svg'),
	},
	x3d: {
		name: 'X3D',
		description: 'Extensible 3D format',
		mimeType: 'model/x3d+xml',
		features: ['materials', 'animations'],
		multiFile: true,
		displayOrder: 10,
		icon: imagePath('threedviewer', 'filetypes/x3d.svg'),
	},
	vrml: {
		name: 'VRML',
		description: 'Virtual Reality Modeling Language',
		mimeType: 'model/vrml',
		features: ['materials', 'animations'],
		multiFile: false,
		displayOrder: 11,
		icon: imagePath('threedviewer', 'filetypes/vrml.svg'),
	},
	wrl: {
		name: 'WRL',
		description: 'VRML World (alternative extension)',
		mimeType: 'model/vrml',
		features: ['materials', 'animations'],
		multiFile: false,
		displayOrder: 12,
		icon: imagePath('threedviewer', 'filetypes/wrl.svg'),
	},
	gcode: {
		name: 'G-CODE',
		description: 'G-code toolpath format',
		mimeType: 'text/x-gcode',
		features: ['toolpath', 'layers', 'cnc'],
		multiFile: false,
		displayOrder: 13,
		icon: imagePath('threedviewer', 'filetypes/gcode.svg'),
	},
	bgcode: {
		name: 'BGCODE',
		description: 'Binary G-code (Prusa)',
		mimeType: 'application/x-bgcode',
		features: ['toolpath', 'layers'],
		multiFile: false,
		displayOrder: 13,
		icon: imagePath('threedviewer', 'filetypes/gcode.svg'),
	},
	gco: {
		name: 'GCO',
		description: 'G-code (alternate extension)',
		mimeType: 'text/x-gcode',
		features: ['toolpath', 'layers', 'cnc'],
		multiFile: false,
		displayOrder: 14,
		icon: imagePath('threedviewer', 'filetypes/gco.svg'),
	},
	nc: {
		name: 'NC',
		description: 'CNC G-code',
		mimeType: 'text/x-gcode',
		features: ['toolpath', 'layers', 'cnc'],
		multiFile: false,
		displayOrder: 15,
		icon: imagePath('threedviewer', 'filetypes/nc.svg'),
	},
	acode: {
		name: 'ACODE',
		description: 'AnkerMake G-code',
		mimeType: 'text/x-gcode',
		features: ['toolpath', 'layers', 'cnc'],
		multiFile: false,
		displayOrder: 16,
		icon: imagePath('threedviewer', 'filetypes/acode.svg'),
	},
	gx: {
		name: 'GX',
		description: 'FlashForge GX format',
		mimeType: 'application/x-gcode',
		features: ['toolpath', 'layers'],
		multiFile: false,
		displayOrder: 17,
		icon: imagePath('threedviewer', 'filetypes/gx.svg'),
	},
	g: {
		name: 'G',
		description: 'Generic G-code',
		mimeType: 'text/x-gcode',
		features: ['toolpath', 'layers', 'cnc'],
		multiFile: false,
		displayOrder: 18,
		icon: imagePath('threedviewer', 'filetypes/g.svg'),
	},
	g3drem: {
		name: 'G3DREM',
		description: 'Dremel G-code',
		mimeType: 'application/x-gcode',
		features: ['toolpath', 'layers'],
		multiFile: false,
		displayOrder: 19,
		icon: imagePath('threedviewer', 'filetypes/g3drem.svg'),
	},
	makerbot: {
		name: 'MAKERBOT',
		description: 'MakerBot G-code',
		mimeType: 'application/x-gcode',
		features: ['toolpath', 'layers'],
		multiFile: false,
		displayOrder: 20,
		icon: imagePath('threedviewer', 'filetypes/makerbot.svg'),
	},
	thing: {
		name: 'THING',
		description: 'MakerBot Thing format',
		mimeType: 'application/x-gcode',
		features: ['toolpath', 'layers'],
		multiFile: false,
		displayOrder: 21,
		icon: imagePath('threedviewer', 'filetypes/thing.svg'),
	},
	off: {
		name: 'OFF',
		description: 'Geomview Object File Format',
		mimeType: 'model/off',
		features: ['geometry-only', 'vertex-colors'],
		multiFile: false,
		displayOrder: 22,
		icon: imagePath('threedviewer', 'filetypes/off.svg'),
	},
	amf: {
		name: 'AMF',
		description: 'Additive Manufacturing Format',
		mimeType: 'application/x-amf',
		features: ['materials', 'colors'],
		multiFile: false,
		displayOrder: 23,
		icon: imagePath('threedviewer', 'filetypes/amf.svg'),
	},
	'3dm': {
		name: '3DM',
		description: 'Rhinoceros 3DM',
		mimeType: 'model/3dm',
		features: ['materials', 'nurbs', 'layers'],
		multiFile: false,
		displayOrder: 24,
		icon: imagePath('threedviewer', 'filetypes/3dm.svg'),
	},
	bim: {
		name: 'BIM',
		description: 'dotbim (JSON-based BIM)',
		mimeType: 'application/dotbim+json',
		features: ['materials', 'elements', 'metadata'],
		multiFile: false,
		displayOrder: 25,
		icon: imagePath('threedviewer', 'filetypes/bim.svg'),
	},
	ifc: {
		name: 'IFC',
		description: 'Industry Foundation Classes (BIM)',
		mimeType: 'application/x-step',
		features: ['materials', 'elements', 'metadata', 'bim'],
		multiFile: false,
		displayOrder: 26,
		icon: imagePath('threedviewer', 'filetypes/ifc.svg'),
	},
	step: {
		name: 'STEP',
		description: 'STEP (ISO 10303) CAD format',
		mimeType: 'model/step',
		features: ['cad', 'nurbs', 'assemblies'],
		multiFile: false,
		displayOrder: 27,
		icon: imagePath('threedviewer', 'filetypes/step.svg'),
	},
	stp: {
		name: 'STP',
		description: 'STEP (alternative extension)',
		mimeType: 'model/step',
		features: ['cad', 'nurbs', 'assemblies'],
		multiFile: false,
		displayOrder: 28,
		icon: imagePath('threedviewer', 'filetypes/stp.svg'),
	},
	iges: {
		name: 'IGES',
		description: 'Initial Graphics Exchange Specification',
		mimeType: 'model/iges',
		features: ['cad', 'nurbs'],
		multiFile: false,
		displayOrder: 29,
		icon: imagePath('threedviewer', 'filetypes/iges.svg'),
	},
	igs: {
		name: 'IGS',
		description: 'IGES (alternative extension)',
		mimeType: 'model/iges',
		features: ['cad', 'nurbs'],
		multiFile: false,
		displayOrder: 30,
		icon: imagePath('threedviewer', 'filetypes/igs.svg'),
	},
	brep: {
		name: 'BREP',
		description: 'OpenCascade native B-Rep',
		mimeType: 'model/brep',
		features: ['cad', 'nurbs'],
		multiFile: false,
		displayOrder: 31,
		icon: imagePath('threedviewer', 'filetypes/brep.svg'),
	},
	brp: {
		name: 'BRP',
		description: 'BREP (alternative extension)',
		mimeType: 'model/brep',
		features: ['cad', 'nurbs'],
		multiFile: false,
		displayOrder: 32,
		icon: imagePath('threedviewer', 'filetypes/brp.svg'),
	},
	fcstd: {
		name: 'FCSTD',
		description: 'FreeCAD document',
		mimeType: 'application/x-fcstd',
		features: ['cad', 'assemblies', 'brep'],
		multiFile: false,
		displayOrder: 33,
		icon: imagePath('threedviewer', 'filetypes/fcstd.svg'),
	},
	xyz: {
		name: 'XYZ',
		description: 'Point cloud as text',
		mimeType: 'application/x-xyz-pointcloud',
		features: ['pointcloud'],
		multiFile: false,
		displayOrder: 34,
		icon: imagePath('threedviewer', 'filetypes/xyz.svg'),
	},
	pcd: {
		name: 'PCD',
		description: 'Point Cloud Library point cloud',
		mimeType: 'application/x-pcd',
		features: ['pointcloud'],
		multiFile: false,
		displayOrder: 35,
		icon: imagePath('threedviewer', 'filetypes/pcd.svg'),
	},
	las: {
		name: 'LAS',
		description: 'LiDAR and survey point cloud',
		mimeType: 'application/vnd.las',
		features: ['pointcloud'],
		multiFile: false,
		displayOrder: 36,
		icon: imagePath('threedviewer', 'filetypes/las.svg'),
	},
	laz: {
		name: 'LAZ',
		description: 'Compressed LiDAR and survey point cloud',
		mimeType: 'application/vnd.laszip',
		features: ['pointcloud'],
		multiFile: false,
		displayOrder: 37,
		icon: imagePath('threedviewer', 'filetypes/laz.svg'),
	},
	e57: {
		name: 'E57',
		description: 'Laser scan',
		mimeType: 'model/e57',
		features: ['pointcloud'],
		multiFile: false,
		displayOrder: 38,
		icon: imagePath('threedviewer', 'filetypes/e57.svg'),
	},
	splat: {
		name: 'SPLAT',
		description: 'Gaussian splat',
		mimeType: 'model/x-gaussian-splat',
		features: ['splat'],
		multiFile: false,
		displayOrder: 39,
		icon: imagePath('threedviewer', 'filetypes/splat.svg'),
	},
	spz: {
		name: 'SPZ',
		description: 'Compressed Gaussian splat',
		mimeType: 'model/x-spz',
		features: ['splat'],
		multiFile: false,
		displayOrder: 40,
		icon: imagePath('threedviewer', 'filetypes/spz.svg'),
	},
	ksplat: {
		name: 'KSPLAT',
		description: 'Gaussian splat, as web viewers pack it',
		mimeType: 'model/x-ksplat',
		features: ['splat'],
		multiFile: false,
		displayOrder: 40,
		icon: imagePath('threedviewer', 'filetypes/ksplat.svg'),
	},
	sog: {
		name: 'SOG',
		description: 'Gaussian splat, compressed as pictures',
		mimeType: 'model/x-sog',
		features: ['splat'],
		multiFile: false,
		displayOrder: 40,
		icon: imagePath('threedviewer', 'filetypes/sog.svg'),
	},
	dxf: {
		name: 'DXF',
		description: 'CAD drawing, or a 3D model made of faces and wires',
		mimeType: 'application/dxf',
		features: ['cad', 'layers', 'drawing'],
		multiFile: false,
		displayOrder: 45,
		icon: imagePath('threedviewer', 'filetypes/dxf.svg'),
	},
	dwg: {
		name: 'DWG',
		description: 'AutoCAD drawing, turned into DXF by LibreDWG as it opens',
		mimeType: 'application/acad',
		features: ['cad', 'layers', 'drawing'],
		multiFile: false,
		displayOrder: 45,
		icon: imagePath('threedviewer', 'filetypes/dwg.svg'),
	},
	scad: {
		name: 'OpenSCAD',
		description: 'OpenSCAD design, drawn from its source, with its settings to change',
		mimeType: 'application/x-openscad',
		features: ['cad', 'parametric'],
		multiFile: true,
		displayOrder: 46,
		icon: imagePath('threedviewer', 'filetypes/scad.svg'),
	},
	usdz: {
		name: 'USDZ',
		description: 'Universal Scene Description package',
		mimeType: 'model/vnd.usdz+zip',
		features: ['materials', 'textures', 'animations'],
		multiFile: false,
		displayOrder: 41,
		icon: imagePath('threedviewer', 'filetypes/usdz.svg'),
	},
	usd: {
		name: 'USD',
		description: 'Universal Scene Description, text or binary, with the layers and textures it names',
		mimeType: 'model/x-usd',
		features: ['materials', 'textures', 'animations'],
		multiFile: true,
		displayOrder: 42,
		icon: imagePath('threedviewer', 'filetypes/usd.svg'),
	},
	usda: {
		name: 'USDA',
		description: 'Universal Scene Description, text, with the layers and textures it names',
		mimeType: 'model/vnd.usda',
		features: ['materials', 'textures', 'animations'],
		multiFile: true,
		displayOrder: 43,
		icon: imagePath('threedviewer', 'filetypes/usda.svg'),
	},
	usdc: {
		name: 'USDC',
		description: 'Universal Scene Description, binary, with the layers and textures it names',
		mimeType: 'model/x-usdc',
		features: ['materials', 'textures', 'animations'],
		multiFile: true,
		displayOrder: 44,
		icon: imagePath('threedviewer', 'filetypes/usdc.svg'),
	},
}

/**
 * Array of all supported model file extensions
 * Derived from SUPPORTED_FORMATS
 */
export const MODEL_EXTENSIONS = Object.keys(SUPPORTED_FORMATS)

/**
 * Array of formats that support multi-file loading (with dependencies)
 * Derived from SUPPORTED_FORMATS
 */
export const MULTI_FILE_FORMATS = Object.entries(SUPPORTED_FORMATS)
	.filter(([_, meta]) => meta.multiFile)
	.map(([ext]) => ext)

/**
 * Comma-separated list of format names for display in UI
 * Example: "GLB, GLTF, OBJ, FBX, STL, DAE, 3DS, PLY, 3MF, X3D, VRML, WRL"
 * Sorted by displayOrder
 */
export const FORMATS_DISPLAY_LIST = Object.entries(SUPPORTED_FORMATS)
	.sort(([, a], [, b]) => a.displayOrder - b.displayOrder)
	.map(([_, meta]) => meta.name)
	.join(', ')

/**
 * Get configuration value with fallback
 * @param {object} config - Configuration object
 * @param {string} path - Dot-separated path to value
 * @param {*} defaultValue - Default value if not found
 * @return {*} Configuration value
 */
export function getConfigValue(config, path, defaultValue = null) {
	const keys = path.split('.')
	let current = config

	for (const key of keys) {
		if (current && typeof current === 'object' && key in current) {
			current = current[key]
		} else {
			return defaultValue
		}
	}

	return current
}

/**
 * Merge configuration objects
 * @param {object} base - Base configuration
 * @param {object} override - Override configuration
 * @return {object} Merged configuration
 */
export function mergeConfig(base, override) {
	const result = { ...base }

	for (const key in override) {
		if (override[key] && typeof override[key] === 'object' && !Array.isArray(override[key])) {
			result[key] = mergeConfig(base[key] || {}, override[key])
		} else {
			result[key] = override[key]
		}
	}

	return result
}

/**
 * Get environment-specific configuration
 * @param {string} environment - Environment name (development, production)
 * @return {object} Environment-specific configuration
 */
export function getEnvironmentConfig(environment = 'production') {
	const baseConfig = {
		material: MATERIAL_DEFAULTS,
		geometry: GEOMETRY_SETTINGS,
		camera: CAMERA_SETTINGS,
		grid: GRID_SETTINGS,
		axes: AXES_SETTINGS,
		performance: PERFORMANCE_SETTINGS,
		animation: ANIMATION_SETTINGS,
		mobile: MOBILE_SETTINGS,
		loading: LOADING_SETTINGS,
		error: ERROR_SETTINGS,
		theme: THEME_SETTINGS,
	}

	const environmentConfigs = {
		development: {
			performance: {
				...PERFORMANCE_SETTINGS,
				maxFrameRate: 30,
				targetFrameRate: 15,
			},
			error: {
				...ERROR_SETTINGS,
				showDetails: true,
				showSuggestions: true,
			},
		},
		production: {
			performance: {
				...PERFORMANCE_SETTINGS,
				maxFrameRate: 60,
				targetFrameRate: 30,
			},
			error: {
				...ERROR_SETTINGS,
				showDetails: false,
				showSuggestions: true,
			},
		},
	}

	return mergeConfig(baseConfig, environmentConfigs[environment] || {})
}

/**
 * Circular controller settings
 */
export const CONTROLLER_SETTINGS = {
	defaultVisible: true,
	defaultPosition: { x: 20, y: 80 }, // offset from top-left
	// Split console layout: a steering annulus with the button rail attached beside it,
	// rather than buttons docked on the ring they would otherwise be steering.
	size: {
		desktop: 150, // diameter of the steering ring
		mobile: 126,
	},
	// Width the two-column rail adds beside the ring, including the gap.
	railWidth: {
		desktop: 87,
		mobile: 105,
	},
	cubeSize: {
		desktop: 78, // cube viewport in the middle of the annulus
		mobile: 66,
	},
	arrowNudgeAmount: 0.1, // radians
	zoomStep: 0.1,
	panSpeed: {
		base: 1.0, // Base pan speed multiplier (increased for faster panning)
		min: 0.5, // Minimum pan speed (for close views)
		max: 15.0, // Maximum pan speed (for far views)
		cameraDistanceFactor: 0.015, // Factor to multiply camera distance by for pan speed (increased for more responsiveness)
	},
	animationDuration: 800, // ms for snap-to-view
	persistPosition: true,
	persistVisibility: true,
}

/**
 * Lighting configuration
 */
export const LIGHTING_SETTINGS = {
	ambient: {
		color: LIGHT_LAYOUT.ambientColor,
		intensity: 2.0,
	},
	directional: {
		color: LIGHT_LAYOUT.directionalColor,
		intensity: 1.0,
		position: { x: 10, y: 10, z: 5 },
		castShadow: true,
		shadowMapSize: 2048,
		shadowCameraNear: 0.5,
		shadowCameraFar: 50,
		shadowCameraLeft: -10,
		shadowCameraRight: 10,
		shadowCameraTop: 10,
		shadowCameraBottom: -10,
	},
	point: {
		enabled: true,
		color: LIGHT_LAYOUT.pointColor,
		intensity: 0.5,
		distance: LIGHT_LAYOUT.pointDistance,
		position: { ...LIGHT_LAYOUT.pointPosition },
	},
	hemisphere: {
		enabled: false,
		skyColor: 0x87CEEB,
		groundColor: 0x362D1D,
		intensity: 0.3,
	},
}

/**
 * Measurement settings
 * Unit conversion factors (1 Three.js unit = ? real units)
 */
export const MEASUREMENT_SETTINGS = {
	// The unit shown before a model is open. Once one is, the panels start in the model's
	// own unit (utils/sourceUnits.js, defaultDisplayUnit) until the user picks one.
	defaultUnit: 'millimeters',
	unitScales: {
		millimeters: { factor: 1, suffix: 'mm', label: 'Millimeters' },
		centimeters: { factor: 10, suffix: 'cm', label: 'Centimeters' },
		meters: { factor: 1000, suffix: 'm', label: 'Meters' },
		inches: { factor: 25.4, suffix: 'in', label: 'Inches' },
		feet: { factor: 304.8, suffix: 'ft', label: 'Feet' },
		// The file's own numbers, unconverted: whatever unit the model came in, with any
		// rescale of the viewer's undone
		units: { factor: 1, suffix: 'units', label: 'Generic Units', fileUnits: true },
	},
	markerSize: 0.05,
	lineWidth: 2,
	textSize: 0.1,
}

/**
 * Interaction settings
 * Timing, thresholds, and sensitivity values for user interactions
 */
export const INTERACTION_SETTINGS = {
	doubleClickDelay: 300, // ms
	dragThreshold: 5, // pixels
	cubeDragSensitivity: 0.005,
	rotationSensitivity: 0.02,
	panSensitivity: 0.3,
	panSpeed: 1.0, // OrbitControls pan speed
	zoomSensitivity: 0.1,
	zoomSpeed: 1.0, // OrbitControls zoom speed
	zoomInterval: 100, // ms for continuous zoom
	dampingFactor: 0.05, // OrbitControls damping factor
	enableDamping: true, // Enable smooth movement by default
	movementInterval: 16, // ms for continuous movement (~60fps)
}

/**
 * UI timing settings
 * Delays, throttles, and duration values for UI elements
 */
export const UI_TIMING = {
	fpsEmitThrottle: 500, // ms between FPS updates
	overlayPositionDelay: 200, // ms delay for overlay positioning
	debounceDelay: 100, // ms for debounced actions
	gestureHintDuration: 3000, // ms to show gesture hints
	errorDisplayDuration: 5000, // ms to display errors
	toastDefaultTimeout: 5000, // ms for toast notifications
}

/**
 * Grid dynamic sizing configuration
 * Determines grid size and divisions based on model dimensions
 */
export const GRID_DYNAMIC_SIZING = {
	smallModelThreshold: 5,
	smallGridSize: 10,
	smallGridDivisions: 10,
	mediumModelThreshold: 20,
	mediumGridSize: 20,
	mediumGridDivisions: 20,
	largeModelThreshold: 100,
	largeGridSize: 100,
	largeGridDivisions: 25,
	veryLargeModelThreshold: 500,
	veryLargeGridSize: 500,
	veryLargeGridDivisions: 50,
	groundOffset: -0.1, // Offset below model bottom
}

/**
 * Performance detection settings
 * Thresholds and scoring for automatic performance mode detection
 */
export const PERFORMANCE_DETECTION = {
	browserCapabilityScores: {
		webgl2Bonus: 20,
		largeTextureBonus: 15,
		veryLargeTextureBonus: 10,
		highDPIBonus: 15,
		memory8GBBonus: 20,
		memory4GBBonus: 10,
		cpu8CoreBonus: 15,
		cpu4CoreBonus: 10,
		cpu2CoreBonus: 5,
		mobilePenalty: -20,
	},
	modeThresholds: {
		highMode: 55,
		balancedMode: 40,
		lowMode: 25,
	},
	qualityLevels: {
		low: { pixelRatio: 0.75, shadows: false, antialias: false },
		balanced: { pixelRatio: 1.0, shadows: true, antialias: true },
		high: { pixelRatio: 1.5, shadows: true, antialias: true },
		ultra: { pixelRatio: 2.0, shadows: true, antialias: true },
	},
}

/**
 * Texture and canvas settings
 */
export const TEXTURE_SETTINGS = {
	cubeTextureSize: 256,
	maxTextureSize: 4096,
	anisotropy: 4,
	generateMipmaps: true,
}

/**
 * Texture optimization settings
 * quality: 'original' | 'high' (4096) | 'medium' (2048) | 'low' (1024)
 */
export const TEXTURE_OPTIMIZATION_SETTINGS = {
	quality: 'original',
}

/**
 * The numbers a user may choose in the personal settings, and from where to where. The
 * settings page and the viewer share it: a number the viewer cannot use, such as the
 * empty field of view an emptied box used to save, showed nothing for every model.
 * In this file, which both load already: one of its own is one more file for every page.
 */
export const SETTING_RANGES = Object.freeze({
	'thumbnails.maxFileSizeMB': [1, 2048],
	'thumbnails.timeoutSeconds': [5, 300],
	'thumbnails.folderBudgetMB': [50, 10000],
	'camera.fov': [30, 120],
	'grid.opacity': [0, 1],
	'performance.maxFrameRate': [15, 120],
	'interaction.zoomSpeed': [0.1, 5],
	'interaction.panSpeed': [0.1, 5],
	'animation.autoRotate.speed': [0.1, 10],
	'cache.maxSizeMB': [10, 1000],
	'cache.maxFileSizeMB': [1, 100],
	'cache.expirationDays': [1, 90],
	'lighting.ambient.intensity': [0, 5],
	'lighting.directional.intensity': [0, 5],
	'visualSizing.measurement.pointSizePercent': [0.5, 5],
	'visualSizing.measurement.lineThicknessPercent': [0.2, 3],
	'visualSizing.measurement.labelHeightPercent': [1, 10],
	'visualSizing.annotation.pointSizePercent': [0.5, 5],
	'visualSizing.annotation.labelHeightPercent': [1, 10],
})

/**
 * @param {string} key - A setting's path, such as `camera.fov`
 * @param {number} value - The number chosen for it
 * @return {number} The number, or the nearest one its range has
 */
export function withinRange(key, value) {
	const [min, max] = SETTING_RANGES[key] ?? [-Infinity, Infinity]
	return Math.min(max, Math.max(min, value))
}

/**
 * Saved settings without what cannot be used, so the default stands in for it: a value
 * that is not there, and a group left with none, which PHP sends as an empty list. A
 * number out of its range is brought into it.
 *
 * @param {object} settings - As saved, or as set on the page
 * @param {string} [path] - Where in the settings it is
 * @return {object} A copy to use
 */
export function usableSettings(settings, path = '') {
	const usable = {}
	for (const [name, value] of Object.entries(settings)) {
		const key = path + name
		if (value === null || value === undefined || Number.isNaN(value)) {
			continue
		}
		if (key in SETTING_RANGES) {
			if (typeof value === 'number') {
				usable[name] = withinRange(key, value)
			}
		} else if (Array.isArray(value) ? value.length === 0 && isGroup(key) : typeof value === 'object') {
			const group = Array.isArray(value) ? {} : usableSettings(value, `${key}.`)
			if (Object.keys(group).length > 0) {
				usable[name] = group
			}
		} else {
			usable[name] = value
		}
	}
	return usable
}

/**
 * @param {string} key - A setting's path
 * @return {boolean} Whether settings are kept under it, rather than a value of its own
 */
function isGroup(key) {
	return Object.keys(SETTING_RANGES).some((setting) => setting.startsWith(`${key}.`))
}

/**
 * Main viewer configuration object
 */
export const VIEWER_CONFIG = {
	materials: MATERIAL_DEFAULTS,
	geometry: GEOMETRY_SETTINGS,
	camera: CAMERA_SETTINGS,
	grid: GRID_SETTINGS,
	axes: AXES_SETTINGS,
	// Per-feature visual sizing configuration (can be overridden by per-user settings)
	visualSizing: VISUAL_SIZING_SETTINGS,
	performance: PERFORMANCE_SETTINGS,
	animation: ANIMATION_SETTINGS,
	mobile: MOBILE_SETTINGS,
	loading: LOADING_SETTINGS,
	error: ERROR_SETTINGS,
	theme: THEME_SETTINGS,
	comparison: COMPARISON_SETTINGS,
	demoScene: DEMO_SCENE_CONFIG,
	cache: CACHE_SETTINGS,
	progressiveLoading: PROGRESSIVE_LOADING_SETTINGS,
	compression: COMPRESSION_SETTINGS,
	fileSizeCategories: FILE_SIZE_CATEGORIES,
	supportedFormats: SUPPORTED_FORMATS,
	controller: CONTROLLER_SETTINGS,
	performanceScaling: PERFORMANCE_SCALING,
	limits: {
		maxFileSize: 500 * 1024 * 1024, // 500 MB
		maxRetries: 3,
		retryDelayMs: 1000,
		loaderTimeoutMs: 30000,
	},
	// New consolidated sections
	lighting: LIGHTING_SETTINGS,
	measurement: MEASUREMENT_SETTINGS,
	interaction: INTERACTION_SETTINGS,
	uiTiming: UI_TIMING,
	gridDynamicSizing: GRID_DYNAMIC_SIZING,
	performanceDetection: PERFORMANCE_DETECTION,
	texture: TEXTURE_SETTINGS,
	textureOptimization: TEXTURE_OPTIMIZATION_SETTINGS,
	// Derived from SUPPORTED_FORMATS - no need to maintain separately
	supportedExtensions: MODEL_EXTENSIONS,
	multiFileFormats: MULTI_FILE_FORMATS,
}

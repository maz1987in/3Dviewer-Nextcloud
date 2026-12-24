// Loader registry maps file extension to async load handler factory.
// Each loader module exports a default async function (arrayBuffer, context) returning { object3D }
// context: { THREE, scene, renderer, applyWireframe(enabled), ensurePlaceholderRemoved(), hasDraco, hasKtx2, wireframe }

import { logger } from '../utils/logger.js'

const loaders = {
	gltf: () => import('./types/gltf.js'),
	glb: () => import('./types/gltf.js'),
	stl: () => import('./types/stl.js'),
	ply: () => import('./types/ply.js'),
	obj: () => import('./types/obj.js'),
	fbx: () => import('./types/fbx.js'),
	'3mf': () => import('./types/threeMF.js'),
	'3ds': () => import('./types/threeDS.js'),
	dae: () => import('./types/dae.js'),
	x3d: () => import('./types/x3d.js'),
	vrml: () => import('./types/vrml.js'),
	wrl: () => import('./types/vrml.js'), // VRML files can have .wrl extension
	gcode: () => import('./types/gcode.js'),
	bgcode: () => import('./types/gcode.js'), // Prusa's binary G-code
	gco: () => import('./types/gcode.js'), // Alternative G-code extension
	nc: () => import('./types/gcode.js'), // CNC G-code extension
	acode: () => import('./types/gcode.js'), // AnkerMake G-code extension
	gx: () => import('./types/gcode.js'), // FlashForge G-code
	g: () => import('./types/gcode.js'), // Generic G-code
	g3drem: () => import('./types/gcode.js'), // Dremel G-code
	makerbot: () => import('./types/gcode.js'), // Makerbot G-code
	thing: () => import('./types/gcode.js'), // Makerbot Thing format
	off: () => import('./types/off.js'),
	amf: () => import('./types/amf.js'),
	'3dm': () => import('./types/threeDM.js'),
	bim: () => import('./types/dotbim.js'),
	ifc: () => import('./types/ifc.js'),
	step: () => import('./types/step.js'),
	stp: () => import('./types/step.js'), // STEP alternative extension
	iges: () => import('./types/iges.js'),
	igs: () => import('./types/iges.js'), // IGES alternative extension
	brep: () => import('./types/brep.js'),
	brp: () => import('./types/brep.js'), // BREP alternative extension
	fcstd: () => import('./types/fcstd.js'),
	xyz: () => import('./types/xyz.js'),
	pcd: () => import('./types/pcd.js'),
	las: () => import('./types/las.js'),
	laz: () => import('./types/las.js'),
	e57: () => import('./types/e57.js'),
	splat: () => import('./types/splat.js'),
	spz: () => import('./types/spz.js'),
	ksplat: () => import('./types/ksplat.js'),
	sog: () => import('./types/sog.js'),
	dxf: () => import('./types/dxf.js'),
	dwg: () => import('./types/dwg.js'),
	scad: () => import('./types/scad.js'),
	usdz: () => import('./types/usdz.js'),
	usd: () => import('./types/usd.js'),
	usda: () => import('./types/usd.js'),
	usdc: () => import('./types/usd.js'),
}

export async function loadModelByExtension(ext, arrayBuffer, context) {
	logger.info('LoaderRegistry', 'loading extension:', ext)
	const importer = loaders[ext]
	if (importer) {
		try {
			const mod = await importer()
			const LoaderClass = mod.default || Object.values(mod).find(e => typeof e === 'function' && e.prototype?.loadModel)

			if (LoaderClass && typeof LoaderClass === 'function' && LoaderClass.prototype.loadModel) {
				const loaderInstance = new LoaderClass()
				return loaderInstance.loadModel(arrayBuffer, context)
			}
		} catch (e) {
			logger.error('LoaderRegistry', 'error loading model', e)
			return Promise.reject(e)
		}
	}
	return Promise.reject(new Error(`No loader found for extension ${ext}`))
}

export function isSupportedExtension(ext) {
	return !!loaders[(ext || '').toLowerCase()]
}

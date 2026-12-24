/**
 * An FBX with textures beside it, as programs that export one write it: a Texture node on
 * a material's property, joined to a Video node that names the picture. Used by the Jest
 * tests, and by the browser ones, which are where a picture is decoded.
 */

const QUADS = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]

/**
 * @typedef {object} FbxCube
 * @property {string} name - Of the cube and its material
 * @property {number[]} color - The material's DiffuseColor, 0 to 1
 * @property {Record<string, string>} [textures] - The picture's name, by the property it is on
 * @property {Record<string, string>} [embedded] - What the file itself holds of a picture, in base64, by its name
 * @property {string} [shading] - The material's ShadingModel, "phong" by default
 */

/**
 * @param {FbxCube[]} cubes - One unit cube each, in a row along x with a gap between
 * @return {string} An ASCII FBX 7.4 document
 */
export function texturedFbx(cubes) {
	const objects = []
	const connections = []
	cubes.forEach(({ name, color, textures = {}, embedded = {}, shading = 'phong' }, at) => {
		const id = (at + 1) * 1000
		const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
			.flatMap(([x, y, z]) => [x + at * 1.5, y, z])
		// A face's last corner is written as its complement
		const faces = QUADS.flatMap(([a, b, c, d]) => [a, b, c, -d - 1])
		const uvs = QUADS.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 1])
		objects.push(`	Geometry: ${id}, "Geometry::${name}", "Mesh" {
		Vertices: *${corners.length} {
			a: ${corners.join(',')}
		}
		PolygonVertexIndex: *${faces.length} {
			a: ${faces.join(',')}
		}
		GeometryVersion: 124
		LayerElementUV: 0 {
			Version: 101
			Name: "UVMap"
			MappingInformationType: "ByPolygonVertex"
			ReferenceInformationType: "Direct"
			UV: *${uvs.length} {
				a: ${uvs.join(',')}
			}
		}
	}
	Model: ${id + 1}, "Model::${name}", "Mesh" {
		Version: 232
	}
	Material: ${id + 2}, "Material::${name}", "" {
		Version: 102
		ShadingModel: "${shading}"
		Properties70:  {
			P: "DiffuseColor", "Color", "", "A",${color.join(',')}
		}
	}`)
		connections.push(`	C: "OO",${id + 1},0`, `	C: "OO",${id},${id + 1}`, `	C: "OO",${id + 2},${id + 1}`)
		Object.entries(textures).forEach(([property, file], n) => {
			const texture = id + 10 + n * 2
			objects.push(`	Texture: ${texture}, "Texture::${property}", "" {
		Type: "TextureVideoClip"
		FileName: "C:\\work\\${file}"
		RelativeFilename: "${file}"
	}
	Video: ${texture + 1}, "Video::${property}", "Clip" {
		Type: "Clip"
		Filename: "C:\\work\\${file}"
		RelativeFilename: "${file}"${file in embedded ? `\n		Content: ,\n			"${embedded[file]}"` : ''}
	}`)
			connections.push(`	C: "OP",${texture},${id + 2}, "${property}"`, `	C: "OO",${texture + 1},${texture}`)
		})
	})
	return `; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXHeaderVersion: 1003
	FBXVersion: 7400
}
GlobalSettings:  {
	Version: 1000
	Properties70:  {
		P: "UpAxis", "int", "Integer", "",1
	}
}
Objects:  {
${objects.join('\n')}
}
Connections:  {
${connections.join('\n')}
}
`
}

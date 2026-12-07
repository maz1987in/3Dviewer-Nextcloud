"""
Writes tests/fixtures/usd-assembly/ with OpenUSD itself (pip install usd-core): a loose USD
scene as Blender, Houdini or Pixar's samples save one, a root layer that references a layer
per part, with a texture in a folder of its own.

    usd-assembly/
      assembly.usda         root, text, centimetres (metersPerUnit 0.01), Y-up
      parts/bolt.usdc       binary; Shaft, 2 x 10 x 2 cm, textured with ../textures/checker.png
      parts/nut.usda        text; Body, 4 x 2 x 4 cm, plain red
      textures/checker.png  tests/fixtures/checker.png
      crate.usdc            binary, alone, as Blender exports one: Box, 4 x 4 x 4 cm,
                            textured with textures/checker.png beside it

/Assembly/Bolt references @./parts/bolt.usdc@ and stands on y = 0; /Assembly/Nut references
@parts/nut.usda@ and is moved 20 cm along x. The root also names a sub-layer,
@./unused.usda@, which is not there: three's composer does not read sub-layers, so it is
never fetched.

Run: python3 scripts/make-usd-fixture.py
See tests/fixtures/usd-assembly.info.txt.
"""

import os
import shutil

from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, Vt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIXTURES = os.path.join(ROOT, 'tests', 'fixtures')
OUT = os.path.join(FIXTURES, 'usd-assembly')


def box(stage, path, size):
    """A box mesh of size (x, y, z) standing on y = 0, centred on the y axis."""
    x, y, z = size[0] / 2, size[1], size[2] / 2
    points = [
        (-x, 0, -z), (x, 0, -z), (x, 0, z), (-x, 0, z),
        (-x, y, -z), (x, y, -z), (x, y, z), (-x, y, z),
    ]
    faces = [
        (0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1),
        (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
    ]
    mesh = UsdGeom.Mesh.Define(stage, path)
    mesh.CreatePointsAttr([Gf.Vec3f(*p) for p in points])
    mesh.CreateFaceVertexCountsAttr([4] * len(faces))
    mesh.CreateFaceVertexIndicesAttr([i for face in faces for i in face])
    mesh.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
    uv = UsdGeom.PrimvarsAPI(mesh).CreatePrimvar('st', Sdf.ValueTypeNames.TexCoord2fArray, UsdGeom.Tokens.faceVarying)
    uv.Set(Vt.Vec2fArray([Gf.Vec2f(*c) for _ in faces for c in ((0, 0), (1, 0), (1, 1), (0, 1))]))
    return mesh


def material(stage, path, texture=None, colour=None):
    """A UsdPreviewSurface, textured or of one colour."""
    mat = UsdShade.Material.Define(stage, path)
    surface = UsdShade.Shader.Define(stage, path + '/Surface')
    surface.CreateIdAttr('UsdPreviewSurface')
    surface.CreateInput('roughness', Sdf.ValueTypeNames.Float).Set(0.8)
    if texture:
        reader = UsdShade.Shader.Define(stage, path + '/UV')
        reader.CreateIdAttr('UsdPrimvarReader_float2')
        reader.CreateInput('varname', Sdf.ValueTypeNames.Token).Set('st')
        image = UsdShade.Shader.Define(stage, path + '/Image')
        image.CreateIdAttr('UsdUVTexture')
        image.CreateInput('file', Sdf.ValueTypeNames.Asset).Set(texture)
        image.CreateInput('st', Sdf.ValueTypeNames.Float2).ConnectToSource(reader.ConnectableAPI(), 'result')
        image.CreateOutput('rgb', Sdf.ValueTypeNames.Float3)
        surface.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).ConnectToSource(image.ConnectableAPI(), 'rgb')
    else:
        surface.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(*colour))
    mat.CreateSurfaceOutput().ConnectToSource(surface.ConnectableAPI(), 'surface')
    return mat


def part(path, prim, child, size, **look):
    """A layer of one part: /prim/child, a box, with its material."""
    stage = Usd.Stage.CreateNew(path)
    UsdGeom.SetStageMetersPerUnit(stage, 0.01)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    root = UsdGeom.Xform.Define(stage, '/' + prim)
    stage.SetDefaultPrim(root.GetPrim())
    mesh = box(stage, '/%s/%s' % (prim, child), size)
    UsdShade.MaterialBindingAPI.Apply(mesh.GetPrim()).Bind(material(stage, '/%s/Look' % prim, **look))
    stage.GetRootLayer().Save()


def main():
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, 'parts'))
    os.makedirs(os.path.join(OUT, 'textures'))
    shutil.copy(os.path.join(FIXTURES, 'checker.png'), os.path.join(OUT, 'textures', 'checker.png'))

    part(os.path.join(OUT, 'parts', 'bolt.usdc'), 'Bolt', 'Shaft', (2, 10, 2), texture='../textures/checker.png')
    part(os.path.join(OUT, 'parts', 'nut.usda'), 'Nut', 'Body', (4, 2, 4), colour=(0.8, 0.1, 0.1))
    part(os.path.join(OUT, 'crate.usdc'), 'Crate', 'Box', (4, 4, 4), texture='textures/checker.png')

    stage = Usd.Stage.CreateNew(os.path.join(OUT, 'assembly.usda'))
    UsdGeom.SetStageMetersPerUnit(stage, 0.01)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    stage.GetRootLayer().subLayerPaths.append('./unused.usda')
    root = UsdGeom.Xform.Define(stage, '/Assembly')
    stage.SetDefaultPrim(root.GetPrim())
    UsdGeom.Xform.Define(stage, '/Assembly/Bolt').GetPrim().GetReferences().AddReference('./parts/bolt.usdc')
    nut = UsdGeom.Xform.Define(stage, '/Assembly/Nut')
    nut.GetPrim().GetReferences().AddReference('parts/nut.usda')
    nut.AddTranslateOp().Set(Gf.Vec3d(20, 0, 0))
    stage.GetRootLayer().Save()

    for folder, _, names in os.walk(OUT):
        for name in sorted(names):
            path = os.path.join(folder, name)
            print('wrote', os.path.relpath(path, FIXTURES), os.path.getsize(path), 'bytes')


if __name__ == '__main__':
    main()

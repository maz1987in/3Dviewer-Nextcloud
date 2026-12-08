"""
Writes tests/fixtures/box-cm.usdz with OpenUSD itself (pip install usd-core), the way a
phone or Blender writes a USDZ: a binary (USDC) root layer packaged with its texture.

The stage is in centimetres (metersPerUnit 0.01) and Z-up. Under /Box are two meshes:
- Base, 10 x 10 x 4 cm, textured with tests/fixtures/checker.png
- Lid, 10 x 10 x 1 cm on top of it, plain red, rising 2 cm over frames 0 to 24

Run: python3 scripts/make-usdz-fixture.py
See tests/fixtures/box-cm.usdz.info.txt.
"""

import os
import shutil
import tempfile

from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, UsdUtils, Vt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIXTURES = os.path.join(ROOT, 'tests', 'fixtures')


def box(stage, path, size, bottom):
    """A box mesh of size (x, y, z) standing on z = bottom, centred on the z axis."""
    x, y, z = size[0] / 2, size[1] / 2, size[2]
    points = [
        (-x, -y, bottom), (x, -y, bottom), (x, y, bottom), (-x, y, bottom),
        (-x, -y, bottom + z), (x, -y, bottom + z), (x, y, bottom + z), (-x, y, bottom + z),
    ]
    faces = [
        (0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
        (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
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


def main():
    work = tempfile.mkdtemp()
    try:
        shutil.copy(os.path.join(FIXTURES, 'checker.png'), os.path.join(work, 'checker.png'))
        layer = os.path.join(work, 'box-cm.usdc')
        stage = Usd.Stage.CreateNew(layer)
        UsdGeom.SetStageMetersPerUnit(stage, 0.01)
        UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
        stage.SetStartTimeCode(0)
        stage.SetEndTimeCode(24)
        stage.SetTimeCodesPerSecond(24)

        root = UsdGeom.Xform.Define(stage, '/Box')
        stage.SetDefaultPrim(root.GetPrim())

        base = box(stage, '/Box/Base', (10, 10, 4), 0)
        UsdShade.MaterialBindingAPI.Apply(base.GetPrim()).Bind(material(stage, '/Box/Materials/Checker', texture='checker.png'))

        lid = box(stage, '/Box/Lid', (10, 10, 1), 0)
        UsdShade.MaterialBindingAPI.Apply(lid.GetPrim()).Bind(material(stage, '/Box/Materials/Red', colour=(0.8, 0.1, 0.1)))
        lift = lid.AddTranslateOp()
        lift.Set(Gf.Vec3d(0, 0, 4), 0)
        lift.Set(Gf.Vec3d(0, 0, 6), 24)

        stage.GetRootLayer().Save()
        out = os.path.join(FIXTURES, 'box-cm.usdz')
        if os.path.exists(out):
            os.remove(out)
        if not UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(layer), out):
            raise SystemExit('could not package ' + out)
        print('wrote', out, os.path.getsize(out), 'bytes')
    finally:
        shutil.rmtree(work)


if __name__ == '__main__':
    main()

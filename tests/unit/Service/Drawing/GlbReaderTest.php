<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\GlbReader;
use OCA\ThreeDViewer\Service\Drawing\GlbTextures;
use OCA\ThreeDViewer\Service\Drawing\MeshRenderer;
use OCA\ThreeDViewer\Service\Drawing\Sampler;
use OCA\ThreeDViewer\Service\Drawing\TextureMap;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * A GLB in plain colours or with textures. The colours expected are those of the browser's
 * thumbnail of the same cube.
 */
class GlbReaderTest extends DrawingTestCase
{
    private const ORANGE = ['pbrMetallicRoughness' => ['baseColorFactor' => [1, 0.25, 0, 1], 'metallicFactor' => 0.5, 'roughnessFactor' => 0.5]];

    /**
     * @param array<string, mixed> $changes What to replace in the description, by its path
     */
    private static function glb(array $changes = [], string $more = ''): string
    {
        $binary = pack('g*', ...array_merge(...self::corners())) . pack('v*', ...array_merge(...self::triangles())) . $more;
        $gltf = [
            'asset' => ['version' => '2.0'],
            'scene' => 0,
            'scenes' => [['nodes' => [0]]],
            'nodes' => [['mesh' => 0]],
            'meshes' => [['primitives' => [['attributes' => ['POSITION' => 0], 'indices' => 1, 'material' => 0]]]],
            'materials' => [self::ORANGE],
            'accessors' => [
                ['bufferView' => 0, 'componentType' => 5126, 'count' => 8, 'type' => 'VEC3'],
                ['bufferView' => 1, 'componentType' => 5123, 'count' => 36, 'type' => 'SCALAR'],
            ],
            'bufferViews' => [['buffer' => 0, 'byteLength' => 96], ['buffer' => 0, 'byteOffset' => 96, 'byteLength' => 72]],
            'buffers' => [['byteLength' => strlen($binary)]],
        ];
        foreach ($changes as $path => $value) {
            $at = &$gltf;
            foreach (explode('.', $path) as $key) {
                $at = &$at[$key];
            }
            $at = $value;
            unset($at);
        }
        $json = (string) json_encode($gltf);
        $json .= str_repeat(' ', (4 - strlen($json) % 4) % 4);

        return 'glTF' . pack('V3', 2, 28 + strlen($json) + strlen($binary), strlen($json)) . 'JSON' . $json
            . pack('V', strlen($binary)) . "BIN\0" . $binary;
    }

    /**
     * The cube with textures: across them by X, and down them from the top's back to its front,
     * then down the front. The first is its colour unless $material says otherwise.
     *
     * @param list<string> $pictures
     * @param array<string, mixed> $material
     * @param array<string, mixed> $changes
     */
    private static function textured(array $pictures, array $material = [], array $changes = []): string
    {
        $more = pack('g*', ...array_merge(...array_map(
            static fn (array $corner): array => [0.05 + 0.045 * $corner[0], (20 - $corner[1] + $corner[2]) / 40],
            self::corners()
        )));
        $changes += [
            'materials.0' => $material + ['pbrMetallicRoughness' => ['baseColorTexture' => ['index' => 0], 'metallicFactor' => 0, 'roughnessFactor' => 0.5]],
            'meshes.0.primitives.0.attributes.TEXCOORD_0' => 2,
            'accessors.2' => ['bufferView' => 2, 'componentType' => 5126, 'count' => 8, 'type' => 'VEC2'],
            'bufferViews.2' => ['buffer' => 0, 'byteOffset' => 168, 'byteLength' => 64],
            'samplers' => [['magFilter' => 9728, 'minFilter' => 9728]],
        ];
        foreach ($pictures as $number => $picture) {
            $changes += [
                "textures.{$number}" => ['source' => $number, 'sampler' => 0],
                "images.{$number}" => ['bufferView' => 3 + $number, 'mimeType' => 'image/png'],
                'bufferViews.' . (3 + $number) => ['buffer' => 0, 'byteOffset' => 168 + strlen($more), 'byteLength' => strlen($picture)],
            ];
            $more .= str_pad($picture, strlen($picture) + 3 & ~3, "\0");
        }

        return self::glb($changes, $more);
    }

    /** @return string Red and green over blue and yellow */
    private static function fourColors(): string
    {
        return self::picture([[[220, 30, 30], [30, 180, 40]], [[40, 60, 210], [230, 210, 40]]]);
    }

    /**
     * @param int $blue How opaque the blue is, which the cube's front shows
     * @return string fourColors(), with an alpha
     */
    private static function fourColorsWith(int $blue): string
    {
        return self::picture([[[220, 30, 30, 255], [30, 180, 40, 255]], [[40, 60, 210, $blue], [230, 210, 40, 255]]]);
    }

    private static function drawn(string $glb): string
    {
        return self::draw((new GlbReader())->read($glb, self::deadline()));
    }

    public function testACubeLooksAsTheBrowserDrawsIt(): void
    {
        $png = self::drawn(self::glb());

        self::assertColor([165, 86, 9], $png, self::FRONT);
        self::assertColor([197, 107, 30], $png, self::TOP);
        self::assertColor([190, 103, 27], $png, self::RIGHT);
    }

    /** @return array<string, array{string, list<array{int, int, int}>}> The front, the top and the right */
    public static function looks(): array
    {
        $four = self::fourColors();
        $one = static fn (int ...$color): string => self::picture([[$color]]);
        $gold = static fn (array $metal): array => ['pbrMetallicRoughness' => $metal + ['baseColorFactor' => [1, 0.7, 0.3, 1]]];
        $extension = static fn (string $name, array $values, array $material = []): array => $material + ['extensions' => [$name => $values]];
        $uses = static fn (string $name): array => ['extensionsUsed' => [$name]];

        return [
            'a texture' => [self::textured([$four]), [[26, 39, 142], [32, 157, 39], [32, 157, 39]]],
            'turned and moved' => [self::textured([$four], ['pbrMetallicRoughness' => ['baseColorTexture' => ['index' => 0, 'extensions' => ['KHR_texture_transform' => ['offset' => [0.25, 0.5], 'rotation' => M_PI / 2, 'scale' => [1, -1]]]], 'metallicFactor' => 0]], $uses('KHR_texture_transform')), [[30, 123, 34], [203, 186, 51], [203, 186, 52]]],
            'by its second set of places' => [self::textured([$four], ['pbrMetallicRoughness' => ['baseColorTexture' => ['index' => 0, 'texCoord' => 1], 'metallicFactor' => 0]], ['meshes.0.primitives.0.attributes.TEXCOORD_1' => 2, 'meshes.0.primitives.0.attributes.TEXCOORD_0' => 2]), [[34, 45, 144], [46, 160, 51], [46, 161, 52]]],
            'unlit' => [self::textured([$four], $extension('KHR_materials_unlit', []), $uses('KHR_materials_unlit')), [[40, 60, 210], [30, 180, 40], [30, 180, 40]]],
            'rough and a metal by a texture' => [self::textured([$one(255, 100, 200)], $gold(['metallicRoughnessTexture' => ['index' => 0]])), [[142, 119, 79], [167, 142, 100], [159, 136, 96]]],
            'no metal by a texture' => [self::textured([$one(255, 160, 0)], $gold(['metallicRoughnessTexture' => ['index' => 0]])), [[232, 198, 137], [255, 227, 159], [253, 217, 152]]],
            'tilted' => [self::textured([$one(190, 70, 220)], ['normalTexture' => ['index' => 0]] + $gold(['metallicFactor' => 0.5, 'roughnessFactor' => 0.4])), [[168, 143, 96], [226, 193, 132], [162, 137, 93]]],
            'tilted half as much' => [self::textured([$one(190, 70, 220)], ['normalTexture' => ['index' => 0, 'scale' => 0.5]] + $gold(['metallicFactor' => 0, 'roughnessFactor' => 0.4])), [[187, 159, 108], [249, 213, 146], [208, 177, 121]]],
            'in a corner' => [self::textured([$one(60, 0, 0)], ['occlusionTexture' => ['index' => 0, 'strength' => 0.8]] + $gold(['metallicFactor' => 0.8, 'roughnessFactor' => 0.3])), [[96, 81, 53], [125, 106, 73], [122, 104, 71]]],
            'glowing' => [self::textured([$four], ['emissiveTexture' => ['index' => 0], 'emissiveFactor' => [0.2, 0.2, 0.1]] + $extension('KHR_materials_emissive_strength', ['emissiveStrength' => 2], $gold(['metallicFactor' => 0])), $uses('KHR_materials_emissive_strength')), [[176, 153, 140], [226, 220, 135], [226, 220, 135]]],
            'glossier than plastic' => [self::glb($uses('KHR_materials_ior') + ['materials.0' => $extension('KHR_materials_ior', ['ior' => 2.2], $gold(['metallicFactor' => 0, 'roughnessFactor' => 0.6]))]), [[167, 143, 98], [215, 185, 130], [215, 185, 130]]],
            'a coloured gloss' => [self::glb($uses('KHR_materials_specular') + ['materials.0' => $extension('KHR_materials_specular', ['specularFactor' => 0.9, 'specularColorFactor' => [0.2, 4, 4]], $gold(['metallicFactor' => 0, 'roughnessFactor' => 0.6]))]), [[176, 142, 98], [225, 185, 130], [225, 185, 130]]],
        ];
    }

    /** @param list<array{int, int, int}> $colors */
    #[DataProvider('looks')]
    #[RequiresPhpExtension('gd')]
    public function testLooksAsTheBrowserDrawsIt(string $glb, array $colors): void
    {
        $this->assertTrue((new GlbReader())->accepts($glb));
        $png = self::drawn($glb);

        self::assertColor($colors[0], $png, self::FRONT, 3);
        self::assertColor($colors[1], $png, self::TOP, 3);
        self::assertColor($colors[2], $png, self::RIGHT, 3);
    }

    /** @return array<string, array{string, bool, array{int, int, int}}> Whether the front shows its blue, and the top's green */
    public static function masks(): array
    {
        $mask = static fn (array $more = []): array => $more + ['alphaMode' => 'MASK'];
        $factor = static fn (float $alpha): array => ['pbrMetallicRoughness' => ['baseColorTexture' => ['index' => 0], 'baseColorFactor' => [1, 1, 1, $alpha], 'metallicFactor' => 0, 'roughnessFactor' => 0.5]];

        $green = [32, 157, 39];

        return [
            'clear' => [self::textured([self::fourColorsWith(0)], $mask()), false, $green],
            'opaque enough' => [self::textured([self::fourColorsWith(153)], $mask()), true, $green],
            'not opaque enough for its cutoff' => [self::textured([self::fourColorsWith(153)], $mask(['alphaCutoff' => 0.7])), false, $green],
            'made clearer by its factor' => [self::textured([self::fourColorsWith(153)], $mask($factor(0.8))), false, $green],
            'a cutoff of none' => [self::textured([self::fourColorsWith(0)], $mask(['alphaCutoff' => 0])), true, $green],
            'clear, in a material that is not a mask' => [self::textured([self::fourColorsWith(0)]), true, $green],
            'clear, unlit' => [self::textured([self::fourColorsWith(0)], $mask(['extensions' => ['KHR_materials_unlit' => new \stdClass()]]), ['extensionsUsed' => ['KHR_materials_unlit']]), false, [30, 180, 40]],
        ];
    }

    /** A material whose alpha is a mask is cut out where it is clear, as three's alphaTest does */
    #[DataProvider('masks')]
    #[RequiresPhpExtension('gd')]
    /** @param array{int, int, int} $green */
    public function testIsCutOutWhereItsMaskIsClear(string $glb, bool $shown, array $green): void
    {
        $this->assertTrue((new GlbReader())->accepts($glb));
        $png = self::drawn($glb);

        if ($shown) {
            $this->assertSame(255, self::pixel($png, self::FRONT)[3]);
        } else {
            // The inside of the cube faces away, so nothing is seen through it
            $this->assertSame(0, self::pixel($png, self::FRONT)[3]);
        }
        // The green, which is opaque, is drawn where the blue is not
        self::assertColor($green, $png, self::TOP, 3);
    }

    /**
     * Wires two pixels wide on clear black are as many and as light as in the browser's
     * thumbnail: they are cut out, and coloured, for the pixels it has.
     */
    #[RequiresPhpExtension('gd')]
    public function testThinWiresOfAMaskKeepTheirLight(): void
    {
        $wire = static fn (int $x, int $y): array => $x % 32 < 2 || $y % 32 < 2 ? [200, 200, 200, 255] : [0, 0, 0, 0];
        $rows = array_map(static fn (int $y): array => array_map(static fn (int $x): array => $wire($x, $y), range(0, 511)), range(0, 511));
        $glb = self::textured([self::picture($rows)], ['alphaMode' => 'MASK'], ['samplers' => [['magFilter' => Sampler::LINEAR, 'minFilter' => Sampler::LINEAR_OF_SMALLER]]]);
        $image = imagecreatefromstring(self::drawn($glb));
        self::assertNotFalse($image);
        $green = [];
        for ($y = 126; $y < 196; $y++) {
            for ($x = 62; $x < 132; $x++) {
                $color = (int) imagecolorat($image, $x, $y);
                if ($color >> 24 === 0) {
                    $green[] = ($color >> 8) & 0xFF;
                }
            }
        }
        // The browser's: 11.2% of these 4900 pixels, 118 on average
        $this->assertEqualsWithDelta(549, count($green), 12);
        $this->assertEqualsWithDelta(118.0, array_sum($green) / count($green), 4.0);
    }

    /** One too large to keep is shrunk as it is opened, a colour in light, whatever else it is used for */
    #[RequiresPhpExtension('gd')]
    public function testALargeTextureLooksAsLightAsItIs(): void
    {
        $row = array_map(static fn (int $x): array => $x % 2 === 0 ? [255, 255, 255] : [0, 0, 0], range(0, 2049));
        $stripes = self::picture(array_fill(0, 64, $row));
        $grey = self::picture([[[188, 188, 188]]]);
        $glow = ['emissiveTexture' => ['index' => 0], 'emissiveFactor' => [1, 1, 1], 'pbrMetallicRoughness' => ['baseColorFactor' => [0, 0, 0, 1], 'metallicFactor' => 0]];
        $both = ['occlusionTexture' => ['index' => 0], 'pbrMetallicRoughness' => ['baseColorTexture' => ['index' => 0], 'metallicFactor' => 0]];

        foreach ([[], $glow, $both] as $material) {
            $expected = self::pixel(self::drawn(self::textured([$grey], $material)), self::FRONT);
            self::assertColor(array_slice($expected, 0, 3), self::drawn(self::textured([$stripes], $material)), self::FRONT, 3);
        }
    }

    /** A picture used as a colour and as data is kept once, unless it was shrunk otherwise for each */
    #[RequiresPhpExtension('gd')]
    public function testAPictureIsOpenedOnceForAllItsUses(): void
    {
        $row = static fn (int $across): array => array_map(static fn (int $x): array => $x % 2 === 0 ? [255, 255, 255] : [0, 0, 0], range(1, $across));
        $kept = new \ReflectionProperty(TextureMap::class, 'texture');
        foreach ([[64, true], [2050, false]] as [$across, $same]) {
            $picture = self::picture(array_fill(0, 64, $row($across)));
            $gltf = ['textures' => [['source' => 0]], 'images' => [['bufferView' => 0]], 'bufferViews' => [['byteLength' => strlen($picture)]]];
            $textures = new GlbTextures($gltf, $picture, 0, strlen($picture), self::deadline());
            $color = $textures->map(['index' => 0], true);
            $data = $textures->map(['index' => 0], false);
            self::assertNotNull($color);
            self::assertNotNull($data);

            $this->assertSame($same, $kept->getValue($color) === $kept->getValue($data));
            $this->assertSame($kept->getValue($color), $kept->getValue($textures->map(['index' => 0], true) ?? $data));
        }
    }

    public function testAMaskOfItsFactorAloneDrawsItWhole(): void
    {
        $this->assertSame(self::drawn(self::glb()), self::drawn(self::glb(['materials.0.alphaMode' => 'MASK', 'materials.0.alphaCutoff' => 0.4, 'materials.0.pbrMetallicRoughness.baseColorFactor' => [1, 0.25, 0, 0.5]])));
    }

    public function testIsAsLargeAsTheBrowserTakesItToBe(): void
    {
        // Turned by an eighth, three measures the cube's box turned, not the cube
        $size = ['accessors.0.min' => [0, 0, 0], 'accessors.0.max' => [20, 20, 20]];
        $turned = [0, sin(M_PI / 8), 0, cos(M_PI / 8)];
        $mesh = (new GlbReader())->read(self::glb($size + ['nodes' => [['children' => [1], 'rotation' => $turned], ['mesh' => 0, 'rotation' => $turned]]]), self::deadline());
        $this->assertNotNull($mesh?->box);
        foreach ([0, 0, -20, 20, 20, 0] as $end => $expected) {
            $this->assertEqualsWithDelta($expected, $mesh->box[$end], 0.001);
        }
        $this->assertNull((new GlbReader())->read(self::glb(), self::deadline())?->box);

        // A file that says it is smaller than it is would be cut off
        $mesh = (new GlbReader())->read(self::glb(['accessors.0.max' => [20, 20, 2]] + $size), self::deadline());
        $this->assertNotNull($mesh);
        $this->assertNull((new MeshRenderer())->render($mesh, self::deadline()));
    }

    public function testAnUnlitColorIsShownAsItIs(): void
    {
        $png = self::drawn(self::glb(['extensionsUsed' => ['KHR_materials_unlit'], 'materials.0.extensions' => ['KHR_materials_unlit' => new \stdClass()]]));

        self::assertColor([255, 137, 0], $png, self::FRONT, 1);
        self::assertColor([255, 137, 0], $png, self::TOP, 1);
    }

    public function testWhereANodePutsItDoesNotChangeItsFrontNorItsLight(): void
    {
        $still = self::drawn(self::glb());

        $this->assertSame($still, self::drawn(self::glb(['nodes' => [['children' => [1]], ['mesh' => 0, 'scale' => [2, 2, 2], 'translation' => [64, 0, 0]]]])));
        // A quarter turn, by each of its two spellings, and a mirror leave a cube as it was
        foreach ([
            ['rotation' => [0, M_SQRT1_2, 0, M_SQRT1_2]],
            ['matrix' => [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]],
            ['scale' => [-1, 1, 1]],
        ] as $placement) {
            $png = self::drawn(self::glb(['nodes.0' => ['mesh' => 0, ...$placement]]));
            self::assertColor([165, 86, 9], $png, self::FRONT);
            self::assertColor([197, 107, 30], $png, self::TOP);
            self::assertColor([190, 103, 27], $png, self::RIGHT);
        }
    }

    public function testNormalsTurnWithTheNode(): void
    {
        // Each corner faces +X in the file and, turned a quarter about Z, up in the picture
        $up = self::glb([
            'nodes.0' => ['mesh' => 0, 'rotation' => [0, 0, M_SQRT1_2, M_SQRT1_2]],
            'meshes.0.primitives.0.attributes.NORMAL' => 2,
            'accessors.2' => ['bufferView' => 2, 'componentType' => 5126, 'count' => 8, 'type' => 'VEC3'],
            'bufferViews.2' => ['buffer' => 0, 'byteOffset' => 168, 'byteLength' => 96],
        ], str_repeat(pack('g3', 1, 0, 0), 8));

        self::assertColor([197, 107, 30], self::drawn($up), self::FRONT, 8);
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function leftToTheBrowser(): array
    {
        $primitive = 'meshes.0.primitives.0.';

        return [
            'a texture there is not' => [['materials.0.pbrMetallicRoughness.baseColorTexture' => ['index' => 0]]],
            'a normal map there is not' => [['materials.0.normalTexture' => ['index' => 0]]],
            'a texture in another file' => [['materials.0.normalTexture' => ['index' => 0], 'textures' => [['source' => 0]], 'images' => [['uri' => 'wood.png']]]],
            'lacquer' => [['extensionsUsed' => ['KHR_materials_clearcoat']]],
            'gloss by a texture' => [['materials.0.extensions' => ['KHR_materials_specular' => ['specularTexture' => ['index' => 0]]]]],
            'one that reflects its colour whole' => [['materials.0.extensions' => ['KHR_materials_ior' => ['ior' => 0]]]],
            'see-through' => [['materials.0.alphaMode' => 'BLEND']],
            'a mask its factor makes clear' => [['materials.0.alphaMode' => 'MASK', 'materials.0.pbrMetallicRoughness.baseColorFactor' => [1, 1, 1, 0.3]]],
            'a mask with a cutoff in words' => [['materials.0.alphaMode' => 'MASK', 'materials.0.alphaCutoff' => 'half']],
            'a mask with alpha in its corners\' colours' => [['materials.0.alphaMode' => 'MASK', $primitive . 'attributes.COLOR_0' => 2, 'accessors.2' => ['bufferView' => 0, 'componentType' => 5126, 'count' => 8, 'type' => 'VEC4']]],
            'an alpha mode it does not know' => [['materials.0.alphaMode' => 'DITHER']],
            'compressed' => [['extensionsUsed' => ['KHR_draco_mesh_compression']]],
            'bones' => [['nodes.0.skin' => 0]],
            'shapes it changes to' => [[$primitive . 'targets' => [['POSITION' => 0]]]],
            'its data in another file' => [['buffers.0.uri' => 'part.bin']],
            'lines' => [[$primitive . 'mode' => 1]],
            'a material there is not' => [[$primitive . 'material' => 4]],
        ];
    }

    /** @param array<string, mixed> $changes */
    #[DataProvider('leftToTheBrowser')]
    public function testIsLeftToTheBrowserFromItsBeginning(array $changes): void
    {
        $this->assertFalse((new GlbReader())->accepts(self::glb($changes)));
        $this->assertNull((new GlbReader())->read(self::glb($changes), self::deadline()));
    }

    /** @return array<string, array{string}> */
    public static function texturesLeftToTheBrowser(): array
    {
        $four = self::fourColors();

        return [
            'no places on it' => [self::textured([$four], [], ['meshes.0.primitives.0.attributes.TEXCOORD_0' => null])],
            'places by the second set, which there is not' => [self::textured([$four], ['normalTexture' => ['index' => 0, 'texCoord' => 1]])],
            'places for fewer corners' => [self::textured([$four], [], ['accessors.2' => ['bufferView' => 2, 'componentType' => 5126, 'count' => 7, 'type' => 'VEC2']])],
            'places in bytes' => [self::textured([$four], [], ['accessors.2' => ['bufferView' => 2, 'componentType' => 5121, 'count' => 8, 'type' => 'VEC2']])],
            'a picture cut short' => [self::textured([substr($four, 0, 20)])],
            'no picture' => [self::textured(['something else altogether'])],
            'a picture past the end' => [self::textured([$four], [], ['bufferViews.3' => ['buffer' => 0, 'byteOffset' => 232, 'byteLength' => 99999]])],
            'a picture before the beginning' => [self::textured([$four], [], ['bufferViews.3' => ['buffer' => 0, 'byteOffset' => -8, 'byteLength' => 80]])],
        ];
    }

    #[DataProvider('texturesLeftToTheBrowser')]
    public function testATextureItCanNotReadIsLeftToTheBrowser(string $glb): void
    {
        $this->assertNull((new GlbReader())->read($glb, self::deadline()));
    }

    public function testAPlainOneIsAccepted(): void
    {
        $this->assertTrue((new GlbReader())->accepts(self::glb()));
    }

    /** @return array<string, array{string}> */
    public static function damaged(): array
    {
        $accessors = static fn (int $which, array $changes): string => self::glb(array_combine(
            array_map(static fn (string $key): string => "accessors.{$which}.{$key}", array_keys($changes)),
            $changes
        ));

        return [
            'empty' => [''],
            'something else' => [str_repeat('x', 500)],
            'cut short' => [substr(self::glb(), 0, -100)],
            'cut within the description' => [substr(self::glb(), 0, 60)],
            'not a description' => [substr_replace(self::glb(), '!!!!', 20, 4)],
            'more vertices than there are' => [$accessors(0, ['count' => 500])],
            'very many vertices' => [$accessors(0, ['count' => PHP_INT_MAX])],
            'no vertices' => [$accessors(0, ['count' => 0])],
            'before the beginning' => [$accessors(0, ['byteOffset' => -40])],
            'past the end' => [$accessors(1, ['byteOffset' => 4000000000])],
            'indices past the vertices' => [$accessors(0, ['count' => 4])],
            'a count in words' => [$accessors(0, ['count' => 'eight'])],
            'a node within itself' => [self::glb(['nodes' => [['children' => [0], 'mesh' => 0]]])],
            'a node there is not' => [self::glb(['scenes' => [['nodes' => [7]]]])],
            'a mesh there is not' => [self::glb(['nodes' => [['mesh' => 7]]])],
            'no scene' => [self::glb(['scenes' => []])],
            'a placement in words' => [self::glb(['nodes' => [['mesh' => 0, 'translation' => ['a', 'b', 'c']]]])],
        ];
    }

    #[DataProvider('damaged')]
    public function testGivesNoneForADamagedFile(string $glb): void
    {
        $this->assertNull((new GlbReader())->read($glb, self::deadline()));
    }
}

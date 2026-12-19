<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\GlbReader;
use PHPUnit\Framework\Attributes\DataProvider;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * A GLB in plain colours. The colours expected are those of the browser's thumbnail of the
 * same cube.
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
            'a texture' => [['materials.0.pbrMetallicRoughness.baseColorTexture' => ['index' => 0]]],
            'a normal map' => [['materials.0.normalTexture' => ['index' => 0]]],
            'see-through' => [['materials.0.alphaMode' => 'BLEND']],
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

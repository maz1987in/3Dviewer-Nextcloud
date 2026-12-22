<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\Mesh;
use OCA\ThreeDViewer\Service\Drawing\MtlReader;
use OCA\ThreeDViewer\Service\Drawing\ObjReader;
use OCA\ThreeDViewer\Service\Drawing\Surface;
use PHPUnit\Framework\Attributes\DataProvider;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * An OBJ drawn in the materials of its library, as the browser draws it: each face in the
 * material its `usemtl` names, as three's OBJLoader assigns them, from both sides. The
 * colours expected are those of the browser's thumbnail of the same cubes.
 */
class ObjMaterialsTest extends DrawingTestCase
{
    private const RED_AND_BLUE = "newmtl red\nKd 0.8 0 0\nnewmtl blue\nKd 0 0 0.8\n";

    /**
     * The cube, each face after what $before has for it.
     *
     * @param array<int, string> $before
     */
    private static function cube(string $head = '', array $before = [], bool $inside = false, string $vertexEnd = ''): string
    {
        $obj = "mtllib m.mtl\n" . $head;
        foreach (self::corners() as $corner) {
            $obj .= 'v ' . implode(' ', $corner) . $vertexEnd . "\n";
        }
        foreach (self::FACES as $n => $face) {
            $face = $inside ? array_reverse($face) : $face;
            $obj .= ($before[$n] ?? '') . 'f ' . implode(' ', array_map(static fn (int $i): int => $i + 1, $face)) . "\n";
        }

        return $obj;
    }

    private static function read(string $obj, string $mtl): ?Mesh
    {
        $materials = MtlReader::read($mtl);
        self::assertNotNull($materials);

        return (new ObjReader($materials))->read($obj, self::deadline());
    }

    private static function drawn(string $obj, string $mtl): string
    {
        return self::draw(self::read($obj, $mtl));
    }

    /**
     * @param list<list<int>> $expected At the front, the top and the right
     */
    private static function assertLooks(array $expected, string $png): void
    {
        foreach ([self::FRONT, self::TOP, self::RIGHT] as $n => $at) {
            self::assertColor($expected[$n], $png, $at);
        }
    }

    /**
     * @return array<string, array{string, string, list<list<int>>}>
     */
    public static function materials(): array
    {
        return [
            'red' => ['red', "newmtl red\nKd 0.8 0 0\n", [[159, 0, 0], [206, 0, 0], [206, 0, 0]]],
            'as Blender writes it' => [
                'Material',
                "# Blender MTL File: 'None'\nnewmtl Material\nNs 250.000000\nKa 1.000000 1.000000 1.000000\nKd 0.800000 0.800000 0.800000\nKs 0.500000 0.500000 0.500000\nKe 0.000000 0.000000 0.000000\nNi 1.450000\nd 1.000000\nillum 2\n",
                [[159, 159, 159], [206, 206, 206], [206, 206, 206]],
            ],
            'shiny' => ['s', "newmtl s\nKd 0.2 0.4 0.6\nKs 1 1 1\nNs 10\n", [[84, 116, 140], [109, 151, 181], [109, 151, 181]]],
            'black' => ['k', "newmtl k\nKd 0 0 0\nKs 0 0 0\n", [[0, 0, 0], [0, 0, 0], [0, 0, 0]]],
        ];
    }

    #[DataProvider('materials')]
    public function testAMaterialLooksAsTheBrowserDrawsIt(string $name, string $mtl, array $expected): void
    {
        self::assertLooks($expected, self::drawn(self::cube("usemtl $name\n"), $mtl));
    }

    public function testEachFaceIsInTheMaterialItsUsemtlNames(): void
    {
        $png = self::drawn(self::cube('', [0 => "usemtl red\n", 3 => "usemtl blue\n"]), self::RED_AND_BLUE);

        self::assertLooks([[0, 0, 159], [0, 0, 206], [206, 0, 0]], $png);
    }

    public function testFacesBeforeTheFirstUsemtlAreInTheMaterialItNames(): void
    {
        $png = self::drawn(self::cube('', [3 => "usemtl blue\n"]), self::RED_AND_BLUE);

        self::assertLooks([[0, 0, 159], [0, 0, 206], [0, 0, 206]], $png);
    }

    public function testAnObjectThatNamesNoMaterialIsInTheFirst(): void
    {
        $png = self::drawn(self::cube('', [0 => "o a\n", 3 => "o b\nusemtl blue\n"]), self::RED_AND_BLUE);

        self::assertLooks([[0, 0, 159], [0, 0, 206], [206, 0, 0]], $png);
    }

    public function testAMaterialGoesOnIntoTheNextObject(): void
    {
        $png = self::drawn(self::cube('', [0 => "o a\nusemtl blue\n", 3 => "g b\n"]), self::RED_AND_BLUE);

        self::assertLooks([[0, 0, 159], [0, 0, 206], [0, 0, 206]], $png);
    }

    /**
     * @return array<string, array{string}>
     */
    public static function unknownNames(): array
    {
        return [
            'a name not in the library' => ["usemtl missing\n"],
            'no name' => ["usemtl \n"],
            'none at all' => [''],
            // The library's names are their words, a usemtl's the rest of its line
            'a name with two spaces in it' => ["usemtl red  dark\n"],
        ];
    }

    #[DataProvider('unknownNames')]
    public function testAMaterialThereIsNotIsTheFirst(string $usemtl): void
    {
        $mtl = "newmtl red\nKd 0.8 0 0\nnewmtl red dark\nKd 0 0 0.8\n";

        self::assertLooks([[159, 0, 0], [206, 0, 0], [206, 0, 0]], self::drawn(self::cube($usemtl), $mtl));
    }

    public function testTheFirstMaterialIsTheFirstAsJavaScriptListsThem(): void
    {
        $png = self::drawn(self::cube("usemtl missing\n"), "newmtl b\nKd 0 0 0.8\nnewmtl 7\nKd 0.8 0 0\n");

        self::assertLooks([[159, 0, 0], [206, 0, 0], [206, 0, 0]], $png);
    }

    public function testItIsDrawnFromBothSides(): void
    {
        $mtl = "newmtl m\nKd 0.5 0.5 0.5\n";

        self::assertLooks([[129, 129, 129], [167, 167, 167], [167, 167, 167]], self::drawn(self::cube("usemtl m\n", [], true), $mtl));
    }

    public function testVertexColoursAreNotShown(): void
    {
        $png = self::drawn(self::cube("usemtl m\n", [], false, ' 1 0.5 0'), "newmtl m\nKd 0.5 0.5 0.5\n");

        self::assertLooks([[129, 129, 129], [167, 167, 167], [167, 167, 167]], $png);
    }

    public function testSmoothingOffDoesNotFlattenIt(): void
    {
        // Every corner faces up, so the front is lit as the top is
        $cube = self::cube("usemtl m\ns off\nvn 0 1 0\n");
        $up = preg_replace('/(?<=[f ])([1-8])(?=[ \n])/', '$1//1', (string) strstr($cube, 'f '));

        self::assertLooks(
            [[167, 167, 167], [167, 167, 167], [167, 167, 167]],
            self::drawn(strstr($cube, 'f ', true) . $up, "newmtl m\nKd 0.5 0.5 0.5\n"),
        );
    }

    /**
     * @return array<string, array{string, string}>
     */
    public static function leftToTheBrowser(): array
    {
        return [
            // A property of every JavaScript object, which the browser's lookup finds
            'a name the library lacks that every object has' => ["usemtl constructor\n", "newmtl m\n"],
            'a name not in ASCII' => ["usemtl b\u{00E4}r\n", "newmtl m\n"],
        ];
    }

    #[DataProvider('leftToTheBrowser')]
    public function testOneTheBrowserMayReadOtherwiseIsLeftToIt(string $head, string $mtl): void
    {
        self::assertNull(self::read(self::cube($head), $mtl));
    }

    public function testAMaterialTheLibraryHasIsFoundWhateverItsName(): void
    {
        $png = self::drawn(self::cube("usemtl constructor\n"), "newmtl m\nnewmtl constructor\nKd 0.8 0 0\n");

        self::assertLooks([[159, 0, 0], [206, 0, 0], [206, 0, 0]], $png);
    }

    // Each moves its faces to the first material; done in place, many of them take no longer
    public function testManyObjectsThatNameNoMaterialAreReadInTime(): void
    {
        $obj = "mtllib m.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\n" . str_repeat("g part\nf 1 2 3\n", 120000);
        $started = microtime(true);
        $mesh = (new ObjReader(MtlReader::read("newmtl m\n")))->read($obj, new Deadline(4.0));

        self::assertNotNull($mesh);
        self::assertLessThan(2.0, microtime(true) - $started);
    }

    public function testItIsAcceptedWithMaterials(): void
    {
        self::assertTrue((new ObjReader(['m' => Surface::phong([1.0, 1.0, 1.0], true)]))->accepts("mtllib m.mtl\nv 0 0 0\n"));
    }
}

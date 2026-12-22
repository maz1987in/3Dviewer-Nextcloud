<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Mesh;
use OCA\ThreeDViewer\Service\Drawing\MtlReader;
use OCA\ThreeDViewer\Service\Drawing\ObjReader;
use OCA\ThreeDViewer\Service\Drawing\Texture;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * An OBJ whose library has a texture, drawn as the browser draws it: the picture flipped as
 * WebGL flips it, so that v runs up it, repeated past its edges, its alpha ignored. The
 * colours expected are those of the browser's thumbnail of the same cubes.
 */
#[RequiresPhpExtension('gd')]
class ObjTexturesTest extends DrawingTestCase
{
    /** Points on the front face besides FRONT, and one on the right: none near an edge of the pictures */
    private const FRONT_UPPER_RIGHT = [147, 123];
    private const FRONT_LOWER_LEFT = [70, 200];
    private const FRONT_LOWER_RIGHT = [150, 250];
    private const FRONT_MIDDLE = [96, 165];
    private const RIGHT_UPPER = [279, 154];

    /** Each face's corners at these places on the texture, in the order the face has them. */
    private const PLACES = [[0, 0], [1, 0], [1, 1], [0, 1]];

    /**
     * The cube in material m, each corner with its place on the texture.
     *
     * @param list<array{float|int, float|int}> $places
     * @param ?string $corner How a face names its corner, from the vertex and place numbers
     */
    private static function cube(array $places = self::PLACES, ?string $corner = null, string $head = ''): string
    {
        $obj = "mtllib m.mtl\n{$head}usemtl m\n";
        foreach (self::corners() as $vertex) {
            $obj .= 'v ' . implode(' ', $vertex) . "\n";
        }
        foreach ($places as $place) {
            $obj .= 'vt ' . implode(' ', $place) . "\n";
        }
        foreach (self::FACES as $face) {
            $obj .= 'f ' . implode(' ', array_map(
                static fn (int $vertex, int $n): string => $corner === null ? ($vertex + 1) . '/' . ($n + 1) : sprintf($corner, $vertex + 1, $n + 1),
                $face,
                array_keys($face),
            )) . "\n";
        }

        return $obj;
    }

    /**
     * A picture of 64 by 64 pixels.
     *
     * @param \Closure(int, int): list<int> $pixel Its colour at x, y from the top left
     */
    private static function painted(\Closure $pixel): string
    {
        $rows = [];
        for ($y = 0; $y < 64; $y++) {
            for ($x = 0; $x < 64; $x++) {
                $rows[$y][$x] = $pixel($x, $y);
            }
        }

        return self::picture($rows);
    }

    /** Red at the top left, green at the top right, blue at the bottom left and yellow at the bottom right. */
    private static function quarters(): string
    {
        return self::painted(static fn (int $x, int $y): array => [[230, 60, 60], [60, 200, 60], [60, 60, 230], [230, 230, 60]][($x >= 32 ? 1 : 0) + ($y >= 32 ? 2 : 0)]);
    }

    private static function read(string $obj, string $mtl, string $picture): ?Mesh
    {
        $materials = MtlReader::read($mtl, static fn (string $reference): ?Texture => Texture::open($picture));
        self::assertNotNull($materials, 'The library was refused');

        return (new ObjReader($materials))->read($obj, self::deadline());
    }

    private static function drawn(string $obj, string $mtl, string $picture): string
    {
        return self::draw(self::read($obj, $mtl, $picture));
    }

    public function testATextureIsUpTheRightWay(): void
    {
        // Red above blue in the picture
        $png = self::drawn(self::cube(), "newmtl m\nKd 0.8 0.8 0.8\nmap_Kd t.png\n", self::painted(static fn (int $x, int $y): array => $y < 32 ? [220, 40, 40] : [40, 40, 220]));

        self::assertColor([152, 24, 24], $png, self::FRONT);
        self::assertColor([24, 24, 152], $png, self::FRONT_LOWER_RIGHT);
        self::assertColor([196, 34, 34], $png, self::TOP);
    }

    public function testEachPartOfATextureIsWhereItsPlacesSay(): void
    {
        $png = self::drawn(self::cube(), "newmtl m\nKd 1 1 1\nmap_Kd t.png\n", self::quarters());

        self::assertColor([159, 38, 38], $png, self::FRONT);
        self::assertColor([38, 137, 38], $png, self::FRONT_UPPER_RIGHT);
        self::assertColor([159, 159, 38], $png, self::FRONT_LOWER_RIGHT);
        self::assertColor([52, 178, 52], $png, self::TOP);
        self::assertColor([52, 178, 52], $png, self::RIGHT_UPPER);
    }

    public function testATextureRepeatsPastItsEdges(): void
    {
        $png = self::drawn(self::cube([[0, 0], [2, 0], [2, 2], [0, 2]]), "newmtl m\nmap_Kd t.png\n", self::quarters());

        self::assertColor([38, 137, 38], $png, self::FRONT_MIDDLE);
        self::assertColor([159, 38, 38], $png, self::FRONT_UPPER_RIGHT);
        self::assertColor([38, 38, 159], $png, self::FRONT_LOWER_LEFT);
    }

    public function testPlacesCountedBackFromTheLatest(): void
    {
        $png = self::drawn(self::cube(corner: '%d/-%d'), "newmtl m\nmap_Kd t.png\n", self::quarters());

        // Corner 1 at vt -1, the last, and so on: the picture upside down
        self::assertColor([38, 38, 159], $png, self::FRONT);
        self::assertColor([159, 159, 38], $png, self::FRONT_UPPER_RIGHT);
        self::assertColor([38, 137, 38], $png, self::FRONT_LOWER_RIGHT);
        self::assertColor([205, 205, 52], $png, self::TOP);
    }

    /**
     * @return array<string, array{string, list<int>, list<int>}>
     */
    public static function colours(): array
    {
        return [
            'white, with no colour written' => ["newmtl m\nmap_Kd t.png\n", [86, 86, 86], [113, 113, 113]],
            'white, for black' => ["newmtl m\nKd 0 0 0\nmap_Kd t.png\n", [86, 86, 86], [113, 113, 113]],
            'near black, kept' => ["newmtl m\nKd 0.03 0.03 0.03\nmap_Kd t.png\n", [9, 9, 9], [16, 16, 16]],
            'shiny' => ["newmtl m\nKs 0.5 0.5 0.5\nNs 50\nmap_Kd t.png\n", [86, 86, 86], [113, 113, 113]],
        ];
    }

    /**
     * @param list<int> $front
     * @param list<int> $top
     */
    #[DataProvider('colours')]
    public function testATextureIsDrawnOnItsMaterialsColour(string $mtl, array $front, array $top): void
    {
        $png = self::drawn(self::cube(), $mtl, self::painted(static fn (): array => [128, 128, 128]));

        self::assertColor($front, $png, self::FRONT);
        self::assertColor($top, $png, self::TOP);
    }

    public function testATexturesAlphaIsIgnored(): void
    {
        $png = self::drawn(self::cube(), "newmtl m\nmap_Kd t.png\n", self::painted(static fn (int $x): array => [200, 120, 40, $x < 32 ? 0 : 255]));

        self::assertColor([137, 81, 24], $png, self::FRONT);
        self::assertColor([137, 81, 24], $png, self::FRONT_UPPER_RIGHT);
        self::assertColor([178, 106, 34], $png, self::TOP);
    }

    public function testAFineTextureIsSeenAsItsLightMixed(): void
    {
        // Stripes two pixels wide, far finer than a pixel of the thumbnail on the top, seen
        // edge on, where the browser draws 167 (and the server drew 113, mixing them as numbers)
        $rows = array_fill(0, 512, array_map(static fn (int $x): array => intdiv($x, 2) % 2 === 0 ? [255, 255, 255] : [0, 0, 0], range(0, 511)));
        $png = self::drawn(self::cube(), "newmtl m\nmap_Kd t.png\n", self::picture($rows));

        self::assertColor([167, 167, 167], $png, self::TOP, 4);
    }

    /**
     * How much the pixels of the front differ: the standard deviation of their green, once
     * the shading of the face, which a white texture shows, is divided out.
     *
     * @param int $wide How wide each black or white stripe of a texture of 512 is
     */
    private static function contrast(int $wide, float $turned): float
    {
        $places = array_map(static fn (array $at): array => [
            $at[0] * cos(deg2rad($turned)) - $at[1] * sin(deg2rad($turned)),
            $at[0] * sin(deg2rad($turned)) + $at[1] * cos(deg2rad($turned)),
        ], self::PLACES);
        $row = array_map(static fn (int $x): array => intdiv($x, $wide) % 2 === 0 ? [255, 255, 255] : [0, 0, 0], range(0, 511));
        $striped = self::drawn(self::cube($places), "newmtl m\nmap_Kd t.png\n", self::picture(array_fill(0, 512, $row)));
        $white = self::drawn(self::cube($places), "newmtl m\nmap_Kd t.png\n", self::picture([[[255, 255, 255]]]));
        $striped = imagecreatefromstring($striped);
        $white = imagecreatefromstring($white);
        self::assertNotFalse($striped);
        self::assertNotFalse($white);
        $seen = [];
        for ($y = 126; $y < 196; $y++) {
            for ($x = 62; $x < 132; $x++) {
                $seen[] = 255 * ((imagecolorat($striped, $x, $y) >> 8) & 0xFF) / max(1, (imagecolorat($white, $x, $y) >> 8) & 0xFF);
            }
        }
        $mean = array_sum($seen) / count($seen);

        return sqrt(array_sum(array_map(static fn (float $value): float => ($value - $mean) ** 2, $seen)) / count($seen));
    }

    /**
     * Stripes about as fine as the thumbnail's pixels come out grey, not as moiré: with less
     * contrast than in the browser's thumbnail, which has 32, and 31 and 20 where they are
     * turned. Read from one copy, chosen for the browser's smaller pixels, they had 59.
     */
    public function testAPatternAsFineAsThePixelsIsNoMoire(): void
    {
        foreach ([0.0, 45.0, 135.0] as $turned) {
            self::assertLessThan(25.0, self::contrast(2, $turned), "Turned by {$turned}");
        }
    }

    /** The browser's has 94. */
    public function testAPatternAFewPixelsWideIsStillSeen(): void
    {
        self::assertGreaterThan(65.0, self::contrast(6, 0.0));
    }

    public function testAMaterialWithoutATextureNeedsNoPlaces(): void
    {
        $obj = self::cube() . "usemtl plain\nv 0 0 40\nv 1 0 40\nv 0 1 40\nf 9 10 11\n";

        self::assertNotNull(self::read($obj, "newmtl m\nmap_Kd t.png\nnewmtl plain\nKd 1 0 0\n", self::quarters()));
    }

    /**
     * @return array<string, array{string}>
     */
    public static function withoutPlaces(): array
    {
        return [
            'none' => [self::cube(corner: '%d')],
            'none, with normals' => [self::cube(corner: '%d//%d', head: str_repeat("vn 0 0 1\n", 4))],
            // three gives every corner 0, 0 when the first has none
            'none at the first corner' => [self::cube() . "f 1 2/2 3/3\n"],
            'none at another corner' => [self::cube() . "f 1/1 2 3/3\n"],
            'one past the last' => [self::cube() . "f 1/1 2/2 3/5\n"],
            'number 0' => [self::cube() . "f 1/1 2/2 3/0\n"],
            'too far back' => [self::cube() . "f 1/1 2/2 3/-5\n"],
            'not a number' => [self::cube() . "f 1/1 2/2 3/x\n"],
            'one that comes later' => ["mtllib m.mtl\nusemtl m\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1/1 2/1 3/1\nvt 0 0\n"],
            'a place of one number' => [self::cube([[0, 0], [1, 0], [1, 1], [0]])],
            'a place that is not a number' => [self::cube([[0, 0], [1, 0], [1, 1], ['a', 'b']])],
            'a place without end' => [self::cube([[0, 0], [1, 0], [1, 1], ['Infinity', 0]])],
            'a place too far' => [self::cube([[0, 0], [1, 0], [1, 1], [1e30, 0]])],
            // Places PHP reads, and the browser reads otherwise
            'a place in text outside ASCII' => [self::cube([[0, 0], [1, 0], [1, 1], ['0', "1\u{00A0}"]])],
        ];
    }

    /**
     * @return array<string, array{string}>
     */
    public static function placesReadOtherwise(): array
    {
        // Each a line the browser counts as a place and PHP does not, or the other way, so
        // that every place after it would be another
        return [
            'after a no-break space' => ["vt\u{00A0}0.5 1\n"],
            'after one at the start' => ["\u{00A0}vt 0.5 1\n"],
            'after a form feed' => ["\fvt 0.5 1\n"],
            'after a NUL' => ["\0vt 0.5 1\n"],
            'after an old Mac line end' => ["# made by hand\rvt 0.5 1\n"],
            'after a line separator' => ["# made by hand\u{2028}vt 0.5 1\n"],
        ];
    }

    #[DataProvider('placesReadOtherwise')]
    public function testAnObjWhoseLinesJavaScriptReadsOtherwiseIsLeftToTheBrowser(string $line): void
    {
        $obj = self::cube(head: $line) . "vt 0 0\n";

        self::assertNull(self::read($obj, "newmtl m\nmap_Kd t.png\n", self::quarters()));
    }

    #[DataProvider('withoutPlaces')]
    public function testATexturedFaceWithoutItsPlacesIsLeftToTheBrowser(string $obj): void
    {
        self::assertNull(self::read($obj, "newmtl m\nmap_Kd t.png\n", self::quarters()));
    }
}

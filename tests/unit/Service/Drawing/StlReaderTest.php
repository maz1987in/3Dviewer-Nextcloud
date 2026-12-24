<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\MeshRenderer;
use OCA\ThreeDViewer\Service\Drawing\StlReader;
use PHPUnit\Framework\Attributes\DataProvider;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * An STL drawn on the server, for clients without a browser. It has to look like the
 * browser's thumbnail of the same file, and never fail on a damaged one.
 */
class StlReaderTest extends DrawingTestCase
{
    /** @return list<list<float>> A box's triangles, nine numbers each, Z up */
    private static function box(float $x, float $y, float $z): array
    {
        $corner = static fn (int $n): array => [$n & 4 ? $x : 0.0, $n & 2 ? $y : 0.0, $n & 1 ? $z : 0.0];
        $triangles = [];
        foreach ([[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] as [$a, $b, $c, $d]) {
            $triangles[] = [...$corner($a), ...$corner($b), ...$corner($c)];
            $triangles[] = [...$corner($a), ...$corner($c), ...$corner($d)];
        }

        return $triangles;
    }

    /** @param list<list<float>> $triangles */
    private static function binary(array $triangles, string $header = ''): string
    {
        $stl = str_pad($header, 80, "\0") . pack('V', count($triangles));
        foreach ($triangles as $triangle) {
            // No normals, as many programs leave them
            $stl .= pack('g12v', 0, 0, 0, ...[...$triangle, 0]);
        }

        return $stl;
    }

    /** @param list<list<float>> $triangles */
    private static function ascii(array $triangles): string
    {
        $stl = "solid part\n";
        foreach ($triangles as $t) {
            $stl .= " facet normal 0 0 0\n  outer loop\n";
            foreach (array_chunk($t, 3) as $corner) {
                $stl .= vsprintf("   vertex %e %e %e\n", $corner);
            }
            $stl .= "  endloop\n endfacet\n";
        }

        return $stl . "endsolid part\n";
    }

    private static function render(string $stl): ?string
    {
        $mesh = (new StlReader())->read($stl, self::deadline());

        return $mesh === null ? null : (new MeshRenderer())->render($mesh, self::deadline());
    }

    public function testACubeLooksAsTheBrowserDrawsIt(): void
    {
        $png = (string) self::render(self::binary(self::box(20, 20, 20)));

        $info = getimagesizefromstring($png);
        $this->assertNotFalse($info);
        $this->assertSame([self::SIZE, self::SIZE, IMAGETYPE_PNG], [$info[0], $info[1], $info[2]]);
        $this->assertSame([0, 0, 0, 0], self::pixel($png, [5, 5]), 'Transparent around it');
        // Greys of the browser's thumbnail of this cube: its front, its top and its right side
        self::assertColor([92, 92, 92], $png, [170, 220]);
        self::assertColor([118, 118, 118], $png, self::TOP);
        self::assertColor([118, 118, 118], $png, self::RIGHT);
    }

    public function testUpIsUp(): void
    {
        // A pole three times as tall as it is wide stands in a file that is Z up
        $png = (string) self::render(self::binary(self::box(10, 10, 60)));

        $middle = intdiv(self::SIZE, 2);
        $this->assertSame(255, self::pixel($png, [$middle, $middle - 70])[3]);
        $this->assertSame(0, self::pixel($png, [$middle - 70, $middle])[3]);
    }

    public function testTextAndBinaryGiveTheSamePicture(): void
    {
        $box = self::box(30, 20, 10);
        $binary = self::render(self::binary($box));

        $this->assertNotNull($binary);
        $this->assertSame($binary, self::render(self::ascii($box)));
        $this->assertSame($binary, self::render(strtoupper(self::ascii($box))));
        $this->assertSame($binary, self::render(self::binary($box, 'solid, says a binary file')));
        $this->assertSame($binary, self::render(self::binary($box) . 'more'));
    }

    // Colours of its own, which the browser draws it in
    public function testAColouredFileIsLeftToTheBrowser(): void
    {
        $box = self::box(20, 20, 20);

        $this->assertNull(self::render(self::binary($box, "COLOR=\xFF\x00\x00\xFF,MATERIAL=")));
        $this->assertNull(self::render(self::binary($box, "made by a slicer COLOR=\x00\x00\x00\x00")));
        // The words alone colour nothing: in a text file, or past where the browser looks
        $this->assertNotNull(self::render(str_replace('solid part', 'solid COLOR=red', self::ascii($box))));
        $this->assertNotNull(self::render(self::binary($box, str_repeat(' ', 71) . 'COLOR=abc')));
    }

    public function testATriangleThatIsNotNumbersIsLeftOut(): void
    {
        $box = self::box(30, 20, 10);

        $this->assertSame(
            self::render(self::binary($box)),
            self::render(self::binary([...$box, array_fill(0, 9, NAN)])),
        );
    }

    /** @return array<string, array{string}> */
    public static function nothingToDraw(): array
    {
        $whole = self::binary(self::box(1, 1, 1));

        return [
            'empty' => [''],
            'something else' => [str_repeat('x', 500)],
            'cut short' => [substr($whole, 0, 200)],
            'more triangles promised than there are' => [substr_replace($whole, pack('V', 0xFFFFFFFF), 80, 4)],
            'no triangles' => [self::binary([])],
            'text without any' => ["solid nothing\nendsolid nothing\n"],
            'text cut short' => ["solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0"],
            'a single point' => [self::binary([array_fill(0, 9, 5.0)])],
            'without end' => [self::binary([[0.0, 0.0, 0.0, INF, 0.0, 0.0, 0.0, 1.0, 0.0]])],
        ];
    }

    #[DataProvider('nothingToDraw')]
    public function testGivesNoneForADamagedFile(string $stl): void
    {
        $this->assertNull(self::render($stl));
    }

    public function testLargeTrianglesOnTopOfEachOtherDoNotHoldItUp(): void
    {
        $triangles = [];
        for ($n = 0; $n < 4000; $n++) {
            $triangles[] = [0, -$n / 1e6, 0, 1, -$n / 1e6, 0, 0, -$n / 1e6, 1];
        }
        $mesh = (new StlReader())->read(self::binary($triangles), self::deadline());
        $this->assertNotNull($mesh);
        $start = microtime(true);

        $this->assertNull((new MeshRenderer())->render($mesh, new Deadline(0.05)));
        $this->assertLessThan(0.3, microtime(true) - $start);
    }
}

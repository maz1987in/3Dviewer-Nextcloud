<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\ObjReader;
use PHPUnit\Framework\Attributes\DataProvider;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * An OBJ without materials, drawn white as the browser draws it. The greys expected are
 * those of the browser's thumbnail of the same cube.
 */
class ObjReaderTest extends DrawingTestCase
{
    private static function cube(string $vertexEnd = '', string $before = ''): string
    {
        $obj = $before;
        foreach (self::corners() as $corner) {
            $obj .= 'v ' . implode(' ', $corner) . $vertexEnd . "\n";
        }
        foreach (self::FACES as $face) {
            $obj .= 'f ' . implode(' ', array_map(static fn (int $n): int => $n + 1, $face)) . "\n";
        }

        return $obj;
    }

    private static function drawn(string $obj): string
    {
        return self::draw((new ObjReader())->read($obj, self::deadline()));
    }

    public function testACubeLooksAsTheBrowserDrawsIt(): void
    {
        $png = self::drawn(self::cube());

        self::assertColor([176, 176, 176], $png, self::FRONT);
        self::assertColor([227, 227, 227], $png, self::TOP);
        self::assertColor([227, 227, 227], $png, self::RIGHT);
    }

    public function testVertexColorsAreShown(): void
    {
        $png = self::drawn(self::cube(' 1 0.5 0'));

        self::assertColor([176, 86, 0], $png, self::FRONT);
        self::assertColor([227, 113, 0], $png, self::TOP);
    }

    public function testEveryWayOfWritingAFaceGivesTheSamePicture(): void
    {
        $cube = self::cube();
        $back = preg_replace_callback('/(?<=[f ])\b([1-8])(?=[ \n])/', static fn (array $m): string => (string) ((int) $m[1] - 9), (string) strstr($cube, 'f '));

        $this->assertSame(self::drawn($cube), self::drawn(strstr($cube, 'f ', true) . $back));
        $this->assertSame(self::drawn($cube), self::drawn(str_replace("\n", "\r\n", $cube)));
        $this->assertSame(self::drawn($cube), self::drawn(str_replace(' ', "\t", $cube)));
        $this->assertSame(self::drawn($cube), self::drawn(str_replace('v ', 'v  ', $cube)));
        $this->assertSame(self::drawn($cube), self::drawn("# made by hand\no Cube\ng side\nusemtl red\nvt 0 0\n" . $cube . "l 1 2\n"));
    }

    public function testNormalsMakeItSmoothUnlessSmoothingIsOff(): void
    {
        // Every corner faces up, so the front is lit as the top is
        $up = preg_replace('/(?<=[f ])([1-8])(?=[ \n])/', '$1//1', (string) strstr(self::cube(), 'f '));
        $obj = strstr(self::cube(), 'f ', true) . "vn 0 1 0\n";

        self::assertColor([227, 227, 227], self::drawn($obj . $up), self::FRONT);
        self::assertColor([176, 176, 176], self::drawn($obj . "s off\n" . $up), self::FRONT);
        self::assertColor([227, 227, 227], self::drawn($obj . "s 1\n" . $up), self::FRONT);
    }

    public function testFacesSeenFromBehindAreNotDrawn(): void
    {
        $front = "v 0 0 0\nv 1 0 0\nv 0 1 0\n";
        $away = (new ObjReader())->read($front . "f 1 3 2\n", self::deadline());

        $this->assertNotSame('', self::drawn($front . "f 1 2 3\n"));
        $this->assertSame('', self::draw($away));
    }

    public function testOneWithMaterialsIsLeftToTheBrowser(): void
    {
        $this->assertFalse((new ObjReader())->accepts("# Blender\nmtllib chair.mtl\nv 0 0 0\n"));
        // The browser finds the library whatever the case of the keyword
        $this->assertFalse((new ObjReader())->accepts("MTLLIB chair.mtl\nv 0 0 0\n"));
        // The browser reads past these to the keyword
        $this->assertFalse((new ObjReader())->accepts("\u{FEFF}mtllib chair.mtl\nv 0 0 0\n"));
        $this->assertFalse((new ObjReader())->accepts("\u{00A0}mtllib chair.mtl\nv 0 0 0\n"));
        $this->assertFalse((new ObjReader())->accepts("\fmtllib chair.mtl\nv 0 0 0\n"));
        $this->assertTrue((new ObjReader())->accepts("# mtllib is only spoken of\nv 0 0 0\n"));
        $this->assertNull((new ObjReader())->read(self::cube() . "mtllib late.mtl\n", self::deadline()));
    }

    /** @return array<string, array{string}> */
    public static function nothingToDraw(): array
    {
        return [
            'empty' => [''],
            'something else' => [str_repeat('x', 500)],
            'points only' => ["v 0 0 0\nv 1 0 0\nv 0 1 0\n"],
            'a corner there is not' => ["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 4\n"],
            'a corner before the first' => ["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 -4\n"],
            'corner zero' => ["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 0 1 2\n"],
            'a vertex cut short' => ["v 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"],
            'a face of two' => ["v 0 0 0\nv 1 0 0\nf 1 2\n"],
        ];
    }

    #[DataProvider('nothingToDraw')]
    public function testGivesNoneForADamagedFile(string $obj): void
    {
        $this->assertNull((new ObjReader())->read($obj, self::deadline()));
    }

    public function testGivesUpWhenItWouldTakeTooLong(): void
    {
        $late = new Deadline(0.01);
        usleep(200000);

        $this->assertNull((new ObjReader())->read(str_repeat(self::cube(), 500), $late));
    }
}

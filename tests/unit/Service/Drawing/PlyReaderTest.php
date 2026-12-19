<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\PlyReader;
use PHPUnit\Framework\Attributes\DataProvider;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * A PLY with faces, text and binary. The colours expected are those of the browser's
 * thumbnail of the same cube, whose corners it rounds.
 */
class PlyReaderTest extends DrawingTestCase
{
    private static function header(string $format, string $colors = '', int $vertices = 8, int $faces = 6): string
    {
        return "ply\nformat {$format} 1.0\ncomment a cube\nelement vertex {$vertices}\n"
            . "property float x\nproperty float y\nproperty float z\n{$colors}"
            . "element face {$faces}\nproperty list uchar int vertex_indices\nend_header\n";
    }

    private const COLORS = "property uchar red\nproperty uchar green\nproperty uchar blue\n";

    private static function text(string $color = ''): string
    {
        $ply = self::header('ascii', $color === '' ? '' : self::COLORS);
        foreach (self::corners() as $corner) {
            $ply .= implode(' ', $corner) . $color . "\n";
        }
        foreach (self::FACES as $face) {
            $ply .= '4 ' . implode(' ', $face) . "\n";
        }

        return $ply;
    }

    private static function binary(bool $big, bool $colored = false): string
    {
        $ply = self::header($big ? 'binary_big_endian' : 'binary_little_endian', $colored ? self::COLORS : '');
        foreach (self::corners() as $corner) {
            $ply .= pack($big ? 'G3' : 'g3', ...$corner) . ($colored ? "\xFF\x80\x00" : '');
        }
        foreach (self::FACES as $face) {
            $ply .= "\x04" . pack($big ? 'N4' : 'V4', ...$face);
        }

        return $ply;
    }

    private static function drawn(string $ply): string
    {
        return self::draw((new PlyReader())->read($ply, self::deadline()));
    }

    public function testACubeLooksAsTheBrowserDrawsIt(): void
    {
        $png = self::drawn(self::text());

        self::assertColor([127, 138, 143], $png, self::FRONT);
        self::assertColor([175, 189, 196], $png, self::TOP);
        self::assertColor([177, 191, 198], $png, self::RIGHT);
    }

    public function testVertexColorsAreShown(): void
    {
        $png = self::drawn(self::text(' 255 128 0'));

        self::assertColor([186, 92, 0], $png, self::FRONT);
        self::assertColor([254, 127, 0], $png, self::TOP);
    }

    public function testTextAndBinaryGiveTheSamePicture(): void
    {
        $this->assertSame(self::drawn(self::text()), self::drawn(self::binary(false)));
        $this->assertSame(self::drawn(self::text()), self::drawn(self::binary(true)));
        $this->assertSame(self::drawn(self::text(' 255 128 0')), self::drawn(self::binary(false, true)));
    }

    public function testItsOwnNormalsAreUsed(): void
    {
        // Every corner faces up in the file, so the front is lit as a flat top would be
        $ply = str_replace("property float z\n", "property float z\nproperty float nx\nproperty float ny\nproperty float nz\n", self::header('ascii'));
        foreach (self::corners() as $corner) {
            $ply .= implode(' ', $corner) . " 0 0 1\n";
        }
        foreach (self::FACES as $face) {
            $ply .= '4 ' . implode(' ', $face) . "\n";
        }
        $png = self::drawn($ply);

        $this->assertEqualsWithDelta(self::pixel($png, self::TOP)[0], self::pixel($png, self::FRONT)[0], 4);
    }

    public function testScansAndSplatsAreLeftToTheBrowser(): void
    {
        $reader = new PlyReader();

        $this->assertTrue($reader->accepts(self::text()));
        $this->assertFalse($reader->accepts(self::header('ascii', faces: 0)));
        $this->assertFalse($reader->accepts(str_replace("element face 6\nproperty list uchar int vertex_indices\n", '', self::header('ascii'))));
        $this->assertFalse($reader->accepts(self::header('binary_little_endian', "property float f_dc_0\n")));
        $this->assertFalse($reader->accepts(str_replace('vertex_indices', "vertex_indices\nproperty uchar red", self::header('ascii'))));
    }

    /** @return array<string, array{string}> */
    public static function nothingToDraw(): array
    {
        $binary = self::binary(false);

        return [
            'empty' => [''],
            'something else' => [str_repeat('x', 500)],
            'a header without end' => ["ply\nformat ascii 1.0\nelement vertex 3\n"],
            'a format there is not' => [str_replace('ascii', 'morse', self::text())],
            'a type there is not' => [str_replace('property float z', 'property number z', self::text())],
            'text cut short' => [substr(self::text(), 0, -8)],
            'binary cut short' => [substr($binary, 0, -8)],
            'cut within the vertices' => [substr($binary, 0, -110)],
            'more vertices promised than there are' => [str_replace('vertex 8', 'vertex 2000000000', $binary)],
            'more faces promised than there are' => [str_replace('face 6', 'face 2000000000', $binary)],
            'a negative count' => [str_replace('vertex 8', 'vertex -8', $binary)],
            'a corner there is not' => [substr($binary, 0, -4) . pack('V', 8)],
            'a corner below the first' => [substr($binary, 0, -4) . pack('V', -1)],
            'a face of very many' => [substr_replace(str_replace('uchar int', 'uint int', $binary), "\xFF\xFF\xFF\xFF", -17, 4)],
        ];
    }

    #[DataProvider('nothingToDraw')]
    public function testGivesNoneForADamagedFile(string $ply): void
    {
        $this->assertNull((new PlyReader())->read($ply, self::deadline()));
    }
}

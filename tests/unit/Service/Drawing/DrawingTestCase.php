<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\Mesh;
use OCA\ThreeDViewer\Service\Drawing\MeshRenderer;
use PHPUnit\Framework\TestCase;

/**
 * A cube to write in each format, and a look at the picture drawn of it.
 */
abstract class DrawingTestCase extends TestCase
{
    protected const SIZE = MeshRenderer::SIZE;

    /** Where the front, the top and the right side of a cube are in its picture. */
    protected const FRONT = [92, 170];
    protected const TOP = [200, 110];
    protected const RIGHT = [285, 160];

    /** Corners of the box's faces, anticlockwise from outside. */
    protected const FACES = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];

    /** @return list<list<float>> A box's eight corners */
    protected static function corners(float $x = 20, float $y = 20, float $z = 20): array
    {
        return array_map(static fn (int $n): array => [$n & 4 ? $x : 0.0, $n & 2 ? $y : 0.0, $n & 1 ? $z : 0.0], range(0, 7));
    }

    /** @return list<array{int, int, int}> The corners of its twelve triangles */
    protected static function triangles(): array
    {
        $triangles = [];
        foreach (self::FACES as [$a, $b, $c, $d]) {
            array_push($triangles, [$a, $b, $c], [$a, $c, $d]);
        }

        return $triangles;
    }

    /**
     * A picture for a texture, made here so that only reading it takes GD.
     *
     * @param list<list<array{int, int, int}|array{int, int, int, int}>> $rows Its pixels, with
     *   an alpha in each or in none
     */
    protected static function picture(array $rows): string
    {
        $chunk = static fn (string $type, string $data): string => pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));
        $bytes = implode('', array_map(static fn (array $row): string => "\0" . pack('C*', ...array_merge(...$row)), $rows));

        return "\x89PNG\r\n\x1a\n" . $chunk('IHDR', pack('N2C5', count($rows[0]), count($rows), 8, count($rows[0][0]) === 4 ? 6 : 2, 0, 0, 0))
            . $chunk('IDAT', (string) gzcompress($bytes)) . $chunk('IEND', '');
    }

    protected static function deadline(): Deadline
    {
        return new Deadline(30.0);
    }

    protected static function draw(?Mesh $mesh): string
    {
        self::assertNotNull($mesh);

        return (string) (new MeshRenderer())->render($mesh, self::deadline());
    }

    /**
     * @param array{int, int} $at
     * @return array{int, int, int, int} Red, green, blue and alpha
     */
    protected static function pixel(string $png, array $at): array
    {
        $length = unpack('N', $png, 33);
        $rows = (string) gzuncompress(substr($png, 41, $length[1]));
        $place = $at[1] * (1 + self::SIZE * 4) + 1 + $at[0] * 4;

        return array_values(unpack('C4', $rows, $place));
    }

    /**
     * @param array{int, int, int} $expected
     * @param array{int, int} $at
     */
    protected static function assertColor(array $expected, string $png, array $at, int $delta = 6): void
    {
        $drawn = self::pixel($png, $at);
        self::assertSame(255, $drawn[3], "Nothing at {$at[0]}, {$at[1]}");
        foreach ($expected as $channel => $value) {
            self::assertEqualsWithDelta($value, $drawn[$channel], $delta, "At {$at[0]}, {$at[1]}: " . implode(', ', $drawn));
        }
    }
}

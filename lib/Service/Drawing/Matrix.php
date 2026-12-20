<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Placements: twelve numbers, where the X, Y and Z axes point and then where the origin goes.
 */
final class Matrix
{
    public const IDENTITY = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0];

    /**
     * @param list<float> $outer
     * @param list<float> $inner Applied first
     * @return list<float>
     */
    public static function multiply(array $outer, array $inner): array
    {
        $product = [];
        for ($column = 0; $column < 4; $column++) {
            [$x, $y, $z] = [$inner[$column * 3], $inner[$column * 3 + 1], $inner[$column * 3 + 2]];
            for ($row = 0; $row < 3; $row++) {
                $product[] = $outer[$row] * $x + $outer[3 + $row] * $y + $outer[6 + $row] * $z + ($column === 3 ? $outer[9 + $row] : 0.0);
            }
        }

        return $product;
    }

    /**
     * Whether it turns what it places inside out, as a mirror does.
     *
     * @param list<float> $m
     */
    public static function mirrors(array $m): bool
    {
        return $m[0] * ($m[4] * $m[8] - $m[5] * $m[7])
            - $m[3] * ($m[1] * $m[8] - $m[2] * $m[7])
            + $m[6] * ($m[1] * $m[5] - $m[2] * $m[4]) < 0;
    }

    /**
     * @param list<float> $m
     * @param string $points Packed floats, three to a point
     * @return string The points where it puts them, packed alike
     */
    public static function place(array $m, string $points): string
    {
        if ($m === self::IDENTITY) {
            return $points;
        }
        [$a, $b, $c, $d, $e, $f, $g, $h, $i, $x0, $y0, $z0] = $m;
        $placed = '';
        for ($at = 0, $end = strlen($points) - 11; $at < $end; $at += 12) {
            /** @var array<int, float> $p */
            $p = unpack('g3', $points, $at);
            [1 => $x, 2 => $y, 3 => $z] = $p;
            $placed .= pack('g3', $a * $x + $d * $y + $g * $z + $x0, $b * $x + $e * $y + $h * $z + $y0, $c * $x + $f * $y + $i * $z + $z0);
        }

        return $placed;
    }

    /**
     * Normals turned as the surface is, whatever its stretch: by the inverse transpose, up
     * to a length. That is the matrix of cofactors, whose sign a mirror changes back.
     *
     * @param list<float> $m
     * @param string $normals Packed floats, three to a normal
     */
    public static function turn(array $m, string $normals): string
    {
        $sign = self::mirrors($m) ? -1.0 : 1.0;
        $cofactors = [
            $sign * ($m[4] * $m[8] - $m[5] * $m[7]), $sign * ($m[5] * $m[6] - $m[3] * $m[8]), $sign * ($m[3] * $m[7] - $m[4] * $m[6]),
            $sign * ($m[2] * $m[7] - $m[1] * $m[8]), $sign * ($m[0] * $m[8] - $m[2] * $m[6]), $sign * ($m[1] * $m[6] - $m[0] * $m[7]),
            $sign * ($m[1] * $m[5] - $m[2] * $m[4]), $sign * ($m[2] * $m[3] - $m[0] * $m[5]), $sign * ($m[0] * $m[4] - $m[1] * $m[3]),
            0.0, 0.0, 0.0,
        ];

        return $m === self::IDENTITY ? $normals : self::place($cofactors, $normals);
    }

    /**
     * Triangles with their corners in the other order, so that a mirrored one still has its
     * front outside.
     *
     * @param string $triangles Packed
     * @param int $corner Bytes of what each corner has
     */
    public static function rewind(string $triangles, int $corner = 12): string
    {
        $turned = '';
        for ($at = 0, $end = strlen($triangles); $at < $end; $at += 3 * $corner) {
            $turned .= substr($triangles, $at, $corner) . substr($triangles, $at + 2 * $corner, $corner) . substr($triangles, $at + $corner, $corner);
        }

        return $turned;
    }
}

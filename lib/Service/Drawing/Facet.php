<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * One triangle of a part with textures, as it is seen, and what it is at a point of the
 * picture: look() works that out and leaves it in the properties.
 */
final class Facet
{
    /** @var array{float, float, float} Where the point is, the model's middle being the origin */
    public array $at = [0.0, 0.0, 0.0];
    /** @var array{float, float, float} The way it faces, at length 1 */
    public array $normal = [0.0, 0.0, 0.0];
    /** @var array{float, float, float} The colour its corners give it */
    public array $color = [1.0, 1.0, 1.0];
    /** How much the way it faces changes from one pixel to the next. */
    public float $curve = 0.0;
    /** @var array{array{float, float, float, float, float, float}, array{float, float, float, float, float, float}} Where it is on the textures, for each set (TextureMap::at()) */
    public array $places = [[0.0, 0.0, 0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0, 0.0, 0.0]];

    /** @var array{array{float, float, float}, array{float, float, float}, array{float, float, float}} */
    private array $corners;
    /** @var array{array{float, float, float}, array{float, float, float}, array{float, float, float}} Each corner as View::see() has it */
    private array $seen;
    private float $area;
    private bool $behind;
    /** @var ?array<int, float> Nine numbers, from 1, or null for a flat face */
    private ?array $normals = null;
    /** @var ?array<int, float> */
    private ?array $colors = null;
    /** @var array{?array<int, float>, ?array<int, float>} Six numbers each, from 1 */
    private array $on = [null, null];

    /**
     * @param int $n Which of the part's triangles
     * @param array{float, float, float, float} $box The middle of the model and its longest side
     */
    public function __construct(Part $part, int $n, private readonly bool $zUp, array $box, View $view)
    {
        [$midX, $midY, $midZ, $side] = $box;
        /** @var array<int, float> $t */
        $t = unpack('g9', $part->triangles, $part->offset + $n * $part->stride);
        $corner = static fn (int $from): array => $zUp
            ? [($t[$from] - $midX) / $side, ($t[$from + 2] - $midZ) / $side, ($midY - $t[$from + 1]) / $side]
            : [($t[$from] - $midX) / $side, ($t[$from + 1] - $midY) / $side, ($t[$from + 2] - $midZ) / $side];
        $this->corners = [$corner(1), $corner(4), $corner(7)];
        $this->seen = [$view->see($this->corners[0]), $view->see($this->corners[1]), $view->see($this->corners[2])];
        [$a, $b, $c] = $this->seen;
        $this->area = ($b[0] - $a[0]) * ($c[1] - $a[1]) - ($c[0] - $a[0]) * ($b[1] - $a[1]);
        $this->behind = $this->area > 0;
        if ($part->normals !== null) {
            /** @var array<int, float> $normals */
            $normals = unpack('g9', $part->normals, $n * Part::TRIANGLE_SIZE);
            $this->normals = $normals;
        } else {
            $face = self::cross(self::less($this->corners[1], $this->corners[0]), self::less($this->corners[2], $this->corners[0]));
            $this->normal = self::unit($this->behind ? [-$face[0], -$face[1], -$face[2]] : $face);
        }
        if ($part->colors !== null) {
            /** @var array<int, float> $colors */
            $colors = unpack('g9', $part->colors, $n * Part::TRIANGLE_SIZE);
            $this->colors = $colors;
        }
        foreach ([0, 1] as $set) {
            if ($part->places[$set] !== null) {
                /** @var array<int, float> $on */
                $on = unpack('g6', $part->places[$set], $n * Part::PLACES_SIZE);
                $this->on[$set] = $on;
            }
        }
    }

    /**
     * @param float $x A point of the picture within it, in samples
     * @param float $pixel Samples from one pixel to the next
     */
    public function look(float $x, float $y, float $pixel): void
    {
        [$a, $b, $c] = $this->seen;
        $area = $this->area;
        // How much of it is each corner's, which is linear across the picture over the distance
        $ofB = (($x - $a[0]) * ($c[1] - $a[1]) - ($c[0] - $a[0]) * ($y - $a[1])) / $area * $b[2];
        $ofC = (($b[0] - $a[0]) * ($y - $a[1]) - ($x - $a[0]) * ($b[1] - $a[1])) / $area * $c[2];
        $ofA = $a[2] * (1 - $ofB / $b[2] - $ofC / $c[2]);
        $all = $ofA + $ofB + $ofC;
        $ofA /= $all;
        $ofB /= $all;
        $ofC /= $all;
        // And how that grows from one pixel to the next, across and down
        $steps = [];
        foreach ([[($c[1] - $a[1]) / $area, ($a[1] - $b[1]) / $area], [($a[0] - $c[0]) / $area, ($b[0] - $a[0]) / $area]] as [$stepB, $stepC]) {
            $stepA = -($stepB + $stepC) * $a[2];
            $stepB *= $b[2];
            $stepC *= $c[2];
            $sum = $stepA + $stepB + $stepC;
            $steps[] = [($stepA - $ofA * $sum) / $all * $pixel, ($stepB - $ofB * $sum) / $all * $pixel, ($stepC - $ofC * $sum) / $all * $pixel];
        }

        [$p, $q, $r] = $this->corners;
        $this->at = [$ofA * $p[0] + $ofB * $q[0] + $ofC * $r[0], $ofA * $p[1] + $ofB * $q[1] + $ofC * $r[1], $ofA * $p[2] + $ofB * $q[2] + $ofC * $r[2]];
        if ($this->normals !== null) {
            $v = $this->normals;
            $normal = [$ofA * $v[1] + $ofB * $v[4] + $ofC * $v[7], $ofA * $v[2] + $ofB * $v[5] + $ofC * $v[8], $ofA * $v[3] + $ofB * $v[6] + $ofC * $v[9]];
            $length = sqrt($normal[0] ** 2 + $normal[1] ** 2 + $normal[2] ** 2);
            $this->curve = 0.0;
            if ($length > 0) {
                foreach ($steps as [$stepA, $stepB, $stepC]) {
                    $this->curve = max(
                        $this->curve,
                        abs($stepA * $v[1] + $stepB * $v[4] + $stepC * $v[7]) / $length,
                        abs($stepA * $v[2] + $stepB * $v[5] + $stepC * $v[8]) / $length,
                        abs($stepA * $v[3] + $stepB * $v[6] + $stepC * $v[9]) / $length,
                    );
                }
            }
            if ($this->zUp) {
                $normal = [$normal[0], $normal[2], -$normal[1]];
            }
            $this->normal = self::unit($this->behind ? [-$normal[0], -$normal[1], -$normal[2]] : $normal);
        }
        if ($this->colors !== null) {
            $v = $this->colors;
            $this->color = [$ofA * $v[1] + $ofB * $v[4] + $ofC * $v[7], $ofA * $v[2] + $ofB * $v[5] + $ofC * $v[8], $ofA * $v[3] + $ofB * $v[6] + $ofC * $v[9]];
        }
        foreach ([0, 1] as $set) {
            $v = $this->on[$set];
            if ($v !== null) {
                $this->places[$set] = [
                    $ofA * $v[1] + $ofB * $v[3] + $ofC * $v[5],
                    $ofA * $v[2] + $ofB * $v[4] + $ofC * $v[6],
                    $steps[0][0] * $v[1] + $steps[0][1] * $v[3] + $steps[0][2] * $v[5],
                    $steps[0][0] * $v[2] + $steps[0][1] * $v[4] + $steps[0][2] * $v[6],
                    $steps[1][0] * $v[1] + $steps[1][1] * $v[3] + $steps[1][2] * $v[5],
                    $steps[1][0] * $v[2] + $steps[1][1] * $v[4] + $steps[1][2] * $v[6],
                ];
            }
        }
    }

    /**
     * The way it faces at the point look() was at, tilted as a normal map says (three's
     * getTangentFrame).
     *
     * @param float $right Along the map's width
     * @param float $up Up the map
     * @param float $out Away from the surface
     * @return array{float, float, float}
     */
    public function tilted(TextureMap $map, float $right, float $up, float $out): array
    {
        $normal = $this->normal;
        $v = $this->on[$map->set];
        if ($v === null) {
            return $normal;
        }
        [$uB, $vB] = $map->turn($v[3] - $v[1], $v[4] - $v[2]);
        [$uC, $vC] = $map->turn($v[5] - $v[1], $v[6] - $v[2]);
        $ofB = self::cross(self::less($this->corners[2], $this->corners[0]), $normal);
        $ofC = self::cross($normal, self::less($this->corners[1], $this->corners[0]));
        $alongU = [$ofB[0] * $uB + $ofC[0] * $uC, $ofB[1] * $uB + $ofC[1] * $uC, $ofB[2] * $uB + $ofC[2] * $uC];
        $alongV = [$ofB[0] * $vB + $ofC[0] * $vC, $ofB[1] * $vB + $ofC[1] * $vC, $ofB[2] * $vB + $ofC[2] * $vC];
        $longest = max($alongU[0] ** 2 + $alongU[1] ** 2 + $alongU[2] ** 2, $alongV[0] ** 2 + $alongV[1] ** 2 + $alongV[2] ** 2);
        $scale = $longest > 0 ? 1 / sqrt($longest) : 0.0;
        // v grows down the map
        $right *= $scale;
        $down = -$up * $scale;

        return self::unit([
            $alongU[0] * $right + $alongV[0] * $down + $normal[0] * $out,
            $alongU[1] * $right + $alongV[1] * $down + $normal[1] * $out,
            $alongU[2] * $right + $alongV[2] * $down + $normal[2] * $out,
        ]);
    }

    /**
     * @param array{float, float, float} $u
     * @param array{float, float, float} $v
     * @return array{float, float, float}
     */
    private static function cross(array $u, array $v): array
    {
        return [$u[1] * $v[2] - $u[2] * $v[1], $u[2] * $v[0] - $u[0] * $v[2], $u[0] * $v[1] - $u[1] * $v[0]];
    }

    /**
     * @param array{float, float, float} $u
     * @param array{float, float, float} $v
     * @return array{float, float, float}
     */
    private static function less(array $u, array $v): array
    {
        return [$u[0] - $v[0], $u[1] - $v[1], $u[2] - $v[2]];
    }

    /**
     * @param array{float, float, float} $v
     * @return array{float, float, float} At length 1, or zero
     */
    private static function unit(array $v): array
    {
        $length = sqrt($v[0] ** 2 + $v[1] ** 2 + $v[2] ** 2);

        return $length > 0 ? [$v[0] / $length, $v[1] / $length, $v[2] / $length] : [0.0, 0.0, 0.0];
    }
}

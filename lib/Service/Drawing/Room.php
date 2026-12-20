<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * The grey room metals reflect: three's RoomEnvironment as its PMREMGenerator blurs it for a
 * rough surface, which is what the browser puts around them (src/utils/metalReflections.js).
 */
final class Room
{
    /** @var ?array{list<float>, string} The light of each byte, and the bytes (RoomLight) */
    private static ?array $room = null;

    /**
     * What a surface reflects whatever its colour, of three's table (DFGLUTData.js): by
     * roughness in quarters, then by how far the surface faces the camera in eighths.
     */
    private const GRAZING = [
        [0.852, 0.519, 0.241, 0.098, 0.032, 0.008, 0.001, 0.000, 0.000],
        [0.468, 0.361, 0.204, 0.092, 0.034, 0.009, 0.002, 0.000, 0.000],
        [0.176, 0.130, 0.082, 0.046, 0.023, 0.009, 0.003, 0.001, 0.000],
        [0.071, 0.048, 0.028, 0.016, 0.009, 0.004, 0.002, 0.001, 0.000],
        [0.039, 0.023, 0.012, 0.007, 0.003, 0.002, 0.001, 0.000, 0.000],
    ];

    /**
     * The light that comes from a way to a surface this rough. At a roughness of 1 that is
     * also the light a surface facing that way gets from the whole room.
     *
     * @param array{float, float, float} $way At length 1
     */
    public static function light(array $way, float $rough): float
    {
        if (self::$room === null) {
            $range = RoomLight::BRIGHTEST / RoomLight::DARKEST;
            self::$room = [
                array_map(static fn (int $byte): float => RoomLight::DARKEST * $range ** ($byte / 255), range(0, 255)),
                (string) base64_decode(RoomLight::BYTES, true),
            ];
        }

        // The cube is seen from outside, so X is the other way around, as three has it
        [$face, $s, $t] = self::face(-$way[0], $way[1], $way[2]);

        // Between the two levels made for about this roughness, as three picks them
        $level = (RoomLight::LEVELS - 1) * $rough * (2 - $rough);
        $sharp = max(0, min(RoomLight::LEVELS - 2, (int) $level));
        $light = 0.0;
        foreach ([[$sharp, 1 - $level + $sharp], [$sharp + 1, $level - $sharp]] as [$of, $share]) {
            if ($share <= 0) {
                continue;
            }
            $size = RoomLight::SIZE >> $of;
            // The levels before it are four times as large each
            $at = 8 * (RoomLight::SIZE ** 2 - $size ** 2);
            $across = ($s + 1) / 2 * $size - 0.5;
            $down = ($t + 1) / 2 * $size - 0.5;
            $column = (int) floor($across);
            $row = (int) floor($down);
            $across -= $column;
            $down -= $row;
            $light += $share * (
                (self::texel($at, $size, $face, $column, $row) * (1 - $across) + self::texel($at, $size, $face, $column + 1, $row) * $across) * (1 - $down)
                + (self::texel($at, $size, $face, $column, $row + 1) * (1 - $across) + self::texel($at, $size, $face, $column + 1, $row + 1) * $across) * $down
            );
        }

        return $light;
    }

    /**
     * The face of the cube a way goes through, and where on it.
     *
     * @return array{int, float, float} As RoomLight counts them, and from -1 to 1 along its rows and down
     */
    private static function face(float $x, float $y, float $z): array
    {
        [$wide, $high, $deep] = [abs($x), abs($y), abs($z)];
        if ($wide >= $high && $wide >= $deep) {
            return $x > 0 ? [0, -$z / $wide, -$y / $wide] : [1, $z / $wide, -$y / $wide];
        }
        if ($high >= $deep) {
            return $y > 0 ? [2, $x / $high, $z / $high] : [3, $x / $high, -$z / $high];
        }

        return $z > 0 ? [4, $x / $deep, -$y / $deep] : [5, -$x / $deep, -$y / $deep];
    }

    /**
     * The light of one texel. One just past an edge is the next face's, as a graphics card has it.
     *
     * @param int $at Where the level begins in the bytes
     * @param int $size Its texels along a face
     */
    private static function texel(int $at, int $size, int $face, int $column, int $row): float
    {
        if ($column < 0 || $row < 0 || $column >= $size || $row >= $size) {
            $s = (2 * $column + 1) / $size - 1;
            $t = (2 * $row + 1) / $size - 1;
            [$face, $s, $t] = match ($face) {
                0 => self::face(1.0, -$t, -$s),
                1 => self::face(-1.0, -$t, $s),
                2 => self::face($s, 1.0, $t),
                3 => self::face($s, -1.0, -$t),
                4 => self::face($s, -$t, 1.0),
                default => self::face(-$s, -$t, -1.0),
            };
            $column = min($size - 1, (int) (($s + 1) / 2 * $size));
            $row = min($size - 1, (int) (($t + 1) / 2 * $size));
        }
        [$lights, $bytes] = self::$room ?? [[], ''];

        return $lights[ord($bytes[$at + ($face * $size + $row) * $size + $column])];
    }

    /**
     * Between the values of GRAZING.
     */
    public static function grazing(float $rough, float $towards): float
    {
        $row = max(0, min(3, (int) ($rough * 4)));
        $column = max(0, min(7, (int) ($towards * 8)));
        $down = $rough * 4 - $row;
        $across = $towards * 8 - $column;
        $above = self::GRAZING[$row];
        $below = self::GRAZING[$row + 1];

        return ($above[$column] * (1 - $across) + $above[$column + 1] * $across) * (1 - $down)
            + ($below[$column] * (1 - $across) + $below[$column + 1] * $across) * $down;
    }
}

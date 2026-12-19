<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * The way each vertex faces when a file doesn't say: the sum of its triangles' normals, the
 * larger weighing more, as three's computeVertexNormals() has it.
 */
final class VertexNormals
{
    /**
     * @param string $vertices Packed floats, three to a vertex
     * @param list<int> $indices Three to a triangle, each within the vertices
     * @return string Packed floats, three to a vertex; their lengths are not 1
     */
    public static function of(string $vertices, array $indices): string
    {
        /** @var array<int, float>|false $at From 1 */
        $at = unpack('g*', $vertices);
        if ($at === false) {
            return '';
        }
        $sums = array_fill(0, count($at), 0.0);
        for ($n = 0, $end = count($indices); $n < $end; $n += 3) {
            $a = $indices[$n] * 3;
            $b = $indices[$n + 1] * 3;
            $c = $indices[$n + 2] * 3;
            $x = $at[$a + 1];
            $y = $at[$a + 2];
            $z = $at[$a + 3];
            $ux = $at[$b + 1] - $x;
            $uy = $at[$b + 2] - $y;
            $uz = $at[$b + 3] - $z;
            $vx = $at[$c + 1] - $x;
            $vy = $at[$c + 2] - $y;
            $vz = $at[$c + 3] - $z;
            $nx = $uy * $vz - $uz * $vy;
            $ny = $uz * $vx - $ux * $vz;
            $nz = $ux * $vy - $uy * $vx;
            foreach ([$a, $b, $c] as $corner) {
                $sums[$corner] += $nx;
                $sums[$corner + 1] += $ny;
                $sums[$corner + 2] += $nz;
            }
        }

        // In pieces: pack() takes its numbers as arguments
        $packed = '';
        foreach (array_chunk($sums, 8190) as $chunk) {
            $packed .= pack('g*', ...$chunk);
        }

        return $packed;
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Wavefront OBJ without materials, which the browser draws white, or in the colours some
 * programs write after each vertex.
 *
 * One that names a material library is left to the browser. The library is a file beside
 * it, which whoever the preview is made for may not be able to read.
 */
final class ObjReader implements IMeshReader
{
    /** Lines between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    public function accepts(string $head): bool
    {
        return preg_match('/^[ \t]*mtllib\s/m', $head) !== 1;
    }

    public function read(string $bytes, Deadline $deadline): ?Mesh
    {
        $length = strlen($bytes);
        if (!$this->accepts($bytes)) {
            return null;
        }
        // A line may go on over the next
        if (str_contains($bytes, "\\\n") || str_contains($bytes, "\\\r\n")) {
            $bytes = str_replace(["\\\r\n", "\\\n"], '', $bytes);
        }

        // Each vertex, normal and colour as 12 bytes, so that a corner is copied, not packed
        $vertices = $normals = $colors = '';
        $vertexCount = $normalCount = 0;
        $coloured = 0;
        $smooth = true;
        // Corners with a normal of their own, and those that face as their triangle does
        $round = $roundNormals = $roundColors = '';
        $flat = $flatColors = '';
        $white = pack('g3', 1, 1, 1);

        $lines = 0;
        $read = 0;
        for ($line = strtok($bytes, "\r\n"); $line !== false; $line = strtok("\r\n")) {
            $read += strlen($line) + 1;
            if (++$lines % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($read / $length, 0.6)) {
                return null;
            }
            $line = trim($line);
            $kind = substr($line, 0, 2);
            if ($kind === 'v ' || $kind === "v\t") {
                $numbers = self::words($line);
                if (!isset($numbers[3])) {
                    return null;
                }
                $vertices .= pack('g3', (float) $numbers[1], (float) $numbers[2], (float) $numbers[3]);
                $vertexCount++;
                if (isset($numbers[6])) {
                    // Filled up to here if the vertices before had none
                    if (strlen($colors) < ($vertexCount - 1) * 12) {
                        $colors = str_pad($colors, ($vertexCount - 1) * 12, $white);
                    }
                    $colors .= pack(
                        'g3',
                        Surface::linear((float) $numbers[4]),
                        Surface::linear((float) $numbers[5]),
                        Surface::linear((float) $numbers[6])
                    );
                    $coloured++;
                }
            } elseif ($kind === 'vn') {
                $numbers = self::words($line);
                if (!isset($numbers[3])) {
                    return null;
                }
                $normals .= pack('g3', (float) $numbers[1], (float) $numbers[2], (float) $numbers[3]);
                $normalCount++;
            } elseif ($kind === 'f ' || $kind === "f\t") {
                $corners = self::words($line);
                $places = [];
                $facing = [];
                for ($n = 1, $last = count($corners); $n < $last; $n++) {
                    $corner = $corners[$n];
                    // Counted from 1, or back from the latest
                    $vertex = (int) $corner;
                    $vertex = $vertex < 0 ? $vertexCount + $vertex : $vertex - 1;
                    if ($vertex < 0 || $vertex >= $vertexCount) {
                        return null;
                    }
                    $places[] = $vertex * 12;
                    $slash = $smooth ? strpos($corner, '/') : false;
                    $slash = $slash === false ? false : strpos($corner, '/', $slash + 1);
                    if ($slash !== false) {
                        $normal = (int) substr($corner, $slash + 1);
                        $normal = $normal < 0 ? $normalCount + $normal : $normal - 1;
                        if ($normal >= 0 && $normal < $normalCount) {
                            $facing[] = $normal * 12;
                        }
                    }
                }
                $sides = count($places);
                $hasNormals = $sides > 0 && count($facing) === $sides;
                // A fan from the first corner
                for ($n = 2; $n < $sides; $n++) {
                    $corners = substr($vertices, $places[0], 12) . substr($vertices, $places[$n - 1], 12) . substr($vertices, $places[$n], 12);
                    $shades = '';
                    if ($coloured > 0) {
                        foreach ([0, $n - 1, $n] as $corner) {
                            $shade = substr($colors, $places[$corner], 12);
                            $shades .= strlen($shade) === 12 ? $shade : $white;
                        }
                    }
                    if ($hasNormals) {
                        $round .= $corners;
                        $roundNormals .= substr($normals, $facing[0], 12) . substr($normals, $facing[$n - 1], 12) . substr($normals, $facing[$n], 12);
                        $roundColors .= $shades;
                    } else {
                        $flat .= $corners;
                        $flatColors .= $shades;
                    }
                }
            } elseif ($kind === 's ' || $kind === 's') {
                $smooth = !in_array(strtolower(trim(substr($line, 1))), ['0', 'off'], true);
            }
        }

        $surface = Surface::phong([1.0, 1.0, 1.0], false);
        $parts = [];
        foreach ([[$round, $roundNormals, $roundColors], [$flat, null, $flatColors]] as [$triangles, $facing, $shades]) {
            if ($triangles === '') {
                continue;
            }
            // Faces from before the first colour have none, so the colours no longer line up
            if ($shades !== '' && strlen($shades) !== strlen($triangles)) {
                return null;
            }
            $parts[] = new Part($triangles, intdiv(strlen($triangles), Part::TRIANGLE_SIZE), $surface, $facing, $shades === '' ? null : $shades);
        }

        return $parts === [] ? null : new Mesh($parts, false);
    }

    /**
     * @return list<string>
     */
    private static function words(string $line): array
    {
        return str_contains($line, '  ') || str_contains($line, "\t")
            ? (preg_split('/\s+/', $line) ?: [])
            : explode(' ', $line);
    }
}

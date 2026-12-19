<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

/**
 * Draws an STL as the browser's thumbnail of it looks, without a browser or a GPU.
 *
 * STL is the format most printing models come in and carries no picture of its own, so a
 * file nobody has opened in a browser had no thumbnail in the mobile apps. It is also the
 * simplest: triangles and nothing else, one colour, which PHP can draw in a moment.
 *
 * The camera, light and colour are those of src/thumbnails/renderThumbnail.js. A model is
 * drawn at twice the size into a depth buffer and averaged down, for smooth edges.
 *
 * Files come from users: a damaged or crafted one gives null, never an error, and a model
 * that would take longer than MAX_SECONDS here is left to the browser.
 */
class StlRenderer
{
    /** The largest file read, about a million triangles when binary. */
    public const MAX_BYTES = 52428800;

    /** Width and height of the picture. */
    private const SIZE = 384;

    /** Samples a pixel has each way. */
    private const SAMPLES = 2;

    private const MAX_SECONDS = 4.0;

    /** Triangles between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    /** Bytes before a binary STL's triangles, and bytes of one. */
    private const HEADER_SIZE = 84;
    private const TRIANGLE_SIZE = 50;

    /** The camera's vertical field of view in degrees, and how far it stands off (cameraFit.js). */
    private const FIELD_OF_VIEW = 75.0;
    private const DISTANCE = 0.75;

    /** The way to the directional light, (10, 10, 5) at length 1, and the ambient light's strength (lightingPresets.js). */
    private const LIGHT = [2 / 3, 2 / 3, 1 / 3];
    private const AMBIENT = 0.1025;

    /** The loaders' material (BaseLoader.js): 0x888888, metalness 0.1 and roughness 0.8, as linear light. */
    private const DIFFUSE = 0.2216;
    private const SPECULAR = 0.0606;
    private const ALPHA_SQUARED = 0.4096;

    /**
     * @param string $stl The file's bytes
     * @return ?string A transparent PNG, or null when there is nothing to draw
     */
    public function render(string $stl): ?string
    {
        $deadline = microtime(true) + self::MAX_SECONDS;
        [$triangles, $count, $stride, $offset] = $this->triangles($stl, $deadline);
        if ($count < 1) {
            return null;
        }
        $box = $this->bounds($triangles, $stride, $offset, $count, $deadline);
        $samples = $box === null ? null : $this->draw($triangles, $stride, $offset, $count, $box, $deadline);

        return $samples === null ? null : $this->toPng($samples);
    }

    /**
     * The triangles as nine little-endian floats each, and where they are in the bytes.
     *
     * @return array{string, int, int, int} The bytes, how many triangles they hold, the
     *   distance between two and the first's place
     */
    private function triangles(string $stl, float $deadline): array
    {
        $length = strlen($stl);
        // "solid" begins many binary files too, so the size tells
        if ($length >= self::HEADER_SIZE) {
            $header = unpack('Vcount', $stl, self::HEADER_SIZE - 4);
            $count = $header === false ? 0 : (int) $header['count'];
            if ($count > 0 && $length >= self::HEADER_SIZE + $count * self::TRIANGLE_SIZE) {
                // After the normal, which is worked out from the corners instead: many files leave it 0
                return [$stl, $count, self::TRIANGLE_SIZE, self::HEADER_SIZE + 12];
            }
        }
        if (preg_match('/^\s*solid\b/i', substr($stl, 0, 256)) !== 1) {
            return ['', 0, 0, 0];
        }

        $packed = '';
        $corners = [];
        $at = 0;
        $read = 0;
        $word = str_contains($stl, 'vertex') ? 'vertex' : 'VERTEX';
        while (($at = strpos($stl, $word, $at)) !== false) {
            $at += 6;
            $numbers = sscanf(substr($stl, $at, 120), '%f %f %f');
            if (!is_array($numbers) || !isset($numbers[0], $numbers[1], $numbers[2])) {
                return ['', 0, 0, 0];
            }
            array_push($corners, (float) $numbers[0], (float) $numbers[1], (float) $numbers[2]);
            if (count($corners) === 9) {
                $packed .= pack('g9', ...$corners);
                $corners = [];
                $read++;
                if ($read % self::CLOCK_EVERY === 0 && microtime(true) > $deadline) {
                    return ['', 0, 0, 0];
                }
            }
        }

        return [$packed, $read, 36, 0];
    }

    /**
     * @return ?array{float, float, float, float} The middle of the model and its longest side
     */
    private function bounds(string $triangles, int $stride, int $offset, int $count, float $deadline): ?array
    {
        $minX = $minY = $minZ = INF;
        $maxX = $maxY = $maxZ = -INF;
        for ($n = 0, $at = $offset; $n < $count; $n++, $at += $stride) {
            /** @var array<int, float> $t */
            $t = unpack('g9', $triangles, $at);
            [1 => $x1, 2 => $y1, 3 => $z1, 4 => $x2, 5 => $y2, 6 => $z2, 7 => $x3, 8 => $y3, 9 => $z3] = $t;
            // Plain comparisons: twice as fast as min() and max() here
            if ($x1 < $minX) {
                $minX = $x1;
            }
            if ($x1 > $maxX) {
                $maxX = $x1;
            }
            if ($x2 < $minX) {
                $minX = $x2;
            }
            if ($x2 > $maxX) {
                $maxX = $x2;
            }
            if ($x3 < $minX) {
                $minX = $x3;
            }
            if ($x3 > $maxX) {
                $maxX = $x3;
            }
            if ($y1 < $minY) {
                $minY = $y1;
            }
            if ($y1 > $maxY) {
                $maxY = $y1;
            }
            if ($y2 < $minY) {
                $minY = $y2;
            }
            if ($y2 > $maxY) {
                $maxY = $y2;
            }
            if ($y3 < $minY) {
                $minY = $y3;
            }
            if ($y3 > $maxY) {
                $maxY = $y3;
            }
            if ($z1 < $minZ) {
                $minZ = $z1;
            }
            if ($z1 > $maxZ) {
                $maxZ = $z1;
            }
            if ($z2 < $minZ) {
                $minZ = $z2;
            }
            if ($z2 > $maxZ) {
                $maxZ = $z2;
            }
            if ($z3 < $minZ) {
                $minZ = $z3;
            }
            if ($z3 > $maxZ) {
                $maxZ = $z3;
            }

            if ($n % self::CLOCK_EVERY === self::CLOCK_EVERY - 1) {
                // Drawing takes about four times as long as this does. A server too slow for
                // a model finds out here, early, rather than at the deadline on every request
                $left = $deadline - microtime(true);
                $spent = self::MAX_SECONDS - $left;
                if ($spent * $count / $n * 5 > self::MAX_SECONDS) {
                    return null;
                }
            }
        }

        $side = max($maxX - $minX, $maxY - $minY, $maxZ - $minZ);
        if (!is_finite($side) || $side <= 0) {
            return null;
        }

        return [($minX + $maxX) / 2, ($minY + $maxY) / 2, ($minZ + $maxZ) / 2, $side];
    }

    /**
     * @param array{float, float, float, float} $box
     * @return ?array<int, int> The grey of each sample covered, by its place
     */
    private function draw(string $triangles, int $stride, int $offset, int $count, array $box, float $deadline): ?array
    {
        [$midX, $midY, $midZ, $side] = $box;
        $width = self::SIZE * self::SAMPLES;

        // The scene is Y up and the camera looks at the middle of the model, which is put at
        // the origin with a longest side of 1
        $half = deg2rad(self::FIELD_OF_VIEW / 2);
        $distance = self::DISTANCE / sin($half);
        $eye = [$distance * 0.5, $distance * 0.5, $distance];
        $far = sqrt($eye[0] ** 2 + $eye[1] ** 2 + $eye[2] ** 2);
        $backX = $eye[0] / $far;
        $backY = $eye[1] / $far;
        $backZ = $eye[2] / $far;
        $flat = sqrt($backX ** 2 + $backZ ** 2);
        // Right is up × back, and the camera's up is back × right
        $rightX = $backZ / $flat;
        $rightZ = -$backX / $flat;
        $upX = -$backX * $backY / $flat;
        $upY = $flat;
        $upZ = -$backY * $backZ / $flat;
        $focal = $width / 2 / tan($half);
        $middle = $width / 2;

        $depth = array_fill(0, $width * $width, 0.0);
        $samples = [];

        for ($n = 0, $at = $offset; $n < $count; $n++, $at += $stride) {
            if ($n % self::CLOCK_EVERY === 0 && microtime(true) > $deadline) {
                return null;
            }
            /** @var array<int, float> $t */
            $t = unpack('g9', $triangles, $at);
            // STL is Z up
            $ax = ($t[1] - $midX) / $side;
            $ay = ($t[3] - $midZ) / $side;
            $az = ($midY - $t[2]) / $side;
            $bx = ($t[4] - $midX) / $side;
            $by = ($t[6] - $midZ) / $side;
            $bz = ($midY - $t[5]) / $side;
            $cx = ($t[7] - $midX) / $side;
            $cy = ($t[9] - $midZ) / $side;
            $cz = ($midY - $t[8]) / $side;

            // One over the distance in front of the camera, which is linear across the picture
            $aw = 1 / ($far - $ax * $backX - $ay * $backY - $az * $backZ);
            $bw = 1 / ($far - $bx * $backX - $by * $backY - $bz * $backZ);
            $cw = 1 / ($far - $cx * $backX - $cy * $backY - $cz * $backZ);
            $ay2 = $middle - ($ax * $upX + $ay * $upY + $az * $upZ) * $focal * $aw;
            $by2 = $middle - ($bx * $upX + $by * $upY + $bz * $upZ) * $focal * $bw;
            $cy2 = $middle - ($cx * $upX + $cy * $upY + $cz * $upZ) * $focal * $cw;

            if (!is_finite($ay2 + $by2 + $cy2)) {
                continue;
            }

            // Rows whose middle the triangle covers; a small one often covers none
            $top = (int) ceil(min($ay2, $by2, $cy2) - 0.5);
            $bottom = (int) ceil(max($ay2, $by2, $cy2) - 0.5) - 1;
            if ($top > $bottom) {
                continue;
            }
            $ax2 = $middle + ($ax * $rightX + $az * $rightZ) * $focal * $aw;
            $bx2 = $middle + ($bx * $rightX + $bz * $rightZ) * $focal * $bw;
            $cx2 = $middle + ($cx * $rightX + $cz * $rightZ) * $focal * $cw;
            $area = ($bx2 - $ax2) * ($cy2 - $ay2) - ($cx2 - $ax2) * ($by2 - $ay2);
            // Also false for an x that is not a number
            if (!(abs($area) > 1e-9)) {
                continue;
            }
            $stepX = (($bw - $aw) * ($cy2 - $ay2) - ($cw - $aw) * ($by2 - $ay2)) / $area;
            $stepY = (($cw - $aw) * ($bx2 - $ax2) - ($bw - $aw) * ($cx2 - $ax2)) / $area;

            $grey = -1;
            $top = max(0, $top);
            $bottom = min($width - 1, $bottom);
            for ($y = $top; $y <= $bottom; $y++) {
                $row = $y + 0.5;
                // Where the row crosses the edges
                $from = INF;
                $to = -INF;
                if (($ay2 <= $row) !== ($by2 <= $row)) {
                    $x = $ax2 + ($row - $ay2) * ($bx2 - $ax2) / ($by2 - $ay2);
                    $from = $x;
                    $to = $x;
                }
                if (($by2 <= $row) !== ($cy2 <= $row)) {
                    $x = $bx2 + ($row - $by2) * ($cx2 - $bx2) / ($cy2 - $by2);
                    $from = min($from, $x);
                    $to = max($to, $x);
                }
                if (($cy2 <= $row) !== ($ay2 <= $row)) {
                    $x = $cx2 + ($row - $cy2) * ($ax2 - $cx2) / ($ay2 - $cy2);
                    $from = min($from, $x);
                    $to = max($to, $x);
                }
                if ($from > $to) {
                    continue;
                }
                $left = max(0, (int) ceil($from - 0.5));
                $right = min($width, (int) ceil($to - 0.5));
                if ($left >= $right) {
                    continue;
                }
                $w = $aw + ($left + 0.5 - $ax2) * $stepX + ($row - $ay2) * $stepY;
                for ($place = $y * $width + $left, $end = $y * $width + $right; $place < $end; $place++, $w += $stepX) {
                    if ($w > $depth[$place]) {
                        if ($grey < 0) {
                            $grey = $this->shade([$ax, $ay, $az], [$bx, $by, $bz], [$cx, $cy, $cz], $eye);
                        }
                        $depth[$place] = $w;
                        $samples[$place] = $grey;
                    }
                }
            }
        }

        return $samples === [] ? null : $samples;
    }

    /**
     * The grey of a face, as three's standard material shows it under the thumbnail lights.
     *
     * @param array{float, float, float} $a
     * @param array{float, float, float} $b
     * @param array{float, float, float} $c
     * @param array{float, float, float} $eye
     */
    private function shade(array $a, array $b, array $c, array $eye): int
    {
        $ux = $b[0] - $a[0];
        $uy = $b[1] - $a[1];
        $uz = $b[2] - $a[2];
        $vx = $c[0] - $a[0];
        $vy = $c[1] - $a[1];
        $vz = $c[2] - $a[2];
        $nx = $uy * $vz - $uz * $vy;
        $ny = $uz * $vx - $ux * $vz;
        $nz = $ux * $vy - $uy * $vx;
        $length = sqrt($nx * $nx + $ny * $ny + $nz * $nz);

        $ex = $eye[0] - $a[0];
        $ey = $eye[1] - $a[1];
        $ez = $eye[2] - $a[2];
        $away = sqrt($ex * $ex + $ey * $ey + $ez * $ez);
        $light = self::DIFFUSE * self::AMBIENT;
        if ($length > 0.0) {
            $towards = ($nx * $ex + $ny * $ey + $nz * $ez) / ($length * $away);
            // Both sides are drawn: a face seen from behind is lit as if turned around
            $length = $towards < 0 ? -$length : $length;
            $towards = max(1e-4, abs($towards));
            $lit = ($nx * self::LIGHT[0] + $ny * self::LIGHT[1] + $nz * self::LIGHT[2]) / $length;
            if ($lit > 0) {
                // The GGX highlight, half-way between the light and the eye
                $hx = self::LIGHT[0] + $ex / $away;
                $hy = self::LIGHT[1] + $ey / $away;
                $hz = self::LIGHT[2] + $ez / $away;
                $half = ($nx * $hx + $ny * $hy + $nz * $hz) / ($length * sqrt($hx * $hx + $hy * $hy + $hz * $hz));
                $spread = $half * $half * (self::ALPHA_SQUARED - 1) + 1;
                $masked = $lit * sqrt(self::ALPHA_SQUARED + (1 - self::ALPHA_SQUARED) * $towards * $towards)
                    + $towards * sqrt(self::ALPHA_SQUARED + (1 - self::ALPHA_SQUARED) * $lit * $lit);
                $light += $lit * (self::DIFFUSE + self::SPECULAR * self::ALPHA_SQUARED / ($spread * $spread) * 0.5 / $masked);
            }
        }
        // Linear light as sRGB
        $shown = $light <= 0.0031308 ? $light * 12.92 : 1.055 * $light ** (1 / 2.4) - 0.055;

        return (int) round(min(1.0, $shown) * 255);
    }

    /**
     * The samples averaged into a grey and transparent PNG, written here so it needs no GD.
     *
     * @param array<int, int> $samples
     */
    private function toPng(array $samples): ?string
    {
        $width = self::SIZE * self::SAMPLES;
        $all = self::SAMPLES ** 2;
        $sums = [];
        $hits = [];
        foreach ($samples as $place => $grey) {
            $pixel = intdiv(intdiv($place, $width), self::SAMPLES) * self::SIZE + intdiv($place % $width, self::SAMPLES);
            $sums[$pixel] = ($sums[$pixel] ?? 0) + $grey;
            $hits[$pixel] = ($hits[$pixel] ?? 0) + 1;
        }

        $rows = '';
        for ($y = 0, $pixel = 0; $y < self::SIZE; $y++) {
            // Each row begins with its filter: 0, none
            $rows .= "\0";
            for ($x = 0; $x < self::SIZE; $x++, $pixel++) {
                $hit = $hits[$pixel] ?? 0;
                $rows .= $hit === 0 ? "\0\0" : chr(intdiv($sums[$pixel], $hit)) . chr(intdiv($hit * 255, $all));
            }
        }
        $data = gzcompress($rows, 6);
        if ($data === false) {
            return null;
        }
        $chunk = static fn (string $type, string $bytes): string => pack('N', strlen($bytes)) . $type . $bytes . pack('N', crc32($type . $bytes));

        // 8 bits, grey with alpha
        return "\x89PNG\r\n\x1A\n"
            . $chunk('IHDR', pack('NNCCCCC', self::SIZE, self::SIZE, 8, 4, 0, 0, 0))
            . $chunk('IDAT', $data)
            . $chunk('IEND', '');
    }
}

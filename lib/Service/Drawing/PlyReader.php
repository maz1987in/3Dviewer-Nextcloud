<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * PLY with faces, text and binary, in one colour or coloured by vertex.
 *
 * A PLY without faces is a scan or a splat, which the browser draws as points. One with
 * coloured faces is left to the browser too.
 */
final class PlyReader implements IMeshReader
{
    /** Vertices or faces between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    private const MAX_HEADER_BYTES = 65536;

    /** unpack()'s letters, little-endian and big-endian, and the bytes of each type. */
    private const TYPES = [
        'char' => ['c', 'c', 1], 'int8' => ['c', 'c', 1],
        'uchar' => ['C', 'C', 1], 'uint8' => ['C', 'C', 1],
        'short' => ['v', 'n', 2], 'int16' => ['v', 'n', 2],
        'ushort' => ['v', 'n', 2], 'uint16' => ['v', 'n', 2],
        'int' => ['V', 'N', 4], 'int32' => ['V', 'N', 4],
        'uint' => ['V', 'N', 4], 'uint32' => ['V', 'N', 4],
        'float' => ['g', 'G', 4], 'float32' => ['g', 'G', 4],
        'double' => ['e', 'E', 8], 'float64' => ['e', 'E', 8],
    ];

    /** What a whole colour channel is divided by. */
    private const COLOR_RANGE = [
        'uchar' => 255, 'uint8' => 255, 'ushort' => 65535, 'uint16' => 65535,
        'float' => 1, 'float32' => 1, 'double' => 1, 'float64' => 1,
    ];

    public function accepts(string $head): bool
    {
        return $this->plan($head) !== null;
    }

    public function read(string $bytes, Deadline $deadline): ?Mesh
    {
        $plan = $this->plan($bytes);
        if ($plan === null) {
            return null;
        }
        [$format, $at, $vertex, $face, $layout, $list] = $plan;
        $read = $format === 'ascii'
            ? $this->readText($bytes, $at, $vertex, $face, $layout, $list, $deadline)
            : $this->readBinary($bytes, $at, $vertex, $face, $layout, $list, $format === 'binary_little_endian' ? 0 : 1, $deadline);
        if ($read === null) {
            return null;
        }
        [$vertices, $normals, $colors, $indices] = $read;
        if ($indices === []) {
            return null;
        }
        $normals ??= VertexNormals::of($vertices, $indices);

        $triangles = $facing = $shades = '';
        for ($n = 0, $end = count($indices); $n < $end; $n += 3) {
            $a = $indices[$n] * 12;
            $b = $indices[$n + 1] * 12;
            $c = $indices[$n + 2] * 12;
            $triangles .= substr($vertices, $a, 12) . substr($vertices, $b, 12) . substr($vertices, $c, 12);
            $facing .= substr($normals, $a, 12) . substr($normals, $b, 12) . substr($normals, $c, 12);
            if ($colors !== null) {
                $shades .= substr($colors, $a, 12) . substr($colors, $b, 12) . substr($colors, $c, 12);
            }
        }
        $color = $colors === null
            ? [Surface::linear(0xB0 / 255), Surface::linear(0xBE / 255), Surface::linear(0xC5 / 255)]
            : [1.0, 1.0, 1.0];

        return new Mesh([
            new Part($triangles, intdiv(count($indices), 3), Surface::phong($color, true), $facing, $colors === null ? null : $shades),
        ], true);
    }

    /**
     * What the header says there is to read, or null when it isn't drawn here.
     *
     * @return ?array{
     *     string,
     *     int,
     *     array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>},
     *     array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>},
     *     array{place: list<int>, normal: ?list<int>, color: ?list<int>, range: int},
     *     int
     * }
     */
    private function plan(string $bytes): ?array
    {
        $header = $this->header($bytes);
        if ($header === null) {
            return null;
        }
        [$format, $elements, $at] = $header;
        // Its vertices, then its faces, as every program writes them; what follows is not read
        if (($elements[0]['name'] ?? '') !== 'vertex' || ($elements[1]['name'] ?? '') !== 'face') {
            return null;
        }
        [$vertex, $face] = $elements;
        $layout = $this->layout($vertex['properties']);
        $list = $this->faceList($face['properties']);
        if ($layout === null || $list === null || $vertex['count'] < 3 || $face['count'] < 1) {
            return null;
        }

        return [$format, $at, $vertex, $face, $layout, $list];
    }

    /**
     * @return ?array{string, list<array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>}>, int}
     *   The format, the elements and where the data begins
     */
    private function header(string $bytes): ?array
    {
        $head = substr($bytes, 0, self::MAX_HEADER_BYTES);
        if (preg_match('/^ply\r?\n/', $head) !== 1 || preg_match('/^end_header\r?\n/m', $head, $match, PREG_OFFSET_CAPTURE) !== 1) {
            return null;
        }
        $end = $match[0][1];
        $format = '';
        $elements = [];
        foreach (preg_split('/\r?\n/', substr($head, 0, $end)) ?: [] as $line) {
            $words = preg_split('/\s+/', trim($line)) ?: [];
            if ($words[0] === 'format') {
                $format = $words[1] ?? '';
            } elseif ($words[0] === 'element' && isset($words[2])) {
                $elements[] = ['name' => $words[1], 'count' => (int) $words[2], 'properties' => []];
            } elseif ($words[0] === 'property' && $elements !== []) {
                $isList = ($words[1] ?? '') === 'list';
                $property = $isList
                    ? ['name' => $words[4] ?? '', 'type' => $words[3] ?? '', 'length' => $words[2] ?? '']
                    : ['name' => $words[2] ?? '', 'type' => $words[1] ?? '', 'length' => null];
                if (!isset(self::TYPES[$property['type']]) || ($isList && !isset(self::TYPES[$property['length']]))) {
                    return null;
                }
                $elements[count($elements) - 1]['properties'][] = $property;
            }
        }
        if (!in_array($format, ['ascii', 'binary_little_endian', 'binary_big_endian'], true)) {
            return null;
        }

        return [$format, $elements, $end + strlen($match[0][0])];
    }

    /**
     * Which of a vertex's properties hold its place, the way it faces and its colour.
     *
     * @param list<array{name: string, type: string, length: ?string}> $properties
     * @return ?array{place: list<int>, normal: ?list<int>, color: ?list<int>, range: int}
     */
    private function layout(array $properties): ?array
    {
        $find = static function (array ...$names) use ($properties): ?array {
            $found = [];
            foreach ($names as $choices) {
                foreach ($properties as $index => $property) {
                    if (in_array($property['name'], $choices, true)) {
                        $found[] = $index;
                        continue 2;
                    }
                }

                return null;
            }

            return $found;
        };
        foreach ($properties as $property) {
            // A Gaussian splat with faces would be a strange one, but its colour is not here
            if ($property['length'] !== null || $property['name'] === 'f_dc_0') {
                return null;
            }
        }
        $place = $find(['x', 'px', 'posx'], ['y', 'py', 'posy'], ['z', 'pz', 'posz']);
        if ($place === null) {
            return null;
        }
        $normal = $find(['nx', 'normalx'], ['ny', 'normaly'], ['nz', 'normalz']);
        foreach ([...$place, ...($normal ?? [])] as $index) {
            if (!in_array($properties[$index]['type'], ['float', 'float32', 'double', 'float64'], true)) {
                return null;
            }
        }
        $color = $find(
            ['red', 'diffuse_red', 'r', 'diffuse_r'],
            ['green', 'diffuse_green', 'g', 'diffuse_g'],
            ['blue', 'diffuse_blue', 'b', 'diffuse_b']
        );
        $range = $color === null ? 1 : (self::COLOR_RANGE[$properties[$color[0]]['type']] ?? null);

        return $range === null ? null : ['place' => $place, 'normal' => $normal, 'color' => $color, 'range' => $range];
    }

    /**
     * @param list<array{name: string, type: string, length: ?string}> $properties
     * @return ?int Which of a face's properties lists its corners
     */
    private function faceList(array $properties): ?int
    {
        $list = null;
        foreach ($properties as $index => $property) {
            if ($property['length'] !== null && in_array($property['name'], ['vertex_indices', 'vertex_index'], true)) {
                $list = $index;
            } elseif (in_array($property['name'], ['red', 'diffuse_red', 'r', 'diffuse_r'], true)) {
                return null;
            }
        }

        return $list;
    }

    /**
     * @param array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>} $vertex
     * @param array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>} $face
     * @param array{place: list<int>, normal: ?list<int>, color: ?list<int>, range: int} $layout
     * @return ?array{string, ?string, ?string, list<int>} Packed vertices, normals and colours, and the triangles' corners
     */
    private function readText(string $bytes, int $at, array $vertex, array $face, array $layout, int $list, Deadline $deadline): ?array
    {
        $length = strlen($bytes);
        // A line each, as every program writes them
        if ($vertex['count'] + $face['count'] > $length - $at) {
            return null;
        }
        $next = static function () use ($bytes, $length, &$at): ?array {
            while ($at < $length) {
                $end = strpos($bytes, "\n", $at);
                $end = $end === false ? $length : $end;
                $line = trim(substr($bytes, $at, $end - $at));
                $at = $end + 1;
                if ($line !== '') {
                    return str_contains($line, '  ') || str_contains($line, "\t") ? (preg_split('/\s+/', $line) ?: []) : explode(' ', $line);
                }
            }

            return null;
        };

        $vertices = '';
        $normals = $layout['normal'] === null ? null : '';
        $colors = $layout['color'] === null ? null : '';
        $words = count($vertex['properties']);
        for ($n = 0; $n < $vertex['count']; $n++) {
            $values = $next();
            if ($values === null || count($values) < $words) {
                return null;
            }
            $this->keepVertex($values, $layout, $vertices, $normals, $colors);
            if ($n % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($at / $length, 0.5)) {
                return null;
            }
        }

        $indices = [];
        for ($n = 0; $n < $face['count']; $n++) {
            $values = $next();
            if ($values === null) {
                return null;
            }
            $place = 0;
            foreach ($face['properties'] as $index => $property) {
                $sides = $property['length'] === null ? 0 : (int) ($values[$place] ?? -1);
                if ($sides < 0 || $place + $sides >= count($values)) {
                    return null;
                }
                if ($index === $list) {
                    if (!self::keepFace(array_map('intval', array_slice($values, $place + 1, $sides)), $vertex['count'], $indices)) {
                        return null;
                    }
                    break;
                }
                $place += 1 + $sides;
            }
            if ($n % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($at / $length, 0.5)) {
                return null;
            }
        }

        return [$vertices, $normals, $colors, $indices];
    }

    /**
     * @param array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>} $vertex
     * @param array{name: string, count: int, properties: list<array{name: string, type: string, length: ?string}>} $face
     * @param array{place: list<int>, normal: ?list<int>, color: ?list<int>, range: int} $layout
     * @param int $order 0 for little-endian, 1 for big-endian
     * @return ?array{string, ?string, ?string, list<int>} Packed vertices, normals and colours, and the triangles' corners
     */
    private function readBinary(string $bytes, int $at, array $vertex, array $face, array $layout, int $list, int $order, Deadline $deadline): ?array
    {
        $length = strlen($bytes);
        $size = 0;
        $codes = [];
        foreach ($vertex['properties'] as $index => $property) {
            $codes[] = self::TYPES[$property['type']][$order] . 'p' . $index;
            $size += self::TYPES[$property['type']][2];
        }
        if ($vertex['count'] > intdiv($length - $at, max(1, $size)) || $face['count'] > $length - $at) {
            return null;
        }
        $format = implode('/', $codes);

        $vertices = '';
        $normals = $layout['normal'] === null ? null : '';
        $colors = $layout['color'] === null ? null : '';
        for ($n = 0; $n < $vertex['count']; $n++, $at += $size) {
            $values = unpack($format, $bytes, $at);
            if ($values === false) {
                return null;
            }
            $this->keepVertex(array_values($values), $layout, $vertices, $normals, $colors);
            if ($n % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($at / $length, 0.5)) {
                return null;
            }
        }

        $indices = [];
        for ($n = 0; $n < $face['count']; $n++) {
            foreach ($face['properties'] as $index => $property) {
                [$code, $bytesEach] = [self::TYPES[$property['type']][$order], self::TYPES[$property['type']][2]];
                $sides = 1;
                if ($property['length'] !== null) {
                    $counter = self::TYPES[$property['length']];
                    if ($at + $counter[2] > $length) {
                        return null;
                    }
                    $sides = (int) (unpack($counter[$order], $bytes, $at)[1] ?? -1);
                    $at += $counter[2];
                }
                if ($sides < 0 || $sides > intdiv($length - $at, $bytesEach)) {
                    return null;
                }
                // Three sides or four; the browser draws no others
                if ($index === $list && ($sides === 3 || $sides === 4)) {
                    $corners = unpack($code . $sides, $bytes, $at);
                    if ($corners === false || !self::keepFace(array_map('intval', array_values($corners)), $vertex['count'], $indices)) {
                        return null;
                    }
                }
                $at += $sides * $bytesEach;
            }
            if ($n % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($at / $length, 0.5)) {
                return null;
            }
        }

        return [$vertices, $normals, $colors, $indices];
    }

    /**
     * @param list<mixed> $values
     * @param array{place: list<int>, normal: ?list<int>, color: ?list<int>, range: int} $layout
     */
    private function keepVertex(array $values, array $layout, string &$vertices, ?string &$normals, ?string &$colors): void
    {
        [$x, $y, $z] = $layout['place'];
        $vertices .= pack('g3', (float) $values[$x], (float) $values[$y], (float) $values[$z]);
        if ($layout['normal'] !== null && $normals !== null) {
            [$x, $y, $z] = $layout['normal'];
            $normals .= pack('g3', (float) $values[$x], (float) $values[$y], (float) $values[$z]);
        }
        if ($layout['color'] !== null && $colors !== null) {
            [$r, $g, $b] = $layout['color'];
            $colors .= pack(
                'g3',
                Surface::linear((float) $values[$r] / $layout['range']),
                Surface::linear((float) $values[$g] / $layout['range']),
                Surface::linear((float) $values[$b] / $layout['range'])
            );
        }
    }

    /**
     * @param list<int> $corners
     * @param list<int> $indices Where the triangles' corners go
     * @return bool False when a corner is none of the vertices
     */
    private static function keepFace(array $corners, int $vertices, array &$indices): bool
    {
        $sides = count($corners);
        if ($sides !== 3 && $sides !== 4) {
            return true;
        }
        foreach ($corners as $corner) {
            if ($corner < 0 || $corner >= $vertices) {
                return false;
            }
        }
        $indices[] = $corners[0];
        $indices[] = $corners[1];
        $indices[] = $corners[2];
        if ($sides === 4) {
            $indices[] = $corners[0];
            $indices[] = $corners[2];
            $indices[] = $corners[3];
        }

        return true;
    }
}

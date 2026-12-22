<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Wavefront OBJ, which the browser draws white, or in the colours some programs write after
 * each vertex; or, given the materials of the library it names (MtlReader), in those.
 *
 * With materials, each face is in the one its `usemtl` names, as three's OBJLoader assigns
 * them and the browser's loader looks them up (`create` in parseMtlManually): a name the
 * library lacks is its first material. A material from a library takes no vertex colours,
 * and `s off` does not flatten it.
 *
 * A face in a material with a texture lies on it where its corners' places (`vt`) say. One
 * with a corner whose place three's OBJLoader would not find, and puts at 0, 0 or makes
 * NaN of, is left to the browser.
 *
 * One that names a library is left to the browser unless it comes with its materials.
 */
final class ObjReader implements IMeshReader
{
    /** Lines between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    /**
     * The browser finds a library whatever the case of the keyword (findMtlReference), and
     * after spaces outside ASCII and a byte-order mark, which JavaScript trims.
     */
    private const MTLLIB = '/^[\s\x80-\xFF]*mtllib\s/mi';

    /** Where faces wait that are in the first material their object names. */
    private const PENDING = 'pending';

    /** Where faces are without materials. */
    private const WHITE = 'white';

    /**
     * Where JavaScript ends or trims a line otherwise than PHP does: a lone carriage return,
     * NUL, a form feed, and the spaces and line ends outside ASCII. A line counted as a place
     * on one side and not on the other would move every place after it.
     */
    private const READ_OTHERWISE = '/\r(?!\n)|\0|\f|\xC2\xA0|\xE1\x9A\x80|\xE2\x80[\x80-\x8A\xA8\xA9\xAF]|\xE2\x81\x9F|\xE3\x80\x80|\xEF\xBB\xBF/';

    /** The farthest place on a texture read; past it, a graphics card's floats may not. */
    private const FARTHEST_PLACE = 1e6;

    /**
     * What every JavaScript object has. A `usemtl` of one of these names that the library
     * lacks finds it in the browser, and that is not a material.
     */
    private const OBJECT_PROPERTIES = [
        'constructor', '__defineGetter__', '__defineSetter__', 'hasOwnProperty', '__lookupGetter__',
        '__lookupSetter__', 'isPrototypeOf', 'propertyIsEnumerable', 'toString', 'valueOf', '__proto__',
        'toLocaleString',
    ];

    /**
     * @param ?array<array-key, Surface> $materials Its library's, the one the browser takes first first
     */
    public function __construct(private readonly ?array $materials = null)
    {
    }

    public function accepts(string $head): bool
    {
        return $this->materials !== null || preg_match(self::MTLLIB, $head) !== 1;
    }

    public function read(string $bytes, Deadline $deadline): ?Mesh
    {
        $length = strlen($bytes);
        $materials = $this->materials;
        if ($materials === [] || !$this->accepts($bytes)) {
            return null;
        }
        // A line may go on over the next
        if (str_contains($bytes, "\\\n") || str_contains($bytes, "\\\r\n")) {
            $bytes = str_replace(["\\\r\n", "\\\n"], '', $bytes);
        }

        // Each vertex, normal and colour as 12 bytes, so that a corner is copied, not packed,
        // and each place on a texture as 8, with those that are not two numbers apart
        $vertices = $normals = $colors = $places = '';
        $vertexCount = $normalCount = $placeCount = 0;
        $badPlaces = [];
        $textured = false;
        foreach ($materials ?? [] as $material) {
            $textured = $textured || $material->maps !== null;
        }
        $nowhere = pack('g6', 0, 0, 0, 0, 0, 0);
        if ($textured && preg_match(self::READ_OTHERWISE, $bytes) === 1) {
            return null;
        }
        $coloured = 0;
        $smooth = true;
        // In a heap by where they go, a material or PENDING or WHITE: the corners with a
        // normal of their own, those normals and their colours, the corners that face as
        // their triangle does and their colours, the places on a texture of each kind of
        // corner, and whether a corner had none
        /** @var array<string, array{string, string, string, string, string, string, string, bool}> $heaps */
        $heaps = [];
        $white = pack('g3', 1, 1, 1);
        $first = $materials === null ? self::WHITE : self::heap(array_key_first($materials));
        // The heap faces go to now; whether the object has a material, its own or the last of
        // the one before; whether that has a name, which it must to go on; and whether the
        // object is one an `o` or `g` began, which the first of those does not
        $heap = $materials === null ? self::WHITE : self::PENDING;
        $named = $inherits = $declared = false;

        $lines = 0;
        $read = 0;
        for ($line = strtok($bytes, "\r\n"); $line !== false; $line = strtok("\r\n")) {
            $read += strlen($line) + 1;
            if (++$lines % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($read / $length, 0.6)) {
                return null;
            }
            $start = ltrim($line, " \t\v\f");
            $line = trim($line);
            $kind = substr($line, 0, 2);
            if ($kind === 'v ' || $kind === "v\t") {
                $numbers = self::words($line);
                if (!isset($numbers[3])) {
                    return null;
                }
                $vertices .= pack('g3', (float) $numbers[1], (float) $numbers[2], (float) $numbers[3]);
                $vertexCount++;
                if (isset($numbers[6]) && $materials === null) {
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
            } elseif ($kind === 'vt' && $textured) {
                $numbers = self::words($line);
                if ($numbers[0] === 'vt') {
                    $u = MtlReader::parseFloat($numbers[1] ?? '');
                    $v = MtlReader::parseFloat($numbers[2] ?? '');
                    // JavaScript splits it otherwise outside ASCII
                    if (!(abs($u) <= self::FARTHEST_PLACE && abs($v) <= self::FARTHEST_PLACE) || preg_match('/[\x80-\xFF]/', $line) === 1) {
                        $badPlaces[$placeCount] = true;
                    }
                    $places .= pack('g2', $u, $v);
                    $placeCount++;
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
                $at = [];
                $facing = [];
                $on = [];
                for ($n = 1, $last = count($corners); $n < $last; $n++) {
                    $corner = $corners[$n];
                    // Counted from 1, or back from the latest
                    $vertex = (int) $corner;
                    $vertex = $vertex < 0 ? $vertexCount + $vertex : $vertex - 1;
                    if ($vertex < 0 || $vertex >= $vertexCount) {
                        return null;
                    }
                    $at[] = $vertex * 12;
                    if ($textured) {
                        $place = self::place($corner, $placeCount);
                        if ($place !== null && !isset($badPlaces[$place])) {
                            $on[] = $place * 8;
                        }
                    }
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
                $sides = count($at);
                $hasNormals = $sides > 0 && count($facing) === $sides;
                $placed = count($on) === $sides;
                // A fan from the first corner
                $hub = $at[0] ?? 0;
                for ($n = 2; $n < $sides; $n++) {
                    $corners = substr($vertices, $hub, 12) . substr($vertices, $at[$n - 1], 12) . substr($vertices, $at[$n], 12);
                    $shades = '';
                    if ($coloured > 0) {
                        foreach ([0, $n - 1, $n] as $corner) {
                            $shade = substr($colors, $at[$corner], 12);
                            $shades .= strlen($shade) === 12 ? $shade : $white;
                        }
                    }
                    $heaps[$heap] ??= ['', '', '', '', '', '', '', false];
                    $lies = '';
                    if ($textured) {
                        $lies = $placed ? substr($places, $on[0], 8) . substr($places, $on[$n - 1], 8) . substr($places, $on[$n], 8) : $nowhere;
                        $heaps[$heap][7] = $heaps[$heap][7] || !$placed;
                    }
                    if ($hasNormals) {
                        $heaps[$heap][0] .= $corners;
                        $heaps[$heap][1] .= substr($normals, $facing[0], 12) . substr($normals, $facing[$n - 1], 12) . substr($normals, $facing[$n], 12);
                        $heaps[$heap][2] .= $shades;
                        $heaps[$heap][5] .= $lies;
                    } else {
                        $heaps[$heap][3] .= $corners;
                        $heaps[$heap][4] .= $shades;
                        $heaps[$heap][6] .= $lies;
                    }
                }
            } elseif ($kind === 's ' || $kind === 's') {
                // A material from a library is not drawn flat
                $smooth = $materials !== null || !in_array(strtolower(trim(substr($line, 1))), ['0', 'off'], true);
            } elseif ($materials === null) {
                continue;
            } elseif ($start !== '' && ($start[0] === 'o' || $start[0] === 'g')) {
                if (!$declared) {
                    // The first `o` or `g` names the object begun already
                    $declared = true;
                } else {
                    if (!$named) {
                        // The object before named no material, so it is in the first
                        self::move($heaps, $first);
                    }
                    $named = $named && $inherits;
                    if (!$named) {
                        $heap = self::PENDING;
                    }
                }
            } elseif (str_starts_with($start, 'usemtl ')) {
                $name = trim(substr($start, 7), " \t\n\r\v\f");
                $found = self::materialFor($materials, $name);
                if ($found === null) {
                    return null;
                }
                $heap = self::heap($found);
                if (!$named) {
                    // The faces before it are in the first material the object names
                    self::move($heaps, $heap);
                }
                $named = true;
                $inherits = $name !== '';
            }
        }
        self::move($heaps, $first);

        $parts = [];
        foreach ([0, 3] as $kind) {
            foreach ($heaps as $heap => $faces) {
                $corners = $faces[$kind];
                $shades = $faces[$kind === 0 ? 2 : 4];
                if ($corners === '') {
                    continue;
                }
                // Faces from before the first colour have none, so the colours no longer line up
                if ($shades !== '' && strlen($shades) !== strlen($corners)) {
                    return null;
                }
                $surface = $materials === null ? Surface::phong([1.0, 1.0, 1.0], false) : $materials[substr($heap, 1)];
                $lies = null;
                if ($surface->maps !== null) {
                    // Some face of it is not on its texture
                    if ($faces[7]) {
                        return null;
                    }
                    $lies = $faces[$kind === 0 ? 5 : 6];
                }
                $parts[] = new Part($corners, intdiv(strlen($corners), Part::TRIANGLE_SIZE), $surface, $kind === 0 ? $faces[1] : null, $shades === '' ? null : $shades, places: [$lies, null]);
            }
        }

        return $parts === [] ? null : new Mesh($parts, false);
    }

    /**
     * The heap of a material's faces, apart from PENDING and WHITE whatever its name.
     */
    private static function heap(int|string $material): string
    {
        return 'm' . $material;
    }

    /**
     * Which of the library's materials a `usemtl` names, as the browser's loader finds it;
     * null where the browser finds what is not a material.
     *
     * @param array<array-key, Surface> $materials
     */
    private static function materialFor(array $materials, string $name): int|string|null
    {
        // JavaScript reads and trims it otherwise
        if (preg_match('/[\x80-\xFF]/', $name) === 1) {
            return null;
        }
        if ($name !== '' && array_key_exists($name, $materials)) {
            return $name;
        }
        if (in_array($name, self::OBJECT_PROPERTIES, true)) {
            return null;
        }

        return array_key_first($materials);
    }

    /**
     * Which place on a texture a face's corner has, `vertex/place/normal`, counted from 0, as
     * OBJLoader's parseUVIndex() reads it with parseInt(); null where it has none.
     *
     * @param int $count The places before the face
     */
    private static function place(string $corner, int $count): ?int
    {
        $slash = strpos($corner, '/');
        if ($slash === false || preg_match('/^[+-]?\d+/', substr($corner, $slash + 1), $number) !== 1) {
            return null;
        }
        $place = (int) $number[0];
        $place = $place >= 0 ? $place - 1 : $count + $place;

        return $place >= 0 && $place < $count ? $place : null;
    }

    /**
     * The faces that wait for a material, to the heap of the one they are in.
     *
     * @param array<string, array{string, string, string, string, string, string, string, bool}> $heaps
     */
    private static function move(array &$heaps, string $to): void
    {
        if (!isset($heaps[self::PENDING])) {
            return;
        }
        $waiting = $heaps[self::PENDING];
        unset($heaps[self::PENDING]);
        // Added to in place: built anew, many objects would copy the heap each time
        $heaps[$to] ??= ['', '', '', '', '', '', '', false];
        $heaps[$to][0] .= $waiting[0];
        $heaps[$to][1] .= $waiting[1];
        $heaps[$to][2] .= $waiting[2];
        $heaps[$to][3] .= $waiting[3];
        $heaps[$to][4] .= $waiting[4];
        $heaps[$to][5] .= $waiting[5];
        $heaps[$to][6] .= $waiting[6];
        $heaps[$to][7] = $heaps[$to][7] || $waiting[7];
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

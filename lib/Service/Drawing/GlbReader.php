<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Binary glTF, in plain colours or with textures.
 *
 * What would look different here is left to the browser: see-through materials, bones,
 * compressed geometry, coats of lacquer and the like.
 */
final class GlbReader implements IMeshReader
{
    private const JSON_CHUNK = 0x4E4F534A;
    private const BINARY_CHUNK = 0x004E4942;
    private const MAX_JSON_BYTES = 16777216;

    /** The most placed parts, how deep they nest, and the most triangles. */
    private const MAX_PLACED = 20000;
    private const MAX_DEPTH = 64;
    private const MAX_TRIANGLES = 1500000;

    private const FLOAT = 5126;

    /** unpack()'s letter for each type an index may have, and its bytes. */
    private const INDEX_TYPES = [5121 => ['C', 1], 5123 => ['v', 2], 5125 => ['V', 4]];

    private const INDICES_AT_ONCE = 12288;

    private const TRIANGLES = 4;

    /** Extensions read here, and those that change nothing in a picture. */
    private const KNOWN = [
        'KHR_materials_unlit', 'KHR_materials_emissive_strength', 'KHR_materials_ior', 'KHR_materials_specular',
        'KHR_texture_transform', 'EXT_texture_webp',
        'KHR_xmp', 'KHR_xmp_json_ld', 'KHR_materials_variants',
    ];

    /** What a triangle takes while it is read, and what a byte of the description does. */
    private const MEMORY_A_TRIANGLE = 300;
    private const MEMORY_A_JSON_BYTE = 10;

    public function accepts(string $head): bool
    {
        $size = strlen($head) < 20 ? false : unpack('V', $head, 12);
        if ($size === false || !str_starts_with($head, 'glTF')) {
            return false;
        }
        if (20 + (int) $size[1] > strlen($head)) {
            // Its description goes on after this, so it is judged once it is all there
            return strlen($head) >= self::HEAD_BYTES;
        }
        $gltf = json_decode(substr($head, 20, (int) $size[1]), true, 64);

        return is_array($gltf) && self::isKnown($gltf);
    }

    public function read(string $bytes, Deadline $deadline): ?Mesh
    {
        $chunks = $this->chunks($bytes);
        if ($chunks === null) {
            return null;
        }
        [$gltf, $start, $size] = $chunks;
        if (!self::isKnown($gltf)) {
            return null;
        }
        $textures = new GlbTextures($gltf, $bytes, $start, $size, $deadline);

        $scene = self::listOf($gltf, 'scenes')[self::int($gltf, 'scene', 0)] ?? null;
        $nodes = self::listOf($gltf, 'nodes');
        $meshes = self::listOf($gltf, 'meshes');
        if (!is_array($scene)) {
            return null;
        }

        $parts = [];
        $box = [INF, INF, INF, -INF, -INF, -INF];
        $placed = 0;
        $triangles = 0;
        $queue = [];
        foreach (self::listOf($scene, 'nodes') as $node) {
            $queue[] = [$node, Matrix::IDENTITY, 0];
        }
        while ($queue !== []) {
            [$number, $outer, $depth] = array_pop($queue);
            $node = is_int($number) ? ($nodes[$number] ?? null) : null;
            if (!is_array($node) || $depth > self::MAX_DEPTH || ++$placed > self::MAX_PLACED || $deadline->passed()) {
                return null;
            }
            $inner = self::matrix($node);
            if ($inner === null) {
                return null;
            }
            $matrix = Matrix::multiply($outer, $inner);
            foreach (self::listOf($node, 'children') as $child) {
                $queue[] = [$child, $matrix, $depth + 1];
            }
            if (!isset($node['mesh'])) {
                continue;
            }
            $mesh = $meshes[self::int($node, 'mesh', -1)] ?? null;
            if (!is_array($mesh)) {
                return null;
            }
            foreach (self::listOf($mesh, 'primitives') as $primitive) {
                if (!is_array($primitive)) {
                    return null;
                }
                $part = $this->part($gltf, $primitive, $matrix, $textures, $bytes, $start, $size, self::MAX_TRIANGLES - $triangles, $deadline);
                if ($part === null) {
                    return null;
                }
                $triangles += $part->count;
                $box = self::around($box, $matrix, $gltf, $primitive);
                $parts[] = $part;
            }
        }

        return $triangles === 0 ? null : new Mesh($parts, false, $box);
    }

    /**
     * A box with one more part in it, as three's Box3.setFromObject() measures it: by the
     * turned box the file gives for the part, which is larger than what is in it.
     *
     * @param ?array{float, float, float, float, float, float} $box Null when a part before it had none
     * @param list<float> $m
     * @param array<array-key, mixed> $gltf
     * @param array<array-key, mixed> $primitive
     * @return ?array{float, float, float, float, float, float}
     */
    private static function around(?array $box, array $m, array $gltf, array $primitive): ?array
    {
        $accessor = self::listOf($gltf, 'accessors')[self::int(self::of($primitive, 'attributes'), 'POSITION', -1)] ?? null;
        $accessor = is_array($accessor) ? $accessor : [];
        $least = self::listOf($accessor, 'min');
        $most = self::listOf($accessor, 'max');
        if ($box === null || count($least) < 3 || count($most) < 3) {
            return null;
        }
        $from = [$box[0], $box[1], $box[2]];
        $to = [$box[3], $box[4], $box[5]];
        foreach ([0, 1, 2] as $axis) {
            $low = $high = $m[9 + $axis];
            foreach ([0, 1, 2] as $of) {
                $one = $m[3 * $of + $axis] * self::number($least[$of] ?? 0);
                $other = $m[3 * $of + $axis] * self::number($most[$of] ?? 0);
                $low += min($one, $other);
                $high += max($one, $other);
            }
            $from[$axis] = min($from[$axis], $low);
            $to[$axis] = max($to[$axis], $high);
        }

        return [$from[0], $from[1], $from[2], $to[0], $to[1], $to[2]];
    }

    /**
     * What is in a thing under a name, or nothing.
     *
     * @param array<array-key, mixed> $thing
     * @return array<array-key, mixed>
     */
    private static function of(array $thing, string $name): array
    {
        $within = $thing[$name] ?? null;

        return is_array($within) ? $within : [];
    }

    /**
     * Whether every part of it is one that is drawn here.
     *
     * @param array<array-key, mixed> $gltf
     */
    private static function isKnown(array $gltf): bool
    {
        if (array_diff(array_filter(self::listOf($gltf, 'extensionsUsed'), 'is_string'), self::KNOWN) !== []) {
            return false;
        }
        // The one its own data is in, unless that says it is in a file beside it
        $buffer = self::listOf($gltf, 'buffers')[0] ?? null;
        if (is_array($buffer) && isset($buffer['uri'])) {
            return false;
        }
        foreach (self::listOf($gltf, 'meshes') as $mesh) {
            foreach (self::listOf(is_array($mesh) ? $mesh : [], 'primitives') as $primitive) {
                if (!is_array($primitive)
                    || self::int($primitive, 'mode', self::TRIANGLES) !== self::TRIANGLES
                    || !empty($primitive['targets'])
                    || self::surface($gltf, $primitive) === null) {
                    return false;
                }
            }
        }
        foreach (self::listOf($gltf, 'nodes') as $node) {
            if (is_array($node) && isset($node['skin'])) {
                return false;
            }
        }

        return true;
    }

    /**
     * @return ?array{array<array-key, mixed>, int, int} The description, and where the binary part is and its bytes
     */
    private function chunks(string $bytes): ?array
    {
        $length = strlen($bytes);
        if ($length < 20 || !str_starts_with($bytes, 'glTF')) {
            return null;
        }
        $head = unpack('Vversion/Vtotal/Vsize/Vtype', $bytes, 4);
        if ($head === false || $head['version'] !== 2 || $head['type'] !== self::JSON_CHUNK || $head['size'] > min($length - 20, self::MAX_JSON_BYTES) || !Memory::has((int) $head['size'] * self::MEMORY_A_JSON_BYTE)) {
            return null;
        }
        $gltf = json_decode(substr($bytes, 20, (int) $head['size']), true, 64);
        $at = 20 + (int) $head['size'];
        if (!is_array($gltf) || $at + 8 > $length) {
            return null;
        }
        $binary = unpack('Vsize/Vtype', $bytes, $at);
        if ($binary === false || $binary['type'] !== self::BINARY_CHUNK || $binary['size'] > $length - $at - 8) {
            return null;
        }

        return [$gltf, $at + 8, (int) $binary['size']];
    }

    /**
     * @param array<array-key, mixed> $gltf
     * @param array<array-key, mixed> $primitive
     * @param list<float> $matrix
     */
    private function part(array $gltf, array $primitive, array $matrix, GlbTextures $textures, string $bytes, int $start, int $size, int $most, Deadline $deadline): ?Part
    {
        $attributes = $primitive['attributes'] ?? null;
        if (!is_array($attributes)) {
            return null;
        }
        $surface = self::surface($gltf, $primitive, $textures);
        $positions = $this->vectors($gltf, $attributes['POSITION'] ?? null, $bytes, $start, $size);
        if ($surface === null || $positions === null || !Memory::has(strlen($positions) * 4)) {
            return null;
        }
        $normals = $colors = null;
        if (isset($attributes['NORMAL'])) {
            $normals = $this->vectors($gltf, $attributes['NORMAL'], $bytes, $start, $size);
            if ($normals === null || strlen($normals) !== strlen($positions)) {
                return null;
            }
            $normals = Matrix::turn($matrix, $normals);
        }
        if (isset($attributes['COLOR_0'])) {
            $colors = $this->vectors($gltf, $attributes['COLOR_0'], $bytes, $start, $size);
            if ($colors === null || strlen($colors) !== strlen($positions)) {
                return null;
            }
        }
        // By the set of places, for those the surface has a use for
        $places = [];
        foreach ([0, 1] as $set) {
            if ($surface->maps?->uses($set) === true) {
                $of = $this->places($gltf, $attributes["TEXCOORD_{$set}"] ?? null, $bytes, $start, $size);
                if ($of === null || intdiv(strlen($of), 8) !== intdiv(strlen($positions), 12)) {
                    return null;
                }
                $places[$set] = $of;
            }
        }
        $positions = Matrix::place($matrix, $positions);

        if (isset($primitive['indices'])) {
            $indices = $this->indices($gltf, $primitive['indices'], $size);
            if ($indices === null || $indices[1] > $most * 3 || !Memory::has(intdiv($indices[1], 3) * self::MEMORY_A_TRIANGLE) || $deadline->passed()) {
                return null;
            }
            [$at, $indexCount, $code, $each] = $indices;
            $pickedPositions = $pickedNormals = $pickedColors = '';
            $pickedPlaces = array_fill_keys(array_keys($places), '');
            // Some at a time: as a PHP array, all of them would take more than the file does
            for ($n = 0; $n < $indexCount; $n += self::INDICES_AT_ONCE) {
                /** @var non-empty-array<int, int>|false $some */
                $some = unpack($code . min(self::INDICES_AT_ONCE, $indexCount - $n), $bytes, $start + $at + $n * $each);
                if ($some === false || max($some) * 12 >= strlen($positions)) {
                    return null;
                }
                foreach ($some as $index) {
                    $pickedPositions .= substr($positions, $index * 12, 12);
                }
                if ($normals !== null) {
                    foreach ($some as $index) {
                        $pickedNormals .= substr($normals, $index * 12, 12);
                    }
                }
                if ($colors !== null) {
                    foreach ($some as $index) {
                        $pickedColors .= substr($colors, $index * 12, 12);
                    }
                }
                foreach ($places as $set => $of) {
                    $picked = '';
                    foreach ($some as $index) {
                        $picked .= substr($of, $index * 8, 8);
                    }
                    $pickedPlaces[$set] .= $picked;
                }
            }
            $positions = $pickedPositions;
            $normals = $normals === null ? null : $pickedNormals;
            $colors = $colors === null ? null : $pickedColors;
            $places = $pickedPlaces;
        }
        $count = intdiv(strlen($positions), Part::TRIANGLE_SIZE);
        if ($count > $most) {
            return null;
        }
        if (Matrix::mirrors($matrix)) {
            $whole = $count * Part::TRIANGLE_SIZE;
            $positions = Matrix::rewind(substr($positions, 0, $whole));
            $normals = $normals === null ? null : Matrix::rewind(substr($normals, 0, $whole));
            $colors = $colors === null ? null : Matrix::rewind(substr($colors, 0, $whole));
            $places = array_map(static fn (string $of): string => Matrix::rewind(substr($of, 0, $count * Part::PLACES_SIZE), 8), $places);
        }

        return new Part($positions, $count, $surface, $normals, $colors, places: [$places[0] ?? null, $places[1] ?? null]);
    }

    /**
     * An accessor of two floats each, packed: where the vertices are on a texture.
     *
     * @param array<array-key, mixed> $gltf
     */
    private function places(array $gltf, mixed $accessor, string $bytes, int $start, int $size): ?string
    {
        $found = self::accessor($gltf, $accessor, $size);
        if ($found === null || $found[3] !== 'VEC2' || $found[4] !== self::FLOAT) {
            return null;
        }
        [$at, $count, $stride] = $found;
        $stride = $stride === 0 ? 8 : $stride;
        if ($stride < 8 || $at + ($count - 1) * $stride + 8 > $size) {
            return null;
        }
        if ($stride === 8) {
            return substr($bytes, $start + $at, $count * 8);
        }
        $packed = '';
        for ($n = 0, $at += $start; $n < $count; $n++, $at += $stride) {
            $packed .= substr($bytes, $at, 8);
        }

        return $packed;
    }

    /**
     * An accessor of three floats each, or the first three of four, packed.
     *
     * @param array<array-key, mixed> $gltf
     */
    private function vectors(array $gltf, mixed $accessor, string $bytes, int $start, int $size): ?string
    {
        $found = self::accessor($gltf, $accessor, $size);
        if ($found === null) {
            return null;
        }
        [$at, $count, $stride, $type, $component] = $found;
        $each = ['VEC3' => 12, 'VEC4' => 16][$type] ?? 0;
        if ($each === 0 || $component !== self::FLOAT) {
            return null;
        }
        $stride = $stride === 0 ? $each : $stride;
        if ($stride < $each || $at + ($count - 1) * $stride + $each > $size) {
            return null;
        }
        if ($stride === 12) {
            return substr($bytes, $start + $at, $count * 12);
        }
        $packed = '';
        for ($n = 0, $at += $start; $n < $count; $n++, $at += $stride) {
            $packed .= substr($bytes, $at, 12);
        }

        return $packed;
    }

    /**
     * @param array<array-key, mixed> $gltf
     * @return ?array{int, int, string, int} Where the indices begin in the binary part, how
     *   many there are, unpack()'s letter for them and the bytes of each
     */
    private function indices(array $gltf, mixed $accessor, int $size): ?array
    {
        $found = self::accessor($gltf, $accessor, $size);
        if ($found === null) {
            return null;
        }
        [$at, $count, $stride, $type, $component] = $found;
        [$code, $each] = self::INDEX_TYPES[$component] ?? ['', 0];
        if ($type !== 'SCALAR' || $each === 0 || ($stride !== 0 && $stride !== $each) || $at + $count * $each > $size) {
            return null;
        }

        return [$at, $count, $code, $each];
    }

    /**
     * @param array<array-key, mixed> $gltf
     * @return ?array{int, int, int, string, int} Where it begins in the binary part, how many
     *   there are, the bytes from one to the next (0 when they follow each other), the type
     *   and the kind of number
     */
    private static function accessor(array $gltf, mixed $number, int $size): ?array
    {
        $accessor = is_int($number) ? (self::listOf($gltf, 'accessors')[$number] ?? null) : null;
        if (!is_array($accessor) || isset($accessor['sparse'])) {
            return null;
        }
        $view = self::listOf($gltf, 'bufferViews')[self::int($accessor, 'bufferView', -1)] ?? null;
        if (!is_array($view) || self::int($view, 'buffer', 0) !== 0) {
            return null;
        }
        $at = self::int($view, 'byteOffset', 0) + self::int($accessor, 'byteOffset', 0);
        $count = self::int($accessor, 'count', 0);
        $stride = self::int($view, 'byteStride', 0);
        // Within the file before anything is multiplied
        if ($at < 0 || $count < 1 || $count > $size || $stride < 0 || $stride > 252) {
            return null;
        }

        return [$at, $count, $stride, (string) (is_string($accessor['type'] ?? null) ? $accessor['type'] : ''), self::int($accessor, 'componentType', 0)];
    }

    /**
     * @param array<array-key, mixed> $gltf
     * @param array<array-key, mixed> $primitive
     * @param ?GlbTextures $textures Opens its textures; without it, they are only looked for
     */
    private static function surface(array $gltf, array $primitive, ?GlbTextures $textures = null): ?Surface
    {
        if (!isset($primitive['material'])) {
            return Surface::standard([1.0, 1.0, 1.0], false, 1.0, 1.0);
        }
        $material = self::listOf($gltf, 'materials')[self::int($primitive, 'material', -1)] ?? null;
        if (!is_array($material)) {
            return null;
        }
        $metal = $material['pbrMetallicRoughness'] ?? [];
        if (!is_array($metal)) {
            return null;
        }
        $cutoff = self::cutoff($material, $metal);
        if ($cutoff === false || (($material['alphaMode'] ?? 'OPAQUE') !== 'OPAQUE' && self::hasAlphaColors($gltf, $primitive))) {
            return null;
        }
        $extensions = self::of($material, 'extensions');
        $unlit = isset($extensions['KHR_materials_unlit']);
        $used = ['color' => $metal['baseColorTexture'] ?? null];
        if (!$unlit) {
            $used += [
                'rough' => $metal['metallicRoughnessTexture'] ?? null,
                'normal' => $material['normalTexture'] ?? null,
                'open' => $material['occlusionTexture'] ?? null,
                'emissive' => $material['emissiveTexture'] ?? null,
            ];
        }
        $used = array_filter($used, static fn (mixed $texture): bool => $texture !== null);
        $maps = [];
        foreach ($used as $name => $texture) {
            if (!is_array($texture) || !GlbTextures::isKnown($gltf, $texture)) {
                return null;
            }
            if ($textures !== null) {
                $maps[$name] = $textures->map($texture, $name === 'color' || $name === 'emissive');
                if ($maps[$name] === null) {
                    return null;
                }
            }
        }
        $color = self::color($metal['baseColorFactor'] ?? [1, 1, 1]);
        $emissive = self::color($material['emissiveFactor'] ?? [0, 0, 0]);
        $gloss = self::gloss($extensions);
        if ($color === null || $emissive === null || $gloss === null) {
            return null;
        }
        $doubleSided = ($material['doubleSided'] ?? false) === true;
        $maps = $maps === [] ? null : new Maps(
            ...$maps,
            normalStrength: self::number($used['normal']['scale'] ?? 1),
            openStrength: self::unit($used['open']['strength'] ?? 1),
        );
        if ($unlit) {
            return Surface::unlit($color, $doubleSided, $maps, $cutoff);
        }
        $strength = max(0.0, self::number(self::of($extensions, 'KHR_materials_emissive_strength')['emissiveStrength'] ?? 1));

        return Surface::standard(
            $color,
            $doubleSided,
            self::unit($metal['metallicFactor'] ?? 1),
            self::unit($metal['roughnessFactor'] ?? 1),
            [$emissive[0] * $strength, $emissive[1] * $strength, $emissive[2] * $strength],
            $gloss,
            $maps,
            $cutoff,
        );
    }

    /**
     * Whether its corners' colours have an alpha, which the colours read here leave out.
     *
     * @param array<array-key, mixed> $gltf
     * @param array<array-key, mixed> $primitive
     */
    private static function hasAlphaColors(array $gltf, array $primitive): bool
    {
        $attributes = self::of($primitive, 'attributes');
        if (!isset($attributes['COLOR_0'])) {
            return false;
        }
        $accessors = self::listOf($gltf, 'accessors');
        $number = self::int($attributes, 'COLOR_0', -1);

        return !isset($accessors[$number]) || !is_array($accessors[$number]) || ($accessors[$number]['type'] ?? null) !== 'VEC3';
    }

    /**
     * Where a material whose alpha is a mask is cut out, as three's alphaTest: a point is
     * drawn where its colour's alpha, the factor's times the texture's, is the cutoff or more.
     * Blending is left to the browser, and so is a mask that only a texture could make: one
     * the factor alone decides draws all of the part or none of it, and none would still
     * count in the box three frames.
     *
     * @param array<array-key, mixed> $material
     * @param array<array-key, mixed> $metal Its pbrMetallicRoughness
     * @return float|null|false What the colour texture's alpha has to reach; null where nothing
     *   is cut out, false where it is left to the browser
     */
    private static function cutoff(array $material, array $metal): float|null|false
    {
        if (!isset($material['alphaMode']) || $material['alphaMode'] === 'OPAQUE') {
            return null;
        }
        $factor = self::listOf($metal, 'baseColorFactor');
        if ($material['alphaMode'] !== 'MASK'
            || (isset($material['alphaCutoff']) && !is_int($material['alphaCutoff']) && !is_float($material['alphaCutoff']))
            || (isset($metal['baseColorFactor']) && !is_array($metal['baseColorFactor']))
            || (isset($factor[3]) && !is_int($factor[3]) && !is_float($factor[3]))) {
            return false;
        }
        $cutoff = self::number($material['alphaCutoff'] ?? 0.5);
        $alpha = max(0.0, min(1.0, isset($factor[3]) ? self::number($factor[3]) : 1.0));
        if ($cutoff < 0) {
            return false;
        }
        if ($cutoff <= 0) {
            return null;
        }
        if (!isset($metal['baseColorTexture'])) {
            return $alpha >= $cutoff ? null : false;
        }

        return $alpha > 0 ? $cutoff / $alpha : false;
    }

    /**
     * What a material reflects straight on where it is no metal, as three works it out of how
     * much it bends light and of its specular colour.
     *
     * @param array<array-key, mixed> $extensions The material's
     * @return ?array{float, float, float} Null when a texture says it, or it is none of these
     */
    private static function gloss(array $extensions): ?array
    {
        $specular = self::of($extensions, 'KHR_materials_specular');
        $color = $specular['specularColorFactor'] ?? [1, 1, 1];
        if (isset($specular['specularTexture']) || isset($specular['specularColorTexture']) || !is_array($color)) {
            return null;
        }
        $ior = self::number(self::of($extensions, 'KHR_materials_ior')['ior'] ?? 1.5);
        // 0 is for a material that reflects its specular colour whole, as a metal does
        if ($ior < 1) {
            return null;
        }
        $straight = (($ior - 1) / ($ior + 1)) ** 2;
        $strength = self::unit($specular['specularFactor'] ?? 1);

        return [
            min(1.0, $straight * max(0.0, self::number($color[0] ?? 1))) * $strength,
            min(1.0, $straight * max(0.0, self::number($color[1] ?? 1))) * $strength,
            min(1.0, $straight * max(0.0, self::number($color[2] ?? 1))) * $strength,
        ];
    }

    private static function number(mixed $value): float
    {
        return is_int($value) || is_float($value) ? (float) $value : 0.0;
    }

    /**
     * @return ?array{float, float, float}
     */
    private static function color(mixed $factor): ?array
    {
        if (!is_array($factor) || !isset($factor[0], $factor[1], $factor[2])) {
            return null;
        }

        return [self::unit($factor[0]), self::unit($factor[1]), self::unit($factor[2])];
    }

    private static function unit(mixed $value): float
    {
        return is_int($value) || is_float($value) ? max(0.0, min(1.0, (float) $value)) : 0.0;
    }

    /**
     * Where a node puts what it holds.
     *
     * @param array<array-key, mixed> $node
     * @return ?list<float>
     */
    private static function matrix(array $node): ?array
    {
        $matrix = self::numbers($node, 'matrix', null, 16);
        if ($matrix !== null) {
            return [$matrix[0], $matrix[1], $matrix[2], $matrix[4], $matrix[5], $matrix[6], $matrix[8], $matrix[9], $matrix[10], $matrix[12], $matrix[13], $matrix[14]];
        }
        $move = self::numbers($node, 'translation', [0.0, 0.0, 0.0], 3);
        $turn = self::numbers($node, 'rotation', [0.0, 0.0, 0.0, 1.0], 4);
        $scale = self::numbers($node, 'scale', [1.0, 1.0, 1.0], 3);
        if (isset($node['matrix']) || $move === null || $turn === null || $scale === null) {
            return null;
        }
        [$x, $y, $z, $w] = [$turn[0], $turn[1], $turn[2], $turn[3]];
        [$sx, $sy, $sz] = [$scale[0], $scale[1], $scale[2]];

        return [
            (1 - 2 * ($y * $y + $z * $z)) * $sx, 2 * ($x * $y + $z * $w) * $sx, 2 * ($x * $z - $y * $w) * $sx,
            2 * ($x * $y - $z * $w) * $sy, (1 - 2 * ($x * $x + $z * $z)) * $sy, 2 * ($y * $z + $x * $w) * $sy,
            2 * ($x * $z + $y * $w) * $sz, 2 * ($y * $z - $x * $w) * $sz, (1 - 2 * ($x * $x + $y * $y)) * $sz,
            $move[0], $move[1], $move[2],
        ];
    }

    /**
     * @param array<array-key, mixed> $node
     * @param ?list<float> $default What it is when left out
     * @return ?list<float>
     */
    private static function numbers(array $node, string $name, ?array $default, int $count): ?array
    {
        if (!isset($node[$name])) {
            return $default;
        }
        $numbers = [];
        foreach (self::listOf($node, $name) as $value) {
            if (!is_int($value) && !is_float($value)) {
                return null;
            }
            $numbers[] = (float) $value;
        }

        return count($numbers) === $count ? $numbers : null;
    }

    /**
     * @param array<array-key, mixed> $from
     * @return list<mixed>
     */
    private static function listOf(array $from, string $name): array
    {
        $list = $from[$name] ?? null;

        return is_array($list) ? array_values($list) : [];
    }

    /**
     * @param array<array-key, mixed> $from
     */
    private static function int(array $from, string $name, int $default): int
    {
        $value = $from[$name] ?? $default;

        return is_int($value) ? $value : -1;
    }
}

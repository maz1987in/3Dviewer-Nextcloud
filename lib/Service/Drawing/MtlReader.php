<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * An OBJ's material library, read as the browser's OBJ loader reads it (parseMtlManually
 * and mtlColor in src/loaders/types/obj.js): each material a Phong one drawn from both
 * sides, in the colours as written, and over its texture (`map_Kd`) where it has one.
 *
 * A library the browser would draw otherwise is refused: one with a see-through material,
 * a texture that can't be opened here or that the browser looks for otherwise, a bump or
 * specular map it loads, and one whose text JavaScript reads otherwise than PHP does.
 */
final class MtlReader
{
    /** No library a program writes comes near it; a larger one is left to the browser. */
    public const MAX_BYTES = 1048576;

    /** What JavaScript's parseFloat() reads at the start of a word. */
    private const NUMBER = '/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/';

    /** The keys a JavaScript object lists first, in ascending order: those that are array indices. */
    private const INDEX = '/^(?:0|[1-9]\d{0,9})$/';
    private const MAX_INDEX = 4294967294;

    /** The maps the browser loads beside a texture line, as a bump map and as a specular one. */
    private const OTHER_MAPS = ['map_Bump' => 'bump', 'bump' => 'bump', 'map_bump' => 'bump', 'map_Ks' => 'shine', 'map_Ns' => 'shine'];

    /** A texture as WebGL takes up a picture, the right way up: v runs up it. */
    private const FLIPPED = [1.0, 0.0, 0.0, 0.0, -1.0, 1.0];

    /** The darkest colour a texture is drawn on, as luminance; one darker, but not black, is kept. */
    private const DARKEST_UNDER_TEXTURE = 0.05;

    private const BLANKS = " \t\n\r\v\f";

    /** A material the browser's plain object holds under this name is not the one written. */
    private const PROTO = '__proto__';

    /**
     * @param ?\Closure(string): ?Texture $texture The picture a texture names, as written,
     *   relative to the library; null when it can't be opened. Without it, a library with a
     *   texture is refused.
     * @return ?array<array-key, Surface> By name, first the one the browser takes first,
     *                                     or null for a library the browser draws otherwise
     */
    public static function read(string $text, ?\Closure $texture = null): ?array
    {
        if (strlen($text) > self::MAX_BYTES) {
            return null;
        }
        // JavaScript's trim() takes a byte-order mark off the first line
        if (str_starts_with($text, "\u{FEFF}")) {
            $text = substr($text, 3);
        }

        /** @var array<array-key, array{color: array{float, float, float}, specular: array{float, float, float}, shininess: float, texture: ?string, written: string, bump: string, shine: string}> $materials */
        $materials = [];
        $current = null;
        foreach (explode("\n", $text) as $line) {
            $line = trim($line, " \t\n\r\v\f");
            if ($line === '' || $line[0] === '#') {
                continue;
            }
            // Spaces and names are read otherwise by JavaScript outside ASCII
            if (preg_match('/[\x80-\xFF]/', $line) === 1) {
                return null;
            }
            $parts = preg_split('/[ \t\n\r\v\f]+/', $line) ?: [];
            $command = $parts[0];
            if ($command === 'newmtl') {
                $current = implode(' ', array_slice($parts, 1));
                if ($current === self::PROTO) {
                    return null;
                }
                $materials[$current] = [
                    'color' => [1.0, 1.0, 1.0],
                    'specular' => Surface::PHONG_SPECULAR,
                    'shininess' => Surface::PHONG_SHININESS,
                    // As the browser has it, and as written, with its spaces
                    'texture' => null,
                    'written' => '',
                    'bump' => '',
                    'shine' => '',
                ];
                continue;
            }
            if ($current === null) {
                continue;
            }
            $value = implode(' ', array_slice($parts, 1));
            if ($command === 'map_Kd') {
                $materials[$current]['texture'] = $value;
                $materials[$current]['written'] = trim(substr($line, 6), self::BLANKS);
            } elseif (isset(self::OTHER_MAPS[$command])) {
                $materials[$current][self::OTHER_MAPS[$command]] = $value;
            } elseif ($command === 'Kd') {
                $materials[$current]['color'] = self::color($parts, 1.0);
            } elseif ($command === 'Ks') {
                $materials[$current]['specular'] = self::color($parts, 0.0);
            } elseif ($command === 'Ns') {
                $shininess = self::parseFloat($parts[1] ?? '');
                // parseFloat(x) || 30
                $shininess = is_nan($shininess) || $shininess == 0 ? Surface::PHONG_SHININESS : $shininess;
                if (!is_finite($shininess) || $shininess < 0) {
                    return null;
                }
                $materials[$current]['shininess'] = $shininess;
            } elseif ($command === 'd') {
                if (self::parseFloat($parts[1] ?? '') < 1) {
                    return null;
                }
            } elseif ($command === 'Tr') {
                if (self::parseFloat($parts[1] ?? '') > 0) {
                    return null;
                }
            }
        }
        if ($materials === []) {
            return null;
        }
        $maps = self::textures($materials, $texture, $text);
        if ($maps === null) {
            return null;
        }

        $first = $rest = [];
        foreach ($materials as $name => $material) {
            $map = $maps[(string) $material['texture']] ?? null;
            $color = $material['color'];
            [$r, $g, $b] = $color;
            $luminance = $r * 0.299 + $g * 0.587 + $b * 0.114;
            // Drawn at the picture's own brightness, unless near black on purpose
            if ($material['texture'] !== null && $material['texture'] !== '' && ($luminance > self::DARKEST_UNDER_TEXTURE || $luminance == 0)) {
                $color = [1.0, 1.0, 1.0];
            }
            $surface = Surface::phong($color, true, $material['specular'], $material['shininess'], $map === null ? null : new Maps($map));
            $name = (string) $name;
            if (preg_match(self::INDEX, $name) === 1 && (int) $name <= self::MAX_INDEX) {
                $first[(int) $name] = $surface;
            } else {
                $rest[] = [$name, $surface];
            }
        }
        ksort($first);
        $ordered = $first;
        foreach ($rest as [$name, $surface]) {
            $ordered[$name] = $surface;
        }

        return $ordered;
    }

    /**
     * The library's textures, each opened once, by the name the materials give them; null
     * when the browser would look for one otherwise, or load a bump or specular map, or one
     * can't be opened.
     *
     * @param array<array-key, array{texture: ?string, written: string, bump: string, shine: string, ...}> $materials
     * @param ?\Closure(string): ?Texture $open
     * @param string $text The library, for the pictures the browser fetches with it
     * @return ?array<string, TextureMap>
     */
    private static function textures(array $materials, ?\Closure $open, string $text): ?array
    {
        // By the name the browser finds it by, which is after the last folder, in any case
        /** @var array<string, string> $named */
        $named = [];
        $textureLine = false;
        foreach ($materials as $material) {
            $reference = $material['texture'];
            $textureLine = $textureLine || $reference !== null;
            if ($reference === null || $reference === '') {
                continue;
            }
            // The browser looks for the whole line, which a map with options, or with a run of
            // spaces, is not the name of; and decodes it, or takes it for a place elsewhere
            if ($open === null || $reference[0] === '-' || strpbrk($reference, '%:') !== false || $reference !== $material['written']) {
                return null;
            }
            $name = strtolower((string) preg_replace('#^.*[/\\\\]#', '', $reference));
            if (($named[$name] ?? $reference) !== $reference) {
                return null;
            }
            $named[$name] = $reference;
        }
        // Bump and specular maps load beside a texture line, even an empty one. One with
        // options is looked for by the whole line, and found by none, unless a folder in it
        // leaves a name after it.
        if ($textureLine) {
            foreach ($materials as $material) {
                foreach ([$material['bump'], $material['shine']] as $map) {
                    if ($map !== '' && ($map[0] !== '-' || strpbrk($map, '/\\%') !== false)) {
                        return null;
                    }
                }
            }
        }

        if ($named !== [] && !self::foundFirst($named, $text)) {
            return null;
        }

        $maps = [];
        foreach ($named as $reference) {
            $picture = $open === null ? null : $open($reference);
            if ($picture === null) {
                return null;
            }
            $maps[$reference] = new TextureMap($picture, new Sampler(), 0, self::FLIPPED);
        }

        return $maps;
    }

    /**
     * Whether each texture is the first picture of its name the browser fetches with the
     * library, as it takes the first (createTextureLoader in src/loaders/types/obj.js): it
     * fetches every map's picture, in turn, whatever the map and wherever it is
     * (parseMtlTexturePaths and mtlMapPath in src/loaders/multiFileHelpers.js), its name the
     * last part of its path.
     *
     * @param array<string, string> $named The textures, by their lowercase names
     */
    private static function foundFirst(array $named, string $text): bool
    {
        // JavaScript ends a line at these too
        if (preg_match('/\xE2\x80[\xA8\xA9]/', $text) === 1) {
            return false;
        }
        $first = [];
        foreach (preg_split('/[\r\n]/', $text) ?: [] as $line) {
            if (preg_match('/^[ \t\v\f]*(?:map_[A-Za-z0-9_]+|bump|refl)[ \t\v\f]+(.*)$/', $line, $map) !== 1) {
                // A map after a space outside ASCII, in a comment, which JavaScript takes for one
                if (preg_match('/[\x80-\xFF]/', $line) === 1 && preg_match('/map_|bump|refl/', $line) === 1) {
                    return false;
                }
                continue;
            }
            $value = trim($map[1], self::BLANKS);
            if (str_starts_with($value, '-')) {
                $words = preg_split('/[ \t\n\r\v\f]+/', $value) ?: [];
                $value = (string) end($words);
            }
            $first[strtolower((string) preg_replace('#^.*[/\\\\]#', '', $value))] ??= $value;
        }
        foreach ($named as $name => $reference) {
            if (($first[$name] ?? null) !== $reference) {
                return false;
            }
        }

        return true;
    }

    /**
     * mtlColor(): the numbers written, green and blue the red where they are not given,
     * and a decimal comma read as a point.
     *
     * @param list<string> $parts
     * @return array{float, float, float}
     */
    private static function color(array $parts, float $fallback): array
    {
        $number = static function (?string $word): ?float {
            if ($word === null) {
                return null;
            }
            $value = self::parseFloat(preg_replace('/,/', '.', $word, 1) ?? $word);

            return is_finite($value) ? $value : null;
        };
        $r = $number($parts[1] ?? null) ?? $fallback;

        return [$r, $number($parts[2] ?? null) ?? $r, $number($parts[3] ?? null) ?? $r];
    }

    /**
     * JavaScript's parseFloat(): the number a word starts with, NAN for none.
     *
     * @internal Also how ObjReader reads a place on a texture
     */
    public static function parseFloat(string $word): float
    {
        $word = ltrim($word, " \t\n\r\v\f");
        if (preg_match('/^([+-]?)Infinity/', $word, $sign) === 1) {
            return $sign[1] === '-' ? -INF : INF;
        }

        return preg_match(self::NUMBER, $word, $match) === 1 ? (float) $match[0] : NAN;
    }
}

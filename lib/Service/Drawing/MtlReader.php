<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * An OBJ's material library, read as the browser's OBJ loader reads it (parseMtlManually
 * and mtlColor in src/loaders/types/obj.js): each material a Phong one drawn from both
 * sides, in the colours as written.
 *
 * A library the browser would draw otherwise is refused: one with a texture or a
 * see-through material, and one whose text JavaScript reads otherwise than PHP does.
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

    /** What the browser loads as a texture. */
    private const MAPS = ['map_Kd', 'map_Bump', 'bump', 'map_bump', 'map_Ks', 'map_Ns'];

    /** A material the browser's plain object holds under this name is not the one written. */
    private const PROTO = '__proto__';

    /**
     * @return ?array<array-key, Surface> By name, first the one the browser takes first,
     *                                     or null for a library the browser draws otherwise
     */
    public static function read(string $text): ?array
    {
        if (strlen($text) > self::MAX_BYTES) {
            return null;
        }
        // JavaScript's trim() takes a byte-order mark off the first line
        if (str_starts_with($text, "\u{FEFF}")) {
            $text = substr($text, 3);
        }

        /** @var array<array-key, array{color: array{float, float, float}, specular: array{float, float, float}, shininess: float}> $materials */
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
                $materials[$current] = ['color' => [1.0, 1.0, 1.0], 'specular' => Surface::PHONG_SPECULAR, 'shininess' => Surface::PHONG_SHININESS];
                continue;
            }
            if ($current === null) {
                continue;
            }
            if (in_array($command, self::MAPS, true)) {
                // An empty one loads nothing
                if (trim(implode(' ', array_slice($parts, 1))) !== '') {
                    return null;
                }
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

        $first = $rest = [];
        foreach ($materials as $name => $material) {
            $surface = Surface::phong($material['color'], true, $material['specular'], $material['shininess']);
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
     */
    private static function parseFloat(string $word): float
    {
        $word = ltrim($word, " \t\n\r\v\f");
        if (preg_match('/^([+-]?)Infinity/', $word, $sign) === 1) {
            return $sign[1] === '-' ? -INF : INF;
        }

        return preg_match(self::NUMBER, $word, $match) === 1 ? (float) $match[0] : NAN;
    }
}

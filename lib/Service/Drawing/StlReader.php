<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * STL, binary and text: triangles and nothing else. One with colours of its own is left to
 * the browser.
 */
final class StlReader implements IMeshReader
{
    /** Triangles between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    /** Bytes before a binary STL's triangles, and bytes of one. */
    private const HEADER_SIZE = 84;
    private const TRIANGLE_SIZE = 50;

    /** What the header of a binary STL with colours holds, and in how many of its bytes three looks for it. */
    private const COLOURED = 'COLOR=';
    private const COLOURED_WITHIN = 76;

    public function accepts(string $head): bool
    {
        return strlen($head) >= self::HEADER_SIZE;
    }

    public function read(string $bytes, Deadline $deadline): ?Mesh
    {
        // The loaders' own material (BaseLoader.js): 0x888888
        $grey = Surface::linear(0x88 / 255);
        $surface = Surface::standard([$grey, $grey, $grey], true, 0.1, 0.8);

        $length = strlen($bytes);
        // "solid" begins many binary files too, so the size tells
        if ($length >= self::HEADER_SIZE) {
            $header = unpack('Vcount', $bytes, self::HEADER_SIZE - 4);
            $count = $header === false ? 0 : (int) $header['count'];
            if ($count > 0 && $length >= self::HEADER_SIZE + $count * self::TRIANGLE_SIZE) {
                if (str_contains(substr($bytes, 0, self::COLOURED_WITHIN), self::COLOURED)) {
                    return null;
                }

                // After the normal, which is worked out from the corners instead: many files leave it 0
                return new Mesh([new Part($bytes, $count, $surface, stride: self::TRIANGLE_SIZE, offset: self::HEADER_SIZE + 12)], true);
            }
        }
        if (preg_match('/^\s*solid\b/i', substr($bytes, 0, 256)) !== 1) {
            return null;
        }

        $packed = '';
        $corners = [];
        $at = 0;
        $read = 0;
        $word = str_contains($bytes, 'vertex') ? 'vertex' : 'VERTEX';
        while (($at = strpos($bytes, $word, $at)) !== false) {
            $at += 6;
            $numbers = sscanf(substr($bytes, $at, 120), '%f %f %f');
            if (!is_array($numbers) || !isset($numbers[0], $numbers[1], $numbers[2])) {
                return null;
            }
            array_push($corners, (float) $numbers[0], (float) $numbers[1], (float) $numbers[2]);
            if (count($corners) === 9) {
                $packed .= pack('g9', ...$corners);
                $corners = [];
                $read++;
                if ($read % self::CLOCK_EVERY === 0 && !$deadline->keepsUp($at / $length, 0.5)) {
                    return null;
                }
            }
        }

        return $read === 0 ? null : new Mesh([new Part($packed, $read, $surface)], true);
    }
}

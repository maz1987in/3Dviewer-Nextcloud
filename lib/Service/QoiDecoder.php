<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

/**
 * Turns a QOI picture into a PNG.
 *
 * Prusa's newer printers show QOI pictures, so it is often the only kind in the G-code
 * sliced for them. PHP has no decoder for it, and the format is a page long
 * (https://qoiformat.org/qoi-specification.pdf).
 */
final class QoiDecoder
{
    private const HEADER_SIZE = 14;

    /**
     * @param int $maxSide The widest or tallest picture to decode
     * @return ?string The PNG, or null when it is not a QOI picture of that size
     */
    public static function toPng(string $qoi, int $maxSide): ?string
    {
        if (strlen($qoi) < self::HEADER_SIZE || !str_starts_with($qoi, 'qoif')) {
            return null;
        }
        $header = unpack('Nwidth/Nheight', $qoi, 4);
        if ($header === false) {
            return null;
        }
        $width = (int) $header['width'];
        $height = (int) $header['height'];
        if ($width < 1 || $height < 1 || $width > $maxSide || $height > $maxSide) {
            return null;
        }

        // Each PNG row begins with its filter: 0, none
        $rows = '';
        $index = array_fill(0, 64, "\0\0\0\0");
        $red = $green = $blue = 0;
        $alpha = 255;
        $pixel = "\0\0\0\xFF";
        $run = 0;
        $at = self::HEADER_SIZE;
        $length = strlen($qoi);

        for ($y = 0; $y < $height; $y++) {
            $row = "\0";
            for ($x = 0; $x < $width; $x++) {
                if ($run > 0) {
                    $run--;
                    $row .= $pixel;
                    continue;
                }
                // The longest chunk is five bytes; one cut short ends the picture
                if ($at >= $length) {
                    return null;
                }
                $byte = ord($qoi[$at++]);
                if ($byte === 0xFE || $byte === 0xFF) {
                    $channels = $byte - 0xFB;
                    if ($at + $channels > $length) {
                        return null;
                    }
                    $red = ord($qoi[$at]);
                    $green = ord($qoi[$at + 1]);
                    $blue = ord($qoi[$at + 2]);
                    if ($channels === 4) {
                        $alpha = ord($qoi[$at + 3]);
                    }
                    $at += $channels;
                } elseif ($byte < 0x40) {
                    $pixel = $index[$byte];
                    $red = ord($pixel[0]);
                    $green = ord($pixel[1]);
                    $blue = ord($pixel[2]);
                    $alpha = ord($pixel[3]);
                } elseif ($byte < 0x80) {
                    $red = ($red + (($byte >> 4) & 3) - 2) & 255;
                    $green = ($green + (($byte >> 2) & 3) - 2) & 255;
                    $blue = ($blue + ($byte & 3) - 2) & 255;
                } elseif ($byte < 0xC0) {
                    if ($at >= $length) {
                        return null;
                    }
                    $second = ord($qoi[$at++]);
                    $change = ($byte & 63) - 32;
                    $red = ($red + $change - 8 + ($second >> 4)) & 255;
                    $green = ($green + $change) & 255;
                    $blue = ($blue + $change - 8 + ($second & 15)) & 255;
                } else {
                    $run = $byte & 63;
                }
                $pixel = chr($red) . chr($green) . chr($blue) . chr($alpha);
                $index[($red * 3 + $green * 5 + $blue * 7 + $alpha * 11) % 64] = $pixel;
                $row .= $pixel;
            }
            $rows .= $row;
        }

        $data = gzcompress($rows, 6);
        if ($data === false) {
            return null;
        }

        return "\x89PNG\r\n\x1A\n"
            . self::chunk('IHDR', pack('NNCCCCC', $width, $height, 8, 6, 0, 0, 0))
            . self::chunk('IDAT', $data)
            . self::chunk('IEND', '');
    }

    private static function chunk(string $type, string $data): string
    {
        return pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));
    }
}

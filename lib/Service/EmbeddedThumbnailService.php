<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\Files\File;

/**
 * The picture a file carries of itself, as slicers and FreeCAD save one.
 *
 * Every other thumbnail is drawn by a browser (ThumbnailService), so a file nobody has
 * come across in one has none, which is how the mobile apps and a folder filled by a sync
 * client used to show. G-code, 3MF and FreeCAD files mostly hold a picture already, and
 * taking it out needs neither a browser nor a renderer.
 */
class EmbeddedThumbnailService
{
    /** Extensions of the files that may hold a picture. */
    private const GCODE_EXTENSIONS = ['gcode', 'gco', 'g'];
    private const BINARY_GCODE_EXTENSIONS = ['bgcode'];
    private const ZIP_EXTENSIONS = ['3mf', 'fcstd'];

    /** Slicers put the pictures before the moves; this much of the file is searched. */
    private const HEAD_BYTES = 2097152;

    private const MAX_IMAGE_BYTES = 8388608;

    /** Printers want a 16 or 32 pixel icon too, which is no thumbnail. */
    private const MIN_SIDE = 48;

    /** The largest side stored, and the largest decoded to make it smaller. */
    private const MAX_SIDE = 1024;
    private const MAX_DECODED_SIDE = 2048;

    /**
     * The pictures in a ZIP, the preferred first: the plate as Bambu Studio and OrcaSlicer
     * draw it, the thumbnail of PrusaSlicer and the 3MF specification, and FreeCAD's.
     */
    private const ZIP_PICTURES = [
        '#^Metadata/plate_\d{1,4}\.png$#i',
        '#^Metadata/thumbnail\.(?:png|jpe?g)$#i',
        '#^thumbnails/thumbnail\.(?:png|jpe?g)$#i',
        '#^(?:Metadata|Thumbnails?|3D/Thumbnails?)/[^/]{1,128}\.(?:png|jpe?g)$#i',
    ];

    private const BINARY_HEADER_SIZE = 10;
    private const BINARY_GCODE_BLOCK = 1;
    private const BINARY_THUMBNAIL_BLOCK = 5;

    /**
     * Whether files of this extension may hold a picture. Whether one does is only known
     * once it is read.
     */
    public function mayHold(string $extension): bool
    {
        return in_array(
            strtolower($extension),
            [...self::GCODE_EXTENSIONS, ...self::BINARY_GCODE_EXTENSIONS, ...self::ZIP_EXTENSIONS],
            true
        );
    }

    /**
     * @return ?string The file's own picture as a PNG that ThumbnailService accepts, or null
     * @throws \Throwable If the storage can't be read
     */
    public function extract(File $file): ?string
    {
        $extension = strtolower(pathinfo($file->getName(), PATHINFO_EXTENSION));
        if (!$this->mayHold($extension)) {
            return null;
        }
        $stream = $file->fopen('rb');
        if (!is_resource($stream)) {
            return null;
        }

        try {
            foreach ($this->pictures($stream, $extension) as $picture) {
                $png = $this->toPng($picture);
                if ($png !== null) {
                    return $png;
                }
            }
        } finally {
            fclose($stream);
        }

        return null;
    }

    /**
     * @param resource $stream
     * @return iterable<string> The pictures in the file, the best first
     */
    private function pictures($stream, string $extension): iterable
    {
        if (in_array($extension, self::ZIP_EXTENSIONS, true)) {
            return $this->fromZip($stream);
        }
        $head = (string) stream_get_contents($stream, self::HEAD_BYTES);
        $pictures = str_starts_with($head, 'GCDE') ? $this->fromBinaryGcode($head) : $this->fromGcode($head);
        // Largest first
        usort($pictures, static fn (array $a, array $b): int => $b['area'] <=> $a['area']);

        return array_column($pictures, 'data');
    }

    /**
     * @param resource $stream
     * @return iterable<string>
     */
    private function fromZip($stream): iterable
    {
        $zip = new ZipEntryReader($stream);
        $names = $zip->names();
        foreach (self::ZIP_PICTURES as $pattern) {
            $matches = array_filter($names, static fn (string $name): bool => preg_match($pattern, $name) === 1);
            if ($matches === []) {
                continue;
            }
            // plate_2 before plate_10; the first of its kind is the one to show
            natcasesort($matches);
            $picture = $zip->read(reset($matches), self::MAX_IMAGE_BYTES);
            if ($picture !== null) {
                yield $picture;
            }
        }
    }

    /**
     * Pictures in the comments of plain G-code, as PrusaSlicer introduced them and most
     * slicers have followed: `; thumbnail begin 220x124 8412`, lines of base64, and
     * `; thumbnail end`.
     *
     * @return list<array{area: int, data: string}>
     */
    private function fromGcode(string $head): array
    {
        $pictures = [];
        $at = 0;
        while (preg_match('/^; ?thumbnail(_JPG|_QOI)? begin (\d{1,5})[x ](\d{1,5})\b[^\n]{0,64}\n/m', $head, $match, PREG_OFFSET_CAPTURE, $at) === 1) {
            $start = $match[0][1] + strlen($match[0][0]);
            $end = strpos($head, "\n; thumbnail{$match[1][0]} end", $start - 1);
            if ($end === false) {
                break;
            }
            $data = base64_decode(preg_replace('/[^A-Za-z0-9+\/=]/', '', substr($head, $start, $end - $start)) ?? '', true);
            if ($data !== false && $data !== '') {
                $pictures[] = ['area' => (int) $match[2][0] * (int) $match[3][0], 'data' => $data];
            }
            $at = $end + 1;
        }

        return $pictures;
    }

    /**
     * Pictures in Prusa's binary G-code, each a block of its own before the moves.
     *
     * @see https://github.com/prusa3d/libbgcode/blob/main/doc/specifications.md
     * @return list<array{area: int, data: string}>
     */
    private function fromBinaryGcode(string $head): array
    {
        $pictures = [];
        $length = strlen($head);
        if ($length < self::BINARY_HEADER_SIZE) {
            return [];
        }
        $checksum = substr($head, 8, 2) === "\1\0" ? 4 : 0;
        $at = self::BINARY_HEADER_SIZE;
        while ($at + 12 <= $length) {
            $block = unpack('vtype/vcompression/Vsize/Vstored', $head, $at);
            if ($block === false || $block['type'] === self::BINARY_GCODE_BLOCK) {
                break;
            }
            $compressed = $block['compression'] !== 0;
            $at += $compressed ? 12 : 8;
            $stored = (int) ($compressed ? $block['stored'] : $block['size']);
            $parameters = $block['type'] === self::BINARY_THUMBNAIL_BLOCK ? 6 : 2;
            if ($at + $parameters + $stored > $length) {
                break;
            }
            // A picture is compressed already, so its block never is
            if ($parameters === 6 && !$compressed) {
                $size = unpack('vformat/vwidth/vheight', $head, $at);
                if ($size !== false) {
                    $pictures[] = [
                        'area' => (int) $size['width'] * (int) $size['height'],
                        'data' => substr($head, $at + $parameters, $stored),
                    ];
                }
            }
            $at += $parameters + $stored + $checksum;
        }

        return $pictures;
    }

    /**
     * @return ?string The picture as a PNG within the size a thumbnail may have, or null
     */
    private function toPng(string $picture): ?string
    {
        if (str_starts_with($picture, 'qoif')) {
            $picture = QoiDecoder::toPng($picture, self::MAX_SIDE) ?? '';
        }
        // Reads the header only, so a picture too large to decode is never decoded
        $info = $picture === '' ? false : @getimagesizefromstring($picture);
        if ($info === false) {
            return null;
        }
        [$width, $height, $type] = $info;
        if (min($width, $height) < self::MIN_SIDE || max($width, $height) > self::MAX_DECODED_SIDE) {
            return null;
        }
        if ($type === IMAGETYPE_PNG && max($width, $height) <= self::MAX_SIDE && strlen($picture) <= ThumbnailService::MAX_BYTES) {
            return $picture;
        }
        if (!in_array($type, [IMAGETYPE_PNG, IMAGETYPE_JPEG], true)) {
            return null;
        }

        return $this->redraw($picture, $width, $height);
    }

    /**
     * A JPEG, or a PNG too large to keep, drawn again as a PNG no larger than half the limit.
     */
    private function redraw(string $picture, int $width, int $height): ?string
    {
        if (!function_exists('imagecreatefromstring')) {
            return null;
        }
        $source = @imagecreatefromstring($picture);
        if ($source === false) {
            return null;
        }
        $scale = min(1, self::MAX_SIDE / 2 / max($width, $height));
        $newWidth = max(1, (int) round($width * $scale));
        $newHeight = max(1, (int) round($height * $scale));
        $target = imagecreatetruecolor($newWidth, $newHeight);
        if ($target === false) {
            return null;
        }
        imagealphablending($target, false);
        imagesavealpha($target, true);
        imagecopyresampled($target, $source, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        ob_start();
        $drawn = imagepng($target);
        $png = (string) ob_get_clean();

        return $drawn && $png !== '' && strlen($png) <= ThumbnailService::MAX_BYTES ? $png : null;
    }
}

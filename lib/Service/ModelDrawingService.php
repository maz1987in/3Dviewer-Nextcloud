<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\GlbReader;
use OCA\ThreeDViewer\Service\Drawing\IMeshReader;
use OCA\ThreeDViewer\Service\Drawing\MeshRenderer;
use OCA\ThreeDViewer\Service\Drawing\ObjReader;
use OCA\ThreeDViewer\Service\Drawing\PlyReader;
use OCA\ThreeDViewer\Service\Drawing\StlReader;
use OCA\ThreeDViewer\Service\Drawing\ThreeMfReader;
use OCP\Files\File;

/**
 * Thumbnails drawn by the server, for models nobody has opened in a browser: the mobile
 * apps, and folders filled by a sync client, show them too.
 *
 * Only the simple ones: a model in plain colours looks here as it does in the browser. A
 * thumbnail is kept until its file changes, so a model with a texture, or anything else the
 * readers in Drawing/ don't know, is left to the browser, and so is one too large to be
 * drawn in MAX_SECONDS.
 */
class ModelDrawingService
{
    /** The largest file read: about a million triangles in a binary STL. */
    public const MAX_BYTES = 52428800;

    private const MAX_SECONDS = 4.0;

    /** @var array<string, class-string<IMeshReader>> */
    private const READERS = [
        'stl' => StlReader::class,
        'obj' => ObjReader::class,
        'ply' => PlyReader::class,
        'glb' => GlbReader::class,
    ];

    /** In a ZIP, which is read a piece at a time. */
    private const PACKAGE = '3mf';

    /** A file sliced for the printer, whose picture is of its toolpath. */
    private const SLICED = '/\.gcode\.3mf$/i';

    /**
     * The memory a model takes while it is drawn, as a multiple of its size and on top of
     * it. Both were measured and rounded up; a ZIP is counted by what it may unpack to.
     */
    private const MEMORY_FACTORS = ['stl' => 2, 'obj' => 4, 'ply' => 18, 'glb' => 10, self::PACKAGE => 35];
    private const MEMORY_BASE = 67108864;

    /** No 3MF takes more: ThreeMfReader limits what it unpacks and how much of it is placed. */
    private const PACKAGE_MEMORY = 356515840;

    /**
     * Whether a file is of a kind and a size the server may draw. Whether it does is only
     * known once the file is read.
     */
    public function mayDraw(string $name, int $size): bool
    {
        $extension = strtolower(pathinfo($name, PATHINFO_EXTENSION));

        return (isset(self::READERS[$extension]) || ($extension === self::PACKAGE && preg_match(self::SLICED, $name) !== 1))
            && $size > 0
            && $size <= self::MAX_BYTES;
    }

    /**
     * @return ?string A transparent PNG, or null when the browser has to draw it
     * @throws \Throwable If the storage can't be read
     */
    public function draw(File $file): ?string
    {
        $size = (int) $file->getSize();
        $extension = strtolower(pathinfo($file->getName(), PATHINFO_EXTENSION));
        if (!$this->mayDraw($file->getName(), $size) || !self::hasMemoryFor($extension, $size)) {
            return null;
        }
        $deadline = new Deadline(self::MAX_SECONDS);
        $stream = $file->fopen('rb');
        if (!is_resource($stream)) {
            return null;
        }

        try {
            if ($extension === self::PACKAGE) {
                $mesh = ThreeMfReader::read(new ZipEntryReader($stream), $deadline);
            } else {
                $reader = new (self::READERS[$extension])();
                $bytes = (string) stream_get_contents($stream, IMeshReader::HEAD_BYTES);
                if (!$reader->accepts($bytes)) {
                    return null;
                }
                $bytes .= (string) stream_get_contents($stream, self::MAX_BYTES);
                $mesh = $reader->read($bytes, $deadline);
                unset($bytes);
            }
        } finally {
            fclose($stream);
        }

        return $mesh === null ? null : (new MeshRenderer())->render($mesh, $deadline);
    }

    /**
     * Running out of memory can't be caught, so a model that might is not begun.
     */
    private static function hasMemoryFor(string $extension, int $size): bool
    {
        $needed = $size * self::MEMORY_FACTORS[$extension];
        if ($extension === self::PACKAGE) {
            $needed = min($needed, self::PACKAGE_MEMORY);
        }
        // 512M or 1G, or a number of bytes
        $setting = trim((string) ini_get('memory_limit'));
        $limit = (int) $setting * match (strtoupper(substr($setting, -1))) {
            'G' => 1073741824,
            'M' => 1048576,
            'K' => 1024,
            default => 1,
        };

        return $limit <= 0 || $needed + self::MEMORY_BASE < $limit - memory_get_usage();
    }
}

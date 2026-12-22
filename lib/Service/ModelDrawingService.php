<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\GlbReader;
use OCA\ThreeDViewer\Service\Drawing\IMeshReader;
use OCA\ThreeDViewer\Service\Drawing\Memory;
use OCA\ThreeDViewer\Service\Drawing\MeshRenderer;
use OCA\ThreeDViewer\Service\Drawing\MtlReader;
use OCA\ThreeDViewer\Service\Drawing\ObjReader;
use OCA\ThreeDViewer\Service\Drawing\PlyReader;
use OCA\ThreeDViewer\Service\Drawing\StlReader;
use OCA\ThreeDViewer\Service\Drawing\ThreeMfReader;
use OCP\Files\File;

/**
 * Thumbnails drawn by the server, for models nobody has opened in a browser: the mobile
 * apps, and folders filled by a sync client, show them too.
 *
 * Only those that look here as they do in the browser: models in plain colours, and GLB files
 * with textures. A thumbnail is kept until its file changes, so a model with anything the
 * readers in Drawing/ don't know is left to the browser, and so is one too large to be drawn
 * in MAX_SECONDS.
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
     * what drawing takes anyway (Memory). Measured and rounded up; a ZIP is counted by what
     * it may unpack to, and a GLB, whose size is mostly its textures, by its reader as it goes.
     */
    private const MEMORY_FACTORS = ['stl' => 2, 'obj' => 4, 'ply' => 18, 'glb' => 2, self::PACKAGE => 35];

    /** No 3MF takes more: ThreeMfReader limits what it unpacks and how much of it is placed. */
    private const PACKAGE_MEMORY = 356515840;

    /** An OBJ that names a material library, as ObjReader finds one. */
    private const MTLLIB = '/^[\s\x80-\xFF]*mtllib\s/mi';

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly ModelDependencyResolver $dependencies,
    ) {
    }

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
                $bytes = (string) stream_get_contents($stream, IMeshReader::HEAD_BYTES);
                $reader = $extension === 'obj' ? $this->objReader($file, $bytes) : new (self::READERS[$extension])();
                if ($reader === null || !$reader->accepts($bytes)) {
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
     * An OBJ's reader, with the materials of the library it names; null when the library
     * is not found, or is one the browser draws otherwise (MtlReader).
     */
    private function objReader(File $file, string $head): ?ObjReader
    {
        if (preg_match(self::MTLLIB, $head) !== 1) {
            return new ObjReader();
        }

        try {
            $stream = $this->dependencies->materialLibrary($file, $head)?->fopen('rb');
        } catch (\Exception) {
            // Locked, say: the browser draws it with the library when it can read it
            return null;
        }
        if (!is_resource($stream)) {
            return null;
        }

        try {
            $materials = MtlReader::read((string) stream_get_contents($stream, MtlReader::MAX_BYTES + 1));
        } finally {
            fclose($stream);
        }

        return $materials === null ? null : new ObjReader($materials);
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

        return Memory::has($needed);
    }
}

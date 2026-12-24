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
use OCA\ThreeDViewer\Service\Drawing\Texture;
use OCA\ThreeDViewer\Service\Drawing\TexturePace;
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

    /** The most pixels of an OBJ's textures kept, four of 2048 by 2048; one with more is left to the browser. */
    private const TEXTURE_PIXELS = 16777216;

    /** The smaller copies of those, made as it is drawn: a third of their four bytes a pixel. */
    private const TEXTURE_COPIES_MEMORY = 25165824;

    /** An OBJ that names a material library, as ObjReader finds one. */
    private const MTLLIB = '/^[\s\x80-\xFF]*mtllib\s/mi';

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly ModelDependencyResolver $dependencies,
        private readonly CompanionAudience $audience,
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
     * @param bool $settled Set to whether one that wasn't drawn wouldn't be the next time
     *   either: this server is too slow for it, or it has something the readers don't know.
     *   Not so when memory was short, or the storage or a file it needs was the reason.
     * @return ?string A transparent PNG, or null when the browser has to draw it
     * @throws \Throwable If the storage can't be read
     */
    public function draw(File $file, bool &$settled = false): ?string
    {
        $settled = false;
        $deadline = new Deadline(self::MAX_SECONDS);
        $shortages = Memory::shortages();
        $ownDoing = false;
        $png = $this->drawInTime($file, $deadline, $ownDoing);
        $settled = $png === null && ($deadline->missed() || ($ownDoing && Memory::shortages() === $shortages));

        return $png;
    }

    /**
     * @param bool $ownDoing Set to whether nothing but the file itself decides: it was read
     *   as far as was asked, and needs no other
     */
    private function drawInTime(File $file, Deadline $deadline, bool &$ownDoing): ?string
    {
        $size = (int) $file->getSize();
        $extension = strtolower(pathinfo($file->getName(), PATHINFO_EXTENSION));
        if (!$this->mayDraw($file->getName(), $size) || !self::hasMemoryFor($extension, $size)) {
            return null;
        }
        $stream = $file->fopen('rb');
        if (!is_resource($stream)) {
            return null;
        }

        try {
            if ($extension === self::PACKAGE) {
                $ownDoing = true;
                $mesh = ThreeMfReader::read(new ZipEntryReader($stream), $deadline);
            } else {
                $bytes = (string) stream_get_contents($stream, IMeshReader::HEAD_BYTES);
                $alone = $extension !== 'obj' || preg_match(self::MTLLIB, $bytes) !== 1;
                $ownDoing = $alone && strlen($bytes) === min($size, IMeshReader::HEAD_BYTES);
                $textured = false;
                $reader = $extension === 'obj' ? $this->objReader($file, $bytes, $deadline, $textured) : new (self::READERS[$extension])();
                // Its textures are kept while it is read and drawn
                if ($reader === null || !$reader->accepts($bytes) || ($textured && !self::hasMemoryFor($extension, $size, self::TEXTURE_COPIES_MEMORY))) {
                    return null;
                }
                $bytes .= (string) stream_get_contents($stream, self::MAX_BYTES);
                $ownDoing = $alone && strlen($bytes) === $size;
                $mesh = $reader->read($bytes, $deadline);
                unset($bytes);
            }
        } finally {
            fclose($stream);
        }

        return $mesh === null ? null : (new MeshRenderer())->render($mesh, $deadline);
    }

    /**
     * An OBJ's reader, with the materials of the library it names and their textures; null
     * when the library or a texture is not found, may not be seen by everyone who can open
     * the model (CompanionAudience), or is one the browser draws otherwise (MtlReader).
     *
     * @param bool $textured Set to whether a texture was opened
     */
    private function objReader(File $file, string $head, Deadline $deadline, bool &$textured): ?ObjReader
    {
        if (preg_match(self::MTLLIB, $head) !== 1) {
            return new ObjReader();
        }

        // The picture is kept for everyone who can open the model
        if ($this->audience->reach([$file]) === CompanionReach::None) {
            return null;
        }
        $library = $this->dependencies->materialLibrary($file, $head);
        $text = $library === null ? null : self::contents($library, MtlReader::MAX_BYTES + 1);
        if ($library === null || $text === null) {
            return null;
        }
        $pace = new TexturePace($deadline, self::TEXTURE_PIXELS);
        $materials = MtlReader::read($text, function (string $reference) use ($file, $library, $pace, &$textured): ?Texture {
            $picture = $this->dependencies->libraryTexture($file, $library, $reference);
            $bytes = $picture === null ? null : self::contents($picture, ModelDependencyResolver::MAX_TEXTURE_BYTES);
            $textured = true;

            return $bytes === null ? null : $pace->open($bytes, true);
        });

        return $materials === null ? null : new ObjReader($materials);
    }

    /**
     * A companion's bytes, up to so many; null when it can't be read. Locked, say: the
     * browser draws the model with it when it can read it.
     */
    private static function contents(File $file, int $most): ?string
    {
        try {
            $stream = $file->fopen('rb');
        } catch (\Exception) {
            return null;
        }
        if (!is_resource($stream)) {
            return null;
        }

        try {
            $bytes = stream_get_contents($stream, $most);
        } finally {
            fclose($stream);
        }

        return $bytes === false ? null : $bytes;
    }

    /**
     * Running out of memory can't be caught, so a model that might is not begun.
     */
    private static function hasMemoryFor(string $extension, int $size, int $more = 0): bool
    {
        $needed = $size * self::MEMORY_FACTORS[$extension] + $more;
        if ($extension === self::PACKAGE) {
            $needed = min($needed, self::PACKAGE_MEMORY);
        }

        return Memory::has($needed);
    }
}

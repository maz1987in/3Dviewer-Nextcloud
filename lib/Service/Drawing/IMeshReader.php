<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Reads the triangles out of a file of one format.
 *
 * Files come from users. A reader gives null, never an error, for a damaged or crafted
 * file, and for one with something in it that MeshRenderer would draw differently from the
 * browser, such as see-through glass: a thumbnail is kept until the file changes, so a wrong one
 * would stand in the way of the browser's.
 */
interface IMeshReader
{
    /** Bytes of a file's beginning that accepts() is given, or the whole of a shorter one. */
    public const HEAD_BYTES = 262144;

    /**
     * Whether the rest of a file is worth reading. One the browser has to draw is asked for
     * again each time its folder is opened, so it is told from its beginning if it can be.
     */
    public function accepts(string $head): bool;

    /**
     * @param string $bytes The whole file
     * @return ?Mesh The model, or null to leave the file to the browser
     */
    public function read(string $bytes, Deadline $deadline): ?Mesh;
}

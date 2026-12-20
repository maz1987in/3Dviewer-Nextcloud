<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Triangles of one surface.
 *
 * They are kept as packed little-endian floats, nine to a triangle: a million of them as a
 * PHP array would not fit in the memory a request has.
 */
final class Part
{
    /** Bytes of a triangle's three corners, normals or colours. */
    public const TRIANGLE_SIZE = 36;

    /** Bytes of where its three corners are on a texture. */
    public const PLACES_SIZE = 24;

    /**
     * @param string $triangles The corners, x, y and z each
     * @param int $count How many triangles there are
     * @param ?string $normals The way each corner faces, for a smooth surface; null for a flat one
     * @param ?string $colors Each corner's colour as linear light, over the surface's own
     * @param int $stride Bytes from one triangle's corners to the next's
     * @param int $offset Bytes before the first triangle's
     * @param array{?string, ?string} $places Where each corner is on the surface's textures, u
     *   and v, for those that go by the first set of places and the second
     */
    public function __construct(
        public readonly string $triangles,
        public readonly int $count,
        public readonly Surface $surface,
        public readonly ?string $normals = null,
        public readonly ?string $colors = null,
        public readonly int $stride = self::TRIANGLE_SIZE,
        public readonly int $offset = 0,
        public readonly array $places = [null, null],
    ) {
    }
}

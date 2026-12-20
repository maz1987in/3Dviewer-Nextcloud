<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * A model as triangles, ready to be drawn.
 */
final class Mesh
{
    /**
     * @param list<Part> $parts
     * @param bool $zUp Whether Z is up in the file, as in printing formats, rather than Y
     * @param ?array{float, float, float, float, float, float} $box What the browser takes for its
     *   size, where that is not just what its corners reach: the lowest x, y and z, then the highest
     */
    public function __construct(
        public readonly array $parts,
        public readonly bool $zUp,
        public readonly ?array $box = null,
    ) {
    }

    public function count(): int
    {
        return array_sum(array_map(static fn (Part $part): int => $part->count, $this->parts));
    }
}

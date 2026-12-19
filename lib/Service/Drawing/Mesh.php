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
     */
    public function __construct(
        public readonly array $parts,
        public readonly bool $zUp,
    ) {
    }

    public function count(): int
    {
        return array_sum(array_map(static fn (Part $part): int => $part->count, $this->parts));
    }
}

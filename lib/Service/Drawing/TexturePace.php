<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Pictures opened as textures for one thumbnail, each only while, at the pace of those
 * before it, there is time for it.
 */
final class TexturePace
{
    /** How much of the time left opening pictures may take. */
    private const SHARE = 0.6;

    /** Pixels opened and the seconds that took. */
    private int $pixels = 0;
    private float $spent = 0.0;

    public function __construct(private readonly Deadline $deadline)
    {
    }

    /**
     * @return ?Texture Null when it can't be opened, or not in time
     */
    public function open(string $picture): ?Texture
    {
        $pixels = Texture::pixels($picture);
        if ($pixels === null || ($this->pixels > 0 && $this->spent / $this->pixels * $pixels > $this->deadline->left() * self::SHARE) || $this->deadline->passed()) {
            return null;
        }
        $began = microtime(true);
        $texture = Texture::open($picture);
        $this->spent += microtime(true) - $began;
        $this->pixels += $pixels;

        return $texture;
    }
}

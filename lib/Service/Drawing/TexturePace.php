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

    /** Pixels opened and the seconds that took, and the pixels kept. */
    private int $pixels = 0;
    private float $spent = 0.0;
    private int $kept = 0;

    /**
     * @param ?int $mostPixels The most pixels kept of all of them, as each is kept: no
     *   larger than Texture::MOST_KEPT across
     */
    public function __construct(
        private readonly Deadline $deadline,
        private readonly ?int $mostPixels = null,
    ) {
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
        $kept = min($pixels, Texture::MOST_KEPT ** 2);
        if ($this->mostPixels !== null && $this->kept + $kept > $this->mostPixels) {
            return null;
        }
        $began = microtime(true);
        $texture = Texture::open($picture);
        $this->spent += microtime(true) - $began;
        $this->pixels += $pixels;
        if ($texture !== null) {
            $this->kept += $kept;
        }

        return $texture;
    }
}

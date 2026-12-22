<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Pictures opened as textures for one thumbnail, each only while, at the pace of those
 * before it, there is time for it; and their smaller copies, halved in light while there
 * is time for that.
 */
final class TexturePace
{
    /** How much of the time left opening pictures may take. */
    private const SHARE = 0.6;

    /**
     * How much of the time left halving colours in light may take: in all, of that left when
     * the pace began, and each time, of that left then.
     */
    private const LIGHT_SHARE = 0.3;

    /**
     * How much of that halving those too large to keep may take as they are opened, in all and
     * each time: the smaller copies of every texture need the rest.
     */
    private const LARGE_SHARE = 0.5;

    /**
     * Seconds a pixel is taken to need to be halved in light, until one is timed: about
     * four times a desktop's without PHP's JIT.
     */
    private const FIRST_LIGHT_PACE = 2.0E-7;

    /** Pixels opened and the seconds that took, and the pixels kept. */
    private int $pixels = 0;
    private float $spent = 0.0;
    private int $kept = 0;

    /** The seconds halving in light may take, and pixels halved so and the seconds that took. */
    private readonly float $lightTime;
    private int $lightPixels = 0;
    private float $lightSpent = 0.0;

    /** What is left for those too large to keep: none once one was given up. */
    private float $largeTime;

    /**
     * @param ?int $mostPixels The most pixels kept of all of them, as each is kept: no
     *   larger than Texture::MOST_KEPT across
     * @param float $firstLightPace Seconds a pixel is taken to need to be halved in light,
     *   until one is timed
     */
    public function __construct(
        private readonly Deadline $deadline,
        private readonly ?int $mostPixels = null,
        private readonly float $firstLightPace = self::FIRST_LIGHT_PACE,
    ) {
        $this->lightTime = $deadline->left() * self::LIGHT_SHARE;
        $this->largeTime = $this->lightTime * self::LARGE_SHARE;
    }

    /**
     * @param bool $light Whether it is a colour, not numbers
     * @return ?Texture Null when it can't be opened, or not in time
     */
    public function open(string $picture, bool $light = false): ?Texture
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
        $inLight = $this->lightSpent;
        $texture = Texture::open($picture, $this, $light);
        // Halving it in light has a pace of its own
        $this->spent += microtime(true) - $began - ($this->lightSpent - $inLight);
        $this->pixels += $pixels;
        if ($texture !== null) {
            $this->kept += $kept;
        }

        return $texture;
    }

    /**
     * The seconds a picture of so many pixels may take to be halved in light, or null when,
     * at the pace of those before it, that isn't enough. Halving in light is slower than
     * GD's halving as numbers, which a colour is halved by when there isn't the time: a
     * little darker where its pattern is finer than the thumbnail's pixels.
     */
    public function timeToHalveInLight(int $pixels): ?float
    {
        $pace = $this->lightPixels > 0 ? $this->lightSpent / $this->lightPixels : $this->firstLightPace;
        $time = min($this->lightTime - $this->lightSpent, $this->deadline->left() * self::LIGHT_SHARE);

        return $pace * $pixels <= $time ? $time : null;
    }

    /**
     * The seconds one too large to keep, of so many pixels, may take to be halved in light as
     * it is opened, or 0 when, at the pace of those before it, that isn't enough. The first
     * is begun whatever its pace, and given up early when it won't be done.
     */
    public function timeToHalveLargeInLight(int $pixels): float
    {
        $time = min($this->largeTime, $this->deadline->left() * self::LIGHT_SHARE * self::LARGE_SHARE);
        $needed = $this->lightPixels > 0 ? $this->lightSpent / $this->lightPixels * $pixels : 0.0;

        return $needed <= $time ? max(0.0, $time) : 0.0;
    }

    /**
     * Notes one too large to keep, of so many pixels, was halved in light in so many seconds,
     * or with 0 pixels that it was given up after them. The next would be too.
     */
    public function halvedLargeInLight(int $pixels, float $seconds): void
    {
        $this->halvedInLight($pixels, $seconds);
        $this->largeTime = $pixels > 0 ? $this->largeTime - $seconds : 0.0;
    }

    /**
     * Notes a picture of so many pixels was halved in light in so many seconds, or none was in
     * them, when it was given up.
     */
    public function halvedInLight(int $pixels, float $seconds): void
    {
        $this->lightPixels += $pixels;
        $this->lightSpent += $seconds;
    }
}

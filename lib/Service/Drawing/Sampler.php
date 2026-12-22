<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * How a texture goes on past its edges, and between its pixels. The numbers are OpenGL's, as
 * glTF has them.
 */
final class Sampler
{
    public const REPEAT = 10497;
    public const CLAMP = 33071;
    public const MIRROR = 33648;

    public const NEAREST = 9728;
    public const LINEAR = 9729;
    public const LINEAR_OF_SMALLER = 9987;

    private const NEAREST_OF_SMALLER = [9728, 9984, 9986];
    private const BLENDS_SMALLER = [9986, 9987];

    public readonly bool $nearestWhenLarge;
    public readonly bool $nearestWhenSmall;

    /** Whether smaller copies are used when the texture is seen small. */
    public readonly bool $smaller;

    /** Whether the two of them closest in size are blended, or the closest is taken. */
    public readonly bool $blendsSmaller;

    public function __construct(
        public readonly int $wrapU = self::REPEAT,
        public readonly int $wrapV = self::REPEAT,
        int $large = self::LINEAR,
        int $small = self::LINEAR_OF_SMALLER,
    ) {
        $this->nearestWhenLarge = $large === self::NEAREST;
        $this->nearestWhenSmall = in_array($small, self::NEAREST_OF_SMALLER, true);
        $this->smaller = $small !== self::NEAREST && $small !== self::LINEAR;
        $this->blendsSmaller = in_array($small, self::BLENDS_SMALLER, true);
    }

    /**
     * A pixel's place along a side, where the texture goes on past its edge.
     *
     * No shortcut for a place within it: with one, PHP 8.5.14 with opcache.jit=1255, as in
     * Nextcloud's Docker image, gave wrong places once it had compiled this.
     */
    public static function within(int $at, int $size, int $wrap): int
    {
        if ($wrap === self::CLAMP) {
            return max(0, min($size - 1, $at));
        }
        $round = $wrap === self::MIRROR ? 2 * $size : $size;
        $at %= $round;
        if ($at < 0) {
            $at += $round;
        }

        // In the second half of a round a mirrored one runs back
        return $at < $size ? $at : $round - 1 - $at;
    }
}

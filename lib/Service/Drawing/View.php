<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * How the camera sees a scene that is Y up, whose model is at the origin with a longest side
 * of 1.
 */
final class View
{
    /** How far the camera is from the origin, which it looks at. */
    public readonly float $far;

    /** Samples to a unit, at a distance of 1. */
    public readonly float $focal;

    /** The middle of the picture, in samples. */
    public readonly float $middle;

    /** @var array{float, float, float} From the origin to the camera, at length 1 */
    public readonly array $back;
    /** @var array{float, float, float} */
    public readonly array $right;
    /** @var array{float, float, float} */
    public readonly array $up;

    /**
     * @param array{float, float, float} $eye Where the camera is
     * @param int $width The picture's, in samples
     * @param float $half Half its field of view
     */
    public function __construct(array $eye, int $width, float $half)
    {
        $this->far = sqrt($eye[0] ** 2 + $eye[1] ** 2 + $eye[2] ** 2);
        $this->focal = $width / 2 / tan($half);
        $this->middle = $width / 2;
        $this->back = [$eye[0] / $this->far, $eye[1] / $this->far, $eye[2] / $this->far];
        [$x, $y, $z] = $this->back;
        $flat = sqrt($x ** 2 + $z ** 2);
        // Right is up × back, and the camera's up is back × right
        $this->right = [$z / $flat, 0.0, -$x / $flat];
        $this->up = [-$x * $y / $flat, $flat, -$y * $z / $flat];
    }

    /**
     * @param array{float, float, float} $point
     * @return array{float, float, float} Across and down the picture, in samples, and one over
     *   the distance in front of the camera
     */
    public function see(array $point): array
    {
        [$x, $y, $z] = $point;
        $near = 1 / ($this->far - $x * $this->back[0] - $y * $this->back[1] - $z * $this->back[2]);

        return [
            $this->middle + ($x * $this->right[0] + $z * $this->right[2]) * $this->focal * $near,
            $this->middle - ($x * $this->up[0] + $y * $this->up[1] + $z * $this->up[2]) * $this->focal * $near,
            $near,
        ];
    }
}

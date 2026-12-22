<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * A texture as one material uses it.
 */
final class TextureMap
{
    /**
     * @param int $set Which of the part's two sets of places on a texture it goes by, 0 or 1
     * @param array{float, float, float, float, float, float} $transform Where a place u, v is
     *   read: [0]u + [1]v + [2], and [3]u + [4]v + [5]
     */
    public function __construct(
        private readonly Texture $texture,
        private readonly Sampler $sampler,
        public readonly int $set,
        private readonly array $transform,
    ) {
    }

    /**
     * @param array{float, float, float, float, float, float} $place u and v, and how much each
     *   grows from one pixel of the thumbnail to the next across it, then down it
     * @param list<float> $values What each value from 0 to 255 stands for
     * @param bool $light Whether it is a colour, whose smaller copies mix light, not numbers
     * @return array{float, float, float}
     */
    public function at(array $place, array $values, bool $light = false): array
    {
        [$u, $v, $uAcross, $vAcross, $uDown, $vDown] = $place;
        [$a, $b, $c, $d, $e, $f] = $this->transform;

        return $this->texture->at(
            $a * $u + $b * $v + $c,
            $d * $u + $e * $v + $f,
            [...$this->turn($uAcross, $vAcross), ...$this->turn($uDown, $vDown)],
            $this->sampler,
            $values,
            $light,
        );
    }

    /**
     * How opaque it is at a place, 0 to 1.
     *
     * @param array{float, float, float, float, float, float} $place As at() takes it
     */
    public function alpha(array $place): float
    {
        [$u, $v, $uAcross, $vAcross, $uDown, $vDown] = $place;
        [$a, $b, $c, $d, $e, $f] = $this->transform;

        return $this->texture->alpha(
            $a * $u + $b * $v + $c,
            $d * $u + $e * $v + $f,
            [...$this->turn($uAcross, $vAcross), ...$this->turn($uDown, $vDown)],
            $this->sampler,
        );
    }

    /**
     * How a step of u and v runs on the texture.
     *
     * @return array{float, float}
     */
    public function turn(float $u, float $v): array
    {
        return [$this->transform[0] * $u + $this->transform[1] * $v, $this->transform[3] * $u + $this->transform[4] * $v];
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * The textures of a surface, each over the value the surface has for the whole of it.
 */
final class Maps
{
    /**
     * @param ?TextureMap $rough Its roughness in green and how much of a metal it is in blue
     * @param ?TextureMap $normal The way it faces, and how strongly: for a bump, say
     * @param ?TextureMap $open How much of the light around reaches it, in red
     */
    public function __construct(
        public readonly ?TextureMap $color = null,
        public readonly ?TextureMap $rough = null,
        public readonly ?TextureMap $normal = null,
        public readonly float $normalStrength = 1.0,
        public readonly ?TextureMap $open = null,
        public readonly float $openStrength = 1.0,
        public readonly ?TextureMap $emissive = null,
    ) {
    }

    /** Whether any of them goes by that set of places. */
    public function uses(int $set): bool
    {
        foreach ([$this->color, $this->rough, $this->normal, $this->open, $this->emissive] as $map) {
            if ($map !== null && $map->set === $set) {
                return true;
            }
        }

        return false;
    }
}

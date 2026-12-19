<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * What a part's faces are made of, as the browser's loader for its format makes them.
 *
 * Colours are linear light, 0 to 1, as three keeps them.
 */
final class Surface
{
    /** three's MeshPhongMaterial, or its MeshStandardMaterial. */
    private function __construct(
        public readonly bool $phong,
        /** @var array{float, float, float} */
        public readonly array $color,
        public readonly bool $doubleSided,
        public readonly float $metalness,
        public readonly float $roughness,
        /** @var array{float, float, float} */
        public readonly array $emissive = [0.0, 0.0, 0.0],
        public readonly bool $lit = true,
    ) {
    }

    /**
     * @param array{float, float, float} $color
     */
    public static function phong(array $color, bool $doubleSided): self
    {
        return new self(true, $color, $doubleSided, 0.0, 1.0);
    }

    /**
     * @param array{float, float, float} $color
     * @param array{float, float, float} $emissive
     */
    public static function standard(array $color, bool $doubleSided, float $metalness, float $roughness, array $emissive = [0.0, 0.0, 0.0]): self
    {
        return new self(false, $color, $doubleSided, $metalness, $roughness, $emissive);
    }

    /**
     * Its colour whatever the light.
     *
     * @param array{float, float, float} $color
     */
    public static function unlit(array $color, bool $doubleSided): self
    {
        return new self(false, $color, $doubleSided, 0.0, 1.0, lit: false);
    }

    /**
     * An sRGB value, 0 to 1, as linear light.
     */
    public static function linear(float $value): float
    {
        return $value <= 0.04045 ? $value / 12.92 : (($value + 0.055) / 1.055) ** 2.4;
    }
}

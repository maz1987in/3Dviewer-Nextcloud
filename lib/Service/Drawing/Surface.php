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
    /** What a non-metal reflects straight on, unless its file says otherwise. */
    private const GLOSS = [0.04, 0.04, 0.04];

    /** three's MeshPhongMaterial: a specular colour of 0x111111, as linear light, and a shininess of 30. */
    public const PHONG_SPECULAR = [0.0056, 0.0056, 0.0056];
    public const PHONG_SHININESS = 30.0;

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
        /** @var array{float, float, float} What it reflects straight on where it is no metal */
        public readonly array $gloss = self::GLOSS,
        public readonly ?Maps $maps = null,
        /** How strongly it mirrors the room: as strongly as it is a metal, before any texture */
        public readonly float $mirrors = 0.0,
        /**
         * Where it is cut out, as three's alphaTest does for a glTF material whose alpha is a
         * mask: a point is not drawn where its colour texture's alpha is below this. Null
         * where none is cut out.
         */
        public readonly ?float $cutoff = null,
        /** @var array{float, float, float} A Phong material's highlight colour */
        public readonly array $specular = self::PHONG_SPECULAR,
        /** How tight a Phong material's highlight is */
        public readonly float $shininess = self::PHONG_SHININESS,
    ) {
    }

    /**
     * @param array{float, float, float} $color
     * @param array{float, float, float} $specular
     */
    public static function phong(array $color, bool $doubleSided, array $specular = self::PHONG_SPECULAR, float $shininess = self::PHONG_SHININESS, ?Maps $maps = null): self
    {
        return new self(true, $color, $doubleSided, 0.0, 1.0, maps: $maps, specular: $specular, shininess: $shininess);
    }

    /**
     * @param array{float, float, float} $color
     * @param array{float, float, float} $emissive
     * @param array{float, float, float} $gloss
     */
    public static function standard(array $color, bool $doubleSided, float $metalness, float $roughness, array $emissive = [0.0, 0.0, 0.0], array $gloss = self::GLOSS, ?Maps $maps = null, ?float $cutoff = null): self
    {
        return new self(false, $color, $doubleSided, $metalness, $roughness, $emissive, gloss: $gloss, maps: $maps, mirrors: $metalness, cutoff: $cutoff);
    }

    /**
     * Its colour whatever the light.
     *
     * @param array{float, float, float} $color
     */
    public static function unlit(array $color, bool $doubleSided, ?Maps $maps = null, ?float $cutoff = null): self
    {
        return new self(false, $color, $doubleSided, 0.0, 1.0, lit: false, maps: $maps, cutoff: $cutoff);
    }

    /**
     * What it is at one point, where its textures have had their say.
     *
     * @param array{float, float, float} $color
     * @param array{float, float, float} $emissive
     */
    public function at(array $color, float $metalness, float $roughness, array $emissive): self
    {
        return new self($this->phong, $color, $this->doubleSided, $metalness, $roughness, $emissive, $this->lit, $this->gloss, null, $this->mirrors, specular: $this->specular, shininess: $this->shininess);
    }

    /**
     * An sRGB value, 0 to 1, as linear light.
     */
    public static function linear(float $value): float
    {
        return $value <= 0.04045 ? $value / 12.92 : (($value + 0.055) / 1.055) ** 2.4;
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * The textures of a GLB, each picture opened once, when a material first asks for it: twice
 * only when it was halved in light as it was opened, and is also used as data.
 */
final class GlbTextures
{
    /** @var array<int, Texture> By the number of the picture, as each was first opened */
    private array $opened = [];

    /** @var array<int, Texture> Those opened again as data */
    private array $asData = [];

    private readonly TexturePace $pace;

    /**
     * @param array<array-key, mixed> $gltf
     * @param int $start Where the binary part begins in $bytes
     * @param int $size The bytes it has
     */
    public function __construct(
        private readonly array $gltf,
        private readonly string $bytes,
        private readonly int $start,
        private readonly int $size,
        Deadline $deadline,
    ) {
        $this->pace = new TexturePace($deadline);
    }

    /**
     * Whether a material's texture is one that is read here, as far as the description tells.
     *
     * @param array<array-key, mixed> $gltf
     * @param array<array-key, mixed> $use The material's mention of it
     */
    public static function isKnown(array $gltf, array $use): bool
    {
        return in_array(self::set($use), [0, 1], true) && self::transform($use) !== null && self::view($gltf, self::picture($gltf, $use)) !== null;
    }

    /**
     * @param array<array-key, mixed> $use The material's mention of a texture
     * @param bool $light Whether it is a colour, not numbers
     * @return ?TextureMap Null when its picture can't be opened, or not in time
     */
    public function map(array $use, bool $light): ?TextureMap
    {
        $number = self::picture($this->gltf, $use);
        $transform = self::transform($use);
        $texture = $number === null || $transform === null ? null : $this->open($number, $light);
        if ($texture === null || $transform === null) {
            return null;
        }
        $sampler = self::item($this->gltf, 'samplers', self::item($this->gltf, 'textures', $use['index'] ?? null)['sampler'] ?? null) ?? [];
        $filter = static fn (mixed $value, int $else): int => is_int($value) ? $value : $else;
        $wrap = static fn (mixed $value): int => in_array($value, [Sampler::CLAMP, Sampler::MIRROR], true) ? $value : Sampler::REPEAT;

        return new TextureMap(
            $texture,
            new Sampler(
                $wrap($sampler['wrapS'] ?? null),
                $wrap($sampler['wrapT'] ?? null),
                $filter($sampler['magFilter'] ?? null, Sampler::LINEAR),
                $filter($sampler['minFilter'] ?? null, Sampler::LINEAR_OF_SMALLER),
            ),
            self::set($use),
            $transform,
        );
    }

    private function open(int $number, bool $light): ?Texture
    {
        $opened = $this->opened[$number] ?? null;
        if ($opened?->openedInLight === true && !$light) {
            $opened = $this->asData[$number] ?? null;
        }
        if ($opened !== null) {
            return $opened;
        }
        $view = self::view($this->gltf, $number);
        if ($view === null || $view[0] < 0 || $view[1] < 1 || $view[1] > $this->size || $view[0] > $this->size - $view[1]) {
            return null;
        }
        $texture = $this->pace->open(substr($this->bytes, $this->start + $view[0], $view[1]), $light);
        if ($texture !== null) {
            if (isset($this->opened[$number])) {
                $this->asData[$number] = $texture;
            } else {
                $this->opened[$number] = $texture;
            }
        }

        return $texture;
    }

    /**
     * The number of the picture a texture shows: its WebP one where it has one, as three picks.
     *
     * @param array<array-key, mixed> $gltf
     * @param array<array-key, mixed> $use
     */
    private static function picture(array $gltf, array $use): ?int
    {
        $texture = self::item($gltf, 'textures', $use['index'] ?? null) ?? [];

        return self::int(self::extension($texture, 'EXT_texture_webp')['source'] ?? $texture['source'] ?? null);
    }

    /**
     * @param array<array-key, mixed> $gltf
     * @return ?array{int, int} Where a picture is in the binary part, and its bytes
     */
    private static function view(array $gltf, ?int $number): ?array
    {
        $image = self::item($gltf, 'images', $number);
        $view = isset($image['uri']) ? null : self::item($gltf, 'bufferViews', $image['bufferView'] ?? null);
        $at = self::int($view['byteOffset'] ?? 0);
        $length = self::int($view['byteLength'] ?? null);

        return $view !== null && ($view['buffer'] ?? 0) === 0 && $at !== null && $length !== null ? [$at, $length] : null;
    }

    /**
     * @param array<array-key, mixed> $use
     */
    private static function set(array $use): int
    {
        return self::int(self::extension($use, 'KHR_texture_transform')['texCoord'] ?? $use['texCoord'] ?? 0) ?? -1;
    }

    /**
     * @param array<array-key, mixed> $use
     * @return ?array{float, float, float, float, float, float} As TextureMap has it
     */
    private static function transform(array $use): ?array
    {
        $given = self::extension($use, 'KHR_texture_transform');
        $offset = $given['offset'] ?? [0, 0];
        $scale = $given['scale'] ?? [1, 1];
        if (!is_array($offset) || !is_array($scale)) {
            return null;
        }
        $numbers = [];
        foreach ([$offset[0] ?? null, $offset[1] ?? null, $given['rotation'] ?? 0, $scale[0] ?? null, $scale[1] ?? null] as $number) {
            if (!is_int($number) && !is_float($number)) {
                return null;
            }
            $numbers[] = (float) $number;
        }
        [$x, $y, $turn, $wide, $high] = $numbers;
        $cos = cos($turn);
        $sin = sin($turn);

        return [$wide * $cos, $high * $sin, $x, -$wide * $sin, $high * $cos, $y];
    }

    /**
     * @param array<array-key, mixed> $gltf
     * @return ?array<array-key, mixed>
     */
    private static function item(array $gltf, string $list, mixed $number): ?array
    {
        $items = $gltf[$list] ?? null;
        $item = is_int($number) && is_array($items) ? $items[$number] ?? null : null;

        return is_array($item) ? $item : null;
    }

    /**
     * @param array<array-key, mixed> $thing A texture, or a mention of one
     * @return array<array-key, mixed> What the extension says of it
     */
    private static function extension(array $thing, string $name): array
    {
        $extensions = $thing['extensions'] ?? null;
        $extension = is_array($extensions) ? $extensions[$name] ?? null : null;

        return is_array($extension) ? $extension : [];
    }

    private static function int(mixed $value): ?int
    {
        return is_int($value) ? $value : null;
    }
}

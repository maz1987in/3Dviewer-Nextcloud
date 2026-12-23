<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

use GdImage;

/**
 * A picture that lies on a surface, and smaller and smaller copies of it, as a graphics card
 * keeps them: each place of it is read from the two copies whose pixels are the closest in
 * size to those of the thumbnail, some of each.
 */
final class Texture
{
    /** The longest side kept. A thumbnail shows no more of a larger one. */
    public const MOST_KEPT = 2048;

    /** The most pixels opened, 8192 x 8192. */
    private const MOST_PIXELS = 67108864;

    /** GD's four bytes a pixel, and a fifth for the way there. */
    private const BYTES_A_PIXEL = 5;

    /** What a JPEG says when it is to be turned (Exif), which browsers do and GD does not, in both orders of bytes. */
    private const TURNED = '/\\x01\\x12\\x00\\x03\\x00{3}\\x01\\x00[\\x02-\\x08]|\\x12\\x01\\x03\\x00\\x01\\x00{3}[\\x02-\\x08]\\x00/';

    /** The steps of light a mixed colour is kept in, before it is sRGB again. */
    private const LIGHT_STEPS = 4095;

    /** Rows halved in light before their pace says whether the rest will be in time. */
    private const FIRST_ROWS = 128;

    /**
     * Where a picture is looked at for fine detail: this many blocks of 2 x 2 each way. It has
     * some when mixing their light gives colours so many levels lighter, of 255, on average,
     * than mixing numbers. Print gains about 15, and most photographs less than 1.
     */
    private const LOOKS = 64;
    private const FINE_LEVELS = 2;

    /**
     * The smaller copies of a data texture, and of alpha: their numbers mixed.
     *
     * @var non-empty-list<GdImage>
     */
    private array $levels;

    /**
     * The smaller copies of a colour texture: their light mixed, as WebGL mixes an sRGB
     * texture's, and kept in sRGB.
     *
     * @var non-empty-list<GdImage>
     */
    private array $lightLevels;

    /** @var list<float> Each sRGB value as light */
    private static array $toLight = [];

    /** @var list<int> Each of LIGHT_STEPS + 1 steps of light as sRGB */
    private static array $toSrgb = [];

    /**
     * @param ?TexturePace $pace What says whether there is time to halve it in light; with
     *   none, it always is
     * @param bool $openedInLight Whether it was too large to keep and halved in light, so that
     *   it is no good as data
     */
    private function __construct(
        GdImage $image,
        private readonly ?TexturePace $pace = null,
        public readonly bool $openedInLight = false,
    ) {
        $this->levels = $this->lightLevels = [$image];
    }

    /**
     * How many pixels a picture says it has, or null when it isn't one this opens.
     */
    public static function pixels(string $bytes): ?int
    {
        if (!function_exists('imagecreatefromstring') || !function_exists('imagescale')) {
            return null;
        }
        $size = @getimagesizefromstring($bytes);
        $kinds = [IMAGETYPE_PNG => IMG_PNG, IMAGETYPE_JPEG => IMG_JPG, IMAGETYPE_WEBP => IMG_WEBP];
        if ($size === false || $size[0] < 1 || $size[1] < 1 || (($kinds[$size[2]] ?? 0) & imagetypes()) === 0) {
            return null;
        }
        $exif = $size[2] === IMAGETYPE_JPEG ? strpos(substr($bytes, 0, 65536), 'Exif') : false;
        if ($exif !== false && preg_match(self::TURNED, substr($bytes, $exif, 1024)) === 1) {
            return null;
        }
        $pixels = $size[0] * $size[1];

        return $pixels <= self::MOST_PIXELS ? $pixels : null;
    }

    /**
     * @param ?TexturePace $pace What says whether there is time to halve it in light
     * @param bool $light Whether it is a colour, not numbers
     */
    public static function open(string $bytes, ?TexturePace $pace = null, bool $light = false): ?self
    {
        $pixels = self::pixels($bytes);
        if ($pixels === null || !Memory::has($pixels * self::BYTES_A_PIXEL)) {
            return null;
        }
        $image = @imagecreatefromstring($bytes);
        $image = $image === false ? null : self::trueColor($image);
        if ($image === null) {
            return null;
        }
        $inLight = null;
        $longest = max(imagesx($image), imagesy($image));
        if ($longest > self::MOST_KEPT) {
            $times = (int) ceil($longest / self::MOST_KEPT);
            // One yet larger would take too long in light
            $inLight = $light && $times === 2 ? self::largeHalvedInLight($image, $pace) : null;
            $image = $inLight ?? self::shrunk($image, $times);
        }

        return $image === null ? null : new self($image, $pace, $inLight !== null);
    }

    /**
     * Its colour at a place, between the four pixels around it.
     *
     * @param float $u From left to right, 0 to 1
     * @param float $v From top to bottom, 0 to 1
     * @param array{float, float, float, float} $steps How much u and v grow from one pixel of
     *   the thumbnail to the next across it, then down it
     * @param list<float> $values What each value from 0 to 255 stands for
     * @param bool $light Whether it is a colour, whose smaller copies mix light, not numbers
     * @return array{float, float, float}
     */
    public function at(float $u, float $v, array $steps, Sampler $sampler, array $values, bool $light = false): array
    {
        $red = $green = $blue = 0.0;
        foreach ($this->copies($steps, $sampler, $light, Memory::TO_COLOR) as [$image, $nearest, $share]) {
            $read = self::read($image, $nearest, $u, $v, $sampler);
            if (is_int($read)) {
                $red += $values[($read >> 16) & 0xFF] * $share;
                $green += $values[($read >> 8) & 0xFF] * $share;
                $blue += $values[$read & 0xFF] * $share;
                continue;
            }
            [$a, $b, $c, $d, $ofA, $ofB, $ofC, $ofD] = $read;
            $red += ($values[($a >> 16) & 0xFF] * $ofA + $values[($b >> 16) & 0xFF] * $ofB + $values[($c >> 16) & 0xFF] * $ofC + $values[($d >> 16) & 0xFF] * $ofD) * $share;
            $green += ($values[($a >> 8) & 0xFF] * $ofA + $values[($b >> 8) & 0xFF] * $ofB + $values[($c >> 8) & 0xFF] * $ofC + $values[($d >> 8) & 0xFF] * $ofD) * $share;
            $blue += ($values[$a & 0xFF] * $ofA + $values[$b & 0xFF] * $ofB + $values[$c & 0xFF] * $ofC + $values[$d & 0xFF] * $ofD) * $share;
        }

        return [$red, $green, $blue];
    }

    /**
     * How opaque it is at a place, read as at() reads its colour: 1 where it is solid, 0 where
     * it is clear. GD keeps seven bits of it, 127 for clear.
     *
     * @param array{float, float, float, float} $steps As at() takes them
     */
    public function alpha(float $u, float $v, array $steps, Sampler $sampler): float
    {
        // From the copies a colour is read from, whose alpha is mixed as a number, as WebGL
        // mixes an sRGB texture's: a mask is its colour texture's
        $clear = 0.0;
        foreach ($this->copies($steps, $sampler, true, Memory::BASE) as [$image, $nearest, $share]) {
            $read = self::read($image, $nearest, $u, $v, $sampler);
            if (is_int($read)) {
                $clear += (($read >> 24) & 0x7F) * $share;
                continue;
            }
            [$a, $b, $c, $d, $ofA, $ofB, $ofC, $ofD] = $read;
            $clear += ((($a >> 24) & 0x7F) * $ofA + (($b >> 24) & 0x7F) * $ofB + (($c >> 24) & 0x7F) * $ofC + (($d >> 24) & 0x7F) * $ofD) * $share;
        }

        return 1 - $clear / 127;
    }

    /**
     * The copies a place is read from: the two whose pixels are the closest in size to the
     * thumbnail's, or the one that is, as the sampler has it.
     *
     * @param array{float, float, float, float} $steps
     * @param int $base The memory left for the rest of the drawing (Memory::has())
     * @return non-empty-list<array{GdImage, bool, float}> Each copy, whether its nearest pixel
     *   is read, and how much of the place it is
     */
    private function copies(array $steps, Sampler $sampler, bool $light, int $base): array
    {
        $whole = $this->levels[0];
        $width = imagesx($whole);
        $height = imagesy($whole);
        $pixels = sqrt(max(
            ($steps[0] * $width) ** 2 + ($steps[1] * $height) ** 2,
            ($steps[2] * $width) ** 2 + ($steps[3] * $height) ** 2,
        ));
        if (!($pixels > 1)) {
            return [[$whole, $sampler->nearestWhenLarge, 1.0]];
        }
        $nearest = $sampler->nearestWhenSmall;
        if (!$sampler->smaller || !is_finite($pixels)) {
            return [[$whole, $nearest, 1.0]];
        }
        $halvings = log($pixels, 2);
        if (!$sampler->blendsSmaller) {
            return [[$this->level((int) round($halvings), $light, $base), $nearest, 1.0]];
        }
        $larger = (int) $halvings;
        $image = $this->level($larger, $light, $base);
        $smaller = $this->level($larger + 1, $light, $base);
        // Past the smallest, or with no memory for another, there is none to blend it with
        if ($smaller === $image) {
            return [[$image, $nearest, 1.0]];
        }

        return [[$image, $nearest, 1 - $halvings + $larger], [$smaller, $nearest, $halvings - $larger]];
    }

    /**
     * The pixels a place is read from: the nearest, or the four around it and how much of
     * the place is each one's.
     *
     * @return int|array{int, int, int, int, float, float, float, float}
     */
    private static function read(GdImage $image, bool $nearest, float $u, float $v, Sampler $sampler): int|array
    {
        $width = imagesx($image);
        $height = imagesy($image);
        if (!is_finite($u) || !is_finite($v)) {
            $u = $v = 0.0;
        }
        $x = fmod($u, 2) * $width;
        $y = fmod($v, 2) * $height;
        if ($sampler->wrapU === Sampler::CLAMP) {
            $x = max(0.0, min(1.0, $u)) * $width;
        }
        if ($sampler->wrapV === Sampler::CLAMP) {
            $y = max(0.0, min(1.0, $v)) * $height;
        }

        if ($nearest) {
            return (int) imagecolorat($image, Sampler::within((int) floor($x), $width, $sampler->wrapU), Sampler::within((int) floor($y), $height, $sampler->wrapV));
        }

        $left = (int) floor($x - 0.5);
        $top = (int) floor($y - 0.5);
        $toRight = $x - 0.5 - $left;
        $toBottom = $y - 0.5 - $top;
        $x1 = Sampler::within($left, $width, $sampler->wrapU);
        $x2 = Sampler::within($left + 1, $width, $sampler->wrapU);
        $y1 = Sampler::within($top, $height, $sampler->wrapV);
        $y2 = Sampler::within($top + 1, $height, $sampler->wrapV);
        $a = (int) imagecolorat($image, $x1, $y1);
        $b = (int) imagecolorat($image, $x2, $y1);
        $c = (int) imagecolorat($image, $x1, $y2);
        $d = (int) imagecolorat($image, $x2, $y2);
        $ofB = $toRight * (1 - $toBottom);
        $ofC = (1 - $toRight) * $toBottom;
        $ofD = $toRight * $toBottom;
        $ofA = 1 - $ofB - $ofC - $ofD;

        return [$a, $b, $c, $d, $ofA, $ofB, $ofC, $ofD];
    }

    /**
     * The picture halved so many times, made when it is first asked for: fewer when it is one
     * pixel before that, or when there isn't the memory, as running out of it can't be caught.
     *
     * @param bool $light Whether its light is mixed, for a colour, or its numbers
     * @param int $base The memory left for the rest of the drawing
     */
    private function level(int $number, bool $light, int $base): GdImage
    {
        $levels = $light ? $this->lightLevels : $this->levels;
        $image = $levels[min($number, count($levels) - 1)];
        while (count($levels) <= $number) {
            $width = imagesx($image);
            $height = imagesy($image);
            $half = max($width, $height) > 1 && Memory::has($width * $height / 4 * self::BYTES_A_PIXEL, $base) ? ($light ? $this->halvedInLightPaced($image) : self::shrunk($image, 2)) : null;
            if ($half === null) {
                break;
            }
            $levels[] = $image = $half;
        }
        if ($light) {
            $this->lightLevels = $levels;
        } else {
            $this->levels = $levels;
        }

        return $image;
    }

    /**
     * A picture too large to keep, halved in light, or null when that isn't worth its time
     * or there isn't enough.
     */
    private static function largeHalvedInLight(GdImage $image, ?TexturePace $pace): ?GdImage
    {
        $pixels = imagesx($image) * imagesy($image);
        $time = $pace?->timeToHalveLargeInLight($pixels) ?? INF;
        if ($time <= 0 || !self::hasFineDetail($image)) {
            return null;
        }
        $began = microtime(true);
        $half = self::halvedInLight($image, $began + $time);
        $pace?->halvedLargeInLight($half === false ? 0 : $pixels, microtime(true) - $began);

        return $half === false ? null : $half;
    }

    /**
     * Whether mixing the picture's light would show, against mixing its numbers: it does where
     * neighbouring pixels differ much, as in print and patterns, and not in a photograph.
     */
    private static function hasFineDetail(GdImage $image): bool
    {
        [$toLight, $toSrgb] = self::tables();
        $across = intdiv(imagesx($image), 2);
        $down = intdiv(imagesy($image), 2);
        $gained = 0.0;
        for ($row = 0; $row < self::LOOKS; $row++) {
            for ($column = 0; $column < self::LOOKS; $column++) {
                // Each row and column a little further on, so as not to keep step with a pattern
                $x = 2 * (int) (($column + $row * 37 % self::LOOKS / self::LOOKS) * $across / self::LOOKS);
                $y = 2 * (int) (($row + $column * 23 % self::LOOKS / self::LOOKS) * $down / self::LOOKS);
                $right = min($x + 1, imagesx($image) - 1);
                $below = min($y + 1, imagesy($image) - 1);
                $colors = [imagecolorat($image, $x, $y), imagecolorat($image, $right, $y), imagecolorat($image, $x, $below), imagecolorat($image, $right, $below)];
                $most = 0.0;
                foreach ([16, 8, 0] as $channel) {
                    $light = $number = 0;
                    foreach ($colors as $color) {
                        $value = ($color >> $channel) & 0xFF;
                        $light += $toLight[$value];
                        $number += $value;
                    }
                    $most = max($most, $toSrgb[(int) ($light / 4 * self::LIGHT_STEPS + 0.5)] - $number / 4);
                }
                $gained += $most;
            }
        }

        return $gained >= self::FINE_LEVELS * self::LOOKS ** 2;
    }

    /**
     * The picture halved in light, or as numbers when there isn't the time.
     */
    private function halvedInLightPaced(GdImage $image): ?GdImage
    {
        $pixels = imagesx($image) * imagesy($image);
        if ($this->pace === null) {
            $half = self::halvedInLight($image);

            return $half === false ? null : $half;
        }
        $time = $this->pace->timeToHalveInLight($pixels);
        if ($time === null) {
            return self::shrunk($image, 2);
        }
        $began = microtime(true);
        $half = self::halvedInLight($image, $began + $time);
        $this->pace->halvedInLight($half === false ? 0 : $pixels, microtime(true) - $began);

        return $half === false ? self::shrunk($image, 2) : $half;
    }

    /**
     * The picture at half its size, each pixel the light of the four under it mixed, as
     * WebGL makes an sRGB texture's mipmaps, and kept in sRGB, which keeps the steps of a
     * dark colour that eight bits of light would not. Alpha is mixed as a number. Of an odd
     * size, the last row or column is left out, as imagescale() leaves it out.
     *
     * @param float $until When to stop, by microtime(): false if it isn't done by then, or
     *   at its pace won't be
     */
    private static function halvedInLight(GdImage $image, float $until = INF): GdImage|false|null
    {
        [$toLight, $toSrgb] = self::tables();
        $width = imagesx($image);
        $height = imagesy($image);
        $halfWidth = max(1, intdiv($width, 2));
        $halfHeight = max(1, intdiv($height, 2));
        $half = imagecreatetruecolor($halfWidth, $halfHeight);
        if ($half === false) {
            return null;
        }
        imagealphablending($half, false);
        imagesavealpha($half, true);
        $began = microtime(true);
        // A quarter of each of four, in steps
        $share = self::LIGHT_STEPS / 4;
        for ($y = 0; $y < $halfHeight; $y++) {
            if ($y % 32 === 31) {
                $now = microtime(true);
                if ($now > $until || ($y >= self::FIRST_ROWS - 1 && ($now - $began) * $halfHeight / ($y + 1) > $until - $began)) {
                    return false;
                }
            }
            $top = 2 * $y;
            $bottom = min($top + 1, $height - 1);
            for ($x = 0; $x < $halfWidth; $x++) {
                $left = 2 * $x;
                $right = min($left + 1, $width - 1);
                $a = imagecolorat($image, $left, $top);
                $b = imagecolorat($image, $right, $top);
                $c = imagecolorat($image, $left, $bottom);
                $d = imagecolorat($image, $right, $bottom);
                if ($a === $b && $a === $c && $a === $d) {
                    imagesetpixel($half, $x, $y, (int) $a);
                    continue;
                }
                $red = $toSrgb[(int) (($toLight[($a >> 16) & 0xFF] + $toLight[($b >> 16) & 0xFF] + $toLight[($c >> 16) & 0xFF] + $toLight[($d >> 16) & 0xFF]) * $share + 0.5)];
                $green = $toSrgb[(int) (($toLight[($a >> 8) & 0xFF] + $toLight[($b >> 8) & 0xFF] + $toLight[($c >> 8) & 0xFF] + $toLight[($d >> 8) & 0xFF]) * $share + 0.5)];
                $blue = $toSrgb[(int) (($toLight[$a & 0xFF] + $toLight[$b & 0xFF] + $toLight[$c & 0xFF] + $toLight[$d & 0xFF]) * $share + 0.5)];
                $clear = ((($a >> 24) & 0x7F) + (($b >> 24) & 0x7F) + (($c >> 24) & 0x7F) + (($d >> 24) & 0x7F) + 2) >> 2;
                imagesetpixel($half, $x, $y, ($clear << 24) | ($red << 16) | ($green << 8) | $blue);
            }
        }

        return $half;
    }

    /**
     * @return array{list<float>, list<int>} The light of each sRGB value, and the sRGB value
     *   of each step of light
     */
    private static function tables(): array
    {
        if (self::$toLight === []) {
            self::$toLight = array_map(static fn (int $value): float => Surface::linear($value / 255), range(0, 255));
            self::$toSrgb = array_map(static function (int $step): int {
                $light = $step / self::LIGHT_STEPS;

                return (int) round(255 * ($light <= 0.0031308 ? 12.92 * $light : 1.055 * $light ** (1 / 2.4) - 0.055));
            }, range(0, self::LIGHT_STEPS));
        }

        return [self::$toLight, self::$toSrgb];
    }

    private static function trueColor(GdImage $image): ?GdImage
    {
        if (imageistruecolor($image)) {
            return $image;
        }
        $clear = imagecolortransparent($image);
        if ($clear < 0 || $clear >= imagecolorstotal($image)) {
            return imagepalettetotruecolor($image) ? $image : null;
        }
        // GD would make its see-through colour black. A browser keeps it as it is, and clear
        /** @var array{red: int, green: int, blue: int} $color */
        $color = imagecolorsforindex($image, $clear);
        $whole = imagecreatetruecolor(imagesx($image), imagesy($image));
        if ($whole === false) {
            return null;
        }
        imagealphablending($whole, false);
        imagefill($whole, 0, 0, (127 << 24) | ($color['red'] << 16) | ($color['green'] << 8) | $color['blue']);
        imagecopy($whole, $image, 0, 0, 0, 0, imagesx($image), imagesy($image));

        return $whole;
    }

    private static function shrunk(GdImage $image, int $times): ?GdImage
    {
        $smaller = imagescale($image, max(1, intdiv(imagesx($image), $times)), max(1, intdiv(imagesy($image), $times)), IMG_BOX);

        return $smaller === false ? null : $smaller;
    }
}

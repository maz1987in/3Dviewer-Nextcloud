<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

use GdImage;

/**
 * A picture that lies on a surface, and smaller and smaller copies of it, as a graphics card
 * keeps them: each place of it is read from the copy whose pixels are about as large as those
 * of the thumbnail.
 */
final class Texture
{
    /** The longest side kept. A thumbnail shows no more of a larger one. */
    private const MOST_KEPT = 2048;

    /** The most pixels opened, 8192 x 8192. */
    private const MOST_PIXELS = 67108864;

    /** GD's four bytes a pixel, and a fifth for the way there. */
    private const BYTES_A_PIXEL = 5;

    /** What a JPEG says when it is to be turned (Exif), which browsers do and GD does not, in both orders of bytes. */
    private const TURNED = '/\\x01\\x12\\x00\\x03\\x00{3}\\x01\\x00[\\x02-\\x08]|\\x12\\x01\\x03\\x00\\x01\\x00{3}[\\x02-\\x08]\\x00/';

    /** @var non-empty-list<GdImage> */
    private array $levels;

    private function __construct(GdImage $image)
    {
        $this->levels = [$image];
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

    public static function open(string $bytes): ?self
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
        $longest = max(imagesx($image), imagesy($image));
        if ($longest > self::MOST_KEPT) {
            $image = self::shrunk($image, (int) ceil($longest / self::MOST_KEPT));
        }

        return $image === null ? null : new self($image);
    }

    /**
     * Its colour at a place, between the four pixels around it.
     *
     * @param float $u From left to right, 0 to 1
     * @param float $v From top to bottom, 0 to 1
     * @param array{float, float, float, float} $steps How much u and v grow from one pixel of
     *   the thumbnail to the next across it, then down it
     * @param list<float> $values What each value from 0 to 255 stands for
     * @return array{float, float, float}
     */
    public function at(float $u, float $v, array $steps, Sampler $sampler, array $values): array
    {
        $read = $this->read($u, $v, $steps, $sampler);
        if (count($read) === 1) {
            $color = $read[0];

            return [$values[($color >> 16) & 0xFF], $values[($color >> 8) & 0xFF], $values[$color & 0xFF]];
        }
        [$a, $b, $c, $d, $ofA, $ofB, $ofC, $ofD] = $read;

        return [
            $values[($a >> 16) & 0xFF] * $ofA + $values[($b >> 16) & 0xFF] * $ofB + $values[($c >> 16) & 0xFF] * $ofC + $values[($d >> 16) & 0xFF] * $ofD,
            $values[($a >> 8) & 0xFF] * $ofA + $values[($b >> 8) & 0xFF] * $ofB + $values[($c >> 8) & 0xFF] * $ofC + $values[($d >> 8) & 0xFF] * $ofD,
            $values[$a & 0xFF] * $ofA + $values[$b & 0xFF] * $ofB + $values[$c & 0xFF] * $ofC + $values[$d & 0xFF] * $ofD,
        ];
    }

    /**
     * How opaque it is at a place, read as at() reads its colour: 1 where it is solid, 0 where
     * it is clear. GD keeps seven bits of it, 127 for clear.
     *
     * @param array{float, float, float, float} $steps As at() takes them
     */
    public function alpha(float $u, float $v, array $steps, Sampler $sampler): float
    {
        $read = $this->read($u, $v, $steps, $sampler);
        $clear = static fn (int $color): int => ($color >> 24) & 0x7F;
        if (count($read) === 1) {
            return 1 - $clear($read[0]) / 127;
        }
        [$a, $b, $c, $d, $ofA, $ofB, $ofC, $ofD] = $read;

        return 1 - ($clear($a) * $ofA + $clear($b) * $ofB + $clear($c) * $ofC + $clear($d) * $ofD) / 127;
    }

    /**
     * The pixels a place is read from: the nearest, or the four around it and how much of
     * the place is each one's.
     *
     * @param array{float, float, float, float} $steps
     * @return array{int}|array{int, int, int, int, float, float, float, float}
     */
    private function read(float $u, float $v, array $steps, Sampler $sampler): array
    {
        $image = $this->levels[0];
        $width = imagesx($image);
        $height = imagesy($image);
        $pixels = sqrt(max(
            ($steps[0] * $width) ** 2 + ($steps[1] * $height) ** 2,
            ($steps[2] * $width) ** 2 + ($steps[3] * $height) ** 2,
        ));
        $nearest = $sampler->nearestWhenLarge;
        if ($pixels > 1) {
            $nearest = $sampler->nearestWhenSmall;
            // The one whose pixels are closest in size to the thumbnail's
            $level = $sampler->smaller && is_finite($pixels) ? (int) round(log($pixels, 2)) : 0;
            if ($level > 0) {
                $image = $this->level($level);
                $width = imagesx($image);
                $height = imagesy($image);
            }
        }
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
            return [(int) imagecolorat($image, Sampler::within((int) floor($x), $width, $sampler->wrapU), Sampler::within((int) floor($y), $height, $sampler->wrapV))];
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
     * The picture halved so many times, made when it is first asked for.
     */
    private function level(int $number): GdImage
    {
        $image = $this->levels[min($number, count($this->levels) - 1)];
        while (count($this->levels) <= $number) {
            $half = max(imagesx($image), imagesy($image)) > 1 ? self::shrunk($image, 2) : null;
            if ($half === null) {
                return $image;
            }
            $this->levels[] = $image = $half;
        }

        return $image;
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

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Sampler;
use OCA\ThreeDViewer\Service\Drawing\Surface;
use OCA\ThreeDViewer\Service\Drawing\Texture;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * Pictures read as a browser reads them, and what is between and past their pixels.
 */
class TextureTest extends DrawingTestCase
{
    private const CLOSE = [0.0, 0.0, 0.0, 0.0];

    /** @return list<float> Values left as they are */
    private static function asTheyAre(): array
    {
        return array_map('floatval', range(0, 255));
    }

    /** @return array{float, float, float} */
    private static function at(string $picture, float $u, float $v, Sampler $sampler = new Sampler(), array $steps = self::CLOSE): array
    {
        $texture = Texture::open($picture);
        self::assertNotNull($texture);

        return $texture->at($u, $v, $steps, $sampler, self::asTheyAre());
    }

    /** @return array<string, array{int, list<int>}> The wrap, and the pixels from 6 before the first of 4 */
    public static function edges(): array
    {
        return [
            'starts over' => [Sampler::REPEAT, [2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1]],
            'goes on as it ended' => [Sampler::CLAMP, [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 3, 3, 3, 3, 3, 3]],
            'runs back' => [Sampler::MIRROR, [2, 3, 3, 2, 1, 0, 0, 1, 2, 3, 3, 2, 1, 0, 0, 1]],
        ];
    }

    /** @param list<int> $expected */
    #[DataProvider('edges')]
    public function testWhatIsPastTheEdges(int $wrap, array $expected): void
    {
        $this->assertSame($expected, array_map(static fn (int $at): int => Sampler::within($at, 4, $wrap), range(-6, 9)));
    }

    #[RequiresPhpExtension('gd')]
    public function testBetweenPixels(): void
    {
        $two = self::picture([[[0, 100, 200], [100, 0, 200]]]);

        $this->assertEqualsWithDelta([0, 100, 200], self::at($two, 0.25, 0.5), 0.001);
        $this->assertEqualsWithDelta([25, 75, 200], self::at($two, 0.375, 0.5), 0.001);
        $this->assertEqualsWithDelta([50, 50, 200], self::at($two, 1.0, 0.5), 0.001);
        $this->assertEqualsWithDelta([100, 0, 200], self::at($two, 1.0, 0.5, new Sampler(Sampler::CLAMP)), 0.001);
        $this->assertEqualsWithDelta([0, 100, 200], self::at($two, 0.375, 0.5, new Sampler(large: 9728)), 0.001);
    }

    #[RequiresPhpExtension('gd')]
    public function testSeenSmallItsPixelsAreMixed(): void
    {
        $row = array_merge(...array_fill(0, 8, [[0, 0, 0], [200, 100, 50]]));
        $stripes = self::picture(array_fill(0, 16, $row));
        $small = [0.125, 0.0, 0.0, 0.125];

        $this->assertEqualsWithDelta([100, 50, 25], self::at($stripes, 0.4, 0.4, steps: $small), 1.0);
        $this->assertContains((int) self::at($stripes, 0.4, 0.4, new Sampler(small: 9728), $small)[0], [0, 200]);
        // However small, and at no place at all
        $this->assertEqualsWithDelta([100, 50, 25], self::at($stripes, 0.4, 0.4, steps: [90.0, 0.0, 0.0, 90.0]), 1.0);
        $this->assertCount(3, self::at($stripes, NAN, INF, steps: [NAN, 0.0, 0.0, INF]));
    }

    /**
     * Between the sizes of two copies a place is some of each, as a graphics card's filter
     * blends its mipmaps, so that no edge shows where the closest copy changes.
     */
    #[RequiresPhpExtension('gd')]
    public function testBetweenTwoCopiesItIsSomeOfEach(): void
    {
        // Columns of 0 and 200: 200 at the middle of the second, and 100 in every smaller copy
        $stripes = self::picture(array_fill(0, 16, array_merge(...array_fill(0, 8, [[0, 0, 0], [200, 200, 200]]))));
        $seen = static fn (float $pixels, Sampler $sampler = new Sampler()): float => self::at($stripes, 1.5 / 16, 0.4, $sampler, [$pixels / 16, 0.0, 0.0, $pixels / 16])[0];

        $this->assertEqualsWithDelta(200.0, $seen(1.0), 0.5);
        $this->assertEqualsWithDelta(175.0, $seen(2 ** 0.25), 0.5);
        $this->assertEqualsWithDelta(150.0, $seen(2 ** 0.5), 0.5);
        $this->assertEqualsWithDelta(125.0, $seen(2 ** 0.75), 0.5);
        $this->assertEqualsWithDelta(100.0, $seen(2.0), 0.5);
        // A filter that takes the closest copy takes it whole: LINEAR_MIPMAP_NEAREST
        $this->assertEqualsWithDelta(200.0, $seen(2 ** 0.25, new Sampler(small: 9985)), 0.5);
        $this->assertEqualsWithDelta(100.0, $seen(2 ** 0.75, new Sampler(small: 9985)), 0.5);
        // The nearest pixel of each of two copies: NEAREST_MIPMAP_LINEAR
        $this->assertEqualsWithDelta(150.0, $seen(2 ** 0.5, new Sampler(small: 9986)), 0.5);
    }

    #[RequiresPhpExtension('gd')]
    public function testBetweenTwoCopiesItIsAsOpaqueAsSomeOfEach(): void
    {
        $texture = Texture::open(self::picture(array_fill(0, 16, array_merge(...array_fill(0, 8, [[9, 9, 9, 0], [9, 9, 9, 255]])))));
        self::assertNotNull($texture);
        $step = 2 ** 0.5 / 16;

        $this->assertEqualsWithDelta(0.75, $texture->alpha(1.5 / 16, 0.4, [$step, 0.0, 0.0, $step], new Sampler()), 0.01);
    }

    /** @return list<float> What each value of an sRGB colour stands for, as light */
    private static function light(): array
    {
        return array_map(static fn (int $value): float => Surface::linear($value / 255), range(0, 255));
    }

    /**
     * A colour texture's smaller copies are mixed in light, as WebGL mixes an sRGB texture's
     * mipmaps; a data texture's, as numbers.
     */
    #[RequiresPhpExtension('gd')]
    public function testAColourSeenSmallIsItsPixelsMixedInLight(): void
    {
        $row = array_merge(...array_fill(0, 8, [[0, 0, 0], [255, 255, 255]]));
        $texture = Texture::open(self::picture(array_fill(0, 16, $row)));
        self::assertNotNull($texture);
        $small = [0.25, 0.0, 0.0, 0.25];

        $this->assertEqualsWithDelta([0.5, 0.5, 0.5], $texture->at(0.4, 0.4, $small, new Sampler(), self::light(), true), 0.01);
        $this->assertEqualsWithDelta([127.5, 127.5, 127.5], $texture->at(0.4, 0.4, $small, new Sampler(), self::asTheyAre()), 1.0);
        // Close, it is its pixels
        $this->assertEqualsWithDelta([1.0, 1.0, 1.0], $texture->at(0.09, 0.5, self::CLOSE, new Sampler(large: Sampler::NEAREST), self::light(), true), 0.001);
    }

    /**
     * Mixed in light and kept in sRGB, a dark colour keeps its steps.
     */
    #[RequiresPhpExtension('gd')]
    public function testADarkColourSeenSmallIsStillThatColour(): void
    {
        foreach ([3, 20, 60, 200] as $value) {
            $texture = Texture::open(self::picture(array_fill(0, 16, array_fill(0, 16, [$value, $value, 255 - $value]))));
            self::assertNotNull($texture);

            $this->assertEqualsWithDelta(
                [Surface::linear($value / 255), Surface::linear($value / 255), Surface::linear((255 - $value) / 255)],
                $texture->at(0.4, 0.4, [0.5, 0.0, 0.0, 0.5], new Sampler(), self::light(), true),
                1.0E-9,
                "At {$value}",
            );
        }
    }

    #[RequiresPhpExtension('gd')]
    public function testAnOddSizeIsHalvedWithinIt(): void
    {
        // Wide, then tall: each comes to a row or column of one while the other is longer
        foreach ([[5, 3], [3, 5]] as [$across, $down]) {
            $texture = Texture::open(self::picture(array_fill(0, $down, array_fill(0, $across, [255, 255, 255]))));
            self::assertNotNull($texture);

            foreach ([1.0, 2.0, 4.0, 100.0] as $step) {
                $this->assertEqualsWithDelta([1.0, 1.0, 1.0], $texture->at(0.99, 0.99, [$step, 0.0, 0.0, $step], new Sampler(), self::light(), true), 0.001);
            }
        }
    }

    #[RequiresPhpExtension('gd')]
    public function testASeeThroughColorIsStillThatColor(): void
    {
        $palette = imagecreate(2, 1);
        $orange = imagecolorallocate($palette, 250, 120, 10);
        imagesetpixel($palette, 1, 0, imagecolorallocate($palette, 10, 20, 30));
        imagecolortransparent($palette, $orange);
        $whole = imagecreatetruecolor(2, 1);
        imagealphablending($whole, false);
        imagesavealpha($whole, true);
        imagefill($whole, 0, 0, imagecolorallocatealpha($whole, 250, 120, 10, 127));

        foreach ([$palette, $whole] as $image) {
            ob_start();
            imagepng($image);
            $this->assertEqualsWithDelta([250, 120, 10], self::at((string) ob_get_clean(), 0.25, 0.5), 0.001);
        }
    }

    #[RequiresPhpExtension('gd')]
    public function testHowOpaqueItIs(): void
    {
        $alpha = static function (string $picture, float $u, Sampler $sampler = new Sampler()): float {
            $texture = Texture::open($picture);
            self::assertNotNull($texture);

            return $texture->alpha($u, 0.5, self::CLOSE, $sampler);
        };
        $halves = self::picture([[[200, 50, 20, 0], [200, 50, 20, 255]]]);
        $nearest = new Sampler(large: Sampler::NEAREST);

        $this->assertEqualsWithDelta(0.0, $alpha($halves, 0.25, $nearest), 0.001);
        $this->assertEqualsWithDelta(1.0, $alpha($halves, 0.75, $nearest), 0.001);
        // Between its pixels, as its colour is
        $this->assertEqualsWithDelta(0.5, $alpha($halves, 0.5), 0.01);
        // A picture with no alpha is solid
        $this->assertEqualsWithDelta(1.0, $alpha(self::picture([[[200, 50, 20]]]), 0.5), 0.001);

        // The see-through colour of a picture of few colours is clear
        $palette = imagecreate(2, 1);
        $orange = imagecolorallocate($palette, 250, 120, 10);
        imagesetpixel($palette, 1, 0, imagecolorallocate($palette, 10, 20, 30));
        imagecolortransparent($palette, $orange);
        ob_start();
        imagepng($palette);
        $few = (string) ob_get_clean();
        $this->assertEqualsWithDelta(0.0, $alpha($few, 0.25, $nearest), 0.001);
        $this->assertEqualsWithDelta(1.0, $alpha($few, 0.75, $nearest), 0.001);
    }

    #[RequiresPhpExtension('gd')]
    public function testAPhotoToBeTurnedIsLeftToTheBrowser(): void
    {
        ob_start();
        imagejpeg(imagecreatetruecolor(16, 8));
        $photo = (string) ob_get_clean();
        $exif = static fn (string $order, string $entry): string => substr_replace(
            $photo,
            "\xFF\xE1" . pack('n', 34) . "Exif\0\0" . $order . $entry . pack('N', 0),
            2,
            0
        );
        $big = static fn (int $turn): string => $exif("MM\0*\0\0\0\x08\0\x01", "\x01\x12\0\x03\0\0\0\x01\0" . chr($turn) . "\0\0");
        $little = static fn (int $turn): string => $exif("II*\0\x08\0\0\0\x01\0", "\x12\x01\x03\0\x01\0\0\0" . chr($turn) . "\0\0\0");

        $this->assertSame(128, Texture::pixels($photo));
        foreach ([$big, $little] as $turned) {
            $this->assertSame(128, Texture::pixels($turned(1)));
            $this->assertNull(Texture::pixels($turned(6)));
        }
    }

    #[RequiresPhpExtension('gd')]
    public function testOtherPicturesAreLeftToTheBrowser(): void
    {
        ob_start();
        imagegif(imagecreate(4, 4));
        $this->assertNull(Texture::pixels((string) ob_get_clean()));
        $this->assertNull(Texture::pixels(''));
        $this->assertNull(Texture::pixels('no picture'));
        // One that says it is 30000 x 30000
        $this->assertNull(Texture::pixels(substr_replace(self::picture([[[1, 2, 3]]]), pack('N2', 30000, 30000), 16, 8)));
    }

    /**
     * Running out of memory can't be caught, and a model may have many large textures: with
     * little left, a place is read from the copies there are.
     */
    #[RequiresPhpExtension('gd')]
    public function testIsNotHalvedWithoutTheMemoryForIt(): void
    {
        $limit = (string) ini_get('memory_limit');
        $picture = self::picture(array_fill(0, 1024, array_merge(...array_fill(0, 512, [[0, 0, 0], [200, 200, 200]]))));
        $steps = [2 / 1024, 0.0, 0.0, 2 / 1024];

        try {
            foreach ([[24, 200.0], [40, 100.0]] as [$megabytes, $expected]) {
                $texture = Texture::open($picture);
                self::assertNotNull($texture);
                ini_set('memory_limit', (string) (memory_get_usage() + $megabytes * 1048576));
                $read = $texture->at(1.5 / 1024, 0.4, $steps, new Sampler(), self::asTheyAre());
                ini_set('memory_limit', $limit);

                $this->assertEqualsWithDelta($expected, $read[0], 1.0, "With {$megabytes} MB left");
            }
        } finally {
            ini_set('memory_limit', $limit);
        }
    }

    #[RequiresPhpExtension('gd')]
    public function testIsNotOpenedWithoutTheMemoryForIt(): void
    {
        $limit = (string) ini_get('memory_limit');
        $large = substr_replace(self::picture([[[1, 2, 3]]]), pack('N2', 4096, 4096), 16, 8);
        ini_set('memory_limit', (string) (memory_get_usage() + 100 * 1048576));

        try {
            $this->assertNotNull(Texture::pixels($large));
            $this->assertNull(Texture::open($large));
        } finally {
            ini_set('memory_limit', $limit);
        }
    }
}

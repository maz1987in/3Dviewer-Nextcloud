<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use OCA\ThreeDViewer\Service\Drawing\Sampler;
use OCA\ThreeDViewer\Service\Drawing\Surface;
use OCA\ThreeDViewer\Service\Drawing\TexturePace;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * Pictures opened for one thumbnail, each only while there is time for it.
 */
#[RequiresPhpExtension('gd')]
class TexturePaceTest extends DrawingTestCase
{
    public function testOpensAPicture(): void
    {
        $this->assertNotNull((new TexturePace(self::deadline()))->open(self::picture([[[200, 100, 50]]])));
    }

    public function testOpensNoneThatIsNotAPicture(): void
    {
        $this->assertNull((new TexturePace(self::deadline()))->open('not a picture'));
    }

    public function testOpensNoneBeyondItsPixels(): void
    {
        $pace = new TexturePace(self::deadline(), 6);
        $two = self::picture([[[1, 2, 3], [1, 2, 3]], [[1, 2, 3], [1, 2, 3]]]);

        $this->assertNotNull($pace->open($two));
        $this->assertNull($pace->open($two));
        $this->assertNotNull($pace->open(self::picture([[[1, 2, 3]], [[1, 2, 3]]])));
    }

    public function testOpensNoneOnceTheTimeIsUp(): void
    {
        $this->assertNull((new TexturePace(new Deadline(0.0)))->open(self::picture([[[200, 100, 50]]])));
    }

    /**
     * Stripes a pixel wide, of black and another colour, so many pixels across and down.
     */
    private static function stripes(int $size, ?int $down = null, int $dark = 0, int $light = 0xFFFFFF): string
    {
        $down ??= $size;
        $image = imagecreatetruecolor($size, $down);
        imagefill($image, 0, 0, $dark);
        for ($x = 1; $x < $size; $x += 2) {
            imageline($image, $x, 0, $x, $down - 1, $light);
        }
        ob_start();
        imagepng($image);

        return (string) ob_get_clean();
    }

    /** How a picture of fine stripes reads, seen at a quarter of its size, as a colour. */
    private static function stripesSeenSmall(TexturePace $pace, string $stripes): float
    {
        $texture = $pace->open($stripes);
        self::assertNotNull($texture);
        $light = array_map(static fn (int $value): float => Surface::linear($value / 255), range(0, 255));

        return $texture->at(0.4, 0.4, [1 / 256, 0.0, 0.0, 1 / 256], new Sampler(), $light, true)[0];
    }

    public function testMixesAColourInLightWhileThereIsTime(): void
    {
        $this->assertEqualsWithDelta(0.5, self::stripesSeenSmall(new TexturePace(new Deadline(60.0)), self::stripes(1024)), 0.01);
    }

    /**
     * Halving in light is slower than GD's halving, and a thumbnail a little darker beats
     * none: a picture of a million pixels, about 0.2 seconds, isn't halved in light with
     * half a second left.
     */
    public function testMixesAColourAsNumbersWhenTimeIsShort(): void
    {
        $stripes = self::stripes(1024);

        $this->assertEqualsWithDelta(Surface::linear(0.5), self::stripesSeenSmall(new TexturePace(new Deadline(0.5)), $stripes), 0.01);
    }

    /**
     * The time is what is left when a picture is halved, not when the thumbnail began: one
     * that took most of its time to read has little left for halving in light.
     */
    public function testMixesAColourAsNumbersWhenLittleTimeIsLeft(): void
    {
        $stripes = self::stripes(1024);
        $pace = new TexturePace(new Deadline(1.0));
        usleep(800000);

        $this->assertEqualsWithDelta(Surface::linear(0.5), self::stripesSeenSmall($pace, $stripes), 0.01);
    }

    /**
     * Halving that takes longer than it was thought to is stopped, and the picture halved
     * as numbers: here it is thought to take no time at all.
     */
    public function testStopsHalvingInLightThatRunsOver(): void
    {
        $stripes = self::stripes(2048);
        $began = microtime(true);
        $read = self::stripesSeenSmall(new TexturePace(new Deadline(0.3), firstLightPace: 1.0E-12), $stripes);

        $this->assertEqualsWithDelta(Surface::linear(0.5), $read, 0.01);
        $this->assertLessThan(0.45, microtime(true) - $began);
    }

    /** How a picture reads up close, where it is as it was opened, as light. */
    private static function asOpened(TexturePace $pace, string $picture, bool $light): float
    {
        $texture = $pace->open($picture, $light);
        self::assertNotNull($texture);
        $values = array_map(static fn (int $value): float => Surface::linear($value / 255), range(0, 255));

        return $texture->at(0.4, 0.4, [0.0, 0.0, 0.0, 0.0], new Sampler(), $values, $light)[0];
    }

    /**
     * One too large to keep is shrunk as it is opened: a colour in light, data as numbers.
     */
    public function testALargeColourIsShrunkInLight(): void
    {
        $stripes = self::stripes(2050, 64);

        $this->assertEqualsWithDelta(0.5, self::asOpened(new TexturePace(self::deadline()), $stripes, true), 0.01);
        $this->assertEqualsWithDelta(Surface::linear(0.5), self::asOpened(new TexturePace(self::deadline()), $stripes, false), 0.01);
    }

    public function testALargeColourIsShrunkAsNumbersWhenThereIsNoTime(): void
    {
        $stripes = self::stripes(2050, 1024);

        $this->assertEqualsWithDelta(Surface::linear(0.5), self::asOpened(new TexturePace(new Deadline(0.1)), $stripes, true), 0.01);
    }

    /**
     * Halving large ones leaves half the time for the smaller copies of all, and once one is
     * given up the next, which would be too, isn't begun.
     */
    public function testLargeColoursLeaveTimeForTheSmallerCopies(): void
    {
        $pace = new TexturePace(new Deadline(100.0));
        $this->assertEqualsWithDelta(15.0, $pace->timeToHalveLargeInLight(1000000), 0.1);
        $pace->halvedLargeInLight(4000000, 10.0);
        $this->assertEqualsWithDelta(5.0, $pace->timeToHalveLargeInLight(1000000), 0.1);
        // At that pace there is no time for as large a one
        $this->assertSame(0.0, $pace->timeToHalveLargeInLight(4000000));
        $this->assertEqualsWithDelta(20.0, (float) $pace->timeToHalveInLight(4), 0.1);

        $pace->halvedLargeInLight(0, 1.0);
        $this->assertSame(0.0, $pace->timeToHalveLargeInLight(1000000));
        $this->assertEqualsWithDelta(19.0, (float) $pace->timeToHalveInLight(4), 0.1);
    }

    /**
     * Neighbouring pixels nearly alike, as in a photograph, mix the same either way, so it
     * is left to GD, which is faster.
     */
    public function testALargeColourWithoutFineDetailIsNotShrunkInLight(): void
    {
        $halved = new \ReflectionProperty(TexturePace::class, 'lightPixels');
        // One with a few sharp edges, as most have, and else plain; it is every pixel that counts
        $edges = imagecreatetruecolor(2050, 512);
        imagefill($edges, 0, 0, 0x808080);
        for ($x = 1; $x < 2050; $x += 32) {
            imageline($edges, $x, 0, $x, 511, 0xFFFFFF);
        }
        ob_start();
        imagepng($edges);
        $edges = (string) ob_get_clean();
        foreach ([[self::stripes(2050, 64, 0x6E6E6E, 0x828282), 0], [$edges, 0], [self::stripes(2050, 64), 2050 * 64]] as [$picture, $pixels]) {
            $pace = new TexturePace(self::deadline());
            self::asOpened($pace, $picture, true);

            $this->assertSame($pixels, $halved->getValue($pace));
        }
    }
}

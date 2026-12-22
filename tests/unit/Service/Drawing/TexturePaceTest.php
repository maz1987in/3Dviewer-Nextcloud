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

    /** How a texture of fine stripes reads, seen at a quarter of its size, as a colour. */
    private static function stripesSeenSmall(TexturePace $pace): float
    {
        $row = array_merge(...array_fill(0, 512, [[0, 0, 0], [255, 255, 255]]));
        $texture = $pace->open(self::picture(array_fill(0, 1024, $row)));
        self::assertNotNull($texture);
        $light = array_map(static fn (int $value): float => Surface::linear($value / 255), range(0, 255));

        return $texture->at(0.4, 0.4, [1 / 256, 0.0, 0.0, 1 / 256], new Sampler(), $light, true)[0];
    }

    public function testMixesAColourInLightWhileThereIsTime(): void
    {
        $this->assertEqualsWithDelta(0.5, self::stripesSeenSmall(new TexturePace(new Deadline(60.0))), 0.01);
    }

    /**
     * Halving in light is slower than GD's halving, and a thumbnail a little darker beats
     * none: a picture of a million pixels, about 0.2 seconds, isn't halved in light with
     * half a second left.
     */
    public function testMixesAColourAsNumbersWhenTimeIsShort(): void
    {
        $this->assertEqualsWithDelta(Surface::linear(0.5), self::stripesSeenSmall(new TexturePace(new Deadline(0.5))), 0.01);
    }
}

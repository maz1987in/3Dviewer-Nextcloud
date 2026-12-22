<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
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
}

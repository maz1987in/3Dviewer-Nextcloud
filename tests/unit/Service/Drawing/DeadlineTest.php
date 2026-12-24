<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Deadline;
use PHPUnit\Framework\TestCase;

class DeadlineTest extends TestCase
{
    public function testIsNotMissedWhileThereIsTime(): void
    {
        $deadline = new Deadline(60.0);

        $this->assertFalse($deadline->passed());
        $this->assertTrue($deadline->keepsUp(0.0, 0.5));
        $this->assertFalse($deadline->missed());
    }

    public function testIsMissedOnceAStepWasToldItHasPassed(): void
    {
        $deadline = new Deadline(-1.0);
        $this->assertFalse($deadline->missed());

        $this->assertTrue($deadline->passed());
        $this->assertTrue($deadline->missed());
    }

    /** Too slow is known long before the time is up */
    public function testIsMissedOnceAStepFallsBehind(): void
    {
        $deadline = new Deadline(4.0);
        usleep(200000);

        $this->assertFalse($deadline->keepsUp(0.001, 0.5));
        $this->assertTrue($deadline->missed());
    }
}

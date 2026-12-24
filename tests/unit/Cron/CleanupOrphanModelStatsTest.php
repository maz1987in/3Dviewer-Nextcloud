<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Cron;

use OCA\ThreeDViewer\Cron\CleanupOrphanModelStats;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Db\ModelStatMapper;
use OCA\ThreeDViewer\Service\OrphanThumbnails;
use OCP\AppFramework\Utility\ITimeFactory;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class CleanupOrphanModelStatsTest extends TestCase
{
    /** @var ModelStatMapper&MockObject */
    private $stats;
    /** @var FileIndexMapper&MockObject */
    private $index;
    /** @var OrphanThumbnails&MockObject */
    private $thumbnails;
    /** @var LoggerInterface&MockObject */
    private $logger;

    protected function setUp(): void
    {
        $this->stats = $this->createMock(ModelStatMapper::class);
        $this->index = $this->createMock(FileIndexMapper::class);
        $this->thumbnails = $this->createMock(OrphanThumbnails::class);
        $this->logger = $this->createMock(LoggerInterface::class);
    }

    private function job(): CleanupOrphanModelStats
    {
        return new CleanupOrphanModelStats($this->createMock(ITimeFactory::class), $this->stats, $this->index, $this->thumbnails, $this->logger);
    }

    private function runNow(): void
    {
        $job = $this->job();
        (new \ReflectionMethod($job, 'run'))->invoke($job, null);
    }

    public function testRemovesTheStatisticsOfDeletedModels(): void
    {
        $this->stats->expects($this->once())->method('deleteOrphans')->willReturn(2);
        $this->logger->expects($this->once())->method('info')
            ->with('3D Viewer removed statistics of deleted models', ['deleted' => 2]);

        $this->runNow();
    }

    public function testOneKindThatFailsLeavesTheOthersTheirTurn(): void
    {
        $this->stats->method('deleteOrphans')->willThrowException(new \RuntimeException('database is locked'));
        $this->index->expects($this->once())->method('deleteOrphans')->willReturn(0);
        $this->thumbnails->expects($this->once())->method('delete')->willReturn(0);
        $this->logger->expects($this->once())->method('error');

        $this->runNow();
    }

    public function testRunsDaily(): void
    {
        $this->assertSame(86400, $this->job()->getInterval());
    }
}

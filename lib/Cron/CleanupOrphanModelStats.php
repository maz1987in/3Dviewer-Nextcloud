<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Cron;

use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Db\ModelStatMapper;
use OCA\ThreeDViewer\Service\OrphanThumbnails;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;
use Psr\Log\LoggerInterface;

/**
 * Removes the statistics of models that have been permanently deleted. The listener that
 * drops them as a file goes (ModelStatsInvalidationListener) can miss one: a delete that
 * did not run through the file system hooks, or a row left by a failed cleanup.
 *
 * What else the app stores of such models goes in the same run: their entries in the users'
 * lists of models, and their thumbnails.
 *
 * @psalm-suppress UnusedClass Registered via info.xml background-jobs at runtime.
 */
class CleanupOrphanModelStats extends TimedJob
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        ITimeFactory $time,
        private readonly ModelStatMapper $mapper,
        private readonly FileIndexMapper $index,
        private readonly OrphanThumbnails $thumbnails,
        private readonly LoggerInterface $logger,
    ) {
        parent::__construct($time);
        $this->setInterval(86400);
        $this->setTimeSensitivity(self::TIME_INSENSITIVE);
    }

    protected function run(mixed $argument): void
    {
        $this->clean('statistics', $this->mapper->deleteOrphans(...));
        $this->clean('list entries', $this->index->deleteOrphans(...));
        $this->clean('thumbnails', $this->thumbnails->delete(...));
    }

    /**
     * One kind of what is stored; one that fails doesn't keep the others from their turn.
     *
     * @param callable(): int $delete Gives how many it deleted
     */
    private function clean(string $what, callable $delete): void
    {
        try {
            $deleted = $delete();
            if ($deleted > 0) {
                $this->logger->info("3D Viewer removed $what of deleted models", ['deleted' => $deleted]);
            }
        } catch (\Throwable $e) {
            $this->logger->error("3D Viewer could not remove $what of deleted models", ['exception' => $e]);
        }
    }
}

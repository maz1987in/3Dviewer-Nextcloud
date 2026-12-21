<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\BackgroundJob;

use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\QueuedJob;
use Psr\Log\LoggerInterface;

/**
 * Queued once by the update to 3.25: takes out of the file index the models indexed below
 * a .no3d marker before the file events left such folders out. A marker isn't in a model's
 * path, so the update's migration can't find them; this looks for each user's markers.
 */
class ClearMarkedFoldersJob extends QueuedJob
{
    /** @psalm-suppress PossiblyUnusedMethod Built by the background job runner */
    public function __construct(
        ITimeFactory $time,
        private readonly FileIndexMapper $fileIndexMapper,
        private readonly FileIndexService $fileIndexService,
        private readonly LoggerInterface $logger,
    ) {
        parent::__construct($time);
    }

    /** @param mixed $argument */
    protected function run($argument): void
    {
        foreach ($this->fileIndexMapper->getIndexedUserIds() as $userId) {
            try {
                $this->fileIndexService->clearMarkedFolders($userId);
            } catch (\Throwable $e) {
                // One user's files failing must not stop the others
                $this->logger->warning('Could not clear the models indexed below .no3d markers: ' . $e->getMessage(), [
                    'user_id' => $userId,
                    'exception' => $e,
                ]);
            }
        }
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\BackgroundJob;

use OCA\ThreeDViewer\Service\FileIndexService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\QueuedJob;
use OCP\Files\NotFoundException;
use Psr\Log\LoggerInterface;

/**
 * Finishes indexing a folder a file event started: one copied, restored or moved out of a
 * hidden or .no3d folder, too big to index while the user's request waited.
 *
 * Its argument: `user`, whose index it is, and `path`, the folder's absolute path.
 */
class IndexFolderJob extends QueuedJob
{
    /** @psalm-suppress PossiblyUnusedMethod Built by the background job runner */
    public function __construct(
        ITimeFactory $time,
        private readonly FileIndexService $fileIndexService,
        private readonly LoggerInterface $logger,
    ) {
        parent::__construct($time);
    }

    /** @param mixed $argument */
    protected function run($argument): void
    {
        $userId = is_array($argument) ? ($argument['user'] ?? null) : null;
        $path = is_array($argument) ? ($argument['path'] ?? null) : null;
        if (!is_string($userId) || !is_string($path)) {
            return;
        }

        try {
            $this->fileIndexService->indexPath($path, $userId, false);
        } catch (NotFoundException) {
            // Moved or deleted since: its rows followed it, as the file events keep them
        } catch (\Throwable $e) {
            $this->logger->warning('Could not finish indexing a folder: ' . $e->getMessage(), [
                'user_id' => $userId,
                'path' => $path,
                'exception' => $e,
            ]);
        }
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\BackgroundJob;

use OCA\ThreeDViewer\Service\FileIndexService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\QueuedJob;
use Psr\Log\LoggerInterface;

/**
 * Finishes indexing a folder a file event started: one copied, restored or moved out of a
 * hidden or .no3d folder, too big to index while the user's request waited.
 *
 * Its argument: `user`, whose index it is, and `folder`, the folder's file id, so a folder
 * moved or renamed before the job runs is still found.
 *
 * A web or AJAX cron runs it under PHP's time limit for a request, and Nextcloud doesn't
 * retry a queued job it killed; a folder too big for one run needs system cron, or a
 * re-index.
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
        $folderId = is_array($argument) ? ($argument['folder'] ?? null) : null;
        if (!is_string($userId) || !is_int($folderId)) {
            return;
        }

        try {
            $this->fileIndexService->finishFolder($folderId, $userId);
        } catch (\Throwable $e) {
            $this->logger->warning('Could not finish indexing a folder: ' . $e->getMessage(), [
                'user_id' => $userId,
                'folder' => $folderId,
                'exception' => $e,
            ]);
        }
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\BackgroundJob;

use OCA\ThreeDViewer\Service\FileIndexService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\QueuedJob;
use OCP\IUserManager;
use Psr\Log\LoggerInterface;

/**
 * Queued by the update to 3.25, once for each user with models in the file index (its
 * argument: `user`): takes out the models indexed below a .no3d marker before the file
 * events left such folders out. A marker isn't in a model's path, so the update's migration
 * can't find them; this looks for the user's markers. One job a user, so a failure, or a
 * web cron's time limit, costs that user only, and each user's files are set up and torn
 * down on their own.
 */
class ClearMarkedFoldersJob extends QueuedJob
{
    /** @psalm-suppress PossiblyUnusedMethod Built by the background job runner */
    public function __construct(
        ITimeFactory $time,
        private readonly IUserManager $userManager,
        private readonly FileIndexService $fileIndexService,
        private readonly LoggerInterface $logger,
    ) {
        parent::__construct($time);
    }

    /** @param mixed $argument */
    protected function run($argument): void
    {
        $userId = is_array($argument) ? ($argument['user'] ?? null) : null;
        if (!is_string($userId) || !$this->userManager->userExists($userId)) {
            return;
        }

        try {
            $this->fileIndexService->clearMarkedFolders($userId);
        } catch (\Throwable $e) {
            $this->logger->warning('Could not clear the models indexed below .no3d markers: ' . $e->getMessage(), [
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }
}

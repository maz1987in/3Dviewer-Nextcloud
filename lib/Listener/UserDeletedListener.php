<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Listener;

use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\User\Events\UserDeletedEvent;
use Psr\Log\LoggerInterface;

/**
 * Deletes the list of a user's models with their account: it has the names of their files
 * and folders, and an account made later with the same user id would be shown it.
 *
 * @template-implements IEventListener<Event>
 */
class UserDeletedListener implements IEventListener
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly FileIndexMapper $index,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function handle(Event $event): void
    {
        if (!$event instanceof UserDeletedEvent) {
            return;
        }

        // The account is gone by now; nothing here may stop the rest of its clean-up
        try {
            $this->index->deleteByUser($event->getUser()->getUID());
        } catch (\Throwable $e) {
            $this->logger->warning('Could not delete the list of a deleted user\'s 3D models', ['exception' => $e]);
        }
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Listener;

use OCA\ThreeDViewer\Service\FileIndexService;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Files\Events\Node\AbstractNodesEvent;
use OCP\Files\Events\Node\NodeCopiedEvent;
use OCP\Files\Events\Node\NodeCreatedEvent;
use OCP\Files\Events\Node\NodeDeletedEvent;
use OCP\Files\Events\Node\NodeRenamedEvent;
use OCP\Files\Events\Node\NodeWrittenEvent;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\Files\Folder;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

/**
 * @template-implements IEventListener<Event>
 */
class FileIndexListener implements IEventListener
{
    public function __construct(
        private readonly FileIndexService $fileIndexService,
        private readonly IUserSession $userSession,
        private readonly ModelFileSupport $modelFileSupport,
        private readonly LoggerInterface $logger,
    ) {
    }

    public function handle(Event $event): void
    {
        $user = $this->userSession->getUser();
        if ($user === null) {
            return;
        }
        $userId = $user->getUID();

        if ($event instanceof NodeCreatedEvent || $event instanceof NodeWrittenEvent) {
            $node = $event->getNode();
            if ($node instanceof File) {
                $extension = strtolower($node->getExtension());
                if ($this->modelFileSupport->isSupported($extension)) {
                    $this->fileIndexService->indexFile($node, $userId);
                }
            }
        } elseif ($event instanceof NodeDeletedEvent) {
            $node = $event->getNode();

            // It runs inside the user's delete, which must not fail because of it
            try {
                // The type and not the class: a deleted folder comes as a file that isn't there
                if ($node->getType() === FileInfo::TYPE_FOLDER) {
                    // The only event sent for everything in it
                    $this->fileIndexService->removeFolder($node->getPath(), $userId);
                } else {
                    $this->fileIndexService->removeFile($node->getId(), $userId);
                }
            } catch (\Throwable $e) {
                $this->logger->warning('FileIndexListener: Could not follow a delete in the index', ['exception' => $e]);
            }
        } elseif ($event instanceof NodeRenamedEvent) {
            // A move or a rename: the browser lists models where the index says they are.
            // It runs inside the user's move, which must not fail because of it.
            try {
                $source = $event->getSource();
                $target = $event->getTarget();
                if ($target instanceof File) {
                    if ($this->modelFileSupport->isSupported(strtolower($target->getExtension()))) {
                        $this->fileIndexService->indexFile($target, $userId);
                    } elseif ($this->modelFileSupport->isSupported(strtolower(pathinfo($source->getName(), PATHINFO_EXTENSION)))) {
                        // Only a file that was a model is in the index
                        $this->fileIndexService->removeFile($target->getId(), $userId);
                    }
                } elseif ($target instanceof Folder) {
                    $this->fileIndexService->moveFolder($source->getPath(), $target->getPath(), $userId);
                }
            } catch (\Throwable $e) {
                $this->logger->warning('FileIndexListener: Could not follow a move in the index', ['exception' => $e]);
            }
        } elseif ($event instanceof AbstractNodesEvent) {
            // A copy, or something restored from the trash. For a folder it is the only event
            // sent; a copied file is indexed when its created event comes.
            try {
                $target = $event->getTarget();
                if ($target instanceof Folder) {
                    $this->fileIndexService->addFolder($target, $userId);
                } elseif ($target instanceof File && !$event instanceof NodeCopiedEvent) {
                    $this->fileIndexService->indexFile($target, $userId);
                }
            } catch (\Throwable $e) {
                $this->logger->warning('FileIndexListener: Could not index a copy or a restored file', ['exception' => $e]);
            }
        }
    }
}

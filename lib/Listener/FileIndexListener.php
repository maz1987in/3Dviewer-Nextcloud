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

    /** A marker is put in or taken out inside the user's upload or delete, which must not fail because of it */
    private function followMarker(callable $change): void
    {
        try {
            $change();
        } catch (\Throwable $e) {
            $this->logger->warning('FileIndexListener: Could not follow a .no3d marker in the index', ['exception' => $e]);
        }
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
            if ($event instanceof NodeCreatedEvent && $node->getName() === FileIndexService::NO_3D_MARKER) {
                $this->followMarker(fn () => $this->fileIndexService->markerAdded(dirname($node->getPath()), $userId));
            } elseif ($node instanceof File) {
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
                } elseif ($node->getName() === FileIndexService::NO_3D_MARKER) {
                    $this->fileIndexService->markerRemoved(dirname($node->getPath()), $userId);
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
                    // A marker renamed or moved: out of its old folder, into its new one
                    if ($source->getName() === FileIndexService::NO_3D_MARKER) {
                        $this->fileIndexService->markerRemoved(dirname($source->getPath()), $userId);
                    }
                    if ($target->getName() === FileIndexService::NO_3D_MARKER) {
                        $this->fileIndexService->markerAdded(dirname($target->getPath()), $userId);
                    }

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
                if (!$event instanceof NodeCopiedEvent && basename($target->getPath()) === FileIndexService::NO_3D_MARKER) {
                    // A restored marker sends no created event; a copied one does
                    $this->fileIndexService->markerAdded(dirname($target->getPath()), $userId);
                } elseif (!$event instanceof NodeCopiedEvent || $target instanceof Folder) {
                    $this->fileIndexService->indexPath($target->getPath(), $userId);
                }
            } catch (\Throwable $e) {
                $this->logger->warning('FileIndexListener: Could not index a copy or a restored file', ['exception' => $e]);
            }
        }
    }
}

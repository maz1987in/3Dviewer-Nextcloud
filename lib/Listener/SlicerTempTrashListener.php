<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Listener;

use OCA\Files_Trashbin\Events\MoveToTrashEvent;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Files\File;

/**
 * Keeps the copies Send to slicer makes out of the user's trash: the app deletes them
 * minutes later, and nobody would look for them there.
 *
 * It is asked about every file anyone deletes, so it looks at nothing but the path.
 *
 * @template-implements IEventListener<Event>
 */
class SlicerTempTrashListener implements IEventListener
{
    /** Only what SlicerController wrote: named by the time and the model */
    private const COPY = '#^/[^/]+/files/\.3dviewer_temp/\d+_[^/]+$#';

    public function handle(Event $event): void
    {
        if (!$event instanceof MoveToTrashEvent) {
            return;
        }

        $node = $event->getNode();
        if ($node instanceof File && preg_match(self::COPY, $node->getPath()) === 1) {
            $event->disableTrashBin();
        }
    }
}

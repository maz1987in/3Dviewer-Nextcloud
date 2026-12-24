<?php

declare(strict_types=1);

/**
 * Test-only stub of the Deleted files app's event.
 *
 * `files_trashbin` ships with the server rather than in the `nextcloud/ocp` package, so this
 * class does not exist when the unit suite runs outside a full Nextcloud tree. It is loaded
 * from tests/bootstrap.php only when the real class is absent — inside a server, the real one
 * always wins.
 *
 * Mirrors apps/files_trashbin/lib/Events/MoveToTrashEvent.php, which has these methods on
 * every supported server version.
 */

namespace OCA\Files_Trashbin\Events;

use OCP\EventDispatcher\Event;
use OCP\Files\Node;

class MoveToTrashEvent extends Event
{
    private bool $moveToTrashBin = true;

    public function __construct(private Node $node)
    {
        parent::__construct();
    }

    public function getNode(): Node
    {
        return $this->node;
    }

    public function disableTrashBin(): void
    {
        $this->moveToTrashBin = false;
    }

    public function shouldMoveToTrashBin(): bool
    {
        return $this->moveToTrashBin;
    }
}

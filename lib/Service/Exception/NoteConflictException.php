<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Exception;

use OCA\ThreeDViewer\Db\Note;

/**
 * An edit that started from a text the note no longer has: somebody else changed it
 * meanwhile, and writing would lose what they wrote.
 */
class NoteConflictException extends \RuntimeException
{
    public function __construct(private readonly Note $note)
    {
        parent::__construct('Somebody else has changed this note');
    }

    /** The note as it is now. */
    public function getNote(): Note
    {
        return $this->note;
    }
}

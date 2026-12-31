<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\Files\File;

/**
 * What a signed-in user may do with a model's notes and settings. Reading is implied by
 * existing. `fileName` is the name of the file the rights were judged by, for the routes
 * that depend on its format; `file` is that file. `files` is the file at every place the user
 * has it, for CompanionAudience.
 */
final class NoteAccessResult
{
    public function __construct(
        public readonly bool $canEdit,
        public readonly string $fileName = '',
        public readonly ?File $file = null,
        /** @var list<File> */
        public readonly array $files = [],
    ) {
    }
}

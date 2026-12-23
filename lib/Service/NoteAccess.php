<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotPermittedException;

/**
 * Rights over a model's notes and settings, derived from the model file on every request.
 *
 * Never from the note: a note has no permissions of its own, so anything that asked the
 * note would be asking the wrong thing.
 *
 * @psalm-suppress MissingDependency Nextcloud runtime provides dependent classes in full environment.
 */
class NoteAccess
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly IRootFolder $rootFolder,
    ) {
    }

    public function forUser(int $fileId, string $uid): ?NoteAccessResult
    {
        try {
            $home = $this->rootFolder->getUserFolder($uid);
        } catch (NotPermittedException) {
            return null;
        } catch (\Exception) {
            // getUserFolder() throws the server-internal NoUserException for an unknown
            // user. Naming it would reach into private API (NoPrivateServerApiTest), so any
            // other failure to resolve the folder means the same thing: no access.
            return null;
        }

        return $this->forNodes($home, $home->getById($fileId));
    }

    /**
     * The same judgement from the nodes of one file id, already looked up in the user's home.
     *
     * @param array<Node> $nodes What `$home->getById()` returned for the file
     */
    public function forNodes(Folder $home, array $nodes): ?NoteAccessResult
    {
        $files = array_values(array_filter($nodes, static fn (Node $node): bool => $node instanceof File));
        if ($files === []) {
            return null;
        }

        foreach ($files as $file) {
            if ($file->isUpdateable()) {
                return $this->result($home, true, $file, $files);
            }
        }

        return $this->result($home, false, $files[0], $files);
    }

    /** @param list<File> $files */
    private function result(Folder $home, bool $canEdit, File $file, array $files): NoteAccessResult
    {
        return new NoteAccessResult($canEdit, $file->getName(), $file, ltrim((string) $home->getRelativePath($file->getPath()), '/'), $files);
    }
}

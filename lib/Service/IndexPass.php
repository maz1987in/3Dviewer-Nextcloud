<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Db\FileIndex;
use OCP\Files\Folder;

/**
 * One look through all of a user's files, against what their index listed when it began.
 *
 * The list stays as it is while the look goes on, and only what the look proves is gone is
 * taken out at the end. A look that stops half way, or a storage that is down, costs
 * nothing that was listed.
 */
final class IndexPass
{
    /** @var array<int, FileIndex> The user's entries, by file id */
    private array $listed = [];

    /** @var array<int, true> Files met so far, by id */
    private array $met = [];

    /** @var list<string> Folders that couldn't be read, by their path below the home ('' for the home) */
    private array $unread = [];

    /** @var array<string, true> Names of the folders in the home that weren't looked in, being as they were */
    private array $passedOver = [];

    /** @var array<string, string> The marks of the folders in the home, by name */
    private array $folderMarks = [];

    /** Whether the home has a folder without a mark, which is looked in each time */
    private bool $hasUnmarked = false;

    private bool $changed = false;

    /**
     * @param FileIndex[] $listed
     * @param string $home The home's absolute path
     * @param ?list<string> $marksBefore The marks of the folders in the home at the last look:
     *                                   one with the same mark now is passed over. Null for a
     *                                   re-index, which looks everywhere
     */
    public function __construct(
        array $listed,
        private readonly string $home,
        private readonly FileIndexMarks $marks,
        private readonly ?array $marksBefore = null,
    ) {
        foreach ($listed as $row) {
            $this->listed[$row->getFileId()] = $row;
        }
    }

    /**
     * Note a model that is there.
     *
     * @return ?FileIndex Its entry, or null when it has none yet
     */
    public function meet(int $fileId): ?FileIndex
    {
        $this->met[$fileId] = true;

        return $this->listed[$fileId] ?? null;
    }

    /** Whether a model was met already: a share can put it in a user's files twice, and it has one entry */
    public function hasMet(int $fileId): bool
    {
        return isset($this->met[$fileId]);
    }

    /** Note that an entry was written. */
    public function wrote(): void
    {
        $this->changed = true;
    }

    /** Whether the list is another than when the look began, but for what is gone. */
    public function hasWritten(): bool
    {
        return $this->changed;
    }

    public function looksEverywhere(): bool
    {
        return $this->marksBefore === null;
    }

    /**
     * Whether a folder needn't be looked in: it is one in the home itself, and is as it was
     * at the last look. Its entries stay.
     */
    public function passesOver(Folder $folder): bool
    {
        $name = $folder->getName();
        if (dirname($folder->getPath()) !== $this->home || str_starts_with($name, '.')) {
            return false;
        }

        // Before the folder is looked in, so what changes meanwhile is found next time
        $mark = $this->marks->of($folder);
        if ($mark === '') {
            $this->hasUnmarked = true;

            return false;
        }
        $this->folderMarks[$name] = $mark;
        if (!in_array($mark, $this->marksBefore ?? [], true)) {
            return false;
        }
        $this->passedOver[$name] = true;

        return true;
    }

    /** Whether any folder was passed over; or whether the one given is, or is in one that is. */
    public function hasPassedOver(?string $folder = null): bool
    {
        return $folder === null ? $this->passedOver !== [] : isset($this->passedOver[explode('/', $folder)[0]]);
    }

    /**
     * Note a folder that couldn't be read, or a file in it: what is listed there stays.
     *
     * @param string $path The folder's absolute path
     */
    public function couldNotRead(string $path): void
    {
        $this->unread[] = trim(substr($path, strlen($this->home)), '/');
    }

    /**
     * @return list<FileIndex> The entries whose models are gone, once the look is done
     */
    public function gone(): array
    {
        return array_values(array_filter(
            array_diff_key($this->listed, $this->met),
            fn (FileIndex $row): bool => !$this->hasPassedOver($row->getFolderPath())
                && !$this->isUnread($row->getFolderPath()),
        ));
    }

    /** Whether every folder could be read, and the home's own mark says when to look again. */
    public function isComplete(): bool
    {
        return $this->unread === [] && !$this->hasUnmarked;
    }

    /**
     * @return list<string> The marks of the folders in the home that are listed to the end
     */
    public function folderMarks(): array
    {
        $names = array_flip(array_map(static fn (string $path): string => explode('/', $path)[0], $this->unread));

        return isset($names['']) ? [] : array_values(array_diff_key($this->folderMarks, $names));
    }

    private function isUnread(string $folder): bool
    {
        foreach ($this->unread as $unread) {
            if ($unread === '' || $folder === $unread || str_starts_with($folder, $unread . '/')) {
                return true;
            }
        }

        return false;
    }
}

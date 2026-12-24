<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Db\FileIndex;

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

    /**
     * @param FileIndex[] $listed
     * @param string $home The home's absolute path
     */
    public function __construct(
        array $listed,
        private readonly string $home,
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
            fn (FileIndex $row): bool => !$this->isUnread($row->getFolderPath()),
        ));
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

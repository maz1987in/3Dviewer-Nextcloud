<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\AppInfo\Application;
use OCP\Files\Folder;
use OCP\IConfig;

/**
 * Where a user's files stood when they were last looked through for the index: a mark of
 * the home and one of each folder in it, kept with the user's settings.
 *
 * A mark is made of the folder's ETag, which Nextcloud changes when anything in the folder
 * changes, at any depth and whoever changed it: a colleague in a shared folder, a public
 * upload link, `occ files:scan`. The ETag of a folder with shares or external storages in
 * it covers those too. The desktop clients find what to sync by it, and it costs one
 * look-up. What it can't tell is what Nextcloud doesn't know yet: a file put on an external
 * storage from outside shows once Nextcloud has seen it, as in Files. A storage it has seen
 * only in part has no mark, as the rest shows up in it without a new ETag.
 */
class FileIndexMarks
{
    private const KEY = 'index_marks';

    /** Folders marked at most: the value is loaded with the user's settings on every page. */
    private const MOST_FOLDERS = 200;

    /** Part of every mark. Raise it when a look through the same files would list others. */
    private const RULES = '1';

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly IConfig $config,
        private readonly ModelFileSupport $modelFileSupport,
    ) {
    }

    /**
     * A folder's mark as it is now; '' when it has none, which is never a match.
     *
     * With its name, as a renamed folder keeps its ETag, and with the formats the app
     * opens: once an update adds one, models of it that were there before are looked for.
     */
    public function of(Folder $folder): string
    {
        /** @var ?string $etag Null for an entry of the file cache that has none */
        $etag = $folder->getEtag();
        // The size is negative until all of the folder is in the file cache
        if ($etag === null || $etag === '' || $folder->getSize(false) < 0) {
            return '';
        }

        return substr(hash('sha256', implode('/', [
            self::RULES,
            implode(',', $this->modelFileSupport->getSupportedExtensions()),
            $folder->getName(),
            $etag,
        ])), 0, 12);
    }

    /**
     * @return array{string, list<string>} The home's mark, '' when it was not looked through
     *                                     to the end, and those of the folders in it
     */
    public function read(string $userId): array
    {
        $marks = explode(',', $this->config->getUserValue($userId, Application::APP_ID, self::KEY, ''));

        return [$marks[0], array_slice($marks, 1)];
    }

    /**
     * @param string $home The home's mark, '' when it was not looked through to the end
     * @param list<string> $folders
     */
    public function save(string $userId, string $home, array $folders): void
    {
        $this->config->setUserValue($userId, Application::APP_ID, self::KEY, implode(',', [$home, ...array_slice($folders, 0, self::MOST_FOLDERS)]));
    }

    /** Have the user's files looked through again, all of them. */
    public function clear(string $userId): void
    {
        $this->config->deleteUserValue($userId, Application::APP_ID, self::KEY);
    }
}

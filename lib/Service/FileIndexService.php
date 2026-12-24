<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use DateTime;
use OCA\ThreeDViewer\AppInfo\Application;
use OCA\ThreeDViewer\BackgroundJob\IndexFolderJob;
use OCA\ThreeDViewer\Db\FileIndex;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCP\BackgroundJob\IJobList;
use OCP\DB\Exception;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IAppConfig;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

class FileIndexService
{
    private const PROGRESS_CACHE_NS = 'threedviewer-index-progress';
    private const PROGRESS_TTL = 3600; // 1 hour

    private const REFRESH_CACHE_NS = 'threedviewer-index-refresh';
    /** Seconds until another refresh may start, should one be killed half way */
    private const REFRESH_TTL = 600;

    /** A file of this name keeps a folder's models, and those below it, out of the index */
    public const NO_3D_MARKER = '.no3d';

    /**
     * How many folders and models a file event may index while the user's request waits;
     * the rest of a bigger folder is left to IndexFolderJob. About a second's work.
     */
    public const INLINE_LIMIT_KEY = 'index_inline_limit';
    private const INLINE_LIMIT = 1000;

    private ?ICache $progressCache = null;

    public function __construct(
        private readonly FileIndexMapper $fileIndexMapper,
        private readonly IRootFolder $rootFolder,
        private readonly IUserSession $userSession,
        private readonly ModelFileSupport $modelFileSupport,
        private readonly ICacheFactory $cacheFactory,
        private readonly LoggerInterface $logger,
        private readonly IAppConfig $appConfig,
        private readonly IJobList $jobList,
        private readonly FileIndexMarks $marks,
    ) {
    }

    private function getProgressCache(): ICache
    {
        if ($this->progressCache === null) {
            $this->progressCache = $this->cacheFactory->createDistributed(self::PROGRESS_CACHE_NS);
        }

        return $this->progressCache;
    }

    /**
     * Get indexing progress for the given user.
     *
     * @return array{active: bool, processed: int, total: int, percent: int, startedAt: ?int, updatedAt: ?int}
     */
    public function getIndexProgress(string $userId): array
    {
        $raw = $this->getProgressCache()->get($userId);
        if (!is_array($raw)) {
            return [
                'active' => false,
                'processed' => 0,
                'total' => 0,
                'percent' => 0,
                'startedAt' => null,
                'updatedAt' => null,
            ];
        }
        $total = max(0, (int) ($raw['total'] ?? 0));
        $processed = max(0, (int) ($raw['processed'] ?? 0));
        $percent = $total > 0 ? (int) floor(min(100, ($processed / $total) * 100)) : 0;

        return [
            'active' => (bool) ($raw['active'] ?? false),
            'processed' => $processed,
            'total' => $total,
            'percent' => $percent,
            'startedAt' => isset($raw['startedAt']) ? (int) $raw['startedAt'] : null,
            'updatedAt' => isset($raw['updatedAt']) ? (int) $raw['updatedAt'] : null,
        ];
    }

    private function setProgress(string $userId, array $data): void
    {
        $this->getProgressCache()->set($userId, $data, self::PROGRESS_TTL);
    }

    private function clearProgress(string $userId): void
    {
        $this->getProgressCache()->remove($userId);
    }

    /**
     * Index a model that was created, written or moved, or take it out of the index when
     * it is now somewhere a re-index leaves out (see isSkippedFolder).
     */
    public function indexFile(File $file, string $userId): void
    {
        $this->indexModel($file, $userId, true);
    }

    /**
     * @param bool $checkFolders Whether to apply the skip rules to the file's folders; a
     *                           re-index applied them on its way down
     * @param ?IndexPass $pass The re-index this is part of: only what changed is written
     */
    private function indexModel(File $file, string $userId, bool $checkFolders, ?IndexPass $pass = null): void
    {
        try {
            $extension = strtolower($file->getExtension());
            if (!$this->modelFileSupport->isSupported($extension)) {
                return;
            }

            // Extract folder path
            $path = $file->getPath();
            $userFolder = $this->userFolder($userId);
            $userFolderPath = $userFolder->getPath();

            // Remove user folder path from file path to get relative path
            if (str_starts_with($path, $userFolderPath)) {
                // Handle trailing slash in user folder path if present
                $prefixLength = strlen($userFolderPath);
                if (!str_ends_with($userFolderPath, '/')) {
                    $prefixLength++; // Account for the slash separator
                }
                $relativePath = substr($path, $prefixLength);
            } else {
                $relativePath = $path;
            }

            // Extract folder path (parent directory)
            $pathParts = explode('/', $relativePath);
            array_pop($pathParts); // Remove filename
            $folderPath = !empty($pathParts) ? implode('/', $pathParts) : '';

            if ($checkFolders && $this->isSkippedFolder($userFolder, $folderPath)) {
                // Moved into such a folder, or written there: it was listed before the fix
                $this->fileIndexMapper->deleteByFileId($file->getId(), $userId);

                return;
            }

            // Check if already indexed
            if ($pass !== null && $pass->hasMet($file->getId())) {
                return;
            }
            $existing = $pass !== null ? $pass->meet($file->getId()) : $this->fileIndexMapper->getByFileId($file->getId(), $userId);
            $fileIndex = $existing ?? new FileIndex();

            // Extract year and month from mtime
            $mtime = $file->getMTime();
            $dateTime = new DateTime('@' . $mtime);
            $year = (int) $dateTime->format('Y');
            $month = (int) $dateTime->format('n'); // 1-12 without leading zeros

            $this->logger->debug('Indexing file', [
                'file_id' => $file->getId(),
                'user_id' => $userId,
                'path' => $path,
                'relative_path' => $relativePath,
                'folder_path' => $folderPath,
                'extension' => $extension,
            ]);

            $fileIndex->setFileId($file->getId());
            $fileIndex->setUserId($userId);
            $fileIndex->setName($file->getName());
            $fileIndex->setPath($relativePath);
            $fileIndex->setFolderPath($folderPath);
            $fileIndex->setFolderPathHash($this->hashFolderPath($folderPath));
            $fileIndex->setExtension($extension);
            $fileIndex->setMtime($mtime);
            $fileIndex->setSize($file->getSize());
            $fileIndex->setYear($year);
            $fileIndex->setMonth($month);
            if ($pass !== null && $existing !== null && $fileIndex->getUpdatedFields() === []) {
                return;
            }
            $fileIndex->setIndexedAt(time());
            if ($pass !== null) {
                $pass->wrote();
            }

            if ($existing !== null) {
                $this->fileIndexMapper->update($fileIndex);
            } else {
                try {
                    $this->fileIndexMapper->insert($fileIndex);
                } catch (Exception $e) {
                    // Listed meanwhile by another request: an upload during a re-index, say
                    if ($e->getReason() !== Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
                        throw $e;
                    }
                }
            }
        } catch (\Throwable $e) {
            $pass?->couldNotRead(dirname($file->getPath()));
            $this->logger->error('Failed to index file: ' . $e->getMessage(), [
                'file_id' => $file->getId(),
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * Follow a folder that was moved or renamed: every file indexed in it or below it now
     * has the new folder in its path. Only the folder's own event is sent for all of them.
     *
     * The paths are rewritten from the event's two paths, one query per folder, rather than
     * by looking each file up: the user's move waits for this, and a received share inside
     * the folder is moved to its new place only after this runs.
     *
     * @param string $oldPath The folder's absolute path before the move
     * @param string $newPath The folder's absolute path after it
     */
    public function moveFolder(string $oldPath, string $newPath, string $userId): void
    {
        try {
            $userFolder = $this->userFolder($userId);
            $from = $userFolder->getRelativePath($oldPath);
            $to = $userFolder->getRelativePath($newPath);
            if ($from === null || $to === null) {
                // Moved in from, or out to, somewhere outside this user's files
                return;
            }
            $from = trim($from, '/');
            $to = trim($to, '/');
            if ($from === '' || $from === $to) {
                return;
            }

            if ($this->isSkippedFolder($userFolder, $to)) {
                // Moved into a hidden or .no3d folder, or renamed to a hidden name
                $this->fileIndexMapper->deleteByFolders($userId, $this->fileIndexMapper->getFolderPathsAtOrBelow($userId, $from));

                return;
            }
            if ($this->wasSkippedFolder($userFolder, $from)) {
                // Nothing of it is in the index: list it from its files
                $target = $userFolder->get($to);
                if ($target instanceof Folder) {
                    $this->indexFolderInRequest($target, $userId);
                }

                return;
            }

            foreach ($this->fileIndexMapper->getFolderPathsAtOrBelow($userId, $from) as $folder) {
                $this->fileIndexMapper->moveFolder($userId, $folder, $to . substr($folder, strlen($from)));
            }
        } catch (\Throwable $e) {
            // A failure here must not fail the move; a re-index puts the list right
            $this->logger->error('Failed to update the index after a folder move: ' . $e->getMessage(), [
                'from' => $oldPath,
                'to' => $newPath,
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * Remove every file indexed in a folder or below it: the folder was deleted.
     *
     * @param string $path The folder's absolute path
     */
    public function removeFolder(string $path, string $userId): void
    {
        try {
            $relativePath = $this->userFolder($userId)->getRelativePath($path);
            $folder = trim($relativePath ?? '', '/');
            if ($folder === '') {
                // Not in this user's files, or all of them
                return;
            }

            $this->fileIndexMapper->deleteByFolders($userId, $this->fileIndexMapper->getFolderPathsAtOrBelow($userId, $folder));
        } catch (\Throwable $e) {
            // A failure here must not fail the delete; a re-index puts the list right
            $this->logger->error('Failed to remove a folder from the index: ' . $e->getMessage(), [
                'path' => $path,
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * Index a model, or every model in a folder and below it as a re-index would: it was
     * copied, or came back from the trash.
     *
     * By path, as Nextcloud 31 sends what it restored as a node that doesn't exist.
     *
     * @param string $path The file's or folder's absolute path
     * @param bool $limited Whether a request waits for this: a big folder is then finished
     *                      by IndexFolderJob
     */
    public function indexPath(string $path, string $userId, bool $limited = true): void
    {
        $userFolder = $this->userFolder($userId);
        $relativePath = $userFolder->getRelativePath($path);
        if ($relativePath === null) {
            return;
        }

        $relativePath = trim($relativePath, '/');
        $node = $relativePath === '' ? $userFolder : $userFolder->get($relativePath);
        if ($node instanceof File) {
            $this->indexFile($node, $userId);
        } elseif ($node instanceof Folder) {
            // indexFolder applies the rules from the folder down, this applies those above it
            $parent = dirname($relativePath);
            if ($relativePath === '' || !$this->isSkippedFolder($userFolder, $parent === '.' ? '' : $parent)) {
                if ($limited) {
                    $this->indexFolderInRequest($node, $userId);
                } else {
                    $this->indexFolder($node, $userId);
                }
            }
        }
    }

    /**
     * A .no3d marker was put in a folder: a re-index leaves out everything in it and below.
     *
     * @param string $path The folder's absolute path
     */
    public function markerAdded(string $path, string $userId): void
    {
        try {
            $relativePath = $this->userFolder($userId)->getRelativePath($path);
            if ($relativePath === null) {
                return;
            }
            if (trim($relativePath, '/') === '') {
                $this->fileIndexMapper->deleteByUser($userId);
                $this->marks->clear($userId);

                return;
            }
            $this->removeFolder($path, $userId);
        } catch (\Throwable $e) {
            $this->logger->error('Failed to follow a .no3d marker in the index: ' . $e->getMessage(), [
                'path' => $path,
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * A .no3d marker was taken out of a folder: list its models, unless the folder is still
     * left out for another reason.
     *
     * @param string $path The folder's absolute path
     */
    public function markerRemoved(string $path, string $userId): void
    {
        try {
            $this->indexPath($path, $userId);
        } catch (\Throwable $e) {
            $this->logger->error('Failed to follow a .no3d marker in the index: ' . $e->getMessage(), [
                'path' => $path,
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * Remove what was indexed below the user's .no3d markers before the file events left
     * such folders out. Run once for each user, by ClearMarkedFoldersJob, after the update.
     */
    public function clearMarkedFolders(string $userId): void
    {
        foreach ($this->userFolder($userId)->search(self::NO_3D_MARKER) as $node) {
            // A search matches part of a name
            if ($node->getName() === self::NO_3D_MARKER) {
                $this->markerAdded(dirname($node->getPath()), $userId);
            }
        }
    }

    /**
     * Whether a re-index leaves out the models in a folder: it, or a folder above it below
     * the user's home, is hidden (its name starts with a dot), or one of them, or the home
     * itself, holds a .no3d marker. The same rules indexFolder applies on its way down.
     *
     * @param string $folder The folder's path below the user's home, '' for the home
     */
    private function isSkippedFolder(Folder $userFolder, string $folder): bool
    {
        $names = $folder === '' ? [] : explode('/', $folder);
        foreach ($names as $name) {
            if (str_starts_with($name, '.')) {
                return true;
            }
        }

        // One look-up per level, from the file cache
        $path = '';
        if ($userFolder->nodeExists(self::NO_3D_MARKER)) {
            return true;
        }
        foreach ($names as $name) {
            $path = $path === '' ? $name : $path . '/' . $name;
            if ($userFolder->nodeExists($path . '/' . self::NO_3D_MARKER)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Whether a folder that has just been moved away from a place was left out there. Its
     * own .no3d marker went with it, so only its name and the folders above are looked at.
     *
     * @param string $from The folder's old path below the user's home
     */
    private function wasSkippedFolder(Folder $userFolder, string $from): bool
    {
        $parent = dirname($from);

        return str_starts_with(basename($from), '.')
            || $this->isSkippedFolder($userFolder, $parent === '.' ? '' : $parent);
    }

    /**
     * Remove file from index.
     */
    public function removeFile(int $fileId, string $userId): void
    {
        try {
            $this->fileIndexMapper->deleteByFileId($fileId, $userId);
        } catch (\Throwable $e) {
            $this->logger->error('Failed to remove file from index: ' . $e->getMessage(), [
                'file_id' => $fileId,
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * Reindex all files for a user: list what is new, update what changed, and take out
     * what is gone. What was listed stays listed until then (see IndexPass).
     *
     * Tracks progress in the distributed cache so a parallel GET /api/files/index-status
     * request can show a progress bar while the POST /api/files/index request blocks.
     */
    public function reindexUser(string $userId): void
    {
        try {
            // Get user folder
            $userFolder = $this->userFolder($userId);

            $this->logger->debug('Starting full re-index for user', [
                'user_id' => $userId,
                'root_path' => $userFolder->getPath(),
            ]);

            // Pre-scan to count total 3D files for progress bar. Uses the same
            // folder-skipping rules as the actual index pass.
            $total = $this->countSupportedFiles($userFolder);
            $now = time();
            $this->setProgress($userId, [
                'active' => true,
                'total' => $total,
                'processed' => 0,
                'startedAt' => $now,
                'updatedAt' => $now,
            ]);

            // Recursively index all 3D files
            $this->lookThrough($userFolder, $userId, null);

            // Mark done (keep a non-active snapshot for a minute so UI can read final state)
            $this->setProgress($userId, [
                'active' => false,
                'total' => $total,
                'processed' => $total,
                'startedAt' => $now,
                'updatedAt' => time(),
            ]);
        } catch (\Throwable $e) {
            $this->logger->error('Failed to reindex user files: ' . $e->getMessage(), [
                'user_id' => $userId,
                'exception' => $e,
            ]);
            // Best-effort cleanup so a failed run doesn't leave a "100%" ghost in the cache
            $this->clearProgress($userId);
        }
    }

    /**
     * Bring the index in line with what changed in the user's files since they were last
     * looked through, for what no file event of their own said: a colleague's changes in a
     * shared folder, a new share, a public upload, `occ files:scan`.
     *
     * Cheap enough to ask for each time the browser opens: with nothing changed it is one
     * look-up, and otherwise only the folders in the home that changed are looked in (see
     * FileIndexMarks). One at a time for a user.
     *
     * @return bool Whether the list is another now
     */
    public function refreshUser(string $userId): bool
    {
        try {
            $home = $this->userFolder($userId);
            [$homeMark, $folderMarks] = $this->marks->read($userId);
            if ($homeMark !== '' && $homeMark === $this->marks->of($home)) {
                return false;
            }

            $running = $this->cacheFactory->createDistributed(self::REFRESH_CACHE_NS);
            if ($running->get($userId) !== null) {
                return false;
            }
            $running->set($userId, true, self::REFRESH_TTL);

            try {
                return $this->lookThrough($home, $userId, $folderMarks);
            } finally {
                $running->remove($userId);
            }
        } catch (\Throwable $e) {
            $this->logger->error('Failed to refresh the index: ' . $e->getMessage(), [
                'user_id' => $userId,
                'exception' => $e,
            ]);

            return false;
        }
    }

    /**
     * @param ?list<string> $marksBefore See IndexPass
     * @return bool Whether the list is another now
     */
    private function lookThrough(Folder $home, string $userId, ?array $marksBefore): bool
    {
        // Before anything is looked at, so what changes meanwhile is found next time
        $homeMark = $this->marks->of($home);
        $pass = new IndexPass($this->fileIndexMapper->getFilesByUser($userId), $home->getPath(), $this->marks, $marksBefore);
        $budget = null;
        $this->indexFolder($home, $userId, $budget, $pass);
        if ($pass->hasPassedOver()) {
            foreach ($pass->gone() as $row) {
                $this->findInPassedOver($home, $row, $pass);
            }
        }
        $deleted = $this->fileIndexMapper->deleteStale($pass->gone());
        $this->marks->save($userId, $pass->isComplete() ? $homeMark : '', $pass->folderMarks());

        return $pass->hasWritten() || $deleted > 0;
    }

    /**
     * List a model that is no longer where its entry says, if it is still in a folder that
     * wasn't looked in: a shared folder and one in it, shared too, both have it, and it has
     * one entry.
     */
    private function findInPassedOver(Folder $home, FileIndex $row, IndexPass $pass): void
    {
        try {
            foreach ($home->getById($row->getFileId()) as $node) {
                $folder = trim(dirname($home->getRelativePath($node->getPath()) ?? '/'), '/');
                if ($node instanceof File && $pass->hasPassedOver($folder) && !$this->isSkippedFolder($home, $folder)) {
                    $this->indexModel($node, $row->getUserId(), false, $pass);

                    return;
                }
            }
        } catch (\Throwable $e) {
            // Not proof that the model is gone: its entry stays, and is looked at next time
            $pass->couldNotRead($home->getPath() . '/' . $row->getFolderPath());
            $this->logger->error('Failed to look for a model that was moved: ' . $e->getMessage(), [
                'file_id' => $row->getFileId(),
                'user_id' => $row->getUserId(),
                'exception' => $e,
            ]);
        }
    }

    /**
     * Count how many supported 3D files live under the folder, honoring the
     * same skip rules (hidden folders, .no3d markers) as indexFolder.
     */
    private function countSupportedFiles(Folder $folder): int
    {
        try {
            $folderName = $folder->getName();
            if (str_starts_with($folderName, '.') && $folderName !== '') {
                return 0;
            }
            if ($folder->nodeExists(self::NO_3D_MARKER)) {
                return 0;
            }

            $count = 0;
            foreach ($folder->getDirectoryListing() as $node) {
                if ($node instanceof File) {
                    $ext = strtolower($node->getExtension());
                    if ($this->modelFileSupport->isSupported($ext)) {
                        $count++;
                    }
                } elseif ($node instanceof Folder) {
                    $count += $this->countSupportedFiles($node);
                }
            }

            return $count;
        } catch (\Throwable $e) {
            return 0;
        }
    }

    private function bumpProgress(string $userId): void
    {
        $current = $this->getProgressCache()->get($userId);
        // Only a re-index is counted, not a folder that was copied or restored after one
        if (!is_array($current) || ($current['active'] ?? false) !== true) {
            return;
        }
        $current['processed'] = (int) ($current['processed'] ?? 0) + 1;
        $current['updatedAt'] = time();
        $this->setProgress($userId, $current);
    }

    /**
     * Index a folder for a file event, up to the inline limit; past it, stop and queue the
     * whole folder for IndexFolderJob, which updates the rows already written. The job is
     * given the folder's id, so it finds the folder if it moves before the job runs.
     */
    private function indexFolderInRequest(Folder $folder, string $userId): void
    {
        try {
            $limit = $this->appConfig->getValueInt(Application::APP_ID, self::INLINE_LIMIT_KEY, self::INLINE_LIMIT);
        } catch (\Throwable) {
            // Stored as another type: the default rather than no indexing at all
            $limit = self::INLINE_LIMIT;
        }
        $budget = max(0, $limit);
        if (!$this->indexFolder($folder, $userId, $budget)) {
            $this->jobList->add(IndexFolderJob::class, ['user' => $userId, 'folder' => $folder->getId()]);
        }
    }

    /**
     * Index a folder a file event started, wherever it is now, without a limit. Nothing if
     * it is gone, or now somewhere a re-index leaves out.
     */
    public function finishFolder(int $folderId, string $userId): void
    {
        $folder = $this->userFolder($userId)->getFirstNodeById($folderId);
        if ($folder instanceof Folder) {
            $this->indexPath($folder->getPath(), $userId, false);
        }
    }

    /**
     * Recursively index files in a folder.
     *
     * @param int|null $budget How many more folders and models may be indexed, counted down
     *                         across the whole walk; null for no limit
     * @param ?IndexPass $pass The re-index this is part of
     * @return bool False when the budget ran out before the folder was done
     */
    private function indexFolder(Folder $folder, string $userId, ?int &$budget = null, ?IndexPass $pass = null): bool
    {
        try {
            $folderName = $folder->getName();

            // 1. Skip hidden folders (starting with dot), including .3dviewer_temp
            if (str_starts_with($folderName, '.') && $folderName !== '') {
                $this->logger->debug('Skipping hidden folder from index', [
                    'folder' => $folder->getPath(),
                    'user_id' => $userId,
                ]);

                return true;
            }

            // 2. Check for .no3d marker file
            if ($folder->nodeExists(self::NO_3D_MARKER)) {
                $this->logger->debug('Skipping folder with .no3d marker', [
                    'folder' => $folder->getPath(),
                    'user_id' => $userId,
                ]);

                return true;
            }

            if ($budget !== null && --$budget < 0) {
                return false;
            }
            $children = $folder->getDirectoryListing();

            foreach ($children as $node) {
                if ($node instanceof File) {
                    $ext = strtolower($node->getExtension());
                    if ($this->modelFileSupport->isSupported($ext)) {
                        if ($budget !== null && --$budget < 0) {
                            return false;
                        }
                        $this->indexModel($node, $userId, false, $pass);
                        if ($pass !== null && $pass->looksEverywhere()) {
                            $this->bumpProgress($userId);
                        }
                    }
                } elseif ($node instanceof Folder && !($pass !== null && $pass->passesOver($node)) && !$this->indexFolder($node, $userId, $budget, $pass)) {
                    return false;
                }
            }
        } catch (\Throwable $e) {
            $pass?->couldNotRead($folder->getPath());
            $this->logger->error('Failed to index folder: ' . $e->getMessage(), [
                'folder_path' => $folder->getPath(),
                'user_id' => $userId,
                'exception' => $e,
            ]);
        }

        return true;
    }

    /**
     * The user's home. Typed here once: the API stubs of Nextcloud 31 to 34 leave
     * getUserFolder() untyped.
     */
    private function userFolder(string $userId): Folder
    {
        /**
         * @var Folder $folder
         * @psalm-suppress UnnecessaryVarAnnotation Typed from Nextcloud 35's stubs on
         */
        $folder = $this->rootFolder->getUserFolder($userId);

        return $folder;
    }

    private function hashFolderPath(string $folderPath): string
    {
        return hash('sha256', $folderPath);
    }
}

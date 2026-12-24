<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Db;

use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

class FileIndexMapper extends QBMapper
{
    public function __construct(IDBConnection $db)
    {
        parent::__construct($db, 'tv_file_index', FileIndex::class);
    }

    /**
     * Get all indexed files for a user.
     * @return FileIndex[]
     */
    public function getFilesByUser(string $userId): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)));

        return $this->findEntities($qb);
    }

    /**
     * Get file index by file ID.
     */
    public function getByFileId(int $fileId, string $userId): ?FileIndex
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('file_id', $qb->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)));

        try {
            return $this->findEntity($qb);
        } catch (\OCP\AppFramework\Db\DoesNotExistException $e) {
            return null;
        }
    }

    /**
     * Get files by folder path.
     * @return FileIndex[]
     */
    public function getFilesByFolder(string $userId, string $folderPath): array
    {
        $folderHash = hash('sha256', $folderPath);
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->eq('folder_path_hash', $qb->createNamedParameter($folderHash, IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->eq('folder_path', $qb->createNamedParameter($folderPath, IQueryBuilder::PARAM_STR)))
            // Oldest entry first, as the folders below it are listed
            ->orderBy('id', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Get files by extension (type).
     * @return FileIndex[]
     */
    public function getFilesByExtension(string $userId, string $extension): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->eq('extension', $qb->createNamedParameter(strtolower($extension), IQueryBuilder::PARAM_STR)))
            ->orderBy('name', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Get files by year and month.
     * @return FileIndex[]
     */
    public function getFilesByDate(string $userId, ?int $year = null, ?int $month = null): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)));

        if ($year !== null) {
            $qb->andWhere($qb->expr()->eq('year', $qb->createNamedParameter($year, IQueryBuilder::PARAM_INT)));
        }

        if ($month !== null) {
            $qb->andWhere($qb->expr()->eq('month', $qb->createNamedParameter($month, IQueryBuilder::PARAM_INT)));
        }

        $qb->orderBy('mtime', 'DESC');

        return $this->findEntities($qb);
    }

    /**
     * Every indexed file in the folders below one folder, at any depth, oldest entry first.
     * Not the folder's own files: getFilesByFolder() has those.
     *
     * Opening a folder in the browser lists its whole tree; this reads it in one query
     * where asking folder by folder took two queries per subfolder.
     *
     * @return FileIndex[]
     */
    public function getFilesBelowFolder(string $userId, string $parentFolder): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)));
        $this->whereBelow($qb, $parentFolder);
        $qb->orderBy('id', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * The indexed folder paths of a folder and of the folders below it, in one query.
     *
     * @return list<string>
     */
    public function getFolderPathsAtOrBelow(string $userId, string $folder): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('folder_path')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->orX(
                $qb->expr()->eq('folder_path', $qb->createNamedParameter($folder, IQueryBuilder::PARAM_STR)),
                $qb->expr()->like('folder_path', $qb->createNamedParameter($this->db->escapeLikeParameter($folder) . '/%', IQueryBuilder::PARAM_STR)),
            ));

        $result = $qb->executeQuery();
        $paths = array_map(strval(...), $result->fetchAll(\PDO::FETCH_COLUMN));
        $result->closeCursor();

        // A database whose LIKE ignores case could return a sibling; the caller wants this one
        return array_values(array_filter(
            $paths,
            static fn (string $path): bool => $path === $folder || str_starts_with($path, $folder . '/'),
        ));
    }

    /**
     * Give every file indexed in one folder a new folder, in one query: what a move or a
     * rename of the folder changes. A file's path is its folder and its name.
     */
    public function moveFolder(string $userId, string $from, string $to): void
    {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('folder_path', $qb->createNamedParameter($to, IQueryBuilder::PARAM_STR))
            ->set('folder_path_hash', $qb->createNamedParameter(hash('sha256', $to), IQueryBuilder::PARAM_STR))
            ->set('path', $qb->func()->concat($qb->createNamedParameter($to === '' ? '' : $to . '/', IQueryBuilder::PARAM_STR), 'name'))
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->eq('folder_path_hash', $qb->createNamedParameter(hash('sha256', $from), IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->eq('folder_path', $qb->createNamedParameter($from, IQueryBuilder::PARAM_STR)));
        $qb->executeStatement();
    }

    /**
     * Limit a query to folder paths below a folder ('' for the user's home).
     */
    private function whereBelow(IQueryBuilder $qb, string $parentFolder): void
    {
        if ($parentFolder !== '') {
            // Get all folders that are descendants of the parent folder
            // This includes nested folders at any depth
            // escapeLikeParameter() is declared on IDBConnection, not on
            // IQueryBuilder — calling it on the builder only works because the
            // server's concrete class happens to carry it, which is the same
            // bet that fataled the NC 34 upgrade elsewhere in this app.
            $escapedParent = $this->db->escapeLikeParameter($parentFolder);
            $qb->andWhere($qb->expr()->like('folder_path', $qb->createNamedParameter($escapedParent . '/%', IQueryBuilder::PARAM_STR)));
        } else {
            // Get all folders (not just root-level) to support deep structures like Group Folders
            $qb->andWhere($qb->expr()->neq('folder_path', $qb->createNamedParameter('', IQueryBuilder::PARAM_STR)));
        }
    }

    /**
     * The immediate subfolders of a folder and of every folder below it, from the paths of
     * the folders below it that hold files. A folder without files of its own but with
     * files further down is included: it is on the way to them.
     *
     * Only the leading parent prefix comes off a path. str_replace() removed every
     * occurrence, so "models/models/v2" under "models" became "models/v2", and with no
     * parent at all the prefix was a bare "/" — which stripped every separator and turned
     * "models/textures" into "modelstextures", a folder name that does not exist.
     *
     * @param string[] $folderPaths Folder paths below $parentFolder ('' for the home)
     * @return array<string, list<string>> Sorted child folder paths, by folder path
     */
    public static function childFolders(array $folderPaths, string $parentFolder): array
    {
        $prefix = $parentFolder === '' ? '' : $parentFolder . '/';
        $children = [];

        foreach ($folderPaths as $folderPath) {
            $relativePath = ($prefix !== '' && str_starts_with($folderPath, $prefix))
                ? substr($folderPath, strlen($prefix))
                : $folderPath;

            // Each folder on the way down is a child of the one above it
            $folder = $parentFolder;
            foreach (explode('/', $relativePath) as $name) {
                $child = $folder === '' ? $name : $folder . '/' . $name;
                $children[$folder][$child] = true;
                $folder = $child;
            }
        }

        return array_map(static function (array $set): array {
            $paths = array_keys($set);
            // Keys that look like integers come back as ints; folder paths are strings
            $paths = array_map('strval', $paths);
            sort($paths);

            return $paths;
        }, $children);
    }

    /**
     * Get distinct extensions (types).
     * @return string[]
     */
    public function getExtensions(string $userId): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('extension')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->orderBy('extension', 'ASC');

        $result = $qb->executeQuery();
        $extensions = [];
        while ($row = $result->fetch()) {
            $extensions[] = strtoupper($row['extension']);
        }
        $result->closeCursor();

        return $extensions;
    }

    /**
     * Get distinct years.
     * @return int[]
     */
    public function getYears(string $userId): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('year')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->orderBy('year', 'DESC');

        $result = $qb->executeQuery();
        $years = [];
        while ($row = $result->fetch()) {
            $years[] = (int) $row['year'];
        }
        $result->closeCursor();

        return $years;
    }

    /**
     * Get distinct months for a year.
     * @return int[]
     */
    public function getMonths(string $userId, int $year): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('month')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
            ->andWhere($qb->expr()->eq('year', $qb->createNamedParameter($year, IQueryBuilder::PARAM_INT)))
            ->orderBy('month', 'DESC');

        $result = $qb->executeQuery();
        $months = [];
        while ($row = $result->fetch()) {
            $months[] = (int) $row['month'];
        }
        $result->closeCursor();

        return $months;
    }

    /**
     * Delete index entry by file ID.
     */
    public function deleteByFileId(int $fileId, string $userId): void
    {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('file_id', $qb->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)));

        $qb->executeStatement();
    }

    /**
     * Delete entries a look through the user's files didn't meet, but for those a file
     * event has changed since they were read: that model was moved while the look went on.
     *
     * @param FileIndex[] $rows As they were read
     * @return int How many were deleted
     */
    public function deleteStale(array $rows): int
    {
        $deleted = 0;
        // Oracle takes at most 1000 values in a list
        foreach (array_chunk($rows, 1000) as $chunk) {
            $read = [];
            foreach ($chunk as $row) {
                $read[$row->getId()] = [$row->getPath(), $row->getIndexedAt()];
            }
            $qb = $this->db->getQueryBuilder();
            $qb->select('*')
                ->from($this->getTableName())
                ->where($qb->expr()->in('id', $qb->createNamedParameter(array_keys($read), IQueryBuilder::PARAM_INT_ARRAY)));
            /** @var FileIndex[] $now */
            $now = $this->findEntities($qb);
            $ids = [];
            foreach ($now as $row) {
                if ($read[$row->getId()] === [$row->getPath(), $row->getIndexedAt()]) {
                    $ids[] = $row->getId();
                }
            }
            if ($ids === []) {
                continue;
            }

            $qb = $this->db->getQueryBuilder();
            $qb->delete($this->getTableName())
                ->where($qb->expr()->in('id', $qb->createNamedParameter($ids, IQueryBuilder::PARAM_INT_ARRAY)));
            $deleted += $qb->executeStatement();
        }

        return $deleted;
    }

    /**
     * @return string[] Every user with a model in the index
     */
    public function getIndexedUserIds(): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('user_id')->from($this->getTableName());
        $result = $qb->executeQuery();
        $users = array_map(strval(...), $result->fetchAll(\PDO::FETCH_COLUMN));
        $result->closeCursor();

        return $users;
    }

    /**
     * Remove every model indexed in a hidden folder, at any depth, for every user: the
     * file events indexed them before they followed a re-index's rules.
     *
     * @return int How many were removed
     */
    public function deleteInHiddenFolders(): int
    {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->orX(
                // A dot is not special in LIKE: the folder, or a folder above it, starts with one
                $qb->expr()->like('folder_path', $qb->createNamedParameter('.%', IQueryBuilder::PARAM_STR)),
                $qb->expr()->like('folder_path', $qb->createNamedParameter('%/.%', IQueryBuilder::PARAM_STR)),
            ));

        return $qb->executeStatement();
    }

    /**
     * Delete the entries of every file indexed in the folders given (not of those below).
     *
     * @param string[] $folders
     */
    public function deleteByFolders(string $userId, array $folders): void
    {
        // Oracle takes at most 1000 values in a list
        foreach (array_chunk($folders, 1000) as $chunk) {
            $hashes = array_map(static fn (string $folder): string => hash('sha256', $folder), $chunk);
            $qb = $this->db->getQueryBuilder();
            $qb->delete($this->getTableName())
                ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)))
                ->andWhere($qb->expr()->in('folder_path_hash', $qb->createNamedParameter($hashes, IQueryBuilder::PARAM_STR_ARRAY)));
            $qb->executeStatement();
        }
    }

    /**
     * Delete all entries for a user.
     */
    public function deleteByUser(string $userId): void
    {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId, IQueryBuilder::PARAM_STR)));

        $qb->executeStatement();
    }

    /**
     * Delete the entries of models that no longer exist anywhere, for every user: deleted by
     * someone else, or with an account the app was not told of.
     *
     * @return int How many were deleted
     */
    public function deleteOrphans(): int
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('i.file_id')
            ->from($this->getTableName(), 'i')
            ->leftJoin('i', 'filecache', 'f', $qb->expr()->eq('i.file_id', 'f.fileid'))
            ->where($qb->expr()->isNull('f.fileid'));
        $result = $qb->executeQuery();
        $orphans = array_map('intval', $result->fetchAll(\PDO::FETCH_COLUMN));
        $result->closeCursor();

        $deleted = 0;
        // Oracle takes at most 1000 values in a list
        foreach (array_chunk($orphans, 1000) as $chunk) {
            $qb = $this->db->getQueryBuilder();
            $qb->delete($this->getTableName())
                ->where($qb->expr()->in('file_id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)));
            $deleted += $qb->executeStatement();
        }

        return $deleted;
    }
}

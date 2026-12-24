<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\IConfig;
use OCP\IDBConnection;

/**
 * Deletes the thumbnails of models that no longer exist. ThumbnailInvalidationListener does
 * so for a model deleted by itself; a deleted folder or account sends no event for what is
 * in it.
 */
class OrphanThumbnails
{
    /** Each is a folder to delete, which on an object store takes requests; the next day goes on */
    private const LIMIT = 1000;

    /** Oracle takes at most 1000 values in a list */
    private const CHUNK = 1000;

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly IRootFolder $rootFolder,
        private readonly IConfig $config,
        private readonly IDBConnection $db,
        private readonly ThumbnailService $thumbnails,
    ) {
    }

    /**
     * A file in the trash is in the file cache still: its thumbnail stays with it.
     *
     * @return int How many models' thumbnails were deleted
     */
    public function delete(): int
    {
        $deleted = 0;
        foreach (array_chunk($this->fileIds(), self::CHUNK) as $chunk) {
            foreach (array_diff($chunk, $this->existing($chunk)) as $fileId) {
                if ($deleted === self::LIMIT) {
                    return $deleted;
                }
                $this->thumbnails->deleteAll($fileId);
                $deleted++;
            }
        }

        return $deleted;
    }

    /**
     * The files that have thumbnails: each has a folder named by its id. Read from the file
     * cache, as the app data's own API lists files but not folders.
     *
     * @return list<int>
     */
    private function fileIds(): array
    {
        $path = 'appdata_' . $this->config->getSystemValueString('instanceid') . '/threedviewer/' . ThumbnailService::ROOT_FOLDER;

        try {
            $root = $this->rootFolder->get($path);
        } catch (NotFoundException) {
            return [];
        }
        if (!$root instanceof Folder) {
            return [];
        }

        $qb = $this->db->getQueryBuilder();
        $qb->select('name')
            ->from('filecache')
            ->where($qb->expr()->eq('parent', $qb->createNamedParameter($root->getId(), IQueryBuilder::PARAM_INT)));
        $result = $qb->executeQuery();
        $names = array_map(strval(...), $result->fetchAll(\PDO::FETCH_COLUMN));
        $result->closeCursor();

        return array_values(array_map('intval', array_filter($names, 'ctype_digit')));
    }

    /**
     * @param list<int> $fileIds
     * @return list<int> Those in the file cache
     */
    private function existing(array $fileIds): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('fileid')
            ->from('filecache')
            ->where($qb->expr()->in('fileid', $qb->createNamedParameter($fileIds, IQueryBuilder::PARAM_INT_ARRAY)));
        $result = $qb->executeQuery();
        $ids = array_map('intval', $result->fetchAll(\PDO::FETCH_COLUMN));
        $result->closeCursor();

        return array_values($ids);
    }
}

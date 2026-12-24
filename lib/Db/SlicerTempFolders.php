<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\Config\IUserMountCache;
use OCP\IDBConnection;

/**
 * Finds the users whose folder of copies made for a slicer has some left in it, from the
 * file cache. Going through the users instead sets up the files of every account on the
 * server, external storages included.
 */
class SlicerTempFolders
{
    /** The folder's path in its user's storage */
    private const PATH = 'files/.3dviewer_temp';

    /** Storages in one query */
    private const CHUNK = 500;

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly IDBConnection $db,
        private readonly IUserMountCache $mounts,
    ) {
    }

    /**
     * @param int $time A file with an older modification time counts
     * @return list<string> User ids
     */
    public function ownersOfFilesBefore(int $time): array
    {
        $owners = [];
        foreach (array_chunk($this->storages(), self::CHUNK) as $storages) {
            $folders = $this->folders($storages);
            foreach ($folders === [] ? [] : $this->withFilesBefore($folders, $time) as $folder) {
                foreach ($this->mounts->getMountsForFileId($folder) as $mount) {
                    $user = $mount->getUser()->getUID();
                    // Not someone who sees it elsewhere, through a share or an external storage
                    if ($mount->getPath() === '/' . $user . '/' . self::PATH) {
                        $owners[$user] = true;
                    }
                }
            }
        }

        return array_map('strval', array_keys($owners));
    }

    /** @return list<int> */
    private function storages(): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('numeric_id')->from('storages');

        return $this->ids($qb);
    }

    /**
     * Not joined to the storages, and without the time of the files: a database could then
     * choose to go through the whole file cache, or every old file in it.
     *
     * @param list<int> $storages
     * @return list<int> File ids of the folders, one a storage at most
     */
    private function folders(array $storages): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->select('fileid')
            ->from('filecache')
            ->where($qb->expr()->in('storage', $qb->createNamedParameter($storages, IQueryBuilder::PARAM_INT_ARRAY)))
            ->andWhere($qb->expr()->eq('path_hash', $qb->createNamedParameter(md5(self::PATH))));

        return $this->ids($qb);
    }

    /**
     * @param list<int> $folders
     * @return list<int> Those of them with such a file
     */
    private function withFilesBefore(array $folders, int $time): array
    {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('parent')
            ->from('filecache')
            ->where($qb->expr()->in('parent', $qb->createNamedParameter($folders, IQueryBuilder::PARAM_INT_ARRAY)))
            ->andWhere($qb->expr()->lt('mtime', $qb->createNamedParameter($time, IQueryBuilder::PARAM_INT)));

        return $this->ids($qb);
    }

    /** @return list<int> */
    private function ids(IQueryBuilder $qb): array
    {
        $result = $qb->executeQuery();
        $ids = array_map('intval', $result->fetchAll(\PDO::FETCH_COLUMN));
        $result->closeCursor();

        return array_values($ids);
    }
}

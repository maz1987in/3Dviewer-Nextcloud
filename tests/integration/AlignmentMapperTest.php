<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\ThreeDViewer\Db\Alignment;
use OCA\ThreeDViewer\Db\AlignmentMapper;
use OCP\DB\Exception;
use OCP\Files\IRootFolder;
use OCP\IUserManager;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * AlignmentMapper against the real database — SQLite, MySQL and Postgres in CI.
 */
class AlignmentMapperTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    /** A file id no filecache row will ever have. */
    private const MISSING_FILE_ID = 2_000_000_002;

    private const MATRIX = '[1.0,0.0,0.0,0.0,0.0,1.0,0.0,0.0,0.0,0.0,1.0,0.0,12.345678901234567,-3.0,0.25,1.0]';

    private AlignmentMapper $mapper;

    private string $uid;

    private int $fileId;

    protected function setUp(): void
    {
        $this->mapper = Server::get(AlignmentMapper::class);
        $this->uid = 'tdv-it-' . bin2hex(random_bytes(6));
        Server::get(IUserManager::class)->createUser($this->uid, self::PASSWORD);
        $home = Server::get(IRootFolder::class)->getUserFolder($this->uid);
        $this->fileId = $home->newFile('scan.ply', 'ply')->getId();
    }

    protected function tearDown(): void
    {
        foreach (['file-1', 'file-2', 'version-1765000000'] as $with) {
            $this->mapper->deletePair($this->fileId, $with);
            $this->mapper->deletePair(self::MISSING_FILE_ID, $with);
        }
        Server::get(IUserManager::class)->get($this->uid)?->delete();
    }

    public function testFindsOnePairAndKeepsItsMatrixAsWritten(): void
    {
        $this->insert($this->fileId, 'file-1', 0.12);
        $this->insert($this->fileId, 'file-2', 0.5);

        $found = $this->mapper->findPair($this->fileId, 'file-1');

        $this->assertSame(self::MATRIX, $found?->getMatrix());
        $this->assertEqualsWithDelta(0.12, $found?->getMedianMm(), 1e-9);
        $this->assertEqualsWithDelta(25.4, $found?->getOpenScale(), 1e-9);
        $this->assertSame(sha1('etag|'), $found?->getContentTag());
        $this->assertNull($this->mapper->findPair($this->fileId, 'version-1765000000'));
        $this->assertSame(2, $this->mapper->countByFile($this->fileId));
    }

    public function testTheUniqueIndexRefusesASecondRowForAPair(): void
    {
        $this->insert($this->fileId, 'file-1', 0.1);

        try {
            $this->insert($this->fileId, 'file-1', 0.2);
            $this->fail('A second row for the same pair was accepted');
        } catch (Exception $e) {
            $this->assertSame(Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION, $e->getReason());
        }
    }

    public function testDeletesOnePair(): void
    {
        $this->insert($this->fileId, 'file-1', 0.1);
        $this->insert($this->fileId, 'file-2', 0.1);

        $this->mapper->deletePair($this->fileId, 'file-1');

        $this->assertNull($this->mapper->findPair($this->fileId, 'file-1'));
        $this->assertNotNull($this->mapper->findPair($this->fileId, 'file-2'));
    }

    public function testDeleteOrphansKeepsTheFitsOfExistingModels(): void
    {
        $this->insert($this->fileId, 'file-1', 0.1);
        $this->insert(self::MISSING_FILE_ID, 'file-1', 0.1);

        $this->assertGreaterThanOrEqual(1, $this->mapper->deleteOrphans());
        $this->assertNull($this->mapper->findPair(self::MISSING_FILE_ID, 'file-1'));
        $this->assertNotNull($this->mapper->findPair($this->fileId, 'file-1'));
    }

    private function insert(int $fileId, string $with, float $median): Alignment
    {
        $alignment = new Alignment();
        $alignment->setFileId($fileId);
        $alignment->setWithKey($with);
        $alignment->setMatrix(self::MATRIX);
        $alignment->setMedianMm($median);
        $alignment->setOpenScale(25.4);
        $alignment->setContentTag(sha1('etag|'));
        $alignment->setUpdatedBy($this->uid);
        $alignment->setUpdatedAt(time());

        return $this->mapper->insert($alignment);
    }
}

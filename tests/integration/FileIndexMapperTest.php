<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\ThreeDViewer\Db\FileIndex;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * The file browser's folder listing against the real database.
 *
 * Two defects here reached production and neither was reachable from the unit suite.
 * The folder listing built child names with `str_replace()`, which strips every occurrence
 * of the prefix rather than the leading one — with no parent the prefix was a bare `/`,
 * so `models/textures` was listed as `modelstextures`, a folder nobody has. And the
 * query called `escapeLikeParameter()` on the query builder, where the interface does
 * not declare it; a mocked builder answers regardless.
 *
 * Both need real rows and a real connection to show up, which is what this does. Each
 * test owns a unique user id, so the suite neither sees nor disturbs other rows.
 */
class FileIndexMapperTest extends TestCase
{
    private FileIndexMapper $mapper;

    private string $userId;

    protected function setUp(): void
    {
        $this->mapper = Server::get(FileIndexMapper::class);
        $this->userId = 'tdv-it-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        $this->mapper->deleteByUser($this->userId);
    }

    public function testListsTopLevelFoldersWithoutManglingNestedNames(): void
    {
        // The regression: with no parent, the prefix was "/" and str_replace removed
        // every separator, reporting "modelstextures".
        $this->index('models/textures', 'wood.obj');
        $this->index('models', 'chair.obj');
        $this->index('scans', 'head.stl');

        $folders = $this->folders($this->userId);

        $this->assertSame(['models', 'scans'], $folders);
        $this->assertNotContains('modelstextures', $folders);
    }

    public function testListsImmediateChildrenOfAParent(): void
    {
        $this->index('models/textures', 'wood.png');
        $this->index('models/meshes', 'chair.obj');
        $this->index('models/meshes/deep', 'nested.obj');
        $this->index('elsewhere', 'other.obj');

        $folders = $this->folders($this->userId, 'models');

        $this->assertSame(['models/meshes', 'models/textures'], $folders);
    }

    /**
     * The prefix must come off once, at the front.
     */
    public function testHandlesAChildRepeatingItsParentsName(): void
    {
        $this->index('models/models/v2', 'chair.obj');

        $folders = $this->folders($this->userId, 'models');

        $this->assertSame(['models/models'], $folders);
    }

    /**
     * `escapeLikeParameter` exists so that a folder named with a LIKE wildcard cannot
     * widen the query. Against a real connection an unescaped `_` matches any character,
     * so the sibling below would be listed too.
     */
    public function testAFolderNameContainingALikeWildcardMatchesOnlyItself(): void
    {
        $this->index('a_b/child', 'one.obj');
        $this->index('axb/child', 'two.obj');

        $folders = $this->folders($this->userId, 'a_b');

        $this->assertSame(['a_b/child'], $folders);
    }

    /**
     * Two folders differing only in case can both exist, because Nextcloud storage is
     * case-sensitive. Which of them a listing belongs to must not depend on how the
     * database compares strings.
     *
     * It currently does not, on any supported backend — but not for a reason visible
     * here. The descendant query is a LIKE, and MySQL's *server* default collation is
     * `utf8mb4_0900_ai_ci`, under which `LIKE 'Models/%'` also matches `models/beta`.
     * What keeps that from happening is `ConnectionFactory`, which creates every
     * Nextcloud table `utf8_bin` (`utf8mb4_bin` with `mysql.utf8mb4`). The binary
     * collation is the whole guarantee.
     *
     * So this pins an invariant that rests on a server setting rather than on anything
     * in this app: were the collation ever to drift, the extra row would fail the prefix
     * strip in extractImmediateChildren(), its first segment would be taken whole, and
     * the browser would offer `Models/models` — a folder nobody has, the same shape as
     * the `modelstextures` defect above.
     */
    public function testDoesNotListAChildOfADifferentlyCasedSibling(): void
    {
        $this->index('Models/alpha', 'one.obj');
        $this->index('models/beta', 'two.obj');

        $folders = $this->folders($this->userId, 'Models');

        $this->assertSame(['Models/alpha'], $folders);
    }

    public function testFindsFilesByFolderThroughTheHashedPath(): void
    {
        $this->index('models', 'chair.obj');
        $this->index('models', 'table.obj');
        $this->index('scans', 'head.stl');

        $names = array_map(
            static fn (FileIndex $row): string => $row->getName(),
            $this->mapper->getFilesByFolder($this->userId, 'models'),
        );
        sort($names);

        $this->assertSame(['chair.obj', 'table.obj'], $names);
    }

    public function testSeparatesOneUsersRowsFromAnothers(): void
    {
        $this->index('models', 'chair.obj');

        $other = 'tdv-it-' . bin2hex(random_bytes(6));

        try {
            $this->index('secrets', 'private.obj', $other);

            $this->assertSame(['models'], $this->folders($this->userId));
            $this->assertSame(['secrets'], $this->folders($other));
        } finally {
            $this->mapper->deleteByUser($other);
        }
    }

    /** A model moved while a re-index was looking for it elsewhere is not gone. */
    public function testAStaleEntryIsDeletedUnlessAnEventHasChangedItSince(): void
    {
        $this->index('a', 'gone.stl');
        $this->index('a', 'moved.stl');
        $this->index('b', 'there.stl');
        $read = $this->mapper->getFilesByFolder($this->userId, 'a');
        $moved = $this->mapper->getByFileId($read[1]->getFileId(), $this->userId);
        $this->assertNotNull($moved);
        $moved->setPath('b/' . $moved->getName());
        $this->mapper->update($moved);

        $deleted = $this->mapper->deleteStale($read);

        $this->assertSame(1, $deleted);
        $left = array_map(static fn (FileIndex $row): string => $row->getPath(), $this->mapper->getFilesByUser($this->userId));
        sort($left);
        $this->assertSame(['b/' . $moved->getName(), 'b/there.stl'], $left);
        $this->assertSame(0, $this->mapper->deleteStale([]));
    }

    /**
     * The upgrade takes out what the file events indexed in hidden folders before they
     * followed a re-index's rules, such as the slicer's copies in .3dviewer_temp.
     */
    public function testTheUpgradeRemovesModelsIndexedInHiddenFolders(): void
    {
        $this->index('.3dviewer_temp', 'slice_1.stl');
        $this->index('a/.cache/deep', 'gear.stl');
        $this->index('a', '.hidden.stl');
        $this->index('', 'top.stl');
        $this->index('v1.2/parts', 'axle.stl');
        $this->index('a/b.c', 'pin.stl');

        (new \OCA\ThreeDViewer\Migration\Version032500Date20261221000000())
            ->postSchemaChange($this->createMock(\OCP\Migration\IOutput::class), static fn () => null, []);

        $left = array_map(
            static fn (FileIndex $row): string => (string) $row->getPath(),
            $this->mapper->getFilesBelowFolder($this->userId, ''),
        );
        sort($left);
        $this->assertSame(['a/.hidden.stl', 'a/b.c/pin.stl', 'v1.2/parts/axle.stl'], $left);
        $this->assertCount(1, $this->mapper->getFilesByFolder($this->userId, ''));
    }

    private function index(string $folderPath, string $name, ?string $userId = null): void
    {
        $userId ??= $this->userId;

        $row = new FileIndex();
        $row->setFileId(random_int(1_000_000, 9_999_999));
        $row->setUserId($userId);
        $row->setName($name);
        $row->setPath($folderPath === '' ? $name : $folderPath . '/' . $name);
        $row->setFolderPath($folderPath);
        // The digest is computed identically by the migration backfill, by
        // FileIndexService on write and by the mapper on read; drift there returns
        // empty listings rather than an error.
        $row->setFolderPathHash(hash('sha256', $folderPath));
        $row->setExtension(pathinfo($name, PATHINFO_EXTENSION));
        $row->setMtime(1_700_000_000);
        $row->setSize(1024);
        $row->setYear(2023);
        $row->setMonth(11);
        $row->setIndexedAt(1_700_000_000);

        $this->mapper->insert($row);
    }

    /**
     * The immediate subfolders of a folder, as the file browser works them out: the rows
     * below it from the database, the tree from their paths.
     *
     * @return list<string>
     */
    private function folders(string $userId, string $parent = ''): array
    {
        $paths = array_values(array_unique(array_map(
            static fn ($row): string => (string) $row->getFolderPath(),
            $this->mapper->getFilesBelowFolder($userId, $parent),
        )));

        return FileIndexMapper::childFolders($paths, $parent)[$parent] ?? [];
    }
}

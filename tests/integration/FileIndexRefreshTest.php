<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\ThreeDViewer\Db\FileIndex;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCP\Constants;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use OCP\Share\IManager;
use OCP\Share\IShare;
use PHPUnit\Framework\TestCase;

/**
 * Bringing a user's list of models in line with their files: a re-index, and the refresh
 * the browser asks for as it opens, for what no file event of the user's own said.
 */
class FileIndexRefreshTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private IUser $user;

    private FileIndexMapper $index;

    private FileIndexService $service;

    protected function setUp(): void
    {
        $this->user = $this->newUser();
        $this->index = Server::get(FileIndexMapper::class);
        $this->service = Server::get(FileIndexService::class);
        // Changes are made with nobody signed in, so no event of them reaches an index
        Server::get(IUserSession::class)->setUser(null);
    }

    protected function tearDown(): void
    {
        $this->index->deleteByUser($this->user->getUID());
        $this->user->delete();
    }

    private function newUser(): IUser
    {
        $user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
        $this->assertInstanceOf(IUser::class, $user);

        return $user;
    }

    /** The user's files as a new request finds them */
    private function home(IUser $user): Folder
    {
        \OC_Util::tearDownFS();

        return Server::get(IRootFolder::class)->getUserFolder($user->getUID());
    }

    /** @return array<string, int> Entry ids by path, sorted by path */
    private function listed(IUser $user): array
    {
        $ids = [];
        foreach ($this->index->getFilesByUser($user->getUID()) as $row) {
            $ids[$row->getPath()] = $row->getId();
        }
        ksort($ids);

        return $ids;
    }

    public function testAReindexKeepsTheEntriesOfModelsThatAreStillThere(): void
    {
        $lib = $this->home($this->user)->newFolder('lib');
        $lib->newFile('same.stl', 'solid');
        $lib->newFile('gone.stl', 'solid');
        $lib->newFile('renamed.stl', 'solid');
        $this->service->reindexUser($this->user->getUID());
        $before = $this->listed($this->user);
        $this->assertSame(['lib/gone.stl', 'lib/renamed.stl', 'lib/same.stl'], array_keys($before));

        $home = $this->home($this->user);
        $home->get('lib/gone.stl')->delete();
        $home->get('lib/renamed.stl')->move($home->getPath() . '/lib/axle.stl');
        $home->newFile('new.stl', 'solid');
        $this->service->reindexUser($this->user->getUID());

        $after = $this->listed($this->user);
        $this->assertSame(['lib/axle.stl', 'lib/same.stl', 'new.stl'], array_keys($after));
        $this->assertSame($before['lib/same.stl'], $after['lib/same.stl']);
        $this->assertSame($before['lib/renamed.stl'], $after['lib/axle.stl']);
    }

    /** A second re-index with nothing to do writes nothing: the entries keep their time. */
    public function testAReindexLeavesAnUnchangedEntryAlone(): void
    {
        $this->home($this->user)->newFile('same.stl', 'solid');
        $this->service->reindexUser($this->user->getUID());
        $row = $this->index->getFilesByUser($this->user->getUID())[0];
        $row->setIndexedAt(1_700_000_000);
        $this->index->update($row);

        $this->service->reindexUser($this->user->getUID());

        $this->assertSame([1_700_000_000], array_map(static fn (FileIndex $row): int => $row->getIndexedAt(), $this->index->getFilesByUser($this->user->getUID())));
    }

    /** @return list<string> The paths listed once the browser's refresh has run, as in a request of its own */
    private function refreshed(IUser $user, bool $changes = true): array
    {
        \OC_Util::tearDownFS();
        $this->assertSame($changes, $this->service->refreshUser($user->getUID()));

        return array_keys($this->listed($user));
    }

    private function share(Folder $folder, IUser $owner, IUser $with): void
    {
        $shares = Server::get(IManager::class);
        $share = $shares->newShare()
            ->setNode($folder)
            ->setShareType(IShare::TYPE_USER)
            ->setSharedBy($owner->getUID())
            ->setSharedWith($with->getUID())
            ->setPermissions(Constants::PERMISSION_ALL);
        $shares->acceptShare($shares->createShare($share), $with->getUID());
    }

    /** Only the one who made a change had their list follow it. */
    public function testARefreshListsWhatSomeoneElseChangedInASharedFolder(): void
    {
        $colleague = $this->newUser();

        try {
            $this->home($this->user)->newFile('own.stl', 'solid');
            $this->assertSame(['own.stl'], $this->refreshed($this->user));

            $shared = $this->home($colleague)->newFolder('team');
            $shared->newFolder('parts')->newFile('old.stl', 'solid');
            $this->share($shared, $colleague, $this->user);
            $this->assertSame(['own.stl', 'team/parts/old.stl'], $this->refreshed($this->user));

            $home = $this->home($colleague);
            $home->get('team/parts/old.stl')->delete();
            $home->get('team/parts')->newFile('new.stl', 'solid');
            $this->assertSame(['own.stl', 'team/parts/new.stl'], $this->refreshed($this->user));

            $this->assertSame(['own.stl', 'team/parts/new.stl'], $this->refreshed($this->user, false));
        } finally {
            $this->index->deleteByUser($colleague->getUID());
            $colleague->delete();
        }
    }

    /** It is asked for each time the browser opens, so it looks only where something changed. */
    public function testARefreshLooksOnlyInTheFoldersThatChanged(): void
    {
        $home = $this->home($this->user);
        $home->newFolder('still')->newFile('a.stl', 'solid');
        $home->newFolder('busy')->newFolder('deep')->newFile('b.stl', 'solid');
        $this->assertSame(['busy/deep/b.stl', 'still/a.stl'], $this->refreshed($this->user));

        // Entries only a look through their folder brings back
        $this->index->deleteByUser($this->user->getUID());
        $this->assertSame([], $this->refreshed($this->user, false));

        $this->home($this->user)->newFile('busy/deep/c.stl', 'solid');
        $this->assertSame(['busy/deep/b.stl', 'busy/deep/c.stl'], $this->refreshed($this->user));

        // A re-index looks everywhere
        $this->service->reindexUser($this->user->getUID());
        $this->assertSame(['busy/deep/b.stl', 'busy/deep/c.stl', 'still/a.stl'], array_keys($this->listed($this->user)));
    }

    public function testARefreshFollowsAFolderMovedOrDeletedOutsideASession(): void
    {
        $home = $this->home($this->user);
        $home->newFolder('a')->newFile('a.stl', 'solid');
        $home->newFolder('b')->newFile('b.stl', 'solid');
        $this->assertSame(['a/a.stl', 'b/b.stl'], $this->refreshed($this->user));

        $home = $this->home($this->user);
        $home->get('a')->move($home->getPath() . '/renamed');
        $home->get('b')->delete();

        $this->assertSame(['renamed/a.stl'], $this->refreshed($this->user));
    }
}

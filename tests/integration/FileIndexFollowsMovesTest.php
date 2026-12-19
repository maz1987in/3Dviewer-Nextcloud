<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OC\DB\Connection;
use OCA\Files_Trashbin\Trash\ITrashManager;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * The app's file browser lists models from its own index, which the file events keep up
 * to date. A model moved or renamed in Files has to show where it went, under its new
 * name, and nowhere else; until a manual re-index it stayed listed where it had been. The
 * same goes for the models in a folder that is deleted, restored or copied, for which only
 * the folder's own event is sent.
 */
class FileIndexFollowsMovesTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private static ?IUser $user = null;

    /** A fresh folder of the user's home for each test */
    private Folder $home;

    private FileIndexMapper $index;

    public static function setUpBeforeClass(): void
    {
        self::$user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
    }

    public static function tearDownAfterClass(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        self::$user?->delete();
        self::$user = null;
    }

    protected function setUp(): void
    {
        $uid = $this->uid();
        // The index is kept for the user who makes the change
        Server::get(IUserSession::class)->setUser(self::$user);
        // Files sends move events for the user whose files it set up, the first one a
        // process used; a request has one user, a test run has many
        \OC_Util::tearDownFS();
        \OC_Util::setupFS($uid);
        self::connectFileEvents();
        $this->home = Server::get(IRootFolder::class)->getUserFolder($uid)->newFolder('t' . bin2hex(random_bytes(4)));
        $this->index = Server::get(FileIndexMapper::class);
    }

    /**
     * File events reach apps through the server's hook connector, which turns the
     * filesystem's hooks into node events. The server's own test bootstrap clears every
     * hook after loading the apps, which leaves the connector disconnected in CI; an
     * installed instance keeps it. Connect it again only when it is missing, so that no
     * event is sent twice.
     */
    private static function connectFileEvents(): void
    {
        foreach (\OC_Hook::getHooks()['OC_Filesystem']['post_rename'] ?? [] as $slot) {
            if ($slot['class'] instanceof \OC\Files\Node\HookConnector) {
                return;
            }
        }
        Server::get(\OC\Files\Node\HookConnector::class)->viewToNode();
    }

    private function uid(): string
    {
        $this->assertNotNull(self::$user);

        return self::$user->getUID();
    }

    public function testAModelMovedToAnotherFolderIsListedThere(): void
    {
        $this->home->newFolder('b');
        $this->home->newFolder('a')->newFile('gear.stl', 'solid')->move($this->home->getPath() . '/b/gear.stl');

        $this->assertSame([], $this->listed('a'));
        $this->assertSame(['b/gear.stl'], $this->listed('b'));
    }

    public function testARenamedModelIsListedUnderItsNewName(): void
    {
        $this->home->newFolder('a')->newFile('gear.stl', 'solid')->move($this->home->getPath() . '/a/axle.obj');

        $this->assertSame(['a/axle.obj'], $this->listed('a'));
        $this->assertSame('obj', $this->index->getFilesByFolder($this->uid(), $this->home->getName() . '/a')[0]->getExtension());
    }

    public function testAModelRenamedToAnotherTypeIsNoLongerListed(): void
    {
        $model = $this->home->newFolder('a')->newFile('gear.stl', 'solid');
        $this->assertSame(['a/gear.stl'], $this->listed('a'));

        $model->move($this->home->getPath() . '/a/gear.txt');

        $this->assertSame([], $this->listed('a'));
    }

    public function testAFileRenamedToAModelIsListed(): void
    {
        $this->home->newFolder('a')->newFile('gear.txt', 'solid')->move($this->home->getPath() . '/a/gear.stl');

        $this->assertSame(['a/gear.stl'], $this->listed('a'));
    }

    /** Every model below a renamed folder moves with it, at any depth. */
    public function testTheModelsOfARenamedFolderMoveWithIt(): void
    {
        $lib = $this->home->newFolder('lib');
        $lib->newFile('top.stl', 'solid');
        $parts = $lib->newFolder('parts');
        $parts->newFile('gear.stl', 'solid');
        $parts->newFolder('small')->newFile('pin.glb', 'glTF');
        $this->home->newFolder('lib-other')->newFile('keep.stl', 'solid');

        $this->home->get('lib')->move($this->home->getPath() . '/library');

        $this->assertSame([], $this->listed('lib'));
        $this->assertSame(['library/top.stl'], $this->listed('library'));
        $this->assertSame([], $this->listed('lib/parts'));
        $this->assertSame([], $this->listed('lib/parts/small'));
        $this->assertSame(['library/parts/gear.stl'], $this->listed('library/parts'));
        $this->assertSame(['library/parts/small/pin.glb'], $this->listed('library/parts/small'));
        $this->assertSame(['lib-other/keep.stl'], $this->listed('lib-other'));
    }

    /**
     * The move waits for this, so it must not grow with the number of models: a library of
     * thousands moved in one go would otherwise keep the user's request open for minutes.
     */
    public function testMovingAFolderCostsTheSameForFewModelsAsForMany(): void
    {
        $few = $this->folderOfModels('few', 2);
        $many = $this->folderOfModels('many', 12);

        // Nextcloud's own move may cost a query or two more for a bigger folder on some
        // databases (MySQL); looking each model up again cost about four per model
        $forFew = $this->queriesToMove($few, 'few-moved');
        $forMany = $this->queriesToMove($many, 'many-moved');
        $extra = $forMany - $forFew;
        $this->assertLessThan(10, $extra, 'Moving a folder spent queries for each model in it');
        $this->assertCount(12, $this->listed('many-moved/sub'));
    }

    public function testTheModelsOfADeletedFolderAreNoLongerListed(): void
    {
        $this->library();
        $this->home->newFolder('lib-other')->newFile('keep.stl', 'solid');
        $this->home->newFolder('Lib')->newFile('keep.stl', 'solid');

        $this->home->get('lib')->delete();

        $this->assertSame([], $this->listed('lib'));
        $this->assertSame([], $this->listed('lib/parts'));
        $this->assertSame([], $this->listed('lib/parts/small'));
        $this->assertSame(['lib-other/keep.stl'], $this->listed('lib-other'));
        $this->assertSame(['Lib/keep.stl'], $this->listed('Lib'));
    }

    public function testDeletingAFolderCostsTheSameForFewModelsAsForMany(): void
    {
        $few = $this->folderOfModels('few', 2);
        $many = $this->folderOfModels('many', 12);
        $index = Server::get(FileIndexService::class);

        $forFew = $this->queriesOf(fn () => $index->removeFolder($few->getPath(), $this->uid()));
        $forMany = $this->queriesOf(fn () => $index->removeFolder($many->getPath(), $this->uid()));

        $this->assertSame([], $this->listed('many/sub'));
        $this->assertSame($forFew, $forMany);
    }

    public function testTheModelsOfARestoredFolderAreListedAgain(): void
    {
        // A name no other test deletes: the trash tells items apart by name and second
        $this->library('restored');
        $this->home->get('restored')->delete();
        $this->assertSame([], $this->listed('restored/parts/small'));

        $this->restore('restored');

        $this->assertSame(['restored/top.stl'], $this->listed('restored'));
        $this->assertSame(['restored/parts/gear.stl'], $this->listed('restored/parts'));
        $this->assertSame(['restored/parts/small/pin.glb'], $this->listed('restored/parts/small'));
    }

    public function testARestoredModelIsListedAgain(): void
    {
        $this->home->newFolder('a')->newFile('gear.stl', 'solid')->delete();
        $this->assertSame([], $this->listed('a'));

        $this->restore('a/gear.stl');

        $this->assertSame(['a/gear.stl'], $this->listed('a'));
    }

    public function testTheModelsOfACopiedFolderAreListedInBoth(): void
    {
        $this->library();

        $this->home->get('lib')->copy($this->home->getPath() . '/copy');

        $this->assertSame(['lib/parts/small/pin.glb'], $this->listed('lib/parts/small'));
        $this->assertSame(['copy/top.stl'], $this->listed('copy'));
        $this->assertSame(['copy/parts/gear.stl'], $this->listed('copy/parts'));
        $this->assertSame(['copy/parts/small/pin.glb'], $this->listed('copy/parts/small'));
    }

    /** A folder with models in it and two levels down */
    private function library(string $name = 'lib'): void
    {
        $lib = $this->home->newFolder($name);
        $lib->newFile('top.stl', 'solid');
        $parts = $lib->newFolder('parts');
        $parts->newFile('gear.stl', 'solid');
        $parts->newFolder('small')->newFile('pin.glb', 'glTF');
    }

    /** Take what this test deleted out of the trash, as the Deleted files view does */
    private function restore(string $path): void
    {
        $this->assertNotNull(self::$user);
        $trash = Server::get(ITrashManager::class);
        foreach ($trash->listTrashRoot(self::$user) as $item) {
            if ($item->getOriginalLocation() === $this->home->getName() . '/' . $path) {
                $trash->restoreItem($item);

                return;
            }
        }
        $this->fail("$path is not in the trash");
    }

    private function folderOfModels(string $name, int $count): Folder
    {
        $folder = $this->home->newFolder($name);
        $sub = $folder->newFolder('sub');
        for ($i = 0; $i < $count; $i++) {
            $sub->newFile("m$i.stl", 'solid');
        }

        return $folder;
    }

    private function queriesToMove(Folder $folder, string $to): int
    {
        return $this->queriesOf(fn () => $folder->move($this->home->getPath() . '/' . $to));
    }

    private function queriesOf(callable $change): int
    {
        $connection = Server::get(Connection::class);
        $before = $connection->getStats()['executed'];
        $change();

        return $connection->getStats()['executed'] - $before;
    }

    /** @return list<string> The indexed paths of a folder's own files, within the test's folder */
    private function listed(string $folder): array
    {
        $base = $this->home->getName() . '/';

        return array_map(
            static fn ($row): string => substr((string) $row->getPath(), strlen($base)),
            $this->index->getFilesByFolder($this->uid(), $base . $folder),
        );
    }
}

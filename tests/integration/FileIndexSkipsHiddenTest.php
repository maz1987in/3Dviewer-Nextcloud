<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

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
 * A re-index leaves out every model in a hidden folder and in a folder holding a `.no3d`
 * marker. The file events have to leave them out too: the slicer's temporary copies in
 * `.3dviewer_temp` were listed in the browser, and stayed listed after the nightly
 * clean-up deleted them.
 */
class FileIndexSkipsHiddenTest extends TestCase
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
        $this->assertNotNull(self::$user);
        $uid = self::$user->getUID();
        Server::get(IUserSession::class)->setUser(self::$user);
        \OC_Util::tearDownFS();
        \OC_Util::setupFS($uid);
        self::connectFileEvents();
        $this->home = Server::get(IRootFolder::class)->getUserFolder($uid)->newFolder('t' . bin2hex(random_bytes(4)));
        $this->index = Server::get(FileIndexMapper::class);
    }

    /** See FileIndexFollowsMovesTest: the server's test bootstrap disconnects file events */
    private static function connectFileEvents(): void
    {
        foreach (\OC_Hook::getHooks()['OC_Filesystem']['post_rename'] ?? [] as $slot) {
            if ($slot['class'] instanceof \OC\Files\Node\HookConnector) {
                return;
            }
        }
        Server::get(\OC\Files\Node\HookConnector::class)->viewToNode();
    }

    public function testAModelUploadedIntoAHiddenFolderIsNotListed(): void
    {
        $this->home->newFolder('.3dviewer_temp')->newFile('slice_1.stl', 'solid');
        $this->home->newFolder('a')->newFolder('.cache')->newFolder('deep')->newFile('gear.stl', 'solid');

        $this->assertSame([], $this->everythingListed());
    }

    public function testAModelUploadedBelowANo3dMarkerIsNotListed(): void
    {
        $private = $this->home->newFolder('private');
        $private->newFile('.no3d', '');
        $private->newFile('gear.stl', 'solid');
        $private->newFolder('sub')->newFile('axle.stl', 'solid');

        $this->assertSame([], $this->everythingListed());
    }

    public function testAModelNextToAHiddenFolderIsStillListed(): void
    {
        $a = $this->home->newFolder('a');
        $a->newFolder('.cache');
        $a->newFile('gear.stl', 'solid');
        $a->newFile('.hidden.stl', 'solid');

        // A hidden file is not a hidden folder: a re-index lists it as well
        $this->assertSame(['a/.hidden.stl', 'a/gear.stl'], $this->everythingListed());
    }

    public function testAModelMovedIntoAHiddenFolderIsNoLongerListed(): void
    {
        $this->home->newFolder('.trash-me');
        $this->home->newFolder('a')->newFile('gear.stl', 'solid')->move($this->home->getPath() . '/.trash-me/gear.stl');

        $this->assertSame([], $this->everythingListed());
    }

    public function testAModelMovedOutOfAHiddenFolderIsListed(): void
    {
        $this->home->newFolder('a');
        $this->home->newFolder('.drafts')->newFile('gear.stl', 'solid')->move($this->home->getPath() . '/a/gear.stl');

        $this->assertSame(['a/gear.stl'], $this->everythingListed());
    }

    public function testAFolderRenamedToAHiddenNameIsNoLongerListed(): void
    {
        $lib = $this->home->newFolder('lib');
        $lib->newFile('top.stl', 'solid');
        $lib->newFolder('parts')->newFile('gear.stl', 'solid');

        $lib->move($this->home->getPath() . '/.lib');

        $this->assertSame([], $this->everythingListed());
    }

    public function testAFolderMovedOutOfAHiddenFolderIsListed(): void
    {
        $lib = $this->home->newFolder('.drafts')->newFolder('lib');
        $lib->newFile('top.stl', 'solid');
        $lib->newFolder('parts')->newFile('gear.stl', 'solid');

        $lib->move($this->home->getPath() . '/lib');

        $this->assertSame(['lib/parts/gear.stl', 'lib/top.stl'], $this->everythingListed());
    }

    public function testAFolderCopiedIntoAHiddenFolderIsNotListedThere(): void
    {
        $lib = $this->home->newFolder('lib');
        $lib->newFile('top.stl', 'solid');
        $this->home->newFolder('.backup');

        $lib->copy($this->home->getPath() . '/.backup/lib');

        $this->assertSame(['lib/top.stl'], $this->everythingListed());
    }

    public function testAddingANo3dMarkerRemovesTheFoldersModels(): void
    {
        $private = $this->home->newFolder('private');
        $private->newFile('gear.stl', 'solid');
        $private->newFolder('sub')->newFile('axle.stl', 'solid');
        $this->home->newFolder('public')->newFile('keep.stl', 'solid');

        $private->newFile('.no3d', '');

        $this->assertSame(['public/keep.stl'], $this->everythingListed());
    }

    public function testRemovingANo3dMarkerListsTheFoldersModels(): void
    {
        $private = $this->home->newFolder('private');
        $marker = $private->newFile('.no3d', '');
        $private->newFile('gear.stl', 'solid');
        $private->newFolder('sub')->newFile('axle.stl', 'solid');

        $marker->delete();

        $this->assertSame(['private/gear.stl', 'private/sub/axle.stl'], $this->everythingListed());
    }

    public function testRemovingOneOfTwoNo3dMarkersListsNothing(): void
    {
        $outer = $this->home->newFolder('outer');
        $outer->newFile('.no3d', '');
        $inner = $outer->newFolder('inner');
        $marker = $inner->newFile('.no3d', '');
        $inner->newFile('gear.stl', 'solid');

        $marker->delete();

        $this->assertSame([], $this->everythingListed());
    }

    public function testAMarkerRestoredFromTheTrashRemovesTheFoldersModels(): void
    {
        // The trash tells items apart by name and second, and other tests delete a .no3d
        sleep(1);
        $private = $this->home->newFolder('private');
        $private->newFile('.no3d', '')->delete();
        $private->newFile('gear.stl', 'solid');
        $this->assertSame(['private/gear.stl'], $this->everythingListed());

        $this->restore('private/.no3d');

        $this->assertSame([], $this->everythingListed());
    }

    public function testAModelRenamedToAMarkerElsewhereIsNoLongerListed(): void
    {
        $this->home->newFolder('b')->newFile('axle.stl', 'solid');
        $this->home->newFolder('c')->newFile('gear.stl', 'solid')->move($this->home->getPath() . '/b/.no3d');

        $this->assertSame([], $this->everythingListed());
    }

    public function testAMarkerRenamedToAModelElsewhereListsBoth(): void
    {
        $b = $this->home->newFolder('b');
        $b->newFile('.no3d', '');
        $b->newFile('axle.stl', 'solid');
        $this->home->newFolder('c');

        $this->home->get('b/.no3d')->move($this->home->getPath() . '/c/gear.stl');

        $this->assertSame(['b/axle.stl', 'c/gear.stl'], $this->everythingListed());
    }

    public function testAFolderMovedOutOfANo3dFolderIsListed(): void
    {
        $private = $this->home->newFolder('private');
        $private->newFile('.no3d', '');
        $private->newFolder('lib')->newFile('gear.stl', 'solid');

        $this->home->get('private/lib')->move($this->home->getPath() . '/lib');

        $this->assertSame(['lib/gear.stl'], $this->everythingListed());
    }

    public function testAFolderCopiedOutOfAHiddenFolderIsListed(): void
    {
        $this->home->newFolder('.drafts')->newFolder('lib')->newFile('gear.stl', 'solid');

        $this->home->get('.drafts/lib')->copy($this->home->getPath() . '/lib');

        $this->assertSame(['lib/gear.stl'], $this->everythingListed());
    }

    /** What a re-index finds is what the events left */
    public function testAReindexListsTheSameAsTheEvents(): void
    {
        $this->home->newFolder('.3dviewer_temp')->newFile('slice_1.stl', 'solid');
        $private = $this->home->newFolder('private');
        $private->newFile('.no3d', '');
        $private->newFile('gear.stl', 'solid');
        $this->home->newFolder('a')->newFile('keep.stl', 'solid');
        $byEvents = $this->everythingListed();

        $this->assertNotNull(self::$user);
        Server::get(FileIndexService::class)->reindexUser(self::$user->getUID());

        $this->assertSame(['a/keep.stl'], $byEvents);
        $this->assertSame($byEvents, $this->everythingListed());
    }

    /** Take what this test deleted out of the trash, as the Deleted files view does */
    private function restore(string $path): void
    {
        $this->assertNotNull(self::$user);
        $trash = Server::get(\OCA\Files_Trashbin\Trash\ITrashManager::class);
        foreach ($trash->listTrashRoot(self::$user) as $item) {
            if ($item->getOriginalLocation() === $this->home->getName() . '/' . $path) {
                $trash->restoreItem($item);

                return;
            }
        }
        $this->fail("$path is not in the trash");
    }

    /** @return list<string> Every indexed path within the test's folder, sorted */
    private function everythingListed(): array
    {
        $this->assertNotNull(self::$user);
        $base = $this->home->getName();
        $paths = array_map(
            static fn ($row): string => substr((string) $row->getPath(), strlen($base) + 1),
            $this->index->getFilesBelowFolder(self::$user->getUID(), $base),
        );
        sort($paths);

        return $paths;
    }
}

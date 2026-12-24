<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\Files_Trashbin\Trash\ITrashItem;
use OCA\Files_Trashbin\Trash\ITrashManager;
use OCA\ThreeDViewer\Cron\CleanupTempFiles;
use OCA\ThreeDViewer\Db\SlicerTempFolders;
use OCP\Constants;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use OCP\Share\IManager;
use OCP\Share\IShare;
use PHPUnit\Framework\TestCase;

/**
 * The copies Send to slicer makes in the user's .3dviewer_temp are the app's own: they are
 * deleted for good, not put among the files the user deleted.
 */
class SlicerTempFilesTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private IUser $user;

    private Folder $home;

    protected function setUp(): void
    {
        $user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
        $this->assertInstanceOf(IUser::class, $user);
        $this->user = $user;
        $this->asUser($user);
    }

    protected function tearDown(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        $this->user->delete();
    }

    private function asUser(IUser $user): void
    {
        Server::get(IUserSession::class)->setUser($user);
        \OC_Util::tearDownFS();
        \OC_Util::setupFS($user->getUID());
        $this->home = Server::get(IRootFolder::class)->getUserFolder($user->getUID());
    }

    /** @return list<string> */
    private function trashed(): array
    {
        $names = array_map(static fn (ITrashItem $item): string => $item->getName(), Server::get(ITrashManager::class)->listTrashRoot($this->user));
        sort($names);

        return array_values($names);
    }

    public function testACopyMadeForASlicerIsNotLeftInTheTrash(): void
    {
        $temp = $this->home->newFolder('.3dviewer_temp');
        $temp->newFile('1766480000_part.stl', 'solid');

        $temp->get('1766480000_part.stl')->delete();

        $this->assertFalse($this->home->nodeExists('.3dviewer_temp/1766480000_part.stl'));
        $this->assertSame([], $this->trashed());
    }

    /** Anything of the user's own can still be brought back. */
    public function testEveryOtherFileStillGoesToTheTrash(): void
    {
        $this->home->newFolder('.3dviewer_temp')->newFile('mine.stl', 'solid')->delete();
        $this->home->newFolder('.3dviewer_temp2')->newFile('1766480000_part.stl', 'solid')->delete();
        $this->home->newFolder('lib')->newFolder('.3dviewer_temp')->newFile('1766480000_deep.stl', 'solid')->delete();

        $this->assertSame(['1766480000_deep.stl', '1766480000_part.stl', 'mine.stl'], $this->trashed());
    }

    /**
     * Cron deletes what a closed browser left behind. It ran through every account on the
     * server for that, and setting up one's files makes a home folder where there was none.
     */
    public function testTheCleanUpGoesOnlyToThoseWithACopyThatHasExpired(): void
    {
        $temp = $this->home->newFolder('.3dviewer_temp');
        $expired = $temp->newFile('1766480000_old.stl', 'solid');
        $expired->touch(time() - 90000);
        $temp->newFile('1766480000_new.stl', 'solid');
        $shares = Server::get(IManager::class);
        $shares->createShare($shares->newShare()
            ->setNode($expired)
            ->setShareType(IShare::TYPE_LINK)
            ->setSharedBy($this->user->getUID())
            ->setPermissions(Constants::PERMISSION_READ));
        $newcomer = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
        $this->assertInstanceOf(IUser::class, $newcomer);

        try {
            $this->assertDirectoryDoesNotExist($newcomer->getHome());
            Server::get(IUserSession::class)->setUser(null);
            \OC_Util::tearDownFS();

            $job = Server::get(CleanupTempFiles::class);
            (new \ReflectionMethod($job, 'run'))->invoke($job, null);

            $this->assertDirectoryDoesNotExist($newcomer->getHome());
            $this->asUser($this->user);
            $left = $this->home->get('.3dviewer_temp');
            $this->assertInstanceOf(Folder::class, $left);
            $this->assertSame(['1766480000_new.stl'], array_map(static fn (Node $node): string => $node->getName(), $left->getDirectoryListing()));
            $this->assertSame([], $shares->getSharesBy($this->user->getUID(), IShare::TYPE_LINK));
            $this->assertSame([], $this->trashed());
        } finally {
            $newcomer->delete();
        }
    }

    public function testNobodyIsVisitedForACopyThatIsStillInUse(): void
    {
        $this->home->newFolder('.3dviewer_temp')->newFile('1766480000_new.stl', 'solid');
        $folders = Server::get(SlicerTempFolders::class);

        $this->assertNotContains($this->user->getUID(), $folders->ownersOfFilesBefore(time() - 86400));
        $this->assertContains($this->user->getUID(), $folders->ownersOfFilesBefore(time() + 60));
    }
}

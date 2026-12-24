<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\Files_Trashbin\Trash\ITrashManager;
use OCA\ThreeDViewer\Cron\CleanupOrphanModelStats;
use OCA\ThreeDViewer\Db\FileIndex;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * What the app keeps of a model or an account goes when they do, also where no event says
 * so for the single file.
 */
class OrphanCleanupTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private IUser $user;

    private Folder $home;

    protected function setUp(): void
    {
        $user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
        $this->assertInstanceOf(IUser::class, $user);
        $this->user = $user;
        Server::get(IUserSession::class)->setUser($user);
        \OC_Util::tearDownFS();
        \OC_Util::setupFS($user->getUID());
        $this->home = Server::get(IRootFolder::class)->getUserFolder($user->getUID());
    }

    protected function tearDown(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        $this->user->delete();
    }

    private function runTheDailyJob(): void
    {
        $job = Server::get(CleanupOrphanModelStats::class);
        (new \ReflectionMethod($job, 'run'))->invoke($job, null);
    }

    private function emptyTheTrash(): void
    {
        $trash = Server::get(ITrashManager::class);
        foreach ($trash->listTrashRoot($this->user) as $item) {
            $trash->removeItem($item);
        }
    }

    /** @return list<string> */
    private function listed(string $userId): array
    {
        return array_map(static fn (FileIndex $row): string => $row->getPath(), Server::get(FileIndexMapper::class)->getFilesByUser($userId));
    }

    public function testADeletedAccountLeavesNoListOfItsModels(): void
    {
        $this->home->newFolder('secret project')->newFile('part.stl', 'solid');
        $this->assertSame(['secret project/part.stl'], $this->listed($this->user->getUID()));

        $this->user->delete();

        $this->assertSame([], $this->listed($this->user->getUID()));
    }

    /** Accounts deleted before the app did so, and models that others deleted for good */
    public function testTheDailyJobTakesOutModelsThatAreGone(): void
    {
        $this->home->newFile('here.stl', 'solid');
        $this->home->newFile('trashed.stl', 'solid')->delete();
        $index = Server::get(FileIndexMapper::class);
        $gone = new FileIndex();
        $gone->setFileId(2000000000);
        $gone->setUserId($this->user->getUID());
        $gone->setName('gone.stl');
        $gone->setPath('gone.stl');
        $gone->setFolderPath('');
        $gone->setFolderPathHash(hash('sha256', ''));
        $gone->setExtension('stl');
        $gone->setMtime(1);
        $gone->setYear(1970);
        $gone->setMonth(1);
        $gone->setSize(1);
        $gone->setIndexedAt(1);
        $index->insert($gone);

        $this->runTheDailyJob();

        $this->assertSame(['here.stl'], $this->listed($this->user->getUID()));
    }

    public function testTheThumbnailsOfADeletedFolderGoOnceTheTrashIsEmptied(): void
    {
        $image = imagecreatetruecolor(32, 32);
        $this->assertNotFalse($image);
        ob_start();
        imagepng($image);
        $png = (string) ob_get_clean();
        $thumbnails = Server::get(ThumbnailService::class);
        $folder = $this->home->newFolder('library');
        $deleted = $folder->newFile('deleted.stl', 'solid');
        $kept = $this->home->newFile('kept.stl', 'solid');
        $has = [];
        foreach ([$deleted, $kept] as $file) {
            $id = $file->getId();
            $etag = $file->getEtag();
            $thumbnails->store($id, $etag, $png);
            $has[] = static fn (): bool => $thumbnails->has($id, $etag);
        }
        $folder->delete();

        // From the trash the model can come back, with its thumbnail
        $this->runTheDailyJob();
        $this->assertSame([true, true], [$has[0](), $has[1]()]);

        $this->emptyTheTrash();
        $this->runTheDailyJob();
        $this->assertSame([false, true], [$has[0](), $has[1]()]);
    }
}

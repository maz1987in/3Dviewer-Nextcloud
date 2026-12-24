<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OC\DB\Connection;
use OC\Files\SetupManager;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCP\Constants;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use PHPUnit\Framework\TestCase;

/**
 * Finding a model in a folder shared by link, by its id: what it costs does not grow with
 * the folder, and nothing outside the folder is found.
 */
class SharedFolderLookupTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    /** @var list<IUser> */
    private array $users = [];

    protected function tearDown(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        foreach ($this->users as $user) {
            $user->delete();
        }
    }

    public function testALookupCostsTheSameInALargeFolder(): void
    {
        $home = $this->newHome();
        [$few] = $this->folderWithModels($home, 'few', 2);
        [$many, $models] = $this->folderWithModels($home, 'many', 30);
        $last = end($models);
        $this->find($few, 1);

        $this->assertSame($this->queriesToFind($few, 999999999), $this->queriesToFind($many, 999999999));
        $this->assertLessThanOrEqual(12, $this->queriesToFind($many, $last));
        $this->assertSame($last, $this->find($many, $last));
    }

    public function testAFileOfTheOwnersOutsideTheFolderIsNotFound(): void
    {
        $home = $this->newHome();
        [$token] = $this->folderWithModels($home, 'Shared', 1);
        $beside = $home->newFolder('Shared-private')->newFile('m.stl', 'solid')->getId();

        $this->assertNull($this->find($token, $beside));
        $this->assertNull($this->find($token, $home->newFile('root.stl', 'solid')->getId()));
    }

    /** A folder someone else shared with the owner, kept inside the one the owner shares on. */
    public function testAModelInAShareInsideTheFolderIsFound(): void
    {
        $home = $this->newHome();
        [$token] = $this->folderWithModels($home, 'Shared', 1);
        $owner = $home->getOwner()->getUID();
        $colleague = $this->newHome();
        $parts = $colleague->newFolder('Parts');
        $id = $parts->newFile('part.stl', 'solid')->getId();
        $manager = Server::get(ShareManager::class);
        $share = $manager->createShare($manager->newShare()
            ->setNode($parts)
            ->setShareType(IShare::TYPE_USER)
            ->setSharedWith($owner)
            ->setSharedBy($colleague->getOwner()->getUID())
            ->setPermissions(Constants::PERMISSION_READ));
        $manager->moveShare($share->setTarget('/Shared/Parts'), $owner);
        // The owner's files were set up before there was a share to mount
        Server::get(SetupManager::class)->tearDown();

        $this->assertSame($id, $this->find($token, $id));
    }

    private function newHome(): Folder
    {
        $user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
        $this->users[] = $user;
        Server::get(IUserSession::class)->setUser($user);

        return Server::get(IRootFolder::class)->getUserFolder($user->getUID());
    }

    /**
     * A folder shared by link, with a model in each of its subfolders.
     *
     * @return array{string, list<int>} The link's token, and the models' ids
     */
    private function folderWithModels(Folder $home, string $name, int $subfolders): array
    {
        $folder = $home->newFolder($name);
        $ids = [];
        for ($i = 0; $i < $subfolders; $i++) {
            $ids[] = $folder->newFolder("part$i")->newFile('m.stl', 'solid')->getId();
        }
        $manager = Server::get(ShareManager::class);
        $share = $manager->createShare($manager->newShare()
            ->setNode($folder)
            ->setShareType(IShare::TYPE_LINK)
            ->setSharedBy($home->getOwner()->getUID())
            ->setPermissions(Constants::PERMISSION_READ));

        return [$share->getToken(), $ids];
    }

    private function find(string $token, int $id): ?int
    {
        try {
            return Server::get(ShareFileService::class)->getFileFromShare($token, $id)->getId();
        } catch (NotFoundException) {
            return null;
        }
    }

    private function queriesToFind(string $token, int $id): int
    {
        $connection = Server::get(Connection::class);
        $before = $connection->getStats()['executed'];
        $this->find($token, $id);

        return $connection->getStats()['executed'] - $before;
    }
}

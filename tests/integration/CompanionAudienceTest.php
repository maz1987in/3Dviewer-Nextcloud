<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OC\Files\SetupManager;
use OCA\ThreeDViewer\Controller\ThumbnailController;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCP\Constants;
use OCP\Files\Config\IUserMountCache;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use PHPUnit\Framework\TestCase;

/**
 * Who gets to see the files a model names, with real shares: through a link to the model,
 * and in the thumbnail kept for everyone who can open it.
 */
class CompanionAudienceTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';
    private const EDIT = Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE | Constants::PERMISSION_SHARE;
    private const VIEW = Constants::PERMISSION_READ | Constants::PERMISSION_SHARE;

    private IUser $alice;
    private IUser $bob;
    private Folder $parts;
    private File $model;

    protected function setUp(): void
    {
        $this->alice = $this->newUser();
        $this->bob = $this->newUser();
        $this->parts = $this->homeOf($this->alice)->newFolder('Parts');
        $this->parts->newFile('chair.mtl', 'newmtl wood');
        $this->model = $this->parts->newFile('chair.obj', "mtllib chair.mtl\n");
    }

    protected function tearDown(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        $this->alice->delete();
        $this->bob->delete();
    }

    public function testTheOwnersLinkServesTheMaterialBesideTheModel(): void
    {
        $this->assertTrue($this->servesMaterial($this->link($this->model, $this->alice)));
    }

    public function testALinkByARecipientOfTheModelAloneDoesNot(): void
    {
        foreach ([self::EDIT, self::VIEW] as $permissions) {
            $share = $this->shareWithBob($this->model, $permissions);

            $this->assertFalse($this->servesMaterial($this->link($this->seenByBob($this->model), $this->bob)));
            Server::get(ShareManager::class)->deleteShare($share);
        }
    }

    public function testALinkByARecipientOfTheFolderDoes(): void
    {
        $this->shareWithBob($this->parts, self::EDIT | Constants::PERMISSION_CREATE);

        $this->assertTrue($this->servesMaterial($this->link($this->seenByBob($this->model), $this->bob)));
    }

    public function testTheOwnersLinkStopsServingItOnceTheModelAloneCanBeEdited(): void
    {
        $token = $this->link($this->model, $this->alice);
        $share = $this->shareWithBob($this->model, self::VIEW);
        $this->assertTrue($this->servesMaterial($token));

        $manager = Server::get(ShareManager::class);
        $manager->updateShare($manager->getShareById($share->getFullId())->setPermissions(self::EDIT));

        $this->assertFalse($this->servesMaterial($token));
    }

    public function testALinkToTheFolderServesItWhoeverCanEditTheModel(): void
    {
        $this->shareWithBob($this->model, self::EDIT);

        $this->assertTrue($this->servesMaterial($this->link($this->parts, $this->alice)));
    }

    public function testTheThumbnailStatusSaysWhatTheModelsCompanionsMayShow(): void
    {
        $solid = $this->parts->newFile('chair.stl', 'solid');
        $design = $this->parts->newFile('chair.scad', 'cube();');
        $ids = [$this->model->getId(), $solid->getId(), $design->getId()];
        $this->assertSame(['folder', 'any', 'any'], $this->companions($this->alice, $ids));

        // A design's paths may lead out of the folder, which others now see
        $folderShare = $this->shareWithBob($this->parts, self::EDIT);
        $this->assertSame(['folder', 'any', 'folder'], $this->companions($this->alice, $ids));
        $this->assertSame(['folder', 'any', 'folder'], $this->companions($this->bob, $ids));
        Server::get(ShareManager::class)->deleteShare($folderShare);

        $this->shareWithBob($this->model, self::EDIT);
        $this->assertSame(['none', 'any', 'any'], $this->companions($this->alice, $ids));
        $this->assertSame(['none'], $this->companions($this->bob, $ids));
        // Also where the recipient has the folder as well: the file may be opened in either place
        $this->shareWithBob($this->parts, self::EDIT);
        $this->assertSame(['none', 'any', 'folder'], $this->companions($this->bob, $ids));
    }

    public function testAFileOnlyViewedAloneMayShowTheOwnersCompanionsButNotTheRecipients(): void
    {
        $share = $this->shareWithBob($this->model, self::VIEW);
        $this->shareWithBob($this->parts, self::EDIT);

        $this->assertSame(['folder'], $this->companions($this->alice, [$this->model->getId()]));
        $this->assertSame(['none'], $this->companions($this->bob, [$this->model->getId()]));
        Server::get(ShareManager::class)->deleteShare($share);
        $this->assertSame(['folder'], $this->companions($this->bob, [$this->model->getId()]));
    }

    private function newUser(): IUser
    {
        return Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
    }

    /** What a new request by the user would see: their files set up again, with every share made since. */
    private function homeOf(IUser $user): Folder
    {
        Server::get(SetupManager::class)->tearDown();
        Server::get(IUserMountCache::class)->clear();
        Server::get(IUserSession::class)->setUser($user);
        $home = Server::get(IRootFolder::class)->getUserFolder($user->getUID());
        // Mounts them all, as a login does
        $home->getDirectoryListing();

        return $home;
    }

    private function seenByBob(File $file): Node
    {
        return $this->homeOf($this->bob)->getById($file->getId())[0];
    }

    private function shareWithBob(Node $node, int $permissions): IShare
    {
        $manager = Server::get(ShareManager::class);
        // Signed in as who shares, as a request would be: the Activity app looks the file up
        // among the files of who is signed in, and its error keeps the share from being accepted
        Server::get(IUserSession::class)->setUser($this->alice);

        return $manager->createShare($manager->newShare()
            ->setNode($node)
            ->setShareType(IShare::TYPE_USER)
            ->setSharedWith($this->bob->getUID())
            ->setSharedBy($this->alice->getUID())
            ->setPermissions($permissions));
    }

    /** @return string The link's token */
    private function link(Node $node, IUser $by): string
    {
        $manager = Server::get(ShareManager::class);
        Server::get(IUserSession::class)->setUser($by);

        return $manager->createShare($manager->newShare()
            ->setNode($node)
            ->setShareType(IShare::TYPE_LINK)
            ->setSharedBy($by->getUID())
            ->setPermissions(Constants::PERMISSION_READ))->getToken();
    }

    private function servesMaterial(string $token): bool
    {
        // As a visitor's request finds it
        Server::get(SetupManager::class)->tearDown();
        Server::get(IUserSession::class)->setUser(null);

        try {
            return Server::get(ShareFileService::class)->getDependencyFromShare($token, $this->model->getId(), 'chair.mtl')->getName() === 'chair.mtl';
        } catch (NotFoundException) {
            return false;
        }
    }

    /**
     * @param list<int> $ids
     * @return list<string> For each file the user can see
     */
    private function companions(IUser $user, array $ids): array
    {
        $this->homeOf($user);

        return array_column((array) Server::get(ThumbnailController::class)->status(implode(',', $ids))->getData()['files'], 'companions');
    }
}

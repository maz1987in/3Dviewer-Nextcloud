<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\ThreeDViewer\Service\ThumbnailService;
use OCP\Files\IRootFolder;
use OCP\IPreview;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * A model the server can't draw is noted as such in the app data when its preview is asked
 * for, until the file changes.
 */
class ThumbnailRefusalTest extends TestCase
{
    private IUser $user;

    protected function setUp(): void
    {
        $user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), 'integration-suite-password-Aa1!');
        $this->assertInstanceOf(IUser::class, $user);
        $this->user = $user;
        Server::get(IUserSession::class)->setUser($user);
        // As a request of the user's own begins; without it a write sends no event
        \OC_Util::tearDownFS();
        \OC_Util::setupFS($user->getUID());
    }

    protected function tearDown(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        $this->user->delete();
    }

    public function testAskingForThePreviewNotesIt(): void
    {
        $file = Server::get(IRootFolder::class)->getUserFolder($this->user->getUID())->newFile('broken.stl', 'this is no model');
        $thumbnails = Server::get(ThumbnailService::class);
        $id = $file->getId();
        $etag = $file->getEtag();

        try {
            Server::get(IPreview::class)->getPreview($file);
            $this->fail('There is no preview of it');
        } catch (\OCP\Files\NotFoundException) {
        }

        $this->assertTrue($thumbnails->isRefused($id, $etag));
        $this->assertFalse($thumbnails->has($id, $etag));

        $file->putContent('this is another');
        $this->assertFalse($thumbnails->isRefused($id, $etag));
    }
}

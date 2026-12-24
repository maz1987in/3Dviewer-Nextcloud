<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Http;

require_once __DIR__ . '/HttpTestCase.php';

use OCP\Constants;
use OCP\IAppConfig;
use OCP\Server;
use OCP\Share\IShare;

/**
 * A model received from a colleague who turned "Allow download" off, through the app's own
 * address for it, which has to answer as Nextcloud's own does.
 */
class ShareWithoutDownloadHttpTest extends HttpTestCase
{
    protected function tearDown(): void
    {
        Server::get(IAppConfig::class)->deleteKey('core', 'shareapi_allow_view_without_download');
        parent::tearDown();
    }

    public function testTheModelIsShownAndNotOfferedForDownload(): void
    {
        [$owner, $reader] = [$this->newUser(), $this->newUser()];
        $model = $this->newModel($owner);
        $this->shareWithUser($model, $owner, $reader, Constants::PERMISSION_READ, download: false);

        $this->assertSame(200, $this->basic($reader)->get(self::fileUrl($model->getId()))->getStatusCode());
        $this->assertFalse(self::json($this->basic($reader)->get(self::settingsUrl($model->getId())))['canDownload']);
        $this->assertTrue(self::json($this->basic($owner)->get(self::settingsUrl($model->getId())))['canDownload']);
    }

    public function testNothingIsSentWhereTheAdministratorTurnedViewingOff(): void
    {
        if (!method_exists(IShare::class, 'canSeeContent')) {
            $this->markTestSkipped('This Nextcloud has no setting for it');
        }
        Server::get(IAppConfig::class)->setValueBool('core', 'shareapi_allow_view_without_download', false);
        [$owner, $reader] = [$this->newUser(), $this->newUser()];
        $model = $this->newModel($owner);
        $this->shareWithUser($model, $owner, $reader, Constants::PERMISSION_READ, download: false);

        $this->assertSame(403, $this->basic($reader)->get(self::fileUrl($model->getId()))->getStatusCode());
        $this->assertSame(200, $this->basic($owner)->get(self::fileUrl($model->getId()))->getStatusCode());
    }

    public function testAPictureIsSentOnlyWhereNextcloudWouldShowIt(): void
    {
        [$owner, $reader] = [$this->newUser(), $this->newUser()];
        $photo = $this->newModel($owner, 'photo.png');
        $this->shareWithUser($photo, $owner, $reader, Constants::PERMISSION_READ, download: false);

        $expected = method_exists(IShare::class, 'canSeeContent') ? 200 : 403;
        $this->assertSame($expected, $this->basic($reader)->get(self::fileUrl($photo->getId()))->getStatusCode());
        $this->assertSame(200, $this->basic($owner)->get(self::fileUrl($photo->getId()))->getStatusCode());
    }

    private static function fileUrl(int $fileId): string
    {
        return '/index.php/apps/threedviewer/api/file/' . $fileId;
    }
}

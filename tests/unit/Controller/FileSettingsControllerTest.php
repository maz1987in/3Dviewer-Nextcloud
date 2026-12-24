<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Controller;

use OCA\ThreeDViewer\Controller\FileSettingsController;
use OCA\ThreeDViewer\Service\Exception\InvalidFileSettingException;
use OCA\ThreeDViewer\Service\FileSettingsService;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\NoteAccess;
use OCA\ThreeDViewer\Service\NoteAccessResult;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\Files\File;
use OCP\Files\Storage\ISharedStorage;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Share\IAttributes;
use OCP\Share\IShare;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class FileSettingsControllerTest extends TestCase
{
    private NoteAccess&MockObject $access;
    private FileSettingsService&MockObject $settings;
    private FileSettingsController $controller;
    private IRequest&MockObject $request;

    protected function setUp(): void
    {
        $this->access = $this->createMock(NoteAccess::class);
        $this->settings = $this->createMock(FileSettingsService::class);

        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($user);

        $cacheFactory = $this->createMock(ICacheFactory::class);
        $cacheFactory->method('createDistributed')->willReturn($this->createMock(ICache::class));

        $this->request = $this->createMock(IRequest::class);
        $this->controller = new FileSettingsController(
            'threedviewer',
            $this->request,
            $session,
            $this->access,
            $this->settings,
            new ResponseBuilder($this->createMock(ModelFileSupport::class)),
            $this->createMock(ModelFileSupport::class),
            $this->createMock(LoggerInterface::class),
            $cacheFactory,
        );
    }

    public function testNoRouteOptsOutOfCsrf(): void
    {
        foreach ((new \ReflectionClass(FileSettingsController::class))->getMethods(\ReflectionMethod::IS_PUBLIC) as $method) {
            $this->assertSame([], $method->getAttributes(NoCSRFRequired::class), $method->getName() . ' must require the CSRF token');
        }
    }

    public function testInaccessibleFileIs404ForBothRoutes(): void
    {
        $this->access->method('forUser')->willReturn(null);
        $this->settings->expects($this->never())->method('set');

        $this->assertSame(404, $this->controller->show(7)->getStatus());
        $this->assertSame(404, $this->controller->update(7)->getStatus());
        $this->assertSame(404, $this->controller->show(0)->getStatus());
    }

    public function testReadReturnsTheUnitAndTheCallersRights(): void
    {
        $this->access->method('forUser')->with(7, 'alice')->willReturn(new NoteAccessResult(false, 'model.stl', files: [$this->file(null), $this->file(false)]));
        $this->settings->method('settings')->with(7)->willReturn(['unit' => 'in', 'up' => null]);

        $response = $this->controller->show(7);

        $this->assertSame(200, $response->getStatus());
        $this->assertSame(['canEdit' => false, 'canDownload' => true, 'unit' => 'in', 'up' => null], $response->getData());
    }

    public function testShowIncludesUp(): void
    {
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true, 'scan.las', files: [$this->file(false)]));
        $this->settings->method('settings')->willReturn(['unit' => null, 'up' => '+z']);

        $this->assertSame(['canEdit' => true, 'canDownload' => false, 'unit' => null, 'up' => '+z'], $this->controller->show(7)->getData());
    }

    /** @param ?bool $download The share's download permission; null for a file of the user's own */
    private function file(?bool $download): File
    {
        $attributes = $this->createMock(IAttributes::class);
        $attributes->method('getAttribute')->willReturn($download);
        $share = $this->createMock(IShare::class);
        $share->method('getAttributes')->willReturn($attributes);
        $storage = $this->createMock(ISharedStorage::class);
        $storage->method('instanceOfStorage')->willReturn($download !== null);
        $storage->method('getShare')->willReturn($share);
        $file = $this->createMock(File::class);
        $file->method('getStorage')->willReturn($storage);

        return $file;
    }

    public function testAViewOnlyUserCannotSave(): void
    {
        $this->access->method('forUser')->willReturn(new NoteAccessResult(false, 'model.stl'));
        $this->settings->expects($this->never())->method('set');

        $response = $this->controller->update(7);

        $this->assertSame(403, $response->getStatus());
        $this->assertSame(['error' => 'This model is view-only for you'], $response->getData());
    }

    public function testAnEditorSaves(): void
    {
        $this->request->method('getParams')->willReturn(['fileId' => '7', 'unit' => 'in']);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true, 'model.stl'));
        $this->settings->expects($this->once())->method('set')->with(7, 'model.stl', ['unit' => 'in'], 'alice')->willReturn(['unit' => 'in', 'up' => null]);

        $response = $this->controller->update(7);

        $this->assertSame(200, $response->getStatus());
        $this->assertSame(['canEdit' => true, 'unit' => 'in', 'up' => null], $response->getData());
    }

    public function testUpdateWithUpOnly(): void
    {
        $this->request->method('getParams')->willReturn(['fileId' => '7', 'up' => '-y']);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true, 'scan.las'));
        $this->settings->expects($this->once())->method('set')->with(7, 'scan.las', ['up' => '-y'], 'alice')->willReturn(['unit' => 'ft', 'up' => '-y']);

        $this->assertSame(['canEdit' => true, 'unit' => 'ft', 'up' => '-y'], $this->controller->update(7)->getData());
    }

    public function testUpdateUpNeedsUpdatePermission(): void
    {
        $this->request->method('getParams')->willReturn(['up' => '+z']);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(false, 'scan.las'));
        $this->settings->expects($this->never())->method('set');

        $this->assertSame(403, $this->controller->update(7)->getStatus());
    }

    public function testAnInvalidUnitIs400(): void
    {
        $this->request->method('getParams')->willReturn(['unit' => 'furlong']);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true, 'model.stl'));
        $this->settings->method('set')->willThrowException(new InvalidFileSettingException('Unknown unit'));

        $response = $this->controller->update(7);

        $this->assertSame(400, $response->getStatus());
        $this->assertSame(['error' => 'Unknown unit'], $response->getData());
    }

    /** Clearing a setting is an explicit `null`; a body with neither field is a mistake. */
    public function testUpdateWithNothingIsRefused(): void
    {
        $this->request->method('getParams')->willReturn(['fileId' => '7']);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true, 'model.stl'));
        $this->settings->expects($this->never())->method('set');

        $response = $this->controller->update(7);

        $this->assertSame(400, $response->getStatus());
        $this->assertSame(['error' => 'Nothing to change'], $response->getData());
    }

    public function testAnExplicitNullClearsTheUnit(): void
    {
        $this->request->method('getParams')->willReturn(['fileId' => '7', 'unit' => null]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true, 'model.stl'));
        $this->settings->expects($this->once())->method('set')->with(7, 'model.stl', ['unit' => null], 'alice')->willReturn(['unit' => null, 'up' => null]);

        $this->assertSame(['canEdit' => true, 'unit' => null, 'up' => null], $this->controller->update(7)->getData());
    }
}

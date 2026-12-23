<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\Exception\UnsupportedFileTypeException;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\PathLocator;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Share\IManager;
use OCP\Share\IShare;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

class ShareFileServiceTest extends TestCase
{
    public function testUnsupportedType(): void
    {
        if (!interface_exists(IManager::class)) {
            $this->markTestSkipped('Share interfaces not available');
        }
        $shareManager = $this->createMock(IManager::class);
        $share = $this->createMock(IShare::class);
        $file = $this->createMock(File::class);
        $file->method('getExtension')->willReturn('txt');
        $share->method('getNode')->willReturn($file);
        // Must be a genuinely public, unexpired share, otherwise the access check
        // rejects it before the file type is ever considered.
        $share->method('getShareType')->willReturn(IShare::TYPE_LINK);
        $share->method('getExpirationDate')->willReturn(null);
        $share->method('getPermissions')->willReturn(Constants::PERMISSION_READ);
        $shareManager->method('getShareByToken')->willReturn($share);
        $support = $this->createMock(ModelFileSupport::class);
        $support->method('isSupported')->willReturn(false);
        $service = new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()));
        $this->expectException(UnsupportedFileTypeException::class);
        $service->getFileFromShare('token', null);
    }

    public function testNotFoundShare(): void
    {
        // Nextcloud 33 narrowed IManager::getShareByToken() to a non-nullable IShare,
        // so PHPUnit refuses to stub a null return there. The production null check
        // stays for the 31/32 range this app still supports; the "no share" path on
        // newer servers is covered by the ShareNotFound tests instead.
        $returnType = (new \ReflectionMethod(IManager::class, 'getShareByToken'))->getReturnType();
        if ($returnType !== null && !$returnType->allowsNull()) {
            $this->markTestSkipped('getShareByToken is non-nullable on this Nextcloud version');
        }

        if (!interface_exists(IManager::class)) {
            $this->markTestSkipped('Share interfaces not available');
        }
        $shareManager = $this->createMock(IManager::class);
        $shareManager->method('getShareByToken')->willReturn(null);
        $support = $this->createMock(ModelFileSupport::class);
        $service = new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()));
        $this->expectException(NotFoundException::class);
        $service->getFileFromShare('missing', null);
    }

    /**
     * The file, its notes, its settings and every texture ask for the model by its id, so
     * walking the shared folder to find it would list the whole tree each time.
     */
    public function testAModelInASharedFolderIsLookedUpByItsId(): void
    {
        $model = $this->modelAt('/alice/files/Shared/deep/down/m.stl');
        $folder = $this->sharedFolder([7 => [$model]]);
        $folder->expects($this->never())->method('getDirectoryListing');

        $this->assertSame($model, $this->serviceSharing($folder)->getFileFromShare('token', 7));
    }

    public function testAnUnknownIdIsNotFoundWithoutListingTheFolder(): void
    {
        $folder = $this->sharedFolder([]);
        $folder->expects($this->never())->method('getDirectoryListing');

        $this->expectException(NotFoundException::class);
        $this->serviceSharing($folder)->getFileFromShare('token', 999999999);
    }

    /** The owner's file, but not one the link shares: its folder's name starts the same */
    public function testAFileBesideTheSharedFolderIsNotFound(): void
    {
        $folder = $this->sharedFolder([7 => [$this->modelAt('/alice/files/Shared-private/m.stl')]]);

        $this->expectException(NotFoundException::class);
        $this->serviceSharing($folder)->getFileFromShare('token', 7);
    }

    private function modelAt(string $path): File
    {
        $file = $this->createMock(File::class);
        $file->method('getPath')->willReturn($path);
        $file->method('getExtension')->willReturn(pathinfo($path, PATHINFO_EXTENSION));

        return $file;
    }

    /** @param array<int, list<File>> $byId */
    private function sharedFolder(array $byId): Folder&MockObject
    {
        $folder = $this->createMock(Folder::class);
        $folder->method('getById')->willReturnCallback(static fn (int $id): array => $byId[$id] ?? []);
        $folder->method('getRelativePath')->willReturnCallback(
            static fn (string $path): ?string => str_starts_with($path, '/alice/files/Shared/') ? substr($path, strlen('/alice/files/Shared')) : null
        );

        return $folder;
    }

    private function serviceSharing(Node $node): ShareFileService
    {
        $share = $this->createMock(IShare::class);
        $share->method('getNode')->willReturn($node);
        $share->method('getShareType')->willReturn(IShare::TYPE_LINK);
        $share->method('getPermissions')->willReturn(Constants::PERMISSION_READ);
        $shareManager = $this->createMock(IManager::class);
        $shareManager->method('getShareByToken')->willReturn($share);
        $support = $this->createMock(ModelFileSupport::class);
        $support->method('isSupported')->willReturn(true);

        return new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()));
    }
}

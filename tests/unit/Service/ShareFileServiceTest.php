<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\CompanionAudience;
use OCA\ThreeDViewer\Service\Exception\UnsupportedFileTypeException;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\NoteAccess;
use OCA\ThreeDViewer\Service\PathLocator;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\Files\Mount\IMountPoint;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Files\Storage\IStorage;
use OCP\Share\IManager;
use OCP\Share\IShare;
use PHPUnit\Framework\Attributes\DataProvider;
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
        $service = new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()), $this->createMock(CompanionAudience::class), $this->createMock(NoteAccess::class));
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
        $service = new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()), $this->createMock(CompanionAudience::class), $this->createMock(NoteAccess::class));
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

    /**
     * A model shared on its own, as a link to it finds it: where the link's maker has it.
     *
     * @return array<string, array{0: string, 1: int, 2: bool, 3: string, 4: string, 5: bool}>
     *         who made the link, its permissions, whether the file alone can be edited, where
     *         that person has the model, its path in its mount, and whether the texture is served
     */
    public static function linksToAModelAlone(): array
    {
        $read = Constants::PERMISSION_READ;

        return [
            'by its owner' => ['alice', $read, false, 'alice', 'files/a.gltf', true],
            'by its owner, while someone can edit the model alone' => ['alice', $read, true, 'alice', 'files/a.gltf', false],
            'by its owner, for editing' => ['alice', $read | Constants::PERMISSION_UPDATE, false, 'alice', 'files/a.gltf', false],
            'by someone who has its folder' => ['bob', $read, false, 'bob', 'a.gltf', true],
            'by someone who has it alone' => ['bob', $read, false, 'bob', '', false],
            'by someone who has it no more' => ['bob', $read, false, 'carol', 'a.gltf', false],
            'by an owner who has it from another server, alone' => ['alice', $read, false, 'alice', '', false],
        ];
    }

    #[DataProvider('linksToAModelAlone')]
    public function testAModelAloneServesTheFilesItNamesOnlyFromWhoSeesThem(string $sharedBy, int $permissions, bool $editedAlone, string $holder, string $internalPath, bool $served): void
    {
        $picture = $this->createMock(File::class);
        $picture->method('getExtension')->willReturn('png');
        $picture->method('getName')->willReturn('wood.png');
        $storage = $this->createMock(IStorage::class);
        $mount = $this->createMock(IMountPoint::class);
        $picture->method('getStorage')->willReturn($storage);
        $picture->method('getMountPoint')->willReturn($mount);
        $folder = $this->createMock(Folder::class);
        $folder->method('get')->willReturn($picture);
        $places = [];
        foreach (['alice', 'bob'] as $uid) {
            $model = $this->modelAt("/$uid/files/a.gltf");
            $model->method('getId')->willReturn(7);
            $model->method('getInternalPath')->willReturn($uid === $holder ? $internalPath : 'files/a.gltf');
            $model->method('getParent')->willReturn($folder);
            $model->method('getSize')->willReturn(60);
            $model->method('getStorage')->willReturn($storage);
            $model->method('getMountPoint')->willReturn($mount);
            $model->method('fopen')->willReturnCallback(static function () {
                $stream = fopen('php://memory', 'r+b');
                fwrite($stream, '{"images":[{"uri":"wood.png"}]}');
                rewind($stream);

                return $stream;
            });
            $places[$uid] = $model;
        }
        $home = $this->createMock(IUserFolder::class);
        $home->method('getById')->with(7)->willReturn($holder === 'bob' ? [$places['bob']] : []);
        $root = $this->createMock(IRootFolder::class);
        $root->method('getUserFolder')->with('bob')->willReturn($home);
        $audience = $this->createMock(CompanionAudience::class);
        $audience->method('isEditedAlone')->willReturn($editedAlone);
        $share = $this->createMock(IShare::class);
        $share->method('getNode')->willReturn($places['alice']);
        $share->method('getShareType')->willReturn(IShare::TYPE_LINK);
        $share->method('getPermissions')->willReturn($permissions);
        $share->method('getShareOwner')->willReturn('alice');
        $share->method('getSharedBy')->willReturn($sharedBy);
        $shareManager = $this->createMock(IManager::class);
        $shareManager->method('getShareByToken')->willReturn($share);
        $support = $this->createMock(ModelFileSupport::class);
        $support->method('isSupported')->willReturn(true);
        $service = new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()), $audience, new NoteAccess($root));

        if (!$served) {
            $this->expectException(NotFoundException::class);
        }
        $this->assertSame($picture, $service->getDependencyFromShare('token', 7, 'wood.png'));
    }

    private function modelAt(string $path): File&MockObject
    {
        $file = $this->createMock(File::class);
        $file->method('getPath')->willReturn($path);
        $file->method('getName')->willReturn(basename($path));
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

        return new ShareFileService($shareManager, $support, new ModelDependencyResolver(new PathLocator()), $this->createMock(CompanionAudience::class), $this->createMock(NoteAccess::class));
    }
}

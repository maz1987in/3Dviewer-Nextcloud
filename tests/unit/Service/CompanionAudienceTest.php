<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\CompanionAudience;
use OCA\ThreeDViewer\Service\CompanionReach;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\Mount\IMountManager;
use OCP\Files\Mount\IMountPoint;
use OCP\Files\Storage\IStorage;
use OCP\IUser;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class CompanionAudienceTest extends TestCase
{
    private const ALONE = ['users' => ['alice'], 'remote' => false, 'public' => false, 'mail' => []];

    /**
     * @param array<string, mixed> $setup `extension`, `folder` (its path), `internalPath`,
     *     `editedAlone` (permissions of a share of the file itself), `otherMounts`,
     *     `home` (whether the folder is the owner's own), `audience` (who sees the folder)
     */
    #[DataProvider('models')]
    public function testWhichCompanionsMayShow(array $setup, CompanionReach $expected): void
    {
        $setup += ['extension' => 'obj', 'folder' => '/alice/files/Parts', 'internalPath' => 'files/Parts/a.obj', 'editedAlone' => 0, 'otherMounts' => false, 'home' => true, 'audience' => self::ALONE];
        $shares = $this->createMock(ShareManager::class);
        $shares->method('getSharesInFolder')->with('alice', $this->anything(), true)->willReturn([
            7 => [$this->share(Constants::PERMISSION_READ), $this->share($setup['editedAlone'])],
            8 => [$this->share(Constants::PERMISSION_ALL)],
        ]);
        $shares->method('getAccessList')->willReturn($setup['audience']);
        $mounts = $this->createMock(IMountManager::class);
        $mounts->method('findIn')->with($setup['folder'])->willReturn($setup['otherMounts'] ? [$this->createMock(IMountPoint::class)] : []);
        $storage = $this->createMock(IStorage::class);
        $storage->method('instanceOfStorage')->willReturn($setup['home']);
        $folder = $this->folder($setup['folder'], $storage);

        $model = $this->model(7, $folder, $setup['extension'], $setup['internalPath']);

        $this->assertSame($expected, (new CompanionAudience($shares, $mounts))->reach([$model]));
    }

    /** @return array<string, array{array<string, mixed>, CompanionReach}> */
    public static function models(): array
    {
        $edit = Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE;
        $shared = ['users' => ['alice', 'bob']] + self::ALONE;

        return [
            'a model of the user\'s own' => [[], CompanionReach::Folder],
            'a format that names no files' => [['extension' => 'stl', 'internalPath' => ''], CompanionReach::Any],
            'received on its own' => [['internalPath' => ''], CompanionReach::None],
            'shared on its own to be edited' => [['editedAlone' => $edit], CompanionReach::None],
            'shared on its own to be seen' => [['editedAlone' => Constants::PERMISSION_READ], CompanionReach::Folder],
            'in a received folder' => [['home' => false], CompanionReach::Folder],
            'in a received folder that holds another mount' => [['home' => false, 'otherMounts' => true], CompanionReach::None],
            'in a shared folder that holds another mount' => [['otherMounts' => true, 'audience' => $shared], CompanionReach::None],
            'in a folder with a link that holds another mount' => [['otherMounts' => true, 'audience' => ['public' => true] + self::ALONE], CompanionReach::None],
            'in a folder of unknown audience that holds another mount' => [['otherMounts' => true, 'audience' => []], CompanionReach::None],
            'in the user\'s own folder that holds another mount' => [['otherMounts' => true], CompanionReach::Any],
            'at the root of the user\'s files, among received shares' => [['folder' => '/alice/files', 'otherMounts' => true, 'audience' => $shared], CompanionReach::Any],
            'a design of the user\'s own' => [['extension' => 'scad'], CompanionReach::Any],
            'a design in a shared folder' => [['extension' => 'scad', 'audience' => $shared], CompanionReach::Folder],
            'a design in a received folder' => [['extension' => 'SCAD', 'home' => false], CompanionReach::Folder],
            'a design in a shared folder that holds another mount' => [['extension' => 'scad', 'audience' => $shared, 'otherMounts' => true], CompanionReach::None],
        ];
    }

    /** The Files list asks about up to 200 models at once. */
    public function testTheSharesAreLookedUpOnceForEachFolder(): void
    {
        $shares = $this->createMock(ShareManager::class);
        $shares->expects($this->exactly(2))->method('getSharesInFolder')->willReturn([]);
        $audience = new CompanionAudience($shares, $this->createMock(IMountManager::class));
        $one = $this->folder('/alice/files/One');
        $two = $this->folder('/alice/files/Two');

        $reaches = $audience->reaches([
            1 => [$this->model(1, $one)],
            2 => [$this->model(2, $one)],
            3 => [$this->model(3, $two)],
            4 => [$this->model(4, $this->folder('/alice/files/Three'), 'glb')],
        ]);

        $this->assertSame([1 => 'folder', 2 => 'folder', 3 => 'folder', 4 => 'any'], array_map(static fn (CompanionReach $reach): string => $reach->value, $reaches));
    }

    /** It may be opened there, beside files of the user's own. */
    public function testAModelAlsoReceivedOnItsOwnShowsNone(): void
    {
        $audience = new CompanionAudience($this->createMock(ShareManager::class), $this->createMock(IMountManager::class));
        $folder = $this->folder('/bob/files/Parts');

        $this->assertSame(CompanionReach::None, $audience->reach([$this->model(7, $folder), $this->model(7, $this->folder('/bob/files'), 'obj', '')]));
        $this->assertSame(CompanionReach::None, $audience->reach([]));
    }

    private function share(int $permissions): IShare
    {
        $share = $this->createMock(IShare::class);
        $share->method('getPermissions')->willReturn($permissions);

        return $share;
    }

    private function folder(string $path, ?IStorage $storage = null): Folder
    {
        $folder = $this->createMock(Folder::class);
        $folder->method('getPath')->willReturn($path);
        $folder->method('getOwner')->willReturn($this->alice());
        $folder->method('getStorage')->willReturn($storage ?? $this->createMock(IStorage::class));

        return $folder;
    }

    private function model(int $id, Folder $folder, string $extension = 'obj', string $internalPath = 'files/a'): File
    {
        $file = $this->createMock(File::class);
        $file->method('getId')->willReturn($id);
        $file->method('getExtension')->willReturn($extension);
        $file->method('getInternalPath')->willReturn($internalPath);
        $file->method('getParent')->willReturn($folder);
        $file->method('getParentId')->willReturn(crc32($folder->getPath()));
        $file->method('getOwner')->willReturn($this->alice());

        return $file;
    }

    private function alice(): IUser
    {
        $alice = $this->createMock(IUser::class);
        $alice->method('getUID')->willReturn('alice');

        return $alice;
    }
}

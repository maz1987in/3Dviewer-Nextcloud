<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Db\FileIndex;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\FileIndexMarks;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IUserSession;
use OCP\Lock\LockedException;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class FileIndexServiceTest extends TestCase
{
    /** @var FileIndexMapper&MockObject */
    private $fileIndexMapper;
    /** @var IRootFolder&MockObject */
    private $rootFolder;
    /** @var IUserSession&MockObject */
    private $userSession;
    /** @var ModelFileSupport&MockObject */
    private $modelFileSupport;
    /** @var ICacheFactory&MockObject */
    private $cacheFactory;
    /** @var LoggerInterface&MockObject */
    private $logger;
    /** @var Folder&MockObject */
    private $userFolder;

    protected function setUp(): void
    {
        parent::setUp();
        $this->fileIndexMapper = $this->createMock(FileIndexMapper::class);
        $this->rootFolder = $this->createMock(IRootFolder::class);
        $this->userSession = $this->createMock(IUserSession::class);
        $this->modelFileSupport = $this->createMock(ModelFileSupport::class);
        $this->cacheFactory = $this->createMock(ICacheFactory::class);
        $this->cacheFactory->method('createDistributed')->willReturn($this->createMock(ICache::class));
        $this->logger = $this->createMock(LoggerInterface::class);
        $this->userFolder = $this->createMock(IUserFolder::class);

        $this->rootFolder->method('getUserFolder')
            ->with('testuser')
            ->willReturn($this->userFolder);
    }

    public function testIndexFileSkipsUnsupportedFormats(): void
    {
        $file = $this->createMock(File::class);
        $file->method('getExtension')->willReturn('txt');

        $this->modelFileSupport->method('isSupported')
            ->with('txt')
            ->willReturn(false);

        $this->fileIndexMapper->expects($this->never())
            ->method('insert');
        $this->fileIndexMapper->expects($this->never())
            ->method('update');

        $service = new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->createMock(FileIndexMarks::class),
        );

        $service->indexFile($file, 'testuser');
    }

    public function testIndexFileInsertsNewFile(): void
    {
        $fileId = 123;
        $userId = 'testuser';
        $fileName = 'model.obj';
        $filePath = '/testuser/models/model.obj';
        $fileSize = 1024;
        $mtime = 1609459200; // 2021-01-01 00:00:00

        $file = $this->createMock(File::class);
        $file->method('getId')->willReturn($fileId);
        $file->method('getExtension')->willReturn('obj');
        $file->method('getName')->willReturn($fileName);
        $file->method('getPath')->willReturn($filePath);
        $file->method('getSize')->willReturn($fileSize);
        $file->method('getMTime')->willReturn($mtime);

        $this->modelFileSupport->method('isSupported')
            ->with('obj')
            ->willReturn(true);

        $this->userFolder->method('getPath')->willReturn('/testuser');

        $this->fileIndexMapper->method('getByFileId')
            ->with($fileId, $userId)
            ->willReturn(null);

        $this->fileIndexMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(function (FileIndex $index) use ($fileId, $userId, $fileName) {
                return $index->getFileId() === $fileId
                    && $index->getUserId() === $userId
                    && $index->getName() === $fileName
                    && $index->getExtension() === 'obj'
                    && $index->getYear() === 2021
                    && $index->getMonth() === 1;
            }));

        $service = new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->createMock(FileIndexMarks::class),
        );

        $service->indexFile($file, $userId);
    }

    public function testIndexFileUpdatesExistingFile(): void
    {
        $fileId = 123;
        $userId = 'testuser';
        $existingIndex = new FileIndex();
        $existingIndex->setFileId($fileId);
        $existingIndex->setUserId($userId);

        $file = $this->createMock(File::class);
        $file->method('getId')->willReturn($fileId);
        $file->method('getExtension')->willReturn('obj');
        $file->method('getName')->willReturn('model.obj');
        $file->method('getPath')->willReturn('/testuser/models/model.obj');
        $file->method('getSize')->willReturn(2048);
        $file->method('getMTime')->willReturn(1609459200);

        $this->modelFileSupport->method('isSupported')
            ->with('obj')
            ->willReturn(true);

        $this->userFolder->method('getPath')->willReturn('/testuser');

        $this->fileIndexMapper->method('getByFileId')
            ->with($fileId, $userId)
            ->willReturn($existingIndex);

        $this->fileIndexMapper->expects($this->once())
            ->method('update')
            ->with($this->callback(function (FileIndex $index) use ($fileId) {
                return $index->getFileId() === $fileId;
            }));

        $service = new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->createMock(FileIndexMarks::class),
        );

        $service->indexFile($file, $userId);
    }

    public function testIndexFileExtractsFolderPath(): void
    {
        $file = $this->createMock(File::class);
        $file->method('getId')->willReturn(123);
        $file->method('getExtension')->willReturn('obj');
        $file->method('getName')->willReturn('model.obj');
        $file->method('getPath')->willReturn('/testuser/folder/subfolder/model.obj');
        $file->method('getSize')->willReturn(1024);
        $file->method('getMTime')->willReturn(1609459200);

        $this->modelFileSupport->method('isSupported')->willReturn(true);
        $this->userFolder->method('getPath')->willReturn('/testuser');
        $this->fileIndexMapper->method('getByFileId')->willReturn(null);

        $this->fileIndexMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(function (FileIndex $index) {
                return $index->getFolderPath() === 'folder/subfolder'
                    && $index->getPath() === 'folder/subfolder/model.obj';
            }));

        $service = new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->createMock(FileIndexMarks::class),
        );

        $service->indexFile($file, 'testuser');
    }

    public function testRemoveFileDeletesFromIndex(): void
    {
        $fileId = 123;
        $userId = 'testuser';

        $this->fileIndexMapper->expects($this->once())
            ->method('deleteByFileId')
            ->with($fileId, $userId);

        $service = new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->createMock(FileIndexMarks::class),
        );

        $service->removeFile($fileId, $userId);
    }

    public function testReindexUserIndexesEveryModel(): void
    {
        $userId = 'testuser';

        // Mock folder structure - need to mock Folder interface properly
        $file1 = $this->createMock(File::class);
        $file1->method('getId')->willReturn(1);
        $file1->method('getExtension')->willReturn('obj');
        $file1->method('getName')->willReturn('file1.obj');
        $file1->method('getPath')->willReturn('/testuser/file1.obj');
        $file1->method('getSize')->willReturn(1024);
        $file1->method('getMTime')->willReturn(1609459200);

        $file2 = $this->createMock(File::class);
        $file2->method('getId')->willReturn(2);
        $file2->method('getExtension')->willReturn('stl');
        $file2->method('getName')->willReturn('file2.stl');
        $file2->method('getPath')->willReturn('/testuser/file2.stl');
        $file2->method('getSize')->willReturn(2048);
        $file2->method('getMTime')->willReturn(1609459200);

        // Mock userFolder as Folder interface
        // The folder name must not start with '.' to avoid being skipped
        // Empty string is fine - it won't match the skip condition
        $userFolder = $this->createMock(IUserFolder::class);
        $userFolder->method('getDirectoryListing')->willReturn([$file1, $file2]);
        $userFolder->method('getPath')->willReturn('/testuser');
        $userFolder->method('getName')->willReturn(''); // Empty name won't be skipped
        $userFolder->method('nodeExists')->with('.no3d')->willReturn(false);

        // Reset rootFolder mock to use the new userFolder
        $this->rootFolder = $this->createMock(IRootFolder::class);
        $this->rootFolder->method('getUserFolder')
            ->with($userId)
            ->willReturn($userFolder);

        $this->modelFileSupport->method('isSupported')
            ->willReturnCallback(function ($ext) {
                return in_array($ext, ['obj', 'stl']);
            });

        $this->fileIndexMapper->method('getByFileId')->willReturn(null);
        $this->fileIndexMapper->expects($this->exactly(2))->method('insert');

        $service = new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->createMock(FileIndexMarks::class),
        );

        $service->reindexUser($userId);
    }

    /** What a re-index does to a user's list: everything it wrote or removed, by path */
    private array $written = [];
    private array $removed = [];
    /** @var (FileIndexMarks&MockObject)|null */
    private ?FileIndexMarks $marks = null;

    /**
     * Re-index a home.
     *
     * @param array<string, mixed> $home Name => size of a model, contents of a folder, or
     *                                   an exception reading the folder throws
     * @param array<string, int> $listed Path => size of the models in the index before
     */
    private function reindex(array $home, array $listed): void
    {
        $rows = [];
        foreach ($listed as $path => $size) {
            $folder = dirname($path) === '.' ? '' : dirname($path);
            $rows[] = FileIndex::fromRow([
                'id' => count($rows) + 1, 'file_id' => crc32($path), 'user_id' => 'testuser', 'name' => basename($path),
                'path' => $path, 'folder_path' => $folder, 'folder_path_hash' => hash('sha256', $folder), 'extension' => 'stl',
                'mtime' => 1609459200, 'size' => $size, 'year' => 2021, 'month' => 1, 'indexed_at' => 1609459200,
            ]);
        }
        $this->fileIndexMapper->method('getFilesByUser')->willReturn($rows);
        $this->fileIndexMapper->method('getByFileId')->willReturn(null);
        $write = function (FileIndex $row): FileIndex {
            $this->written[] = $row->getPath();

            return $row;
        };
        $this->fileIndexMapper->method('insert')->willReturnCallback($write);
        $this->fileIndexMapper->method('update')->willReturnCallback($write);
        $this->fileIndexMapper->method('deleteStale')->willReturnCallback(function (array $rows): int {
            $this->removed = array_map(static fn (FileIndex $row): string => $row->getPath(), $rows);

            return count($rows);
        });
        // The list must never be emptied first: a run that stops half way would leave it so
        $this->fileIndexMapper->expects($this->never())->method('deleteByUser');
        $this->rootFolder = $this->createMock(IRootFolder::class);
        $this->rootFolder->method('getUserFolder')->willReturn($this->folder('/testuser/files', $home, IUserFolder::class));
        $this->modelFileSupport->method('isSupported')->willReturnCallback(static fn (string $ext): bool => $ext === 'stl');

        (new FileIndexService(
            $this->fileIndexMapper,
            $this->rootFolder,
            $this->userSession,
            $this->modelFileSupport,
            $this->cacheFactory,
            $this->logger,
            $this->createMock(\OCP\IAppConfig::class),
            $this->createMock(\OCP\BackgroundJob\IJobList::class),
            $this->marks ?? $this->createMock(FileIndexMarks::class),
        ))->reindexUser('testuser');
    }

    /** @param class-string<Folder> $type */
    private function folder(string $path, array $contents, string $type = Folder::class): Folder
    {
        $folder = $this->createMock($type);
        $folder->method('getPath')->willReturn($path);
        $folder->method('getName')->willReturn(basename($path));
        $folder->method('nodeExists')->willReturn(false);
        $nodes = [];
        foreach ($contents as $name => $content) {
            if (is_array($content)) {
                $nodes[] = $this->folder("$path/$name", $content);
            } elseif ($content instanceof \Throwable) {
                $broken = $this->createMock(Folder::class);
                $broken->method('getPath')->willReturn("$path/$name");
                $broken->method('getName')->willReturn($name);
                $broken->method('getDirectoryListing')->willThrowException($content);
                $nodes[] = $broken;
            } else {
                $file = $this->createMock(File::class);
                $file->method('getPath')->willReturn("$path/$name");
                $file->method('getName')->willReturn($name);
                $file->method('getExtension')->willReturn('stl');
                $file->method('getId')->willReturn(crc32(substr("$path/$name", strlen('/testuser/files/'))));
                $file->method('getSize')->willReturn($content);
                $file->method('getMTime')->willReturn(1609459200);
                $nodes[] = $file;
            }
        }
        $folder->method('getDirectoryListing')->willReturn($nodes);

        return $folder;
    }

    public function testAReindexRemovesOnlyWhatIsGone(): void
    {
        $this->reindex(['lib' => ['same.stl' => 5, 'new.stl' => 5]], ['lib/same.stl' => 5, 'lib/gone.stl' => 5, 'old/gone.stl' => 5]);

        $this->assertSame(['lib/new.stl'], $this->written);
        $this->assertSame(['lib/gone.stl', 'old/gone.stl'], $this->removed);
    }

    public function testAReindexUpdatesAModelThatChanged(): void
    {
        $this->reindex(['part.stl' => 9], ['part.stl' => 5]);

        $this->assertSame(['part.stl'], $this->written);
        $this->assertSame([], $this->removed);
    }

    /** A storage that is down, say: its models are still there, and come back with it. */
    public function testAReindexKeepsTheModelsOfAFolderItCannotRead(): void
    {
        $this->reindex(
            ['nas' => ['down' => new LockedException('nas/down')], 'lib' => []],
            ['nas/down/a.stl' => 5, 'nas/down/deep/b.stl' => 5, 'nas/downtown/c.stl' => 5, 'lib/gone.stl' => 5],
        );

        $this->assertSame(['nas/downtown/c.stl', 'lib/gone.stl'], $this->removed);
    }

    /** Otherwise the next refresh would pass over it, and the home with it. */
    public function testAFolderThatCouldNotBeReadIsNotMarkedAsLookedThrough(): void
    {
        $this->marks = $this->createMock(FileIndexMarks::class);
        $this->marks->method('of')->willReturnCallback(static fn (Folder $folder): string => 'mark of ' . $folder->getName());
        $this->marks->expects($this->once())->method('save')->with('testuser', '', ['mark of lib']);

        $this->reindex(['nas' => ['down' => new LockedException('nas/down')], 'lib' => []], []);
    }
}

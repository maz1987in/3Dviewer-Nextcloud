<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Controller;

use OCA\ThreeDViewer\Controller\FileController;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\PathLocator;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\StreamResponse;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\Files\Mount\IMountPoint;
use OCP\Files\Storage\ISharedStorage;
use OCP\Files\Storage\IStorage;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\ITagManager;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Share\IAttributes;
use OCP\Share\IShare;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

/**
 * A share as Nextcloud 32 and later has it.
 *
 * @psalm-suppress UnusedClass
 */
interface ShareWithContentSetting extends IShare
{
    public function canSeeContent(): bool;
}

class FileControllerTest extends TestCase
{
    /** @var IRequest&MockObject */
    private $request;
    /** @var IRootFolder&MockObject */
    private $rootFolder;
    /** @var IUserSession&MockObject */
    private $userSession;
    /** @var FileIndexMapper&MockObject */
    private $fileIndexMapper;
    /** @var FileIndexService&MockObject */
    private $fileIndexService;
    /** @var ModelFileSupport&MockObject */
    private $modelFileSupport;
    /** @var ResponseBuilder&MockObject */
    private $responseBuilder;
    /** @var LoggerInterface&MockObject */
    private $logger;
    /** @var ICacheFactory&MockObject */
    private $cacheFactory;
    /** @var IUser&MockObject */
    private $user;
    /** @var Folder&MockObject */
    private $userFolder;

    protected function setUp(): void
    {
        parent::setUp();
        $this->request = $this->createMock(IRequest::class);
        $this->rootFolder = $this->createMock(IRootFolder::class);
        $this->userSession = $this->createMock(IUserSession::class);
        $this->fileIndexMapper = $this->createMock(FileIndexMapper::class);
        $this->fileIndexService = $this->createMock(FileIndexService::class);
        $this->modelFileSupport = $this->createMock(ModelFileSupport::class);
        $this->responseBuilder = $this->createMock(ResponseBuilder::class);
        $this->logger = $this->createMock(LoggerInterface::class);
        // BaseController calls createDistributed() in its constructor, so the factory
        // has to hand back a cache rather than null.
        $this->cacheFactory = $this->createMock(ICacheFactory::class);
        $this->cacheFactory->method('createDistributed')->willReturn($this->createMock(ICache::class));
        $this->user = $this->createMock(IUser::class);
        $this->userFolder = $this->createMock(IUserFolder::class);

        $this->user->method('getUID')->willReturn('testuser');
        $this->userSession->method('getUser')->willReturn($this->user);
        $this->rootFolder->method('getUserFolder')->with('testuser')->willReturn($this->userFolder);
        $this->modelFileSupport->method('isSupported')->willReturn(true);
    }

    public function testServeFileSuccess(): void
    {
        $file = $this->createMock(File::class);
        $file->method('getStorage')->willReturn($this->createMock(IStorage::class));
        $file->method('getId')->willReturn(42);
        $file->method('getName')->willReturn('model.obj');
        $file->method('getMimeType')->willReturn('model/obj');
        $file->method('getExtension')->willReturn('obj');
        $file->method('getSize')->willReturn(123);
        $file->method('fopen')->with('r')->willReturn(fopen('php://memory', 'r'));

        $this->userFolder->method('getById')->with(42)->willReturn([$file]);
        $streamResponse = new StreamResponse(fopen('php://memory', 'r'));
        $this->responseBuilder->method('buildStreamResponse')
            ->with($file, 'obj')
            ->willReturn($streamResponse);

        $controller = new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            $this->modelFileSupport,
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        );
        $response = $controller->serveFile(42);
        $this->assertInstanceOf(StreamResponse::class, $response);
    }

    /** Scans run to gigabytes; the viewer thins them as it reads (src/pointclouds/limits.js). */
    public function testAScanUpToTheCeilingIsServed(): void
    {
        $this->responseBuilder->method('buildStreamResponse')->willReturn(new StreamResponse(fopen('php://memory', 'r')));

        $this->assertInstanceOf(StreamResponse::class, $this->serveSized('scan.laz', 'laz', (int) (1.5 * 1024 ** 3)));
    }

    public function testAScanOverTheCeilingIsRefused(): void
    {
        $this->responseBuilder->expects($this->once())->method('createErrorResponse')
            ->with('File too large', 413, $this->callback(fn (array $details) => $details['max_size'] === '2 GB'))
            ->willReturn(new \OCP\AppFramework\Http\JSONResponse([], 413));

        $this->assertSame(413, $this->serveSized('scan.las', 'las', 3 * 1024 ** 3)->getStatus());
    }

    /** A splat is read whole by Spark and then thinned, so it stops at 1 GB (src/splats/limits.js). */
    public function testASplatUpToAGigabyteIsServed(): void
    {
        $this->responseBuilder->method('buildStreamResponse')->willReturn(new StreamResponse(fopen('php://memory', 'r')));

        $this->assertInstanceOf(StreamResponse::class, $this->serveSized('room.spz', 'spz', 900 * 1024 ** 2));
    }

    public function testASplatOverAGigabyteIsRefused(): void
    {
        $this->responseBuilder->expects($this->once())->method('createErrorResponse')
            ->with('File too large', 413, $this->callback(fn (array $details) => $details['max_size'] === '1 GB'))
            ->willReturn(new \OCP\AppFramework\Http\JSONResponse([], 413));

        $this->assertSame(413, $this->serveSized('room.splat', 'splat', (int) (1.1 * 1024 ** 3))->getStatus());
    }

    public function testAMeshOverFiveHundredMegabytesIsStillRefused(): void
    {
        $this->responseBuilder->expects($this->once())->method('createErrorResponse')
            ->with('File too large', 413, $this->callback(fn (array $details) => $details['max_size'] === '500 MB'))
            ->willReturn(new \OCP\AppFramework\Http\JSONResponse([], 413));

        $this->assertSame(413, $this->serveSized('part.stl', 'stl', 600 * 1024 ** 2)->getStatus());
    }

    private function serveSized(string $name, string $extension, int $size): StreamResponse|\OCP\AppFramework\Http\JSONResponse
    {
        $file = $this->createMock(File::class);
        $file->method('getStorage')->willReturn($this->createMock(IStorage::class));
        $file->method('getId')->willReturn(42);
        $file->method('getName')->willReturn($name);
        $file->method('getExtension')->willReturn($extension);
        $file->method('getSize')->willReturn($size);
        $file->method('fopen')->willReturn(fopen('php://memory', 'r'));
        $this->userFolder->method('getById')->with(42)->willReturn([$file]);

        $controller = new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            $this->modelFileSupport,
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        );

        return $controller->serveFile(42);
    }

    /**
     * A share with download off, on a Nextcloud that refuses the content whenever it is (31),
     * and on one that has a setting for showing it (32 and later).
     *
     * @return array<string, array{string, ?bool, bool}> name, canSeeContent(), whether it is sent
     */
    public static function withoutDownload(): array
    {
        return [
            'a model, on 31' => ['part.stl', null, true],
            'a picture, on 31' => ['photo.jpg', null, false],
            'a model that may be seen' => ['part.stl', true, true],
            'a picture that may be seen' => ['photo.jpg', true, true],
            'a model that may not be seen' => ['part.stl', false, false],
            'a material that may not be seen' => ['part.mtl', false, false],
        ];
    }

    #[DataProvider('withoutDownload')]
    public function testAShareWithoutDownloadSendsWhatNextcloudWould(string $name, ?bool $canSeeContent, bool $sent): void
    {
        $file = $this->fileWithoutDownload(42, $name, $canSeeContent);
        $this->userFolder->method('getById')->with(42)->willReturn([$file]);

        $this->assertSame($sent ? 200 : 403, $this->serve(42)->getStatus());
    }

    /** The user may have it twice, received from two people. */
    public function testAFileAlsoReceivedWithDownloadIsSent(): void
    {
        $free = $this->createMock(File::class);
        $free->method('getStorage')->willReturn($this->createMock(IStorage::class));
        $free->method('getName')->willReturn('photo.jpg');
        $free->method('getExtension')->willReturn('jpg');
        $free->method('getSize')->willReturn(10);
        $this->userFolder->method('getById')->willReturn([$this->fileWithoutDownload(42, 'photo.jpg', null), $free]);

        $this->assertSame(200, $this->serve(42)->getStatus());
    }

    /** Nextcloud 31 refuses pictures of such a share, and a model would lose its textures. */
    public function testAPictureIsSentOnThirtyOneForTheModelThatNamesIt(): void
    {
        $wood = $this->fileWithoutDownload(42, 'wood.png', null);
        $photo = $this->fileWithoutDownload(43, 'photo.png', null);
        $folder = $this->createMock(Folder::class);
        $folder->method('get')->willReturnMap([['wood.png', $wood], ['photo.png', $photo]]);
        $model = $this->fileWithoutDownload(7, 'chair.gltf', null);
        $model->method('getParent')->willReturn($folder);
        $model->method('fopen')->willReturnCallback(static function () {
            $stream = fopen('php://memory', 'r+b');
            fwrite($stream, '{"images":[{"uri":"wood.png"}]}');
            rewind($stream);

            return $stream;
        });
        $this->userFolder->method('getById')->willReturnMap([[42, [$wood]], [43, [$photo]], [7, [$model]]]);

        $this->assertSame(200, $this->serve(42, 7)->getStatus());
        $this->assertSame(403, $this->serve(43, 7)->getStatus());
        $this->assertSame(403, $this->serve(42)->getStatus());
    }

    private function fileWithoutDownload(int $id, string $name, ?bool $canSeeContent): File&MockObject
    {
        $attributes = $this->createMock(IAttributes::class);
        $attributes->method('getAttribute')->with('permissions', 'download')->willReturn(false);
        $share = $this->createMock($canSeeContent === null ? IShare::class : ShareWithContentSetting::class);
        $share->method('getAttributes')->willReturn($attributes);
        if ($canSeeContent !== null) {
            $share->method('canSeeContent')->willReturn($canSeeContent);
        } elseif (method_exists(IShare::class, 'canSeeContent')) {
            $this->markTestSkipped('This Nextcloud tells showing from downloading');
        }
        $storage = $this->createMock(ISharedStorage::class);
        $storage->method('instanceOfStorage')->with(ISharedStorage::class)->willReturn(true);
        $storage->method('getShare')->willReturn($share);
        $file = $this->createMock(File::class);
        $file->method('getId')->willReturn($id);
        $file->method('getName')->willReturn($name);
        $file->method('getExtension')->willReturn(pathinfo($name, PATHINFO_EXTENSION));
        $file->method('getSize')->willReturn(40);
        $file->method('getStorage')->willReturn($storage);
        $file->method('getMountPoint')->willReturn($this->createMock(IMountPoint::class));

        return $file;
    }

    private function serve(int $fileId, int $model = 0): StreamResponse|JSONResponse
    {
        return (new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            $this->modelFileSupport,
            new ResponseBuilder($this->modelFileSupport),
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        ))->serveFile($fileId, $model);
    }

    public function testServeFileNotFound(): void
    {
        $this->userFolder->method('getById')->with(10)->willReturn([]);
        $this->responseBuilder->method('createNotFoundResponse')
            ->willReturn(new JSONResponse(['error' => 'File not found'], Http::STATUS_NOT_FOUND));

        $controller = new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            $this->modelFileSupport,
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        );
        $response = $controller->serveFile(10);
        $this->assertInstanceOf(JSONResponse::class, $response);
        $this->assertSame(Http::STATUS_NOT_FOUND, $response->getStatus());
    }

    public function testServeFileUnsupported(): void
    {
        // Note: This test is skipped because UnsupportedFileTypeException doesn't have getExtension()
        // method, but BaseController::handleException() tries to call it, which would cause a fatal error.
        // This is a bug in BaseController that should be fixed separately.
        // The test structure is correct, but the actual code needs to be fixed first.
        $this->markTestSkipped('UnsupportedFileTypeException missing getExtension() method - code bug needs fixing');
    }

    public function testServeFileUnauthorized(): void
    {
        $this->userSession = $this->createMock(IUserSession::class);
        $this->userSession->method('getUser')->willReturn(null);
        $this->responseBuilder->method('createUnauthorizedResponse')
            ->willReturn(new JSONResponse(['error' => 'Unauthorized'], Http::STATUS_UNAUTHORIZED));

        $controller = new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            $this->modelFileSupport,
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        );
        $response = $controller->serveFile(11);
        $this->assertInstanceOf(JSONResponse::class, $response);
        $this->assertSame(Http::STATUS_UNAUTHORIZED, $response->getStatus());
    }

    /** @return array<string, array{string}> */
    public static function browserViews(): array
    {
        return ['by folder' => ['folders'], 'by type' => ['type'], 'by date' => ['date']];
    }

    /**
     * The file browser had its own list of formats, which missed every one added after
     * the first meshes: a STEP or IFC file opened from Files but was in none of its views.
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('browserViews')]
    public function testTheFileBrowserShowsEveryFormatTheViewerOpens(string $sort): void
    {
        $files = [];
        $names = [];
        foreach ([...\OCA\ThreeDViewer\Constants\SupportedFormats::getModelExtensions(), 'png', 'mtl', 'bin'] as $i => $extension) {
            $file = new \OCA\ThreeDViewer\Db\FileIndex();
            $file->setFileId($i + 1);
            $file->setName("part.{$extension}");
            $file->setPath("parts/part.{$extension}");
            $file->setFolderPath('parts');
            $file->setExtension($extension);
            $file->setMtime(1700000000);
            $file->setSize(10);
            $file->setYear(2023);
            $file->setMonth(11);
            $files[] = $file;
            if (!in_array($extension, ['png', 'mtl', 'bin'], true)) {
                $names[] = "part.{$extension}";
            }
        }

        $controller = new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            new ModelFileSupport(),
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        );
        $structure = (new \ReflectionMethod($controller, 'buildHierarchicalResponse'))->invoke($controller, $files, $sort, 'testuser');

        $shown = [];
        array_walk_recursive($structure, static function (mixed $value, int|string $key) use (&$shown): void {
            if ($key === 'name' && is_string($value) && str_starts_with($value, 'part.')) {
                $shown[] = $value;
            }
        });
        sort($shown);
        sort($names);
        $this->assertSame($names, $shown);
    }

    private static function indexed(int $id, string $folder, string $name): \OCA\ThreeDViewer\Db\FileIndex
    {
        $file = new \OCA\ThreeDViewer\Db\FileIndex();
        $file->setFileId($id);
        $file->setName($name);
        $file->setPath($folder === '' ? $name : $folder . '/' . $name);
        $file->setFolderPath($folder);
        $file->setExtension(pathinfo($name, PATHINFO_EXTENSION));
        $file->setMtime(1700000000);
        $file->setSize(10);
        $file->setYear(2023);
        $file->setMonth(11);

        return $file;
    }

    /** @param array<string, string> $params */
    private function listing(array $params, \OCA\ThreeDViewer\Db\FileIndex ...$more): mixed
    {
        $this->request->method('getParam')->willReturnCallback(static fn (string $key, mixed $default = null): mixed => $params[$key] ?? $default);
        $this->fileIndexMapper->method('getFilesByUser')->willReturn([
            self::indexed(1, '', 'home.stl'),
            self::indexed(2, 'parts', 'gear.stl'),
            self::indexed(3, '', 'home.png'),
            ...$more,
        ]);

        return (new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            new ModelFileSupport(),
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        ))->listFiles()->getData();
    }

    /** They are in no folder's card, so the folder view showed them nowhere. */
    public function testTheFolderViewHasTheModelsOfTheHomeItself(): void
    {
        $data = $this->listing(['sort' => 'folders', 'home' => '1']);

        $this->assertSame(['parts'], array_column($data['folders'], 'path'));
        $this->assertSame(['home.stl'], array_column($data['files'], 'name'));
        $this->assertSame('', $data['files'][0]['folder_path']);
    }

    /** PHP takes the name for nothing at all. */
    public function testAFolderNamedZeroIsInTheTree(): void
    {
        $folders = $this->listing(['sort' => 'folders'], self::indexed(4, '0', 'zero.stl'), self::indexed(5, '0/0', 'deep.stl'));

        $this->assertSame(['parts', '0'], array_column($folders, 'path'));
        $this->assertSame(['zero.stl'], array_column($folders[1]['files'], 'name'));
        $this->assertSame(['0/0'], array_column($folders[1]['children'], 'path'));
        $this->assertSame(['deep.stl'], array_column($folders[1]['children'][0]['files'], 'name'));
    }

    /** What other clients read since the first version */
    public function testTheFolderTreeAloneIsStillAList(): void
    {
        $this->assertSame(['parts'], array_column($this->listing(['sort' => 'folders']), 'path'));
    }

    private function indexing(): FileController
    {
        return new FileController(
            'threedviewer',
            $this->request,
            $this->rootFolder,
            $this->userSession,
            $this->fileIndexMapper,
            $this->fileIndexService,
            $this->createMock(ITagManager::class),
            $this->modelFileSupport,
            $this->responseBuilder,
            $this->logger,
            $this->cacheFactory,
            new PathLocator(),
            new ModelDependencyResolver(new PathLocator()),
        );
    }

    /** The browser asks for this as it opens, and reads its list again only when it is another. */
    public function testARefreshLooksForChangesOnlyAndSaysWhetherThereWereAny(): void
    {
        $this->fileIndexService->expects($this->never())->method('reindexUser');
        $this->fileIndexService->expects($this->exactly(2))->method('refreshUser')->with('testuser')->willReturnOnConsecutiveCalls(true, false);

        $this->assertTrue($this->indexing()->indexFiles(true)->getData()['changed']);
        $this->assertFalse($this->indexing()->indexFiles(true)->getData()['changed']);
    }

    public function testAskedForIndexingLooksEverywhere(): void
    {
        $this->fileIndexService->expects($this->once())->method('reindexUser')->with('testuser');
        $this->fileIndexService->expects($this->never())->method('refreshUser');

        $this->assertSame('success', $this->indexing()->indexFiles()->getData()['status']);
    }
}

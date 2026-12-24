<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Controller;

use OCA\ThreeDViewer\Controller\ThumbnailController;
use OCA\ThreeDViewer\Reference\ModelCards;
use OCA\ThreeDViewer\Service\CompanionAudience;
use OCA\ThreeDViewer\Service\CompanionReach;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\ModelStatsService;
use OCA\ThreeDViewer\Service\NoteAccess;
use OCA\ThreeDViewer\Service\NoteAccessResult;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCA\ThreeDViewer\Service\ServerThumbnails;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCA\ThreeDViewer\Service\ThumbnailStoreResult;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\Collaboration\Reference\IReferenceManager;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class ThumbnailControllerTest extends TestCase
{
    private const PNG = "\x89PNG-body";

    private ThumbnailService&MockObject $thumbnails;
    private NoteAccess&MockObject $access;
    private Folder&MockObject $home;
    private IRootFolder&MockObject $rootFolder;
    private IRequest&MockObject $request;
    private LoggerInterface&MockObject $logger;
    private IReferenceManager&MockObject $references;
    private ModelStatsService&MockObject $modelStats;
    private ServerThumbnails&MockObject $serverThumbnails;
    private IUserSession&MockObject $session;
    private CompanionAudience&MockObject $audience;
    private ThumbnailController $controller;

    /** @var array<int, array<\OCP\Files\Node>> */
    private array $byId = [];

    protected function setUp(): void
    {
        $this->thumbnails = $this->createMock(ThumbnailService::class);
        $this->access = $this->createMock(NoteAccess::class);
        $this->request = $this->createMock(IRequest::class);
        $this->logger = $this->createMock(LoggerInterface::class);
        $this->references = $this->createMock(IReferenceManager::class);
        $this->modelStats = $this->createMock(ModelStatsService::class);
        $this->modelStats->method('measured')->willReturn([]);
        $this->audience = $this->createMock(CompanionAudience::class);
        $this->serverThumbnails = $this->createMock(ServerThumbnails::class);
        $this->serverThumbnails->method('mayMake')->willReturnCallback(static fn (string $name, int $size): bool => $name === 'b.stl' && $size === 1234);

        $this->home = $this->createMock(IUserFolder::class);
        $this->home->method('getRelativePath')->willReturnCallback(static fn (string $p): string => preg_replace('#^/alice/files#', '', $p));
        $rootFolder = $this->createMock(IRootFolder::class);
        $rootFolder->method('getUserFolder')->with('alice')->willReturn($this->home);
        $this->rootFolder = $rootFolder;

        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $this->session = $this->createMock(IUserSession::class);
        $this->session->method('getUser')->willReturn($user);

        $this->controller = $this->buildController(self::PNG, $rootFolder);
    }

    private function buildController(string $body, IRootFolder $rootFolder): ThumbnailController
    {
        $cacheFactory = $this->createMock(ICacheFactory::class);
        $cacheFactory->method('createDistributed')->willReturn($this->createMock(ICache::class));

        return new class ('threedviewer', $this->request, $rootFolder, $this->session, $this->thumbnails, $this->access, new ResponseBuilder($this->createMock(ModelFileSupport::class)), $this->createMock(ModelFileSupport::class), $this->logger, $cacheFactory, new ModelCards($this->references, $this->logger), $this->modelStats, $this->audience, $this->serverThumbnails, $body) extends ThumbnailController {
            public function __construct(
                string $appName,
                IRequest $request,
                IRootFolder $rootFolder,
                IUserSession $userSession,
                ThumbnailService $thumbnailService,
                NoteAccess $noteAccess,
                ResponseBuilder $responseBuilder,
                ModelFileSupport $modelFileSupport,
                LoggerInterface $logger,
                ICacheFactory $cacheFactory,
                ModelCards $cards,
                ModelStatsService $modelStats,
                CompanionAudience $audience,
                ServerThumbnails $serverThumbnails,
                private readonly string $body,
            ) {
                parent::__construct($appName, $request, $rootFolder, $userSession, $thumbnailService, $noteAccess, $responseBuilder, $modelFileSupport, $logger, $cacheFactory, $cards, $modelStats, $audience, $serverThumbnails);
            }

            protected function readBody(): string
            {
                return $this->body;
            }
        };
    }

    private function file(string $name, string $etag = '"e1"', string $path = '/alice/files/models'): File&MockObject
    {
        $file = $this->createMock(File::class);
        $file->method('getName')->willReturn($name);
        $file->method('getExtension')->willReturn(pathinfo($name, PATHINFO_EXTENSION));
        $file->method('getEtag')->willReturn($etag);
        $file->method('getSize')->willReturn(1234);
        $file->method('getPath')->willReturn($path . '/' . $name);

        return $file;
    }

    /** @param array<int, array<\OCP\Files\Node>> $byId */
    private function filesById(array $byId): void
    {
        $this->byId = $byId;
        $this->home->method('getById')->willReturnCallback(static fn (int $id): array => $byId[$id] ?? []);
    }

    /**
     * Rights by file id, for a status check that judges them from the nodes it looked up.
     *
     * @param callable(int): ?NoteAccessResult $judge
     */
    private function accessById(callable $judge): void
    {
        $this->access->method('forNodes')->willReturnCallback(function ($home, array $nodes) use ($judge): ?NoteAccessResult {
            $this->assertSame($this->home, $home);

            return $judge((int) array_search($nodes, $this->byId, true));
        });
    }

    public function testStoresForCurrentVersion(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->expects($this->once())->method('store')->with(7, '"e1"', self::PNG)->willReturn(ThumbnailStoreResult::Stored);

        $response = $this->controller->storeThumbnail(7, '"e1"');

        $this->assertSame(201, $response->getStatus());
        $this->assertSame(['status' => 'stored'], $response->getData());
    }

    public function testStoringAThumbnailDropsTheModelsCachedLinkPreviews(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::Stored);
        // The cards are cached under the file id, so that is the prefix to clear
        $this->references->expects($this->once())->method('invalidateCache')->with('7');

        $this->controller->storeThumbnail(7, '"e1"');
    }

    public function testAFailureToDropTheCachedPreviewsDoesNotFailTheStore(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::Stored);
        $this->references->method('invalidateCache')->willThrowException(new \RuntimeException('cache down'));

        $this->assertSame(201, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testPreviewsAreLeftAloneWhenNothingWasStored(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::Exists);
        $this->references->expects($this->never())->method('invalidateCache');

        $this->controller->storeThumbnail(7, '"e1"');
    }

    public function testStaleEtagIsRejected(): void
    {
        $this->filesById([7 => [$this->file('a.glb', '"e2"')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->expects($this->never())->method('store');

        $response = $this->controller->storeThumbnail(7, '"e1"');

        $this->assertSame(412, $response->getStatus());
        $this->assertSame(['status' => 'stale'], $response->getData());
    }

    public function testMissingEtagGives400(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(400, $this->controller->storeThumbnail(7)->getStatus());
    }

    public function testReadOnlyUserIsForbidden(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(false));
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(403, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testUnreadableFileGives404(): void
    {
        $this->filesById([]);
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(404, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testFolderGives404(): void
    {
        $this->filesById([7 => [$this->createMock(Folder::class)]]);
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(404, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testExistingVersionGives409(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::Exists);

        $response = $this->controller->storeThumbnail(7, '"e1"');

        $this->assertSame(409, $response->getStatus());
        $this->assertSame(['status' => 'exists'], $response->getData());
    }

    public function testInvalidImageGives400(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::InvalidImage);

        $this->assertSame(400, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testDeclaredOversizeBodyGives400WithoutStoring(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->request->method('getHeader')->with('Content-Length')->willReturn((string) (ThumbnailService::MAX_BYTES + 1));
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(400, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testUnsupportedExtensionGives404(): void
    {
        $this->filesById([7 => [$this->file('notes.txt')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(404, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testNoSessionGives401(): void
    {
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn(null);
        $this->session = $session;
        $controller = $this->buildController(self::PNG, $this->createMock(IRootFolder::class));
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(401, $controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testStoreFailureGives500AndIsLogged(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('store')->willThrowException(new \RuntimeException('disk full'));
        $this->logger->expects($this->atLeastOnce())->method('error');

        $this->assertSame(500, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testAccessCheckFailureGives500(): void
    {
        $this->filesById([7 => [$this->file('a.glb')]]);
        $this->access->method('forUser')->willThrowException(new \RuntimeException('db down'));
        $this->thumbnails->expects($this->never())->method('store');

        $this->assertSame(500, $this->controller->storeThumbnail(7, '"e1"')->getStatus());
    }

    public function testUploadRouteRequiresCsrf(): void
    {
        $method = new \ReflectionMethod(ThumbnailController::class, 'storeThumbnail');

        $this->assertSame([], $method->getAttributes(NoCSRFRequired::class));
        $this->assertNotSame([], $method->getAttributes(NoAdminRequired::class));
    }

    public function testStatusRouteRequiresCsrf(): void
    {
        $method = new \ReflectionMethod(ThumbnailController::class, 'status');

        $this->assertSame([], $method->getAttributes(NoCSRFRequired::class));
        $this->assertNotSame([], $method->getAttributes(NoAdminRequired::class));
    }

    public function testClearRouteIsGone(): void
    {
        $this->assertFalse(method_exists(ThumbnailController::class, 'clearThumbnails'));
    }

    public function testStatusReportsEachReadableModel(): void
    {
        $this->filesById([
            3 => [$this->file('a.glb', '"e1"', '/alice/files/models')],
            4 => [$this->file('b.stl', '"e2"', '/alice/files')],
        ]);
        $this->accessById(static fn (int $id): NoteAccessResult => new NoteAccessResult($id === 3));
        $this->thumbnails->method('has')->willReturnCallback(static fn (int $id, string $etag): bool => $id === 3 && $etag === '"e1"');
        $this->modelStats = $this->createMock(ModelStatsService::class);
        $this->modelStats->expects($this->once())->method('measured')->with([3 => '"e1"', 4 => '"e2"'])->willReturn([3]);
        $this->controller = $this->buildController(self::PNG, $this->rootFolder);

        $response = $this->controller->status('3,4');

        $this->assertSame(200, $response->getStatus());
        $this->assertEquals([
            'files' => [
                '3' => ['name' => 'a.glb', 'dir' => '/models', 'size' => 1234, 'etag' => '"e1"', 'canEdit' => true, 'hasThumbnail' => true, 'serverDraws' => false, 'hasStats' => true, 'companions' => 'none'],
                '4' => ['name' => 'b.stl', 'dir' => '/', 'size' => 1234, 'etag' => '"e2"', 'canEdit' => false, 'hasThumbnail' => false, 'serverDraws' => true, 'hasStats' => false, 'companions' => 'none'],
            ],
        ], json_decode((string) json_encode($response->getData()), true));
    }

    /**
     * Which of the files a model names may show in what the browser stores. The shares are
     * looked up only for a model that still lacks its thumbnail or its numbers, and that the
     * user may store them for.
     */
    public function testStatusSaysWhichCompanionsMayShowInWhatIsStillToBeMade(): void
    {
        $files = array_map(fn (int $id): array => [$this->file("m$id.obj", "\"e$id\"")], [3 => 3, 4 => 4, 5 => 5]);
        $this->filesById($files);
        $this->accessById(static fn (int $id): NoteAccessResult => new NoteAccessResult($id !== 4, files: $files[$id]));
        $this->thumbnails->method('has')->willReturnCallback(static fn (int $id): bool => $id === 5);
        $this->modelStats = $this->createMock(ModelStatsService::class);
        $this->modelStats->method('measured')->willReturn([5]);
        $this->audience->expects($this->once())->method('reaches')->with([3 => $files[3]])->willReturn([3 => CompanionReach::Folder]);
        $this->controller = $this->buildController(self::PNG, $this->rootFolder);

        $answers = (array) $this->controller->status('3,4,5')->getData()['files'];

        $this->assertSame([3 => 'folder', 4 => 'none', 5 => 'none'], array_map(static fn (array $file): string => $file['companions'], $answers));
    }

    public function testStatusAllowsNoCompanionsWhenTheSharesCannotBeLookedUp(): void
    {
        $this->filesById([3 => [$this->file('a.obj')]]);
        $this->access->method('forNodes')->willReturn(new NoteAccessResult(true));
        $this->audience->method('reaches')->willThrowException(new \RuntimeException('db down'));

        $this->assertSame('none', ((array) $this->controller->status('3')->getData()['files'])[3]['companions']);
    }

    /**
     * Each lookup by id costs database queries, and the Files list asks about up to 200
     * models at once: the file and the rights over it come from one lookup.
     */
    public function testStatusLooksEachModelUpOnce(): void
    {
        $nodes = [3 => [$this->file('a.glb')], 4 => [$this->file('b.stl')]];
        $this->home->expects($this->exactly(2))->method('getById')->willReturnCallback(static fn (int $id): array => $nodes[$id]);
        $this->access->expects($this->never())->method('forUser');
        $this->access->method('forNodes')->willReturn(new NoteAccessResult(true));

        $body = $this->controller->status('3,4')->getData();

        $this->assertSame([3, 4], array_keys((array) $body['files']));
    }

    public function testStatusOmitsUnreadableAndNonModelIds(): void
    {
        $this->filesById([
            3 => [$this->file('a.glb')],
            5 => [$this->file('notes.txt')],
            6 => [$this->createMock(Folder::class)],
        ]);
        $this->accessById(static fn (int $id): ?NoteAccessResult => $id === 8 ? null : new NoteAccessResult(true));
        $this->thumbnails->method('has')->willReturn(false);

        $files = (array) $this->controller->status('3,5,6,9')->getData()['files'];

        $this->assertSame([3], array_keys($files));
    }

    public function testStatusOmitsFileWithoutAccessResult(): void
    {
        $this->filesById([3 => [$this->file('a.glb')]]);
        $this->access->method('forNodes')->willReturn(null);

        $this->assertSame([], (array) $this->controller->status('3')->getData()['files']);
    }

    public function testStatusSkipsAFailingFileAndKeepsTheRest(): void
    {
        $this->filesById([3 => [$this->file('a.glb')], 4 => [$this->file('b.glb')]]);
        $this->access->method('forNodes')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('has')->willReturnCallback(static function (int $id): bool {
            if ($id === 3) {
                throw new \RuntimeException('boom');
            }

            return true;
        });
        $this->logger->expects($this->atLeastOnce())->method('warning');

        $response = $this->controller->status('3,4');

        $this->assertSame(200, $response->getStatus());
        $this->assertSame([4], array_keys((array) $response->getData()['files']));
    }

    public function testStatusDoesNotDependOnTheStatisticsStore(): void
    {
        $this->filesById([3 => [$this->file('a.glb')]]);
        $this->access->method('forNodes')->willReturn(new NoteAccessResult(true));
        $this->thumbnails->method('has')->willReturn(true);
        $this->modelStats = $this->createMock(ModelStatsService::class);
        $this->modelStats->method('measured')->willThrowException(new \RuntimeException('table missing'));
        $this->controller = $this->buildController(self::PNG, $this->rootFolder);

        $files = (array) $this->controller->status('3')->getData()['files'];

        $this->assertSame(['name' => 'a.glb', 'dir' => '/models', 'size' => 1234, 'etag' => '"e1"', 'canEdit' => true, 'hasThumbnail' => true, 'serverDraws' => false, 'hasStats' => false, 'companions' => 'none'], $files[3]);
    }

    public function testStatusWithNothingReadableEncodesAsJsonObject(): void
    {
        $this->filesById([]);

        $this->assertSame('{"files":{}}', json_encode($this->controller->status('3')->getData()));
    }

    public function testStatusRejectsMoreThan200Ids(): void
    {
        $this->filesById([]);
        $this->assertSame(400, $this->controller->status(implode(',', range(1, 201)))->getStatus());
        $this->assertSame(200, $this->controller->status(implode(',', range(1, 200)))->getStatus());
    }

    public function testStatusRejectsNonNumericIds(): void
    {
        foreach (['1,abc', '', '0', '-2', '1,,2', '1.5', '99999999999999999999'] as $ids) {
            $this->assertSame(400, $this->controller->status($ids)->getStatus(), "ids=$ids");
        }
    }

    public function testStatusWithoutSessionGives401(): void
    {
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn(null);
        $this->session = $session;
        $controller = $this->buildController(self::PNG, $this->createMock(IRootFolder::class));

        $this->assertSame(401, $controller->status('3')->getStatus());
    }
}

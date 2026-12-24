<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Preview;

use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Preview\ModelPreviewProvider;
use OCA\ThreeDViewer\Reference\ModelCards;
use OCA\ThreeDViewer\Service\CompanionAudience;
use OCA\ThreeDViewer\Service\EmbeddedThumbnailService;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelDrawingService;
use OCA\ThreeDViewer\Service\PathLocator;
use OCA\ThreeDViewer\Service\ServerThumbnails;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCA\ThreeDViewer\Service\ThumbnailStoreResult;
use OCP\Collaboration\Reference\IReferenceManager;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\IImage;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

/**
 * Nextcloud caches a provider's preview per file for every user, so the provider has to
 * serve any reader: another user, cron, or a public-link visitor with no session at all.
 * Thumbnails are stored per file version (keyed by ETag), which also means a stale
 * thumbnail can never be offered for a file that has since changed.
 */
class ModelPreviewProviderTest extends TestCase
{
    /** @var ThumbnailService&MockObject */
    private ThumbnailService $thumbnails;

    /** @var EmbeddedThumbnailService&MockObject */
    private EmbeddedThumbnailService $embedded;

    /** @var IReferenceManager&MockObject */
    private IReferenceManager $references;

    /** @var LoggerInterface&MockObject */
    private LoggerInterface $logger;

    protected function setUp(): void
    {
        $this->thumbnails = $this->createMock(ThumbnailService::class);
        $this->embedded = $this->createMock(EmbeddedThumbnailService::class);
        $this->references = $this->createMock(IReferenceManager::class);
        $this->logger = $this->createMock(LoggerInterface::class);
    }

    private function provider(?IImage $image = null): RecordingProvider
    {
        $provider = new RecordingProvider($this->thumbnails, new ServerThumbnails($this->embedded, new ModelDrawingService(new ModelDependencyResolver(new PathLocator()), $this->createMock(CompanionAudience::class))), new ModelCards($this->references, $this->logger), $this->logger);
        $provider->image = $image;

        return $provider;
    }

    /** @return IImage&MockObject */
    private function image(int $width = 64, int $height = 64): IImage
    {
        $image = $this->createMock(IImage::class);
        $image->method('width')->willReturn($width);
        $image->method('height')->willReturn($height);

        return $image;
    }

    /** @return FileInfo&MockObject */
    private function fileInfo(string $name, ?int $id, ?string $etag): FileInfo
    {
        $info = $this->createMock(FileInfo::class);
        $info->method('getName')->willReturn($name);
        $info->method('getId')->willReturn($id);
        $info->method('getEtag')->willReturn($etag);

        return $info;
    }

    /** @return File&MockObject */
    private function file(string $name, ?int $id, ?string $etag): File
    {
        $file = $this->createMock(File::class);
        $file->method('getName')->willReturn($name);
        $file->method('getId')->willReturn($id);
        $file->method('getEtag')->willReturn($etag);

        return $file;
    }

    /** Make the thumbnail store answer for exactly one (file, version) pair. */
    private function storeHolds(int $fileId, string $etag, string $bytes = 'PNGBYTES'): void
    {
        $this->thumbnails->method('has')
            ->willReturnCallback(fn (int $id, string $e): bool => $id === $fileId && $e === $etag);
        $this->thumbnails->method('get')
            ->willReturnCallback(fn (int $id, string $e): ?string => $id === $fileId && $e === $etag ? $bytes : null);
    }

    public function testAFileThatMayCarryItsOwnPictureIsAvailableWithoutBeingOpened(): void
    {
        $this->thumbnails->method('has')->willReturn(false);
        $this->embedded->method('mayHold')->willReturnCallback(static fn (string $ext): bool => $ext === 'gcode');
        $this->embedded->expects($this->never())->method('extract');

        $this->assertTrue($this->provider()->isAvailable($this->fileInfo('part.gcode', 7, '"e1"')));
        $this->assertFalse($this->provider()->isAvailable($this->fileInfo('part.stl', 7, '"e1"')));
    }

    public function testTheFilesOwnPictureIsShownAndKept(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->embedded->method('extract')->willReturn('OWNPNG');
        $this->thumbnails->expects($this->once())->method('store')->with(7, '"e1"', 'OWNPNG');
        $image = $this->image();

        $this->assertSame($image, $this->provider($image)->getThumbnail($this->file('part.gcode', 7, '"e1"'), 256, 256));
    }

    public function testTheFilesOwnPictureIsShownWhenItCannotBeKept(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->method('store')->willThrowException(new \RuntimeException('read-only'));
        $this->embedded->method('extract')->willReturn('OWNPNG');
        $image = $this->image();

        $this->assertSame($image, $this->provider($image)->getThumbnail($this->file('part.gcode', 7, '"e1"'), 256, 256));
    }

    public function testAPictureMadeHereClearsTheCachedCardsOfTheModel(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::Stored);
        $this->embedded->method('extract')->willReturn('OWNPNG');
        $this->references->expects($this->once())->method('invalidateCache')->with('7');

        $this->provider($this->image())->getThumbnail($this->file('part.gcode', 7, '"e1"'), 256, 256);
    }

    public function testCardsThatCannotBeClearedDoNotCostThePicture(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->method('store')->willReturn(ThumbnailStoreResult::Stored);
        $this->embedded->method('extract')->willReturn('OWNPNG');
        $this->references->method('invalidateCache')->willThrowException(new \RuntimeException('cache down'));
        $image = $this->image();

        $this->assertSame($image, $this->provider($image)->getThumbnail($this->file('part.gcode', 7, '"e1"'), 256, 256));
    }

    public function testCardsAreLeftAloneWhenThePictureWasStoredBefore(): void
    {
        $this->storeHolds(7, '"e1"');
        $this->references->expects($this->never())->method('invalidateCache');

        $this->provider($this->image())->getThumbnail($this->file('part.gcode', 7, '"e1"'), 256, 256);
    }

    public function testAStoredThumbnailComesBeforeTheFilesOwn(): void
    {
        $this->storeHolds(7, '"e1"');
        $this->embedded->expects($this->never())->method('extract');

        $this->assertNotNull($this->provider($this->image())->getThumbnail($this->file('part.gcode', 7, '"e1"'), 256, 256));
    }

    public function testTheServerDrawsAnStlAndKeepsIt(): void
    {
        $triangle = pack('g12v', 0, 0, 0, 0, 0, 0, 10, 0, 0, 0, 10, 5, 0);
        $file = $this->file('part.STL', 7, '"e1"');
        $file->method('getSize')->willReturn(134);
        $stream = fopen('php://memory', 'r+b');
        fwrite($stream, str_repeat("\0", 80) . pack('V', 1) . $triangle);
        rewind($stream);
        $file->method('fopen')->willReturn($stream);
        $this->thumbnails->method('has')->willReturn(false);
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->expects($this->once())->method('store')->with(7, '"e1"', $this->stringStartsWith("\x89PNG"));
        $image = $this->image();

        $this->assertTrue($this->provider()->isAvailable($file));
        $this->assertSame($image, $this->provider($image)->getThumbnail($file, 256, 256));
    }

    /** Every visit to a folder asks for the previews that weren't there on the last */
    public function testAModelTheServerCannotDrawIsNotReadAgainAtTheNextVisit(): void
    {
        $refused = [];
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->method('noteRefusal')->willReturnCallback(static function (int $id, string $etag) use (&$refused): void {
            $refused[] = [$id, $etag];
        });
        $this->thumbnails->method('isRefused')->willReturnCallback(static function (int $id, string $etag) use (&$refused): bool {
            return in_array([$id, $etag], $refused, true);
        });
        $file = $this->file('part.stl', 7, '"e1"');
        $file->method('getSize')->willReturn(16);
        $file->expects($this->once())->method('fopen')->willReturnCallback(static fn () => fopen('data:,this is no model', 'rb'));

        $this->assertNull($this->provider()->getThumbnail($file, 256, 256));
        $this->assertNull($this->provider()->getThumbnail($file, 256, 256));
        $this->assertSame([[7, '"e1"']], $refused);
    }

    public function testAModelNotDrawnForAnotherReasonIsTriedAgain(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->expects($this->never())->method('noteRefusal');
        $file = $this->file('part.stl', 7, '"e1"');
        $file->method('getSize')->willReturn(16);
        $file->expects($this->exactly(2))->method('fopen')->willReturn(false);

        $this->assertNull($this->provider()->getThumbnail($file, 256, 256));
        $this->assertNull($this->provider()->getThumbnail($file, 256, 256));
    }

    public function testARefusalThatCannotBeKeptIsNoError(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->thumbnails->method('noteRefusal')->willThrowException(new \RuntimeException('read-only'));
        $file = $this->file('part.stl', 7, '"e1"');
        $file->method('getSize')->willReturn(16);
        $file->method('fopen')->willReturn(fopen('data:,this is no model', 'rb'));

        $this->assertNull($this->provider()->getThumbnail($file, 256, 256));
    }

    public function testAFilesOwnPictureComesBeforeADrawnOne(): void
    {
        $this->thumbnails->method('get')->willReturn(null);
        $this->embedded->method('extract')->willReturn('OWNPNG');
        $file = $this->file('part.3mf', 7, '"e1"');
        $file->method('getSize')->willReturn(1000);
        $file->expects($this->never())->method('fopen');
        $provider = $this->provider($this->image());

        $this->assertNotNull($provider->getThumbnail($file, 256, 256));
        $this->assertSame(['OWNPNG'], $provider->received);
    }

    public function testAnStlTooLargeIsLeftToTheBrowser(): void
    {
        $file = $this->file('part.stl', 7, '"e1"');
        $file->method('getSize')->willReturn(ModelDrawingService::MAX_BYTES + 1);
        $file->expects($this->never())->method('fopen');
        $this->thumbnails->method('has')->willReturn(false);
        $this->thumbnails->method('get')->willReturn(null);

        $this->assertFalse($this->provider()->isAvailable($file));
        $this->assertNull($this->provider()->getThumbnail($file, 256, 256));
    }

    public function testAvailableOnlyForCurrentVersion(): void
    {
        $this->storeHolds(7, '"e1"');
        $provider = $this->provider();

        $this->assertFalse($provider->isAvailable($this->fileInfo('part.stl', 7, '"e2"')));
        $this->assertTrue($provider->isAvailable($this->fileInfo('part.stl', 7, '"e1"')));
    }

    public function testAvailableWithoutASession(): void
    {
        foreach ((new \ReflectionClass(ModelPreviewProvider::class))->getConstructor()->getParameters() as $param) {
            $type = $param->getType();
            $this->assertNotSame(
                IUserSession::class,
                $type instanceof \ReflectionNamedType ? $type->getName() : null,
                'The provider must not depend on a logged-in user'
            );
        }

        $this->storeHolds(7, '"e1"');
        $this->assertTrue($this->provider()->isAvailable($this->fileInfo('part.stl', 7, '"e1"')));
    }

    /** @return array<string, array{string}> */
    public static function nonModelMimeFormats(): array
    {
        return [
            'ifc' => ['step.ifc'],
            'fcstd' => ['part.fcstd'],
            'gcode' => ['print.gcode'],
        ];
    }

    #[DataProvider('nonModelMimeFormats')]
    public function testCoversNonModelMimeFormats(string $name): void
    {
        $this->storeHolds(9, '"v"');

        $this->assertTrue($this->provider()->isAvailable($this->fileInfo($name, 9, '"v"')));
    }

    public function testEveryThumbnailExtensionIsAvailable(): void
    {
        $this->thumbnails->method('has')->willReturn(true);
        $provider = $this->provider();

        foreach (SupportedFormats::getThumbnailExtensions() as $ext) {
            $this->assertTrue($provider->isAvailable($this->fileInfo("a.$ext", 1, '"v"')), $ext);
        }
    }

    public function testMimeTypeIsTheSupportedFormatsRegex(): void
    {
        $this->assertSame(SupportedFormats::getPreviewMimeRegex(), $this->provider()->getMimeType());
    }

    public function testNotAvailableForTextureOrUnrelatedFiles(): void
    {
        $this->thumbnails->method('has')->willReturn(true);
        $provider = $this->provider();

        $this->assertFalse($provider->isAvailable($this->fileInfo('photo.png', 1, '"v"')));
        $this->assertFalse($provider->isAvailable($this->fileInfo('notes.txt', 1, '"v"')));
    }

    public function testNotAvailableWithoutFileIdOrEtag(): void
    {
        $this->thumbnails->expects($this->never())->method('has');
        $provider = $this->provider();

        $this->assertFalse($provider->isAvailable($this->fileInfo('a.stl', null, '"v"')));
        $this->assertFalse($provider->isAvailable($this->fileInfo('a.stl', 1, null)));
        $this->assertFalse($provider->isAvailable($this->fileInfo('a.stl', 1, '')));
    }

    public function testStorageFailureMeansNoThumbnailNotAnError(): void
    {
        $this->thumbnails->method('has')->willThrowException(new \RuntimeException('app data unreadable'));
        $this->logger->expects($this->once())->method('warning');

        $this->assertFalse($this->provider()->isAvailable($this->fileInfo('a.stl', 1, '"v"')));
    }

    public function testGetThumbnailReturnsNullWithoutStoredImage(): void
    {
        $this->storeHolds(7, '"e1"');
        $provider = $this->provider();

        $this->assertNull($provider->getThumbnail($this->file('a.stl', 7, '"e2"'), 256, 256));
        $this->assertSame([], $provider->received);
    }

    public function testGetThumbnailUsesStoredBytes(): void
    {
        $this->storeHolds(7, '"e1"', 'THE-PNG');
        $stored = $this->image();
        $provider = $this->provider($stored);

        $image = $provider->getThumbnail($this->file('a.stl', 7, '"e1"'), 256, 256);

        $this->assertSame($stored, $image);
        $this->assertSame(['THE-PNG'], $provider->received);
    }

    public function testGetThumbnailServesNonModelMimeFormats(): void
    {
        $this->storeHolds(7, '"e1"');
        $provider = $this->provider($this->image());

        $this->assertNotNull($provider->getThumbnail($this->file('plan.ifc', 7, '"e1"'), 256, 256));
    }

    public function testGetThumbnailResizesOnlyWhenLargerThanRequested(): void
    {
        $this->storeHolds(7, '"e1"');

        $big = $this->image(512, 512);
        $big->expects($this->once())->method('resize')->with(256);
        $provider = $this->provider($big);
        $this->assertSame($big, $provider->getThumbnail($this->file('a.stl', 7, '"e1"'), 256, 256));

        $small = $this->image(128, 128);
        $small->expects($this->never())->method('resize');
        $provider = $this->provider($small);
        $this->assertSame($small, $provider->getThumbnail($this->file('a.stl', 7, '"e1"'), 256, 256));
    }

    public function testGetThumbnailIsNullWhenBytesAreNotAnImage(): void
    {
        $this->storeHolds(7, '"e1"');

        $this->assertNull($this->provider(null)->getThumbnail($this->file('a.stl', 7, '"e1"'), 256, 256));
    }

    public function testGetThumbnailSwallowsStorageFailure(): void
    {
        $this->thumbnails->method('get')->willThrowException(new \RuntimeException('app data unreadable'));
        $this->logger->expects($this->once())->method('warning');

        $this->assertNull($this->provider()->getThumbnail($this->file('a.stl', 7, '"e1"'), 256, 256));
    }

    public function testGetThumbnailWithoutFileIdOrEtagIsNull(): void
    {
        $this->thumbnails->expects($this->never())->method('get');
        $provider = $this->provider();

        $this->assertNull($provider->getThumbnail($this->file('a.stl', null, '"v"'), 256, 256));
        $this->assertNull($provider->getThumbnail($this->file('a.stl', 7, null), 256, 256));
    }
}

/** Replaces the `\OCP\Image` seam, which cannot be constructed outside a Nextcloud server. */
class RecordingProvider extends ModelPreviewProvider
{
    /** @var list<string> */
    public array $received = [];

    /** What the seam hands back; null models bytes that are not a decodable image. */
    public ?IImage $image = null;

    protected function createImage(string $data): ?IImage
    {
        $this->received[] = $data;

        return $this->image;
    }
}

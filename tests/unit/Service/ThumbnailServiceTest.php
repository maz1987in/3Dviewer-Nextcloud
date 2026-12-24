<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\ThumbnailService;
use OCA\ThreeDViewer\Service\ThumbnailStoreResult;
use OCP\Files\IAppData;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\Files\SimpleFS\ISimpleFolder;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class ThumbnailServiceTest extends TestCase
{
    /**
     * The fake app-data tree: folder name => (sub-folder name => (file name => bytes)).
     *
     * @var array<string, array<string, array<string, string>>>
     */
    private array $tree = [];

    /** @var array<string, int> When files were written, by folder and name; now for the others */
    private array $written = [];

    private ThumbnailService $service;

    /** When set, creating a folder loses a race: the other request creates it first, then ours throws. */
    private bool $foldersRaced = false;

    /** Likewise for creating a file. */
    private bool $filesRaced = false;

    protected function setUp(): void
    {
        $this->tree = [];
        $this->service = new ThumbnailService($this->appData(), $this->createMock(LoggerInterface::class));
    }

    public function testStoresAValidPng(): void
    {
        $png = $this->fixture('64x64.png');

        $this->assertSame(ThumbnailStoreResult::Stored, $this->service->store(7, '"abc"', $png));
        $this->assertTrue($this->service->has(7, '"abc"'));
        $this->assertSame($png, $this->service->get(7, '"abc"'));
    }

    public function testSecondWriteForSameVersionIsRejected(): void
    {
        $first = $this->fixture('64x64.png');
        $second = $this->fixture('64x64-other.png');

        $this->service->store(7, '"abc"', $first);

        $this->assertSame(ThumbnailStoreResult::Exists, $this->service->store(7, '"abc"', $second));
        $this->assertSame($first, $this->service->get(7, '"abc"'));
    }

    public function testDifferentVersionIsIndependent(): void
    {
        $this->service->store(7, '"abc"', $this->fixture('64x64.png'));

        $this->assertFalse($this->service->has(7, '"def"'));
        $this->assertNull($this->service->get(7, '"def"'));
    }

    public function testNothingStoredMeansNothingFound(): void
    {
        $this->assertFalse($this->service->has(7, '"abc"'));
        $this->assertNull($this->service->get(7, '"abc"'));
    }

    public function testFindsAThumbnailStoredAfterAnEmptyCheck(): void
    {
        $this->assertFalse($this->service->has(7, '"abc"'));

        $this->service->store(7, '"abc"', $this->fixture('64x64.png'));

        $this->assertTrue($this->service->has(7, '"abc"'));
    }

    #[DataProvider('rejectedPayloads')]
    public function testRejectsAnythingThatIsNotAnInRangePng(string $payload): void
    {
        $this->assertSame(ThumbnailStoreResult::InvalidImage, $this->service->store(7, '"abc"', $payload));
        $this->assertFalse($this->service->has(7, '"abc"'));
    }

    /** @return array<string, array{string}> */
    public static function rejectedPayloads(): array
    {
        return [
            'a JPEG' => [self::fixture('64x64.jpg')],
            'text' => ['not an image'],
            'an empty string' => [''],
            'a PNG below 16 px' => [self::fixture('8x8.png')],
            'a PNG above 1024 px' => [self::fixture('2048x2048.png')],
        ];
    }

    public function testRejectsOversizedPayload(): void
    {
        // A valid in-range PNG followed by padding: getimagesizefromstring() only reads the
        // header, so only the length guard can reject this.
        $payload = $this->fixture('64x64.png') . str_repeat("\0", ThumbnailService::MAX_BYTES);
        $this->assertGreaterThan(ThumbnailService::MAX_BYTES, strlen($payload));
        $this->assertIsArray(getimagesizefromstring($payload));

        $this->assertSame(ThumbnailStoreResult::InvalidImage, $this->service->store(7, '"abc"', $payload));
        $this->assertFalse($this->service->has(7, '"abc"'));
    }

    public function testAPayloadExactlyAtTheCapIsAccepted(): void
    {
        $payload = $this->fixture('64x64.png') . str_repeat("\0", ThumbnailService::MAX_BYTES - strlen($this->fixture('64x64.png')));
        $this->assertSame(ThumbnailService::MAX_BYTES, strlen($payload));

        $this->assertSame(ThumbnailStoreResult::Stored, $this->service->store(7, '"abc"', $payload));
    }

    public function testLosingTheRaceToCreateFoldersStillStores(): void
    {
        $this->foldersRaced = true;
        $png = $this->fixture('64x64.png');

        // Both the root and the per-file folder are created by "another request" first.
        $this->assertSame(ThumbnailStoreResult::Stored, $this->service->store(7, '"abc"', $png));
        $this->assertSame($png, $this->service->get(7, '"abc"'));
    }

    public function testLosingTheRaceToWriteTheFileReportsExists(): void
    {
        $this->filesRaced = true;
        $winner = $this->fixture('64x64-other.png');
        $this->tree['thumbnails-v2']['7'] = [];

        $result = $this->service->store(7, '"abc"', $this->fixture('64x64.png'));

        $this->assertSame(ThumbnailStoreResult::Exists, $result);
        $this->assertSame($winner, $this->service->get(7, '"abc"'));
    }

    public function testAFailedCreateThatNobodyWonStillThrows(): void
    {
        $appData = $this->createMock(IAppData::class);
        $appData->method('getFolder')->willThrowException(new NotFoundException('thumbnails-v2'));
        $appData->method('newFolder')->willThrowException(new NotPermittedException('read-only'));
        $service = new ThumbnailService($appData, $this->createMock(LoggerInterface::class));

        $this->expectException(NotPermittedException::class);
        $service->store(7, '"abc"', $this->fixture('64x64.png'));
    }

    public function testDeleteAllRemovesEveryVersion(): void
    {
        $this->service->store(7, '"abc"', $this->fixture('64x64.png'));
        $this->service->store(7, '"def"', $this->fixture('64x64-other.png'));
        $this->service->store(8, '"abc"', $this->fixture('64x64.png'));

        $this->service->deleteAll(7);

        $this->assertFalse($this->service->has(7, '"abc"'));
        $this->assertFalse($this->service->has(7, '"def"'));
        $this->assertTrue($this->service->has(8, '"abc"'), 'another file keeps its thumbnail');
    }

    public function testDeleteAllForAFileWithNoThumbnailsIsANoOp(): void
    {
        $this->service->deleteAll(99);

        $this->assertFalse($this->service->has(99, '"abc"'));
    }

    public function testEtagIsHashedForTheFileName(): void
    {
        $etag = '"a/b"';
        $this->service->store(7, $etag, $this->fixture('64x64.png'));

        $this->assertSame([sha1($etag) . '.png'], array_keys($this->tree['thumbnails-v2']['7']));
    }

    public function testARefusalIsRememberedForItsVersionAndIsNoThumbnail(): void
    {
        $this->assertFalse($this->service->isRefused(7, '"abc"'));

        $this->service->noteRefusal(7, '"abc"');

        $this->assertTrue($this->service->isRefused(7, '"abc"'));
        $this->assertFalse($this->service->isRefused(7, '"def"'));
        // The browser is still asked to draw it, and what it draws is shown
        $this->assertFalse($this->service->has(7, '"abc"'));
        $this->assertSame(ThumbnailStoreResult::Stored, $this->service->store(7, '"abc"', $this->fixture('64x64.png')));
        $this->assertSame($this->fixture('64x64.png'), $this->service->get(7, '"abc"'));
    }

    public function testARefusalIsForgottenAfterADayAndCanBeNotedAgain(): void
    {
        $this->service->noteRefusal(7, '"abc"');
        $this->written['7/' . sha1('"abc"') . '.none'] = time() - 86401;

        $this->assertFalse($this->service->isRefused(7, '"abc"'));

        $this->service->noteRefusal(7, '"abc"');
        $this->assertTrue($this->service->isRefused(7, '"abc"'));
    }

    private static function fixture(string $name): string
    {
        $bytes = file_get_contents(__DIR__ . '/../../fixtures/thumbnails/' . $name);
        self::assertIsString($bytes);

        return $bytes;
    }

    private function appData(): IAppData
    {
        $appData = $this->createMock(IAppData::class);
        $appData->method('getFolder')->willReturnCallback(function (string $name): ISimpleFolder {
            if (!isset($this->tree[$name])) {
                throw new NotFoundException($name);
            }

            return $this->folder($name, null);
        });
        $appData->method('newFolder')->willReturnCallback(function (string $name): ISimpleFolder {
            $this->tree[$name] ??= [];
            $this->loseRace($this->foldersRaced, 'newFolder');

            return $this->folder($name, null);
        });

        return $appData;
    }

    /** A folder mock over the shared tree; $child is null for the top level. */
    private function folder(string $top, ?string $child): ISimpleFolder
    {
        $folder = $this->createMock(ISimpleFolder::class);

        if ($child === null) {
            $folder->method('getFolder')->willReturnCallback(function (string $name) use ($top): ISimpleFolder {
                if (!isset($this->tree[$top][$name])) {
                    throw new NotFoundException($name);
                }

                return $this->folder($top, $name);
            });
            $folder->method('newFolder')->willReturnCallback(function (string $name) use ($top): ISimpleFolder {
                $this->tree[$top][$name] ??= [];
                $this->loseRace($this->foldersRaced, 'newFolder');

                return $this->folder($top, $name);
            });
            $folder->method('delete')->willReturnCallback(function () use ($top): void {
                unset($this->tree[$top]);
            });

            return $folder;
        }

        $folder->method('fileExists')->willReturnCallback(fn (string $name): bool => isset($this->tree[$top][$child][$name]));
        $folder->method('getFile')->willReturnCallback(function (string $name) use ($top, $child): ISimpleFile {
            if (!isset($this->tree[$top][$child][$name])) {
                throw new NotFoundException($name);
            }

            return $this->file($top, $child, $name);
        });
        $folder->method('newFile')->willReturnCallback(function (string $name, $content = null) use ($top, $child): ISimpleFile {
            if ($this->filesRaced) {
                // The other request's (different) bytes are already there; ours must not replace them.
                $this->tree[$top][$child][$name] = $this->fixture('64x64-other.png');
                $this->loseRace($this->filesRaced, 'newFile');
            }
            $this->tree[$top][$child][$name] = (string) $content;

            return $this->file($top, $child, $name);
        });
        $folder->method('delete')->willReturnCallback(function () use ($top, $child): void {
            unset($this->tree[$top][$child]);
        });

        return $folder;
    }

    /** Throw as Nextcloud does when the target was created by a concurrent request. */
    private function loseRace(bool $raced, string $call): void
    {
        if ($raced) {
            throw new NotPermittedException($call . ': already exists');
        }
    }

    private function file(string $top, string $child, string $name): ISimpleFile
    {
        $file = $this->createMock(ISimpleFile::class);
        $file->method('getContent')->willReturnCallback(fn (): string => $this->tree[$top][$child][$name]);
        $file->method('putContent')->willReturnCallback(function ($data) use ($top, $child, $name): void {
            $this->tree[$top][$child][$name] = (string) $data;
            unset($this->written[$child . '/' . $name]);
        });
        $file->method('getMTime')->willReturnCallback(fn (): int => $this->written[$child . '/' . $name] ?? time());

        return $file;
    }
}

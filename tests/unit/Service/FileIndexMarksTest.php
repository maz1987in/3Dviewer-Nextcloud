<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\FileIndexMarks;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCP\Files\Folder;
use OCP\IConfig;
use PHPUnit\Framework\TestCase;

class FileIndexMarksTest extends TestCase
{
    /** @var array<string, string> */
    private array $stored = [];

    /** @param list<string> $formats */
    private function marks(array $formats = ['stl']): FileIndexMarks
    {
        $config = $this->createMock(IConfig::class);
        $config->method('getUserValue')->willReturnCallback(fn (string $user, string $app, string $key, string $default): string => $this->stored["$user/$key"] ?? $default);
        $config->method('setUserValue')->willReturnCallback(function (string $user, string $app, string $key, string $value): void {
            $this->stored["$user/$key"] = $value;
        });
        $config->method('deleteUserValue')->willReturnCallback(function (string $user, string $app, string $key): void {
            unset($this->stored["$user/$key"]);
        });
        $support = $this->createMock(ModelFileSupport::class);
        $support->method('getSupportedExtensions')->willReturn($formats);

        return new FileIndexMarks($config, $support);
    }

    private function folder(string $name, ?string $etag, int $size = 10): Folder
    {
        $folder = $this->createMock(Folder::class);
        $folder->method('getName')->willReturn($name);
        $folder->method('getEtag')->willReturn($etag);
        $folder->method('getSize')->willReturn($size);

        return $folder;
    }

    public function testKeepsWhatWasSaved(): void
    {
        $marks = $this->marks();
        $home = $marks->of($this->folder('files', 'e1'));
        $lib = $marks->of($this->folder('lib', 'e2'));

        $marks->save('ada', $home, [$lib]);

        $this->assertSame([$home, [$lib]], $marks->read('ada'));
        $this->assertSame(['', []], $marks->read('bob'));
        $marks->clear('ada');
        $this->assertSame(['', []], $marks->read('ada'));
    }

    public function testAHomeNotLookedThroughHasNoMark(): void
    {
        $marks = $this->marks();
        $marks->save('ada', '', ['abc']);

        $this->assertSame(['', ['abc']], $marks->read('ada'));
    }

    public function testAMarkChangesWithTheFolderItsNameAndTheFormatsTheAppOpens(): void
    {
        $mark = $this->marks()->of($this->folder('lib', 'e1'));

        $this->assertSame($mark, $this->marks()->of($this->folder('lib', 'e1')));
        $this->assertNotSame($mark, $this->marks()->of($this->folder('lib', 'e2')));
        $this->assertNotSame($mark, $this->marks()->of($this->folder('library', 'e1')));
        $this->assertNotSame($mark, $this->marks(['stl', 'e57'])->of($this->folder('lib', 'e1')));
    }

    public function testAFolderWithNoEtagHasNoMark(): void
    {
        $this->assertSame('', $this->marks()->of($this->folder('lib', '')));
    }

    /** Nextcloud lists the rest of it later, and its ETag stays as it was. */
    public function testAFolderNextcloudHasSeenOnlyInPartHasNoMark(): void
    {
        $this->assertSame('', $this->marks()->of($this->folder('nas', 'e1', -1)));
        $this->assertNotSame('', $this->marks()->of($this->folder('empty', 'e1', 0)));
    }

    /** The value is loaded with the person's other settings on every page they open. */
    public function testMarksOnlySoManyFolders(): void
    {
        $marks = $this->marks();
        $all = array_map(fn (int $n): string => $marks->of($this->folder("f$n", 'e')), range(1, 500));

        $marks->save('ada', '', $all);

        $this->assertSame(array_slice($all, 0, 200), $marks->read('ada')[1]);
        $this->assertLessThan(3000, strlen(implode('', $this->stored)));
    }
}

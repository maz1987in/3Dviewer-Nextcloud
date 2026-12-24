<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Listener;

use OCA\Files_Trashbin\Events\MoveToTrashEvent;
use OCA\ThreeDViewer\Listener\SlicerTempTrashListener;
use OCP\EventDispatcher\Event;
use OCP\Files\File;
use OCP\Files\Folder;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class SlicerTempTrashListenerTest extends TestCase
{
    /** @return array<string, array{class-string, string, bool}> */
    public static function deleted(): array
    {
        return [
            'a copy made for a slicer' => [File::class, '/ada/files/.3dviewer_temp/1766480000_part.stl', false],
            'a file put there by hand' => [File::class, '/ada/files/.3dviewer_temp/part.stl', true],
            'a folder of a like name' => [File::class, '/ada/files/.3dviewer_temp2/1766480000_part.stl', true],
            'a folder of that name elsewhere' => [File::class, '/ada/files/lib/.3dviewer_temp/1766480000_part.stl', true],
            'the folder itself' => [Folder::class, '/ada/files/.3dviewer_temp', true],
            'any other file' => [File::class, '/ada/files/part.stl', true],
        ];
    }

    /** @param class-string<File|Folder> $type */
    #[DataProvider('deleted')]
    public function testOnlyTheAppsOwnCopiesSkipTheTrash(string $type, string $path, bool $trashed): void
    {
        $node = $this->createMock($type);
        $node->method('getPath')->willReturn($path);
        $event = new MoveToTrashEvent($node);

        // The trash sends its event twice, once by its class and once by a name
        (new SlicerTempTrashListener())->handle($event);
        (new SlicerTempTrashListener())->handle($event);

        $this->assertSame($trashed, $event->shouldMoveToTrashBin());
    }

    public function testIgnoresOtherEvents(): void
    {
        (new SlicerTempTrashListener())->handle(new Event());

        $this->addToAssertionCount(1);
    }
}

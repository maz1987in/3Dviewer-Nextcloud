<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\NoteAccess;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\Files\NotPermittedException;
use OCP\Files\StorageNotAvailableException;
use PHPUnit\Framework\TestCase;

class NoteAccessTest extends TestCase
{
    public function testNoNodeMeansNoAccess(): void
    {
        $this->assertNull($this->access([])->forUser(7, 'alice'));
    }

    public function testAFolderIsNotANoteTarget(): void
    {
        $this->assertNull($this->access([$this->createMock(Folder::class)])->forUser(7, 'alice'));
    }

    public function testReadOnlyFileGivesReadOnlyAccess(): void
    {
        $result = $this->access([$this->file(false)])->forUser(7, 'alice');

        $this->assertNotNull($result);
        $this->assertFalse($result->canEdit);
    }

    /** One file can be mounted twice — say a read-only share and the owner's own copy. */
    public function testAnyUpdateablePathGrantsEdit(): void
    {
        $result = $this->access([$this->file(false), $this->file(true)])->forUser(7, 'alice');

        $this->assertTrue($result?->canEdit);
    }

    /** The settings routes check the format by the name of the file the rights came from. */
    public function testReportsTheNameOfTheFileItJudgedBy(): void
    {
        $result = $this->access([$this->file(false, 'shared.stl'), $this->file(true, 'own.stl')])->forUser(7, 'alice');
        $this->assertSame('own.stl', $result?->fileName);
        $this->assertSame(['shared.stl', 'own.stl'], array_map(static fn ($file): string => $file->getName(), $result->files));

        $readOnly = $this->access([$this->file(false, 'shared.obj')])->forUser(7, 'alice');
        $this->assertSame('shared.obj', $readOnly?->fileName);
    }

    public function testAnUnresolvableUserFolderMeansNoAccess(): void
    {
        $root = $this->createMock(IRootFolder::class);
        $root->method('getUserFolder')->willThrowException(new NotPermittedException());

        $this->assertNull((new NoteAccess($root))->forUser(7, 'alice'));
    }

    public function testAnUnknownUserMeansNoAccess(): void
    {
        $root = $this->createMock(IRootFolder::class);
        $root->method('getUserFolder')->willThrowException(new \Exception('NoUserException'));

        $this->assertNull((new NoteAccess($root))->forUser(7, 'alice'));
    }

    public function testAStorageFailureDuringLookupPropagates(): void
    {
        $exception = $this->createMock(StorageNotAvailableException::class);
        $home = $this->createMock(IUserFolder::class);
        $home->method('getById')->willThrowException($exception);
        $root = $this->createMock(IRootFolder::class);
        $root->method('getUserFolder')->willReturn($home);

        $this->expectException(StorageNotAvailableException::class);
        (new NoteAccess($root))->forUser(7, 'alice');
    }

    /**
     * The thumbnail check already holds the nodes it looked up; judging from them must give
     * what looking the file up again would.
     */
    public function testJudgesNodesAlreadyFoundAsItJudgesAnId(): void
    {
        $nodes = [$this->createMock(Folder::class), $this->file(false, 'a.stl'), $this->file(true, 'b.stl')];
        $home = $this->createMock(IUserFolder::class);
        $home->expects($this->never())->method('getById');
        $root = $this->createMock(IRootFolder::class);
        $root->expects($this->never())->method('getUserFolder');

        $result = (new NoteAccess($root))->forNodes($home, $nodes);

        $this->assertEquals($this->access($nodes)->forUser(7, 'alice'), $result);
        $this->assertTrue($result?->canEdit);
    }

    public function testNoFileAmongTheNodesMeansNoAccess(): void
    {
        $access = new NoteAccess($this->createMock(IRootFolder::class));

        $this->assertNull($access->forNodes($this->createMock(IUserFolder::class), []));
        $this->assertNull($access->forNodes($this->createMock(IUserFolder::class), [$this->createMock(Folder::class)]));
    }

    /** @param list<object> $nodes */
    private function access(array $nodes): NoteAccess
    {
        $home = $this->createMock(IUserFolder::class);
        $home->method('getById')->with(7)->willReturn($nodes);
        $root = $this->createMock(IRootFolder::class);
        $root->method('getUserFolder')->with('alice')->willReturn($home);

        return new NoteAccess($root);
    }

    private function file(bool $updateable, string $name = 'model.stl'): File
    {
        $file = $this->createMock(File::class);
        $file->method('isUpdateable')->willReturn($updateable);
        $file->method('getName')->willReturn($name);

        return $file;
    }
}

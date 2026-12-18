<?php

declare(strict_types=1);

namespace Controller;

use OCA\ThreeDViewer\Controller\ApiController;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\TestCase;

final class ApiTest extends TestCase
{
    public function testIndex(): void
    {
        $request = $this->createMock(IRequest::class);
        $rootFolder = $this->createMock(IRootFolder::class);
        $userSession = $this->createMock(IUserSession::class);

        $controller = new ApiController($request, $rootFolder, $userSession);

        $this->assertEquals($controller->index()->getData()['message'], 'Hello world!');
    }

    /**
     * The list names every model the viewer opens, as the Files app does, and not the files
     * a model names (an OBJ's MTL) or anything else.
     */
    public function testListFilesNamesEveryFormatTheViewerOpens(): void
    {
        $sub = $this->createMock(Folder::class);
        $sub->method('getType')->willReturn(FileInfo::TYPE_FOLDER);
        $sub->method('getDirectoryListing')->willReturn([$this->file('scans/site.e57'), $this->file('scans/site.LAZ')]);
        $home = $this->createMock(IUserFolder::class);
        $home->method('getDirectoryListing')->willReturn([
            $this->file('cube.stl'),
            $this->file('bunny.usdz'),
            $this->file('bracket.step'),
            $this->file('house.ifc'),
            $this->file('room.splat'),
            $this->file('cube.mtl'),
            $this->file('notes.txt'),
            $sub,
        ]);
        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $userSession = $this->createMock(IUserSession::class);
        $userSession->method('getUser')->willReturn($user);
        $rootFolder = $this->createMock(IRootFolder::class);
        $rootFolder->method('getUserFolder')->with('alice')->willReturn($home);

        $controller = new ApiController($this->createMock(IRequest::class), $rootFolder, $userSession);
        $names = array_column($controller->listFiles()->getData()['files'], 'name');

        $this->assertSame(['cube.stl', 'bunny.usdz', 'bracket.step', 'house.ifc', 'room.splat', 'site.e57', 'site.LAZ'], $names);
    }

    private function file(string $path): File
    {
        $file = $this->createMock(File::class);
        $file->method('getType')->willReturn(FileInfo::TYPE_FILE);
        $file->method('getName')->willReturn(basename($path));
        $file->method('getPath')->willReturn('/alice/files/' . $path);
        $file->method('getId')->willReturn(crc32($path));
        $file->method('getSize')->willReturn(1);
        $file->method('getMTime')->willReturn(0);
        $file->method('getMimeType')->willReturn('application/octet-stream');

        return $file;
    }
}

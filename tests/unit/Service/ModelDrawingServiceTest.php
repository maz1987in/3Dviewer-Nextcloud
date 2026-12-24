<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\CompanionAudience;
use OCA\ThreeDViewer\Service\CompanionReach;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelDrawingService;
use OCA\ThreeDViewer\Service\PathLocator;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\Mount\IMountPoint;
use OCP\Files\NotFoundException;
use OCP\Files\Storage\IStorage;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use PHPUnit\Framework\TestCase;

/**
 * Which files the server draws, and that it reads no more of the others than it has to.
 */
class ModelDrawingServiceTest extends TestCase
{
    private string $memoryLimit;

    protected function setUp(): void
    {
        $this->memoryLimit = (string) ini_get('memory_limit');
        ini_set('memory_limit', '1G');
    }

    protected function tearDown(): void
    {
        ini_set('memory_limit', $this->memoryLimit);
    }

    private function file(string $name, string $bytes, ?int $size = null): File
    {
        $stream = fopen('php://memory', 'r+b');
        fwrite($stream, $bytes);
        rewind($stream);
        $file = $this->createMock(File::class);
        $file->method('getName')->willReturn($name);
        $file->method('getSize')->willReturn($size ?? strlen($bytes));
        $file->method('fopen')->willReturn($stream);

        return $file;
    }

    private const OBJ = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";

    private function service(CompanionReach $reach = CompanionReach::Folder): ModelDrawingService
    {
        $audience = $this->createMock(CompanionAudience::class);
        $audience->method('reach')->willReturn($reach);

        return new ModelDrawingService(new ModelDependencyResolver(new PathLocator()), $audience);
    }

    /**
     * An OBJ beside the library it names, and these pictures.
     *
     * @param array<string, string> $pictures By name
     * @param array<string, int> $opened How often each picture was opened
     */
    private function withLibrary(string $obj, string $mtl, array $pictures = [], array &$opened = [], ?int $size = null): File
    {
        $storage = $this->createMock(IStorage::class);
        $storage->method('getId')->willReturn('home::alice');
        $mount = $this->createMock(IMountPoint::class);
        $mount->method('getMountPoint')->willReturn('/alice/files/');
        $files = ['part.mtl' => $this->file('part.mtl', $mtl)];
        foreach ($pictures as $name => $bytes) {
            $picture = $this->createMock(File::class);
            $picture->method('getName')->willReturn($name);
            $picture->method('getSize')->willReturn(strlen($bytes));
            $picture->method('fopen')->willReturnCallback(static function () use ($bytes, $name, &$opened) {
                $opened[$name] = ($opened[$name] ?? 0) + 1;
                $stream = fopen('php://memory', 'r+b');
                fwrite($stream, $bytes);
                rewind($stream);

                return $stream;
            });
            $files[$name] = $picture;
        }
        foreach ($files as $name => $file) {
            $file->method('getExtension')->willReturn(pathinfo($name, PATHINFO_EXTENSION));
            $file->method('getStorage')->willReturn($storage);
            $file->method('getMountPoint')->willReturn($mount);
            $file->method('getPath')->willReturn('/alice/files/' . $name);
        }
        $folder = $this->createMock(Folder::class);
        $folder->method('get')->willReturnCallback(static fn (string $path): File => $files[$path] ?? throw new NotFoundException($path));
        $folder->method('getDirectoryListing')->willReturn(array_values($files));
        $folder->method('getRelativePath')->willReturnCallback(static fn (string $path): string => substr($path, strlen('/alice/files')));
        $model = $this->file('part.obj', $obj, $size);
        $model->method('getParent')->willReturn($folder);
        $model->method('getStorage')->willReturn($storage);
        $model->method('getMountPoint')->willReturn($mount);

        return $model;
    }

    public function testDrawsAnObjInTheColoursOfItsLibrary(): void
    {
        $red = $this->service()->draw($this->withLibrary("mtllib part.mtl\nusemtl red\n" . self::OBJ, "newmtl red\nKd 0.8 0 0\n"));

        $this->assertStringStartsWith("\x89PNG", (string) $red);
        $this->assertNotSame($this->service()->draw($this->file('part.obj', self::OBJ)), $red);
    }

    /** The picture is kept for everyone who can open the model, and not all of them see the library. */
    public function testDoesNotDrawWithALibraryNotEveryoneSees(): void
    {
        $model = $this->withLibrary("mtllib part.mtl\nusemtl red\n" . self::OBJ, "newmtl red\nKd 0.8 0 0\n");

        $this->assertNull($this->service(CompanionReach::None)->draw($model));
    }

    // The browser reads past the mark to the library; drawn white, it would not look so
    public function testLeavesAnObjToTheBrowserWhenItsLibraryComesAfterAByteOrderMark(): void
    {
        $this->assertNull($this->service()->draw($this->withLibrary("\u{FEFF}mtllib part.mtl\nusemtl red\n" . self::OBJ, "newmtl red\nKd 0.8 0 0\n")));
    }

    private const TEXTURED = "mtllib part.mtl\nusemtl wood\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3\n";

    /** A picture of one red pixel. */
    private static function red(): string
    {
        $chunk = static fn (string $type, string $data): string => pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));

        return "\x89PNG\r\n\x1a\n" . $chunk('IHDR', pack('N2C5', 1, 1, 8, 2, 0, 0, 0)) . $chunk('IDAT', (string) gzcompress("\0\xFF\0\0")) . $chunk('IEND', '');
    }

    #[RequiresPhpExtension('gd')]
    public function testDrawsAnObjWithTheTextureOfItsLibrary(): void
    {
        $opened = [];
        $textured = $this->service()->draw($this->withLibrary(self::TEXTURED, "newmtl wood\nmap_Kd wood.png\nnewmtl oak\nmap_Kd oak.png\n", ['wood.png' => self::red(), 'oak.png' => self::red()], $opened));

        $this->assertStringStartsWith("\x89PNG", (string) $textured);
        $this->assertNotSame($this->service()->draw($this->withLibrary(self::TEXTURED, "newmtl wood\n")), $textured);
        $this->assertSame(['wood.png' => 1, 'oak.png' => 1], $opened);
    }

    /** One too large to keep is shrunk as it is opened, in light: stripes of black and white to their grey */
    #[RequiresPhpExtension('gd')]
    public function testDrawsALargeTextureAsLightAsItIs(): void
    {
        $drawn = function (\GdImage $image): ?string {
            ob_start();
            imagepng($image);

            return $this->service()->draw($this->withLibrary(self::TEXTURED, "newmtl wood\nmap_Kd wood.png\n", ['wood.png' => (string) ob_get_clean()]));
        };
        $stripes = imagecreatetruecolor(2050, 64);
        for ($x = 1; $x < 2050; $x += 2) {
            imageline($stripes, $x, 0, $x, 63, 0xFFFFFF);
        }
        $grey = imagecreatetruecolor(8, 8);
        imagefill($grey, 0, 0, 0xBCBCBC);

        $this->assertNotNull($drawn($grey));
        $this->assertSame($drawn($grey), $drawn($stripes));
    }

    /**
     * Its textures are opened after the memory the model needs was looked at, and are kept
     * while it is drawn: what is left must still be enough.
     */
    #[RequiresPhpExtension('gd')]
    public function testLeavesAnObjToTheBrowserWithoutTheMemoryForItAndItsTextures(): void
    {
        $model = $this->withLibrary(self::TEXTURED, "newmtl wood\nmap_Kd wood.png\n", ['wood.png' => self::red()], size: 1048576);
        // Enough for the model alone, four times its size, and not for its textures' share as well
        ini_set('memory_limit', (string) (memory_get_usage() + 64 * 1048576 + 4 * 1048576 + 8 * 1048576));

        $this->assertNull($this->service()->draw($model));
    }

    public function testLeavesAnObjToTheBrowserWhenItsTextureIsNotFound(): void
    {
        $this->assertNull($this->service()->draw($this->withLibrary(self::TEXTURED, "newmtl wood\nmap_Kd wood.png\n")));
    }

    public function testLeavesAnObjToTheBrowserWhenItsTextureIsNoPicture(): void
    {
        $this->assertNull($this->service()->draw($this->withLibrary(self::TEXTURED, "newmtl wood\nmap_Kd wood.png\n", ['wood.png' => 'not a picture'])));
    }

    public function testWhichFilesItMayDraw(): void
    {
        $service = $this->service();

        foreach (['a.stl', 'a.OBJ', 'a.ply', 'a.glb', 'a.3mf'] as $name) {
            $this->assertTrue($service->mayDraw($name, 100), $name);
            $this->assertFalse($service->mayDraw($name, 0), $name);
            $this->assertFalse($service->mayDraw($name, ModelDrawingService::MAX_BYTES + 1), $name);
        }
        foreach (['a.gltf', 'a.fbx', 'a.gcode', 'a.step', 'stl', 'plate.gcode.3mf'] as $name) {
            $this->assertFalse($service->mayDraw($name, 100), $name);
        }
    }

    public function testDrawsAFile(): void
    {
        $this->assertStringStartsWith("\x89PNG", (string) $this->service()->draw($this->file('part.obj', self::OBJ)));
    }

    public function testAFileLongerThanItsBeginningIsReadWhole(): void
    {
        $long = str_repeat("# a comment that goes on\n", 20000) . self::OBJ;

        $this->assertNotNull($this->service()->draw($this->file('part.obj', $long)));
    }

    public function testOneLeftToTheBrowserIsNotReadWhole(): void
    {
        $stream = fopen('php://memory', 'r+b');
        fwrite($stream, "mtllib chair.mtl\n" . str_repeat("v 0 0 0\n", 200000));
        rewind($stream);
        $file = $this->createMock(File::class);
        $file->method('getName')->willReturn('chair.obj');
        $file->method('getSize')->willReturn(1600000);
        $file->method('fopen')->willReturnCallback(static function () use ($stream) {
            stream_filter_register('threedviewer.count', CountingFilter::class);
            stream_filter_append($stream, 'threedviewer.count', STREAM_FILTER_READ);

            return $stream;
        });
        CountingFilter::$read = 0;

        $this->assertNull($this->service()->draw($file));
        $this->assertLessThan(400000, CountingFilter::$read);
    }

    public function testIsNotBegunWithoutTheMemoryForIt(): void
    {
        ini_set('memory_limit', (string) (memory_get_usage() + 80 * 1048576));
        $file = $this->file('part.ply', 'ply', 20 * 1048576);
        $file->expects($this->never())->method('fopen');

        $this->assertNull($this->service()->draw($file));
    }

    /** Whether a model that wasn't drawn would not be at the next visit either */
    private function settled(File $file): bool
    {
        $settled = true;
        $this->assertNull($this->service()->draw($file, $settled));

        return $settled;
    }

    public function testWhatIsWrongWithTheModelItselfStays(): void
    {
        $this->assertTrue($this->settled($this->file('part.stl', 'this is no model')));
        // Past the beginning that is looked at first
        $this->assertTrue($this->settled($this->file('part.obj', str_repeat("# a comment that goes on\n", 20000) . "curv 0 1 1 2\nvt\nend\n")));
        $this->assertTrue($this->settled($this->file('part.3mf', 'this is no package')));
    }

    public function testWhatIsNotTheModelsDoingMayPass(): void
    {
        $library = $this->withLibrary(self::TEXTURED, "newmtl wood\nmap_Kd wood.png\n");
        $this->assertFalse($this->settled($library), 'a texture that is not there yet');

        $closed = $this->createMock(File::class);
        $closed->method('getName')->willReturn('part.stl');
        $closed->method('getSize')->willReturn(500);
        $closed->method('fopen')->willReturn(false);
        $this->assertFalse($this->settled($closed), 'a storage that does not open it');
        $this->assertFalse($this->settled($this->file('part.stl', 'cut off', 500)), 'a storage that gives a part of it');

        ini_set('memory_limit', (string) (memory_get_usage() + 80 * 1048576));
        $this->assertFalse($this->settled($this->file('part.ply', 'ply', 20 * 1048576)), 'no memory for it now');
    }

    /** Its header names a chunk that takes more memory than is left */
    public function testMemoryThatRunsShortWhileItIsReadMayPass(): void
    {
        $json = str_pad('{"asset":{"version":"2.0"}}', 1048576);
        $glb = pack('VVV', 0x46546C67, 2, 20 + strlen($json)) . pack('VV', strlen($json), 0x4E4F534A) . $json;
        $file = $this->file('part.glb', $glb);
        ini_set('memory_limit', (string) (memory_get_usage() + 72 * 1048576));

        $this->assertFalse($this->settled($file));
    }

    public function testADrawnModelIsNotSettled(): void
    {
        $settled = true;

        $this->assertNotNull($this->service()->draw($this->file('part.obj', self::OBJ), $settled));
        $this->assertFalse($settled);
    }
}

/** Counts what is read of a stream. */
class CountingFilter extends \php_user_filter
{
    public static int $read = 0;

    public function filter($in, $out, &$consumed, bool $closing): int
    {
        while ($bucket = stream_bucket_make_writeable($in)) {
            self::$read += $bucket->datalen;
            $consumed += $bucket->datalen;
            stream_bucket_append($out, $bucket);
        }

        return PSFS_PASS_ON;
    }
}

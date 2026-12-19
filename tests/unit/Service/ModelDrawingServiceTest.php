<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\ModelDrawingService;
use OCP\Files\File;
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

    public function testWhichFilesItMayDraw(): void
    {
        $service = new ModelDrawingService();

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
        $this->assertStringStartsWith("\x89PNG", (string) (new ModelDrawingService())->draw($this->file('part.obj', self::OBJ)));
    }

    public function testAFileLongerThanItsBeginningIsReadWhole(): void
    {
        $long = str_repeat("# a comment that goes on\n", 20000) . self::OBJ;

        $this->assertNotNull((new ModelDrawingService())->draw($this->file('part.obj', $long)));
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

        $this->assertNull((new ModelDrawingService())->draw($file));
        $this->assertLessThan(400000, CountingFilter::$read);
    }

    public function testIsNotBegunWithoutTheMemoryForIt(): void
    {
        ini_set('memory_limit', (string) (memory_get_usage() + 80 * 1048576));
        $file = $this->file('part.ply', 'ply', 20 * 1048576);
        $file->expects($this->never())->method('fopen');

        $this->assertNull((new ModelDrawingService())->draw($file));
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

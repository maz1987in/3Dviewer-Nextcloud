<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Db\Alignment;
use OCA\ThreeDViewer\Db\AlignmentMapper;
use OCA\ThreeDViewer\Service\AlignmentService;
use OCA\ThreeDViewer\Service\Exception\InvalidFileSettingException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

class AlignmentServiceTest extends TestCase
{
    private const MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12.5, -3, 0.25, 1];

    /** The files' contents the fit was found for */
    private const TAG = 'b1946ac92492d2347c6235b4d2611184aaaaaaaa';

    private AlignmentMapper&MockObject $mapper;
    private AlignmentService $service;

    protected function setUp(): void
    {
        $this->mapper = $this->createMock(AlignmentMapper::class);
        $time = $this->createMock(ITimeFactory::class);
        $time->method('getTime')->willReturn(1_800_000_000);
        $this->service = new AlignmentService($this->mapper, $time);
    }

    /** @return array<string, array{0: mixed, 1: array{0: string, 1: int}}> */
    public static function keys(): array
    {
        return [
            'another file' => ['file-42', ['file', 42]],
            'a version' => ['version-1765000000', ['version', 1_765_000_000]],
        ];
    }

    /** @param array{0: string, 1: int} $expected */
    #[DataProvider('keys')]
    public function testReadsAKey(mixed $with, array $expected): void
    {
        $this->assertSame($expected, AlignmentService::checkedWith($with));
    }

    /** @return array<string, array{0: mixed}> */
    public static function badKeys(): array
    {
        return [
            'no kind' => ['42'],
            'unknown kind' => ['folder-42'],
            'zero' => ['file-0'],
            'negative' => ['file--1'],
            'not a number' => ['file-abc'],
            'too long' => ['version-' . str_repeat('9', 30)],
            'not a string' => [42],
        ];
    }

    #[DataProvider('badKeys')]
    public function testRefusesAnythingElseAsAKey(mixed $with): void
    {
        $this->expectException(InvalidFileSettingException::class);
        AlignmentService::checkedWith($with);
    }

    public function testGivesNothingForAPairNeverSaved(): void
    {
        $this->mapper->method('findPair')->with(7, 'file-42')->willReturn(null);

        $this->assertNull($this->service->find(7, 'file-42', self::TAG));
    }

    public function testGivesNothingForAFitFoundForFilesSinceChanged(): void
    {
        $this->mapper->method('findPair')->willReturn($this->alignment());

        $this->assertNull($this->service->find(7, 'file-42', 'another-content'));
    }

    public function testGivesASavedFitBack(): void
    {
        $this->mapper->method('findPair')->with(7, 'version-1765000000')->willReturn($this->alignment());

        $this->assertSame(
            ['matrix' => array_map('floatval', self::MATRIX), 'medianMm' => 0.12, 'openScale' => 25.4, 'updatedBy' => 'alice', 'updatedAt' => 1_700_000_000],
            $this->service->find(7, 'version-1765000000', self::TAG),
        );
    }

    public function testSavesANewFit(): void
    {
        $this->mapper->method('findPair')->willReturn(null);
        $this->mapper->method('countByFile')->with(7)->willReturn(3);
        $this->mapper->expects($this->once())->method('insert')->with($this->callback(
            fn (Alignment $a) => $a->getFileId() === 7 && $a->getWithKey() === 'file-42'
                && json_decode($a->getMatrix(), true) == self::MATRIX && $a->getMedianMm() === 0.12
                && $a->getOpenScale() === 2.0 && $a->getContentTag() === self::TAG
                && $a->getUpdatedBy() === 'bob' && $a->getUpdatedAt() === 1_800_000_000
        ))->willReturnArgument(0);

        $saved = $this->service->save(7, 'file-42', self::MATRIX, 0.12, 2, self::TAG, 'bob');

        $this->assertSame(array_map('floatval', self::MATRIX), $saved['matrix']);
        $this->assertSame('bob', $saved['updatedBy']);
    }

    public function testSavingAgainReplacesTheFit(): void
    {
        $this->mapper->method('findPair')->willReturn($this->alignment());
        $this->mapper->expects($this->never())->method('insert');
        $this->mapper->expects($this->once())->method('update')
            ->with($this->callback(fn (Alignment $a) => $a->getMedianMm() === 0.5 && $a->getUpdatedBy() === 'bob' && $a->getContentTag() === 'new-content'))
            ->willReturnArgument(0);

        $this->assertSame(0.5, $this->service->save(7, 'file-42', self::MATRIX, 0.5, 1.0, 'new-content', 'bob')['medianMm']);
    }

    /** @return array<string, array{0: mixed, 1: mixed, 2?: mixed}> */
    public static function badFits(): array
    {
        $short = array_slice(self::MATRIX, 0, 15);
        $infinite = self::MATRIX;
        $infinite[3] = INF;
        $text = self::MATRIX;
        $text[0] = '1';
        $huge = self::MATRIX;
        $huge[12] = 1e12;

        return [
            'fifteen numbers' => [$short, 0.1],
            'not finite' => [$infinite, 0.1],
            'text' => [$text, 0.1],
            'too large' => [$huge, 0.1],
            'not a list' => [['a' => 1], 0.1],
            'no matrix' => [null, 0.1],
            'negative median' => [self::MATRIX, -1],
            'median not a number' => [self::MATRIX, '0.1'],
            'no scale' => [self::MATRIX, 0.1, null],
            'zero scale' => [self::MATRIX, 0.1, 0],
            'negative scale' => [self::MATRIX, 0.1, -1.0],
            'scale not finite' => [self::MATRIX, 0.1, INF],
            'scale as text' => [self::MATRIX, 0.1, '1'],
            'scale too large' => [self::MATRIX, 0.1, 1e12],
        ];
    }

    #[DataProvider('badFits')]
    public function testRefusesAMatrixMedianOrScaleThatIsNotAFit(mixed $matrix, mixed $median, mixed $scale = 1.0): void
    {
        $this->mapper->expects($this->never())->method('insert');
        $this->mapper->expects($this->never())->method('update');
        $this->expectException(InvalidFileSettingException::class);

        $this->service->save(7, 'file-42', $matrix, $median, $scale, self::TAG, 'bob');
    }

    public function testAModelKeepsAtMostAHundredFits(): void
    {
        $this->mapper->method('findPair')->willReturn(null);
        $this->mapper->method('countByFile')->willReturn(AlignmentService::MAX_PER_MODEL);
        $this->mapper->expects($this->never())->method('insert');
        $this->expectException(InvalidFileSettingException::class);

        $this->service->save(7, 'file-42', self::MATRIX, 0.1, 1.0, self::TAG, 'bob');
    }

    public function testAConcurrentFirstSaveUpdatesTheOtherOne(): void
    {
        $raced = $this->alignment();
        $this->mapper->method('findPair')->willReturnOnConsecutiveCalls(null, $raced);
        $this->mapper->method('countByFile')->willReturn(0);
        $this->mapper->method('insert')->willThrowException(new class ('unique') extends Exception {
            public function getReason(): ?int
            {
                return self::REASON_UNIQUE_CONSTRAINT_VIOLATION;
            }
        });
        $this->mapper->expects($this->once())->method('update')->with($raced)->willReturnArgument(0);

        $this->assertSame(0.3, $this->service->save(7, 'file-42', self::MATRIX, 0.3, 1.0, self::TAG, 'bob')['medianMm']);
    }

    public function testForgetsAFit(): void
    {
        $this->mapper->expects($this->once())->method('deletePair')->with(7, 'file-42');

        $this->service->forget(7, 'file-42');
    }

    private function alignment(): Alignment
    {
        $alignment = new Alignment();
        $alignment->setFileId(7);
        $alignment->setWithKey('file-42');
        $alignment->setMatrix(json_encode(self::MATRIX));
        $alignment->setMedianMm(0.12);
        $alignment->setOpenScale(25.4);
        $alignment->setContentTag(self::TAG);
        $alignment->setUpdatedBy('alice');
        $alignment->setUpdatedAt(1_700_000_000);

        return $alignment;
    }
}

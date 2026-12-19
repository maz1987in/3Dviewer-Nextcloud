<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Room;
use PHPUnit\Framework\TestCase;

class RoomTest extends TestCase
{
    /**
     * @dataProvider ways
     */
    public function testGivesTheLightFromEachWay(array $way, float $rough, float $light): void
    {
        self::assertEqualsWithDelta($light, Room::light($way, $rough), 0.005);
    }

    /**
     * @return array<string, array{array{float, float, float}, float, float}>
     */
    public static function ways(): array
    {
        return [
            'up' => [[0.0, 1.0, 0.0], 1.0, 1.63],
            'down' => [[0.0, -1.0, 0.0], 1.0, 0.52],
            'along +X' => [[1.0, 0.0, 0.0], 1.0, 0.91],
            'along +Z' => [[0.0, 0.0, 1.0], 1.0, 1.69],
            'along -X' => [[-1.0, 0.0, 0.0], 1.0, 0.76],
            'along -Z' => [[0.0, 0.0, -1.0], 1.0, 0.67],
            'a mirror' => [[0.0, 0.0, 1.0], 0.0, 3.01],
            'between two roughnesses' => [[0.0, 0.0, 1.0], 0.875, 1.90],
            'just short of all the way around' => [[1.0, 0.0, -1e-9], 1.0, 0.91],
        ];
    }

    public function testReflectsMoreWhateverTheColourTheFlatterItIsSeen(): void
    {
        self::assertEqualsWithDelta(0.0, Room::grazing(0.5, 1.0), 0.001);
        self::assertEqualsWithDelta(0.176, Room::grazing(0.5, 0.0), 0.001);
        self::assertGreaterThan(Room::grazing(0.5, 0.3), Room::grazing(0.5, 0.1));
    }
}

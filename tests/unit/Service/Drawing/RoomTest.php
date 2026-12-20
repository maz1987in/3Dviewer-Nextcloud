<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Room;
use OCA\ThreeDViewer\Service\Drawing\RoomLight;
use PHPUnit\Framework\TestCase;

/**
 * The light expected is what WebGL reads of the browser's room (src/utils/metalReflections.js).
 */
class RoomTest extends TestCase
{
    /**
     * @dataProvider ways
     */
    public function testGivesTheLightFromEachWay(array $way, float $rough, float $light): void
    {
        $length = sqrt($way[0] ** 2 + $way[1] ** 2 + $way[2] ** 2);

        self::assertEqualsWithDelta($light, Room::light([$way[0] / $length, $way[1] / $length, $way[2] / $length], $rough), 0.005);
    }

    /**
     * @return array<string, array{array{float, float, float}, float, float}>
     */
    public static function ways(): array
    {
        return [
            'up' => [[0.0, 1.0, 0.0], 1.0, 1.485],
            'down' => [[0.0, -1.0, 0.0], 1.0, 0.594],
            'along +X' => [[1.0, 0.0, 0.0], 1.0, 1.050],
            'along +Z' => [[0.0, 0.0, 1.0], 1.0, 1.555],
            'along -X' => [[-1.0, 0.0, 0.0], 1.0, 0.918],
            'along -Z' => [[0.0, 0.0, -1.0], 1.0, 0.735],
            'a mirror' => [[0.0, 0.0, 1.0], 0.0, 0.327],
            'a mirror, off the middle' => [[0.3, 1.0, 0.2], 0.0, 1.036],
            'between two roughnesses' => [[0.0, 0.0, 1.0], 0.875, 1.632],
            'near a corner of the cube' => [[0.5, 0.6, 0.7], 0.4, 1.232],
            'across an edge' => [[0.9, 0.1, 1.0], 0.7, 1.361],
        ];
    }

    public function testIsTheRoomTheBrowserHas(): void
    {
        $browser = (string) file_get_contents(__DIR__ . '/../../../../src/utils/metalRoom.js');

        self::assertStringContainsString("ROOM = '" . RoomLight::BYTES . "'", $browser);
        self::assertStringContainsString('ROOM_SIZE = ' . RoomLight::SIZE . "\n", $browser);
        self::assertStringContainsString('ROOM_LEVELS = ' . RoomLight::LEVELS . "\n", $browser);
    }

    public function testReflectsMoreWhateverTheColourTheFlatterItIsSeen(): void
    {
        self::assertEqualsWithDelta(0.0, Room::grazing(0.5, 1.0), 0.001);
        self::assertEqualsWithDelta(0.176, Room::grazing(0.5, 0.0), 0.001);
        self::assertGreaterThan(Room::grazing(0.5, 0.3), Room::grazing(0.5, 0.1));
    }
}

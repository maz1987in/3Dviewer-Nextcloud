<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Whether there is memory left for a step. Running out of it can't be caught, so a step that
 * might is not begun.
 */
final class Memory
{
    /** What drawing takes whatever the model, measured and rounded up. */
    public const BASE = 67108864;

    /** What is left of that once what is seen of a model is known and only its colours aren't. */
    public const TO_COLOR = 25165824;

    private static int $shortages = 0;

    /**
     * How often there wasn't enough, in this process: whether a picture was given up for that
     * shows in the difference.
     */
    public static function shortages(): int
    {
        return self::$shortages;
    }

    /**
     * @param int|float $bytes What the step takes
     * @param int $base What drawing takes on top of it
     */
    public static function has(int|float $bytes, int $base = self::BASE): bool
    {
        // 512M or 1G, or a number of bytes
        $setting = trim((string) ini_get('memory_limit'));
        $limit = (int) $setting * match (strtoupper(substr($setting, -1))) {
            'G' => 1073741824,
            'M' => 1048576,
            'K' => 1024,
            default => 1,
        };

        if ($limit <= 0 || $bytes + $base < $limit - memory_get_usage()) {
            return true;
        }
        self::$shortages++;

        return false;
    }
}

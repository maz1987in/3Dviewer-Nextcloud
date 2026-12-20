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
    private const BASE = 67108864;

    /**
     * @param int|float $bytes What the step takes, on top of BASE
     */
    public static function has(int|float $bytes): bool
    {
        // 512M or 1G, or a number of bytes
        $setting = trim((string) ini_get('memory_limit'));
        $limit = (int) $setting * match (strtoupper(substr($setting, -1))) {
            'G' => 1073741824,
            'M' => 1048576,
            'K' => 1024,
            default => 1,
        };

        return $limit <= 0 || $bytes + self::BASE < $limit - memory_get_usage();
    }
}

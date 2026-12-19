<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * How long one picture may take.
 *
 * A picture that can't be made is asked for again each time its folder is opened, so a
 * server too slow for a model has to find out early, not at the deadline every time.
 */
final class Deadline
{
    /** Before this much has passed, the pace says little. */
    private const FIRST_LOOK = 0.15;

    private readonly float $start;

    public function __construct(
        private readonly float $seconds,
    ) {
        $this->start = microtime(true);
    }

    public function passed(): bool
    {
        return $this->left() < 0;
    }

    /**
     * @return float Seconds until it passes, below 0 once it has
     */
    public function left(): float
    {
        return $this->start + $this->seconds - microtime(true);
    }

    /**
     * Whether a step that has come this far would, at its pace, be done in time.
     *
     * @param float $done How much of the step is done, 0 to 1
     * @param float $share How much of the time may be gone once it is, 0 to 1
     */
    public function keepsUp(float $done, float $share): bool
    {
        $spent = microtime(true) - $this->start;

        return $spent < self::FIRST_LOOK || $spent <= $this->seconds * $share * max($done, 1e-6);
    }
}

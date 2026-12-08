<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Cron;

use OCA\ThreeDViewer\Db\AlignmentMapper;
use OCA\ThreeDViewer\Db\FileSettingMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;
use Psr\Log\LoggerInterface;

/**
 * Removes the settings and saved alignments of models that have been permanently deleted.
 *
 * @psalm-suppress UnusedClass Registered via info.xml background-jobs at runtime.
 */
class CleanupOrphanFileSettings extends TimedJob
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        ITimeFactory $time,
        private readonly FileSettingMapper $mapper,
        private readonly AlignmentMapper $alignments,
        private readonly LoggerInterface $logger,
    ) {
        parent::__construct($time);
        $this->setInterval(86400);
        $this->setTimeSensitivity(self::TIME_INSENSITIVE);
    }

    protected function run(mixed $argument): void
    {
        $settings = $this->mapper->deleteOrphans();
        $alignments = $this->alignments->deleteOrphans();
        if ($settings > 0 || $alignments > 0) {
            $this->logger->info('3D Viewer removed settings of deleted models', ['settings' => $settings, 'alignments' => $alignments]);
        }
    }
}

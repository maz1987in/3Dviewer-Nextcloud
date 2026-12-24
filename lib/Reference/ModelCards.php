<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Reference;

use OCP\Collaboration\Reference\IReferenceManager;
use Psr\Log\LoggerInterface;

/**
 * The cached cards of links to a model (ModelReferenceProvider), which Nextcloud keeps for
 * an hour.
 */
class ModelCards
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly IReferenceManager $references,
        private readonly LoggerInterface $logger,
    ) {
    }

    /**
     * Drop a model's cached cards once its thumbnail is stored: one resolved before was made
     * without it. The thumbnail is stored by now, so a failure here is not the caller's; the
     * cards catch up when Nextcloud's cache expires.
     */
    public function forget(int $fileId): void
    {
        try {
            $this->references->invalidateCache(ModelReferenceProvider::cachePrefixFor($fileId));
        } catch (\Throwable $e) {
            $this->logger->warning('Could not clear the cached link previews of a 3D model', [
                'fileId' => $fileId,
                'exception' => $e,
            ]);
        }
    }
}

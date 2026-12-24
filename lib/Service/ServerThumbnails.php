<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\Files\File;

/**
 * The thumbnails made without a browser: the picture a file carries of itself
 * (EmbeddedThumbnailService), or one drawn here (ModelDrawingService).
 */
class ServerThumbnails
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly EmbeddedThumbnailService $embedded,
        private readonly ModelDrawingService $drawing,
    ) {
    }

    /**
     * Whether a file is of a kind and a size one may be made for. Whether one is, is only
     * known once the file is read, which this does not do.
     */
    public function mayMake(string $name, int $size): bool
    {
        return $this->embedded->mayHold(pathinfo($name, PATHINFO_EXTENSION)) || $this->drawing->mayDraw($name, $size);
    }

    /**
     * @param bool $settled Set to whether one that wasn't made wouldn't be the next time either
     *   (ModelDrawingService::draw())
     * @return ?string A PNG that ThumbnailService accepts, or null when the browser has to make it
     * @throws \Throwable If the storage can't be read
     */
    public function make(File $file, bool &$settled = false): ?string
    {
        return $this->embedded->extract($file) ?? $this->drawing->draw($file, $settled);
    }
}

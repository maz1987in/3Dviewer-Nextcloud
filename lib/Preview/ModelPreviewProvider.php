<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Preview;

use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Reference\ModelCards;
use OCA\ThreeDViewer\Service\ServerThumbnails;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCA\ThreeDViewer\Service\ThumbnailStoreResult;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\IImage;
use OCP\Preview\IProviderV2;
use Psr\Log\LoggerInterface;

/**
 * Preview provider for 3D model files.
 *
 * Nextcloud caches the preview this provider returns per file, for every user, so the
 * provider must not depend on who is asking: it is called for other users, by cron and
 * for public-link visitors, none of whom have the session that uploaded the thumbnail.
 * Thumbnails are stored once per file version (see ThumbnailService), so a lookup by
 * file id and ETag serves any reader and never serves a thumbnail of an older version.
 *
 * A file with none yet may carry a picture of itself, as G-code, 3MF and FreeCAD files do
 * (EmbeddedThumbnailService), and a model in plain colours is drawn here
 * (ModelDrawingService); see ServerThumbnails. Either is stored as the version's thumbnail the first time it is
 * asked for, so clients without a browser, such as the mobile apps, see it too.
 *
 * This provider can be enabled/disabled by Nextcloud admins via the
 * `enabledPreviewProviders` config option in config/config.php:
 *
 * 'enabledPreviewProviders' => [
 *     'OC\Preview\Image',
 *     'OC\Preview\TXT',
 *     'OCA\ThreeDViewer\Preview\ModelPreviewProvider',
 * ],
 *
 * When enabled, this provider returns the stored thumbnail of a model file. When
 * disabled, or when there is no thumbnail for the current version, Nextcloud falls
 * back to the custom filetype SVG icons registered via mimetypemapping.json.
 */
class ModelPreviewProvider implements IProviderV2
{
    public function __construct(
        private readonly ThumbnailService $thumbnailService,
        private readonly ServerThumbnails $serverThumbnails,
        private readonly ModelCards $cards,
        private readonly LoggerInterface $logger,
    ) {
    }

    /**
     * Get the supported MIME type regex for this provider.
     *
     * Derived from the supported formats, so formats whose MIME type is not `model/*`
     * (ifc, fcstd, gcode) are covered too.
     *
     * @return string Regex pattern matching supported MIME types
     */
    public function getMimeType(): string
    {
        return SupportedFormats::getPreviewMimeRegex();
    }

    /**
     * Check if this provider can generate a preview for a given file.
     *
     * True if there is a stored thumbnail for the file's current version, or if the file
     * is of a kind that may carry its own or that the server draws: this runs for every file of a listing, so the
     * file is not opened to find out. Nextcloud falls back to the filetype icon when
     * getThumbnail() then finds none, and for files that haven't been viewed yet.
     *
     * @param FileInfo $file The file info to check
     * @return bool True if we may have a thumbnail available
     */
    public function isAvailable(FileInfo $file): bool
    {
        if (!$this->isThumbnailFormat($file->getName())) {
            return false;
        }

        $key = $this->versionKey($file->getId(), $file->getEtag());
        if ($key === null) {
            return false;
        }
        if ($this->serverThumbnails->mayMake($file->getName(), (int) $file->getSize())) {
            return true;
        }

        try {
            return $this->thumbnailService->has($key[0], $key[1]);
        } catch (\Throwable $e) {
            // A broken thumbnail store must not break a folder listing.
            $this->logger->warning('Could not check for a stored thumbnail', ['exception' => $e, 'fileId' => $key[0]]);

            return false;
        }
    }

    /**
     * Generate a preview image for a 3D model file.
     *
     * Returns the stored client-generated thumbnail if there is one for the file's
     * current version, otherwise null to use filetype icons.
     *
     * @param File $file The file to generate a preview for
     * @param int $maxX Maximum width of the preview
     * @param int $maxY Maximum height of the preview
     * @return IImage|null The preview image, or null if not available
     */
    public function getThumbnail(File $file, int $maxX, int $maxY): ?IImage
    {
        if (!$this->isThumbnailFormat($file->getName())) {
            return null;
        }

        $key = $this->versionKey($file->getId(), $file->getEtag());
        if ($key === null) {
            return null;
        }

        try {
            $bytes = $this->thumbnailService->get($key[0], $key[1]) ?? $this->make($file, $key[0], $key[1]);
            if ($bytes === null) {
                return null;
            }

            $image = $this->createImage($bytes);
            if ($image === null) {
                return null;
            }

            if ($image->width() > $maxX || $image->height() > $maxY) {
                $image->resize(max($maxX, $maxY));
            }

            return $image;
        } catch (\Throwable $e) {
            // Unreadable or undecodable thumbnail: fall back to the filetype icon.
            $this->logger->warning('Could not load the stored thumbnail', ['exception' => $e, 'fileId' => $key[0]]);

            return null;
        }
    }

    /**
     * The picture the file carries, or one drawn here, kept as its thumbnail from now on.
     *
     * Nextcloud asks for a preview that wasn't there again at every visit to the folder, so
     * a model that can't be drawn is not read again for a day.
     */
    private function make(File $file, int $fileId, string $etag): ?string
    {
        if ($this->thumbnailService->isRefused($fileId, $etag)) {
            return null;
        }

        $settled = false;
        $png = $this->serverThumbnails->make($file, $settled);

        try {
            if ($png === null) {
                if ($settled) {
                    $this->thumbnailService->noteRefusal($fileId, $etag);
                }

                return null;
            }
            $stored = $this->thumbnailService->store($fileId, $etag, $png);
        } catch (\Throwable $e) {
            // Shown all the same; it is made again next time
            $this->logger->warning('Could not store the thumbnail made of a model', ['exception' => $e, 'fileId' => $fileId]);

            return $png;
        }
        if ($stored === ThumbnailStoreResult::Stored) {
            $this->cards->forget($fileId);
        }

        return $png;
    }

    /**
     * Seam for testing: `\OCP\Image` extends a server-internal class and cannot be
     * constructed in a unit test.
     *
     * @return IImage|null The decoded image, or null if the bytes are not an image
     */
    protected function createImage(string $data): ?IImage
    {
        /** @var IImage $image */
        $image = new \OCP\Image();

        return $image->loadFromData($data) ? $image : null;
    }

    private function isThumbnailFormat(string $name): bool
    {
        return in_array(strtolower(pathinfo($name, PATHINFO_EXTENSION)), SupportedFormats::getThumbnailExtensions(), true);
    }

    /**
     * @return array{int, string}|null The thumbnail key, or null when the file has no id or ETag
     */
    private function versionKey(?int $fileId, ?string $etag): ?array
    {
        if ($fileId === null || $etag === null || $etag === '') {
            return null;
        }

        return [$fileId, $etag];
    }
}

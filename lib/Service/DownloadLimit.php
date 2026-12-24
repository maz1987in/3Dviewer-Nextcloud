<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\Files\File;
use OCP\Files\Storage\ISharedStorage;
use OCP\Share\IShare;

/**
 * What Nextcloud allows with a file someone received from a colleague who turned "Allow
 * download" off for the share. The app's own routes keep to it, as core's ViewOnlyPlugin does
 * for WebDAV.
 *
 * It says what is offered, and is not copy protection: a browser that shows a model has it.
 */
final class DownloadLimit
{
    /**
     * Whether the user may download the file, at any of the places they have it.
     *
     * @param list<File> $places
     */
    public static function allowsDownload(array $places): bool
    {
        foreach ($places as $place) {
            if (self::limitingShare($place) === null) {
                return true;
            }
        }

        return false;
    }

    /**
     * Whether the file's content may be sent to show it. Null where Nextcloud doesn't tell
     * showing from downloading, and refuses both: 31.
     */
    public static function allowsViewing(File $file): ?bool
    {
        $share = self::limitingShare($file);
        if ($share === null) {
            return true;
        }

        // Since Nextcloud 32; the administrator's setting for shares without download
        return method_exists($share, 'canSeeContent') ? $share->canSeeContent() === true : null;
    }

    /**
     * Of the places a user has a file, the one that allows most: they may have received it
     * more than once, with download and without.
     *
     * @param non-empty-list<File> $places
     */
    public static function leastLimited(array $places): File
    {
        $best = $places[0];
        foreach ($places as $place) {
            if (self::limitingShare($place) === null) {
                return $place;
            }
            if (self::allowsViewing($place) === true) {
                $best = $place;
            }
        }

        return $best;
    }

    /** The share the user received the file by, when it has download turned off. */
    private static function limitingShare(File $file): ?IShare
    {
        $storage = $file->getStorage();
        if (!$storage->instanceOfStorage(ISharedStorage::class)) {
            return null;
        }
        // Of a wrapper too, which passes the call on
        $share = $storage->getShare();

        // canDownload() is only there since 31.0.15 and 32.0.7
        return $share->getAttributes()?->getAttribute('permissions', 'download') === false ? $share : null;
    }
}

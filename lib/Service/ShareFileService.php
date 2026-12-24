<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Service\Exception\UnsupportedFileTypeException;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Share\Exceptions\ShareNotFound;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;

/**
 * Resolve 3D model files through a public share token (anonymous access path).
 * Supports selecting the shared root file or a child by file id.
 */
/**
 * @psalm-suppress PossiblyUnusedMethod Constructed by DI container runtime.
 */
class ShareFileService
{
    /** @psalm-suppress PossiblyUnusedMethod Constructed via DI container */
    public function __construct(
        private readonly ShareManager $shareManager,
        private readonly ModelFileSupport $support,
        private readonly ModelDependencyResolver $dependencies,
        private readonly CompanionAudience $audience,
        private readonly NoteAccess $access,
    ) {
    }

    /**
     * Resolve the shared node then optionally narrow to a child file by id.
     * @throws NotFoundException
     * @throws UnsupportedFileTypeException
     */
    public function getFileFromShare(string $token, ?int $fileId = null): File
    {
        return $this->fileOf($this->loadLinkShare($token), $fileId);
    }

    /**
     * @throws NotFoundException
     * @throws UnsupportedFileTypeException
     */
    private function fileOf(IShare $share, ?int $fileId): File
    {
        $node = $share->getNode();
        if ($fileId !== null && $node instanceof Folder) {
            $node = $this->fileInFolder($node, $fileId);
        }
        if (!$node instanceof File) {
            throw new NotFoundException('Shared node is not a file');
        }
        $ext = strtolower($node->getExtension());
        if (!$this->support->isSupported($ext)) {
            throw new UnsupportedFileTypeException('Unsupported file type', 0, null, $ext);
        }

        return $node;
    }

    /**
     * Locate a companion file — material, texture or glTF buffer — that the shared model
     * declares, by the name the client read out of the model.
     *
     * Three questions, each of its own: the share must be publicly readable and, for a model
     * shared on its own, whoever chose the names must see the files they name (here); and
     * the model must actually point at that name (ModelDependencyResolver).
     *
     * @throws NotFoundException
     * @throws UnsupportedFileTypeException
     */
    public function getDependencyFromShare(string $token, int $fileId, string $name): File
    {
        $share = $this->loadLinkShare($token);
        $model = $this->fileOf($share, $fileId);
        if ($share->getNode() instanceof Folder) {
            // What lies beside the model is shared by the same link
            return $this->dependencies->resolve($model, $name);
        }

        $model = $this->asItsSharerHasIt($share, $model);
        $companion = $this->dependencies->resolve($model, $name);
        if (!ModelDependencyResolver::onSameMount($companion, $model)) {
            throw new NotFoundException('Not beside the model');
        }

        return $companion;
    }

    /**
     * A model shared on its own, where the person who made the link has it, for the files
     * beside it that the link may serve: those that person sees there too.
     *
     * getNode() gives the model in its owner's files even when a recipient made the link, and
     * the names in it are the choice of whoever can edit it. So nothing beside it is served
     * once someone can edit it without its folder, nor for a link made by someone who has the
     * model alone.
     *
     * @throws NotFoundException
     */
    private function asItsSharerHasIt(IShare $share, File $model): File
    {
        if (($share->getPermissions() & Constants::PERMISSION_UPDATE) !== 0 || $this->audience->isEditedAlone($model)) {
            throw new NotFoundException('The model can be edited without the files beside it');
        }

        $places = $share->getSharedBy() === $share->getShareOwner()
            ? [$model]
            : $this->access->forUser($model->getId(), $share->getSharedBy())->files ?? [];
        foreach ($places as $place) {
            if (!CompanionAudience::isSharedAlone($place)) {
                return $place;
            }
        }

        throw new NotFoundException('The files beside the model are not its sharer\'s to share');
    }

    /**
     * A file in a shared folder, by its id: one lookup however large the folder is, where
     * listing it would read every subfolder for each request, and all of them for an id that
     * is not there.
     *
     * The ids of the owner's other files are known to getById() too, so that a file lies in
     * the folder is checked here as well; what a link shares does not rest on one check.
     */
    private function fileInFolder(Folder $folder, int $fileId): ?File
    {
        foreach ($folder->getById($fileId) as $node) {
            if ($node instanceof File && $folder->getRelativePath($node->getPath()) !== null) {
                return $node;
            }
        }

        return null;
    }

    /**
     * @throws NotFoundException
     */
    private function loadLinkShare(string $token): IShare
    {
        $share = $this->findValidLinkShare($token);
        if ($share === null) {
            throw new NotFoundException('Share not found');
        }

        return $share;
    }

    /**
     * Resolve a token to a share that is actually publicly shareable.
     *
     * `getShareByToken()` matches on the token alone, so it happily returns shares
     * that have expired or were never public to begin with. Everything reachable
     * without a session must go through this method.
     *
     * Password protection is deliberately NOT checked here: whether the caller
     * satisfied the password is a request-scoped question answered by
     * PublicShareController, which needs the share (and its password hash) in hand
     * to do so. Callers outside that flow must not use this to bypass it.
     */
    public function findValidLinkShare(string $token): ?IShare
    {
        try {
            // Some Nextcloud versions expose getShareByToken(string $token): ?IShare
            $share = $this->shareManager->getShareByToken($token);
        } catch (ShareNotFound) {
            // How the manager reports an unknown *or expired* share. Without this the
            // exception escapes as a 500 and leaks that the token once existed.
            return null;
        }

        // Nextcloud 31/32 declare getShareByToken() as nullable and 33+ do not, so this
        // defensive check reads as a contradiction on the newer branches. It is
        // suppressed per-file in psalm.xml rather than with an annotation here, because
        // php-cs-fixer rewrites the docblock into a plain comment and psalm then ignores
        // the annotation. The check stays while info.xml declares min-version 31.
        if ($share === null) {
            return null;
        }

        // Only link and email shares are reachable anonymously; a user or group
        // share carries a token too, but reaching it requires being that user.
        $shareType = $share->getShareType();
        if ($shareType !== IShare::TYPE_LINK && $shareType !== IShare::TYPE_EMAIL) {
            return null;
        }

        $expiration = $share->getExpirationDate();
        if ($expiration !== null && $expiration->getTimestamp() < time()) {
            return null;
        }

        // A file-drop link is upload-only: holding its token lets a visitor add files,
        // never read what is already there — not the model, and not its notes.
        if (($share->getPermissions() & Constants::PERMISSION_READ) === 0) {
            return null;
        }

        return $share;
    }

    /**
     * Whether a share offers its file to download, rather than only to look at.
     */
    public static function allowsDownload(IShare $share): bool
    {
        if ($share->getHideDownload()) {
            return false;
        }

        return $share->getAttributes()?->getAttribute('permissions', 'download') !== false;
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IHomeStorage;
use OCP\Files\Mount\IMountManager;
use OCP\Files\Node;
use OCP\IUserManager;
use OCP\Share\IManager as ShareManager;
use OCP\Share\IShare;

/**
 * Whether everyone a model is shown to may also see the files it names.
 *
 * A model names its companions (materials, textures, buffers) by path, and whoever can edit
 * the model chooses the paths. In a shared folder that is harmless: its members see the
 * files beside the model anyway. A model shared on its own is another matter. For whoever
 * received it, it lies beside files of theirs that the sender never saw, and for its owner
 * beside files the recipients never saw. Its thumbnail and its measurements are kept once
 * and shown to all of them, and a link to it serves the files it names, so neither may take
 * in files that not all of them see.
 */
class CompanionAudience
{
    /** The formats whose files name others; as loadModelForBackground() in src/thumbnails/backgroundLoad.js reads them. */
    private const NAMING_EXTENSIONS = ['obj', 'gltf', 'fbx', '3ds', 'dae', 'x3d', 'usd', 'usda', 'usdc', self::CLIMBING_EXTENSION];

    /** The one whose paths may lead above its folder. */
    private const CLIMBING_EXTENSION = 'scad';

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly ShareManager $shareManager,
        private readonly IMountManager $mountManager,
        private readonly IUserManager $userManager,
    ) {
    }

    /**
     * Which of a model's companions may show in what is kept for everyone who can open it.
     *
     * @param list<File> $places The model at every place the user asking has it
     */
    public function reach(array $places): CompanionReach
    {
        return $this->reaches([$places])[0];
    }

    /**
     * The same for several models. The shares are looked up once per folder, however many
     * models are in it, and only for formats that name other files.
     *
     * @template K of array-key
     * @param array<K, list<File>> $models Each at every place the user has it, who may open it at any
     * @return array<K, CompanionReach>
     */
    public function reaches(array $models): array
    {
        /** @var array<string, array<int, true>> $editable By folder, its files that isEditedAlone() */
        $editable = [];
        /** @var array<string, CompanionReach> $folders By folder and whether for a design, what its files reach */
        $folders = [];
        $reaches = [];
        foreach ($models as $key => $places) {
            $reaches[$key] = CompanionReach::None;
            if ($places === []) {
                continue;
            }
            $model = $places[0];
            $extension = strtolower($model->getExtension());
            if (!in_array($extension, self::NAMING_EXTENSIONS, true)) {
                $reaches[$key] = CompanionReach::Any;
                continue;
            }
            if (array_filter($places, self::isSharedAlone(...)) !== []) {
                continue;
            }
            $climbs = $extension === self::CLIMBING_EXTENSION;
            $folder = $model->getParentId() . ' ' . $this->ownerOf($model);
            $editable[$folder] ??= $this->editableAlone($model);
            if (!isset($editable[$folder][$model->getId()])) {
                $reaches[$key] = $folders[$folder . ($climbs ? ' climbs' : '')] ??= $this->folderReach($model->getParent(), $climbs);
            }
        }

        return $reaches;
    }

    /**
     * Whether someone who may not see the files beside a model can edit it: a share of the
     * file itself, by whoever made it, a link included, that grants changes.
     */
    public function isEditedAlone(File $model): bool
    {
        return isset($this->editableAlone($model)[$model->getId()]);
    }

    /**
     * Whether the model, where this user has it, is a file shared on its own: the root of
     * its own mount. The files beside it are the user's own.
     */
    public static function isSharedAlone(File $model): bool
    {
        return $model->getInternalPath() === '';
    }

    /**
     * Whose files the node is among: a share's owner is the one the file belongs to, also
     * when a recipient passed it on. The owner of a file on another server has no account
     * here, and looking up their shares can throw, so that is whoever has it in their files.
     */
    private function ownerOf(Node $node): string
    {
        // Null, or "alice@other.server", as the node was found by its id or by its path
        $owner = $node->getOwner()?->getUID();

        return $owner !== null && $this->userManager->userExists($owner) ? $owner : (explode('/', $node->getPath())[1] ?? '');
    }

    /**
     * The files of the model's folder that a share of the file itself lets someone change.
     *
     * @return array<int, true> By file id
     */
    private function editableAlone(File $model): array
    {
        $found = [];
        // One query per kind of share for the whole folder, those that recipients made included
        /** @var array<int, IShare[]> $shares */
        $shares = $this->shareManager->getSharesInFolder($this->ownerOf($model), $model->getParent(), true);
        foreach ($shares as $fileId => $sharesOfFile) {
            foreach ($sharesOfFile as $share) {
                if (($share->getPermissions() & Constants::PERMISSION_UPDATE) !== 0) {
                    $found[$fileId] = true;
                }
            }
        }

        return $found;
    }

    /**
     * What the models of a folder reach, none of them shared on its own.
     *
     * Another mount below the folder, a received share say, is one that others who see the
     * folder may not see. And a design's paths may lead out of a folder that is shared.
     */
    private function folderReach(Folder $folder, bool $climbs): CompanionReach
    {
        if (!$climbs && !$this->holdsOtherMounts($folder)) {
            return CompanionReach::Folder;
        }
        if (!$this->isSeenByOthers($folder)) {
            return CompanionReach::Any;
        }

        return $climbs && !$this->holdsOtherMounts($folder) ? CompanionReach::Folder : CompanionReach::None;
    }

    private function holdsOtherMounts(Folder $folder): bool
    {
        return $this->mountManager->findIn($folder->getPath()) !== [];
    }

    private function isSeenByOthers(Folder $folder): bool
    {
        // The root of someone's files is never shared
        if (preg_match('#^/[^/]+/files/?$#', $folder->getPath()) === 1) {
            return false;
        }
        // A received share, a group folder or an external storage
        if (!$folder->getStorage()->instanceOfStorage(IHomeStorage::class)) {
            return true;
        }
        /** @var array{users?: list<string>, remote?: bool, public?: bool, mail?: list<string>} $audience */
        $audience = $this->shareManager->getAccessList($folder);

        return array_diff($audience['users'] ?? [''], [$this->ownerOf($folder)]) !== []
            || ($audience['remote'] ?? false) || ($audience['public'] ?? false) || ($audience['mail'] ?? []) !== [];
    }
}

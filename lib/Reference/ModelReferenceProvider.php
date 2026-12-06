<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Reference;

use OCA\ThreeDViewer\AppInfo\Application;
use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Search\ModelSearchProvider;
use OCA\ThreeDViewer\Service\FileSettingsService;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCP\Collaboration\Reference\ADiscoverableReferenceProvider;
use OCP\Collaboration\Reference\IPublicReferenceProvider;
use OCP\Collaboration\Reference\IReference;
use OCP\Collaboration\Reference\ISearchableReferenceProvider;
use OCP\Collaboration\Reference\Reference;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Security\Bruteforce\IThrottler;
use OCP\Security\Bruteforce\MaxDelayReached;
use OCP\Share\IManager as IShareManager;
use OCP\Share\IShare;
use OCP\Util;
use Psr\Log\LoggerInterface;

/**
 * Shows a link to a 3D model as a card in Talk, Text, Collectives, Deck, Mail and the other
 * apps that render link previews, and puts "3D models" in the Smart Picker.
 *
 * What it claims: the app's own viewer links, `/apps/threedviewer/f/{fileId}` with or
 * without `index.php`, with anything after the id (a saved view, `?dir=`) left to the link
 * itself; and share links, `/s/{token}`, whose token is a live share of a model file. It
 * does not claim Files links (`/f/{fileId}`, `/apps/files/?fileid=`): Nextcloud
 * hands a link to the first provider that matches it and never falls through, so a provider
 * that matched every `/f/` link would have to answer for files that are not models, and
 * core's own Files card already shows a 3D file's name and thumbnail.
 *
 * What it shows is decided per reader. A viewer link to a file the reader cannot open, a
 * file that is not a model, or a reader who is not signed in resolves to nothing at all: no
 * title, no thumbnail, and no difference between "no such file" and "not yours". A share
 * link is its own access: it shows its model to anyone it reaches, on public pages too,
 * unless the share has a password, when only a signed-in reader whose own files hold the
 * model sees a card.
 *
 * @psalm-suppress MissingDependency Nextcloud runtime provides dependent classes in full environment.
 */
class ModelReferenceProvider extends ADiscoverableReferenceProvider implements ISearchableReferenceProvider, IPublicReferenceProvider
{
    public const ID = 'threedviewer';
    public const RICH_OBJECT_TYPE = 'threedviewer_model';

    /** Query parameters a view link carries: `view` (src/utils/viewLink.js) and the older `cam`. */
    private const VIEW_PARAMETERS = ['view', 'cam'];

    /** The brute-force throttler's action for a share link whose token is no share. */
    public const THROTTLE_ACTION = 'threedviewerShareLinkCard';

    /**
     * Each token's share of a model, or null, looked up once a request: core asks a
     * provider to match a link several times while resolving it.
     *
     * @var array<string, ?array{share: IShare, file: File}>
     */
    private array $sharedModels = [];

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly IURLGenerator $urlGenerator,
        private readonly IRootFolder $rootFolder,
        private readonly IUserSession $userSession,
        private readonly ThumbnailService $thumbnails,
        private readonly FileSettingsService $fileSettings,
        private readonly IL10N $l10n,
        private readonly LoggerInterface $logger,
        private readonly ShareFileService $shares,
        private readonly IShareManager $shareManager,
        private readonly IThrottler $throttler,
        private readonly IRequest $request,
    ) {
    }

    /**
     * The cache prefix a file's links share. It is the file id on its own, as core's Files
     * provider uses, so what core clears when a file is deleted, renamed or shared (and what
     * this app clears when the file is written or gets a thumbnail) clears these cards too.
     */
    public static function cachePrefixFor(int $fileId): string
    {
        return (string) $fileId;
    }

    public function matchReference(string $referenceText): bool
    {
        return $this->fileIdOf($referenceText) !== null || $this->sharedModelOf($referenceText) !== null;
    }

    public function resolveReference(string $referenceText): ?IReference
    {
        $uid = $this->userSession->getUser()?->getUID();
        $shared = $this->sharedModelOf($referenceText);
        if ($shared !== null) {
            return $this->resolveShareLink($referenceText, $shared, $uid);
        }

        $fileId = $this->fileIdOf($referenceText);
        if ($fileId === null || $uid === null) {
            return null;
        }

        try {
            $file = $this->openableModel($fileId, $uid);
            if ($file === null) {
                return null;
            }

            return $this->describe($referenceText, $file);
        } catch (\Throwable $e) {
            // A card that cannot be made leaves the bare link; it must not break the page.
            $this->logger->warning('Could not resolve a 3D model link', ['fileId' => $fileId, 'exception' => $e]);

            return null;
        }
    }

    /**
     * On a public page (a public Text or Collectives share), for a visitor who may not be
     * signed in. The page's own token does not matter: a share link is its own access, and
     * a viewer link is one a visitor cannot open, so it gets no card here.
     */
    public function resolveReferencePublic(string $referenceText, string $sharingToken): ?IReference
    {
        $shared = $this->sharedModelOf($referenceText);

        return $shared === null ? null : $this->resolveShareLink($referenceText, $shared, null);
    }

    public function getCachePrefix(string $referenceId): string
    {
        $fileId = $this->fileIdOf($referenceId) ?? ($this->sharedModelOf($referenceId)['file'] ?? null)?->getId();

        return $fileId === null ? '' : self::cachePrefixFor($fileId);
    }

    /**
     * One entry per reader and per link. Per reader, because what a card shows depends on
     * what the reader may open and its description is in the reader's language. Per link,
     * because two links to one file differ (one opens a saved view, the other does not), and
     * because the prefix is shared with core's Files provider, whose key is the reader alone:
     * a key of just the user id would hand a Files card to a viewer link and the other way round.
     */
    public function getCacheKey(string $referenceId): ?string
    {
        return ($this->userSession->getUser()?->getUID() ?? '') . "\n" . $referenceId . $this->shareStateOf($referenceId);
    }

    /**
     * On a public page: one entry for every visitor of a language, since a card there
     * depends on nothing about the visitor but the language its words are in.
     */
    public function getCacheKeyPublic(string $referenceId, string $sharingToken): ?string
    {
        return "\npublic\n" . $this->l10n->getLanguageCode() . "\n" . $referenceId . $this->shareStateOf($referenceId);
    }

    public function getId(): string
    {
        return self::ID;
    }

    public function getTitle(): string
    {
        return $this->l10n->t('3D models');
    }

    public function getOrder(): int
    {
        return 20;
    }

    public function getIconUrl(): string
    {
        return $this->urlGenerator->imagePath(Application::APP_ID, 'app-dark.svg');
    }

    /**
     * The Smart Picker lets people find a model by name through this search provider; the
     * link it inserts is the viewer link.
     */
    public function getSupportedSearchProviderIds(): array
    {
        return [ModelSearchProvider::ID];
    }

    /**
     * The id in one of the app's viewer links, or null for any other text.
     *
     * Only the path decides: the id must follow the viewer's `/f/` route directly and be a
     * plain positive number, and what follows it must start a query or a fragment. A longer
     * path (`/f/12/extra`), a trailing slash and an id with a sign or leading zeros are not
     * the route, so they are not claimed.
     */
    private function fileIdOf(string $text): ?int
    {
        foreach ($this->viewerPrefixes() as $prefix) {
            if (!str_starts_with($text, $prefix)) {
                continue;
            }
            // Up to 18 digits always fits in a 64-bit int.
            if (preg_match('/^([1-9][0-9]{0,17})(?:[?#]\S*)?$/D', substr($text, strlen($prefix)), $match) === 1) {
                return (int) $match[1];
            }
        }

        return null;
    }

    /**
     * The share of a model a share link's token names, if it is one: a link or mail share
     * that is live and readable (ShareFileService::findValidLinkShare), while link sharing
     * is on, of a file in a model format. Anything else is not claimed, so it keeps the card
     * another provider gives it.
     *
     * A token that is no share counts as a failed attempt for the brute-force throttler,
     * and every lookup first waits out the caller's delay: `resolvePublic` is a public
     * endpoint, and must not test tokens faster than the share page lets anyone.
     *
     * @return ?array{share: IShare, file: File}
     */
    private function sharedModelOf(string $text): ?array
    {
        $token = $this->tokenOf($text);
        if ($token === null) {
            return null;
        }
        if (!array_key_exists($token, $this->sharedModels)) {
            $this->sharedModels[$token] = $this->lookUpSharedModel($token);
        }

        return $this->sharedModels[$token];
    }

    /** @return ?array{share: IShare, file: File} */
    private function lookUpSharedModel(string $token): ?array
    {
        $ip = $this->request->getRemoteAddress();

        try {
            $this->throttler->sleepDelayOrThrowOnMax($ip, self::THROTTLE_ACTION);
        } catch (MaxDelayReached) {
            return null;
        }
        if (!$this->shareManager->shareApiAllowLinks()) {
            return null;
        }

        $share = $this->shares->findValidLinkShare($token);
        if ($share === null) {
            $this->throttler->registerAttempt(self::THROTTLE_ACTION, $ip, ['token' => $token]);

            return null;
        }

        try {
            $node = $share->getNode();
        } catch (NotFoundException) {
            // A share whose file was deleted: core can still hand it out
            return null;
        }
        if (!$node instanceof File || !$this->isModel($node)) {
            return null;
        }

        return ['share' => $share, 'file' => $node];
    }

    /**
     * The token in a link to a share's page, or null for any other text. Tokens are
     * letters, digits and `-` (generated ones, and custom ones as core checks them), at
     * most 32, the column's width. A longer path (`/download`, `/preview`) is not the share
     * page, and is not claimed.
     */
    private function tokenOf(string $text): ?string
    {
        foreach ($this->sharePrefixes() as $prefix) {
            if (str_starts_with($text, $prefix)
                && preg_match('/^([A-Za-z0-9-]{1,32})(?:[?#]\S*)?$/D', substr($text, strlen($prefix)), $match) === 1) {
                return $match[1];
            }
        }

        return null;
    }

    /** @return list<string> */
    private function sharePrefixes(): array
    {
        return [
            $this->urlGenerator->getAbsoluteURL('/index.php/s/'),
            $this->urlGenerator->getAbsoluteURL('/s/'),
        ];
    }

    /**
     * A share link's card, for a reader signed in (`$uid`) or not. A share with a password
     * shows its model only to a signed-in reader whose own files hold it: core caches a
     * card for an hour by key, not by session, so a password typed by one visitor must not
     * unlock the card for the next.
     *
     * @param array{share: IShare, file: File} $shared
     */
    private function resolveShareLink(string $link, array $shared, ?string $uid): ?IReference
    {
        try {
            $password = $shared['share']->getPassword();
            if ($password !== null && $password !== '') {
                if ($uid === null || $this->openableModel($shared['file']->getId(), $uid) === null) {
                    return null;
                }
            }

            return $this->describe($link, $shared['file'], $shared['share']);
        } catch (\Throwable $e) {
            $this->logger->warning('Could not resolve a 3D model share link', ['fileId' => $shared['file']->getId(), 'exception' => $e]);

            return null;
        }
    }

    /**
     * What about a share link's share changes its card: its password, and whether it allows
     * downloads (the thumbnail). Core does not clear cached cards when a share is changed,
     * so a card cached before a password was added must not be found after; a key with the
     * password's hash in it is not. Empty for a viewer link.
     */
    private function shareStateOf(string $link): string
    {
        $shared = $this->sharedModelOf($link);
        if ($shared === null) {
            return '';
        }

        return "\n" . hash('sha256', (string) $shared['share']->getPassword()) . "\n" . ($this->allowsDownload($shared['share']) ? 'download' : 'no-download');
    }

    /** Only a download permission set to false forbids it, as core reads it. */
    private function allowsDownload(IShare $share): bool
    {
        return $share->getAttributes()?->getAttribute('permissions', 'download') !== false;
    }

    /**
     * The start of the viewer's file route in each form a link takes: with `index.php`, and
     * without it, on a server in a subfolder too (getAbsoluteURL adds the web root).
     *
     * @return list<string>
     */
    private function viewerPrefixes(): array
    {
        $route = '/apps/' . Application::APP_ID . '/f/';

        return [
            $this->urlGenerator->getAbsoluteURL('/index.php' . $route),
            $this->urlGenerator->getAbsoluteURL($route),
        ];
    }

    /**
     * The model behind an id, if it is in the reader's files (their own or shared with
     * them), a model format, and one they may read.
     */
    private function openableModel(int $fileId, string $uid): ?File
    {
        $node = $this->rootFolder->getUserFolder($uid)->getFirstNodeById($fileId);
        if (!$node instanceof File || !$node->isReadable() || !$this->isModel($node)) {
            return null;
        }

        return $node;
    }

    private function isModel(File $file): bool
    {
        return in_array(strtolower($file->getExtension()), SupportedFormats::getModelExtensions(), true);
    }

    /**
     * The card for a link to `$file`; through `$share` when the link is a share link, whose
     * visitors get the share's own preview and not the file's id.
     */
    private function describe(string $link, File $file, ?IShare $share = null): IReference
    {
        $fileId = $file->getId();
        $format = strtoupper($file->getExtension());
        $size = (int) $file->getSize();
        $unit = $this->unitOf($fileId);
        $thumbnail = $this->thumbnailUrl($file, $share);

        $parts = [$format, $this->humanSize($size)];
        if ($unit !== null) {
            $parts[] = $this->l10n->t('Units: %s', [$unit]);
        }
        $description = implode(' · ', $parts);

        $reference = new Reference($link);
        $reference->setTitle($file->getName());
        $reference->setDescription($description);
        $reference->setUrl($link);
        $reference->setImageUrl($thumbnail);
        $richObject = [
            'id' => $fileId,
            'name' => $file->getName(),
            'format' => $format,
            'size' => $size,
            'unit' => $unit,
            'description' => $description,
            'thumbnail' => $thumbnail,
            'link' => $link,
            'hasView' => $this->carriesView($link),
            // Worded here, in the reader's language, so the card needs no translation library
            'labels' => [
                'open' => $this->l10n->t('Open in 3D Viewer'),
                'view' => $this->l10n->t('Opens at a shared view'),
            ],
        ];
        if ($share !== null) {
            unset($richObject['id']);
        }
        $reference->setRichObject(self::RICH_OBJECT_TYPE, $richObject);

        return $reference;
    }

    /** The unit someone set for a file that records none, if anyone did; a lookup that fails is no unit. */
    private function unitOf(int $fileId): ?string
    {
        try {
            return $this->fileSettings->settings($fileId)['unit'];
        } catch (\Throwable $e) {
            $this->logger->warning('Could not read the unit of a model for its card', ['fileId' => $fileId, 'exception' => $e]);

            return null;
        }
    }

    /**
     * Nextcloud's preview of the file, but only once the viewer has stored a thumbnail for
     * this version of it: without one, the preview would be a file-type icon, and the card
     * has its own placeholder for that. Through a share, the share's own preview, which
     * needs no signed-in reader, and none for a share that forbids downloads, whose preview
     * core refuses to anything but its own page.
     */
    private function thumbnailUrl(File $file, ?IShare $share): ?string
    {
        if ($share !== null && !$this->allowsDownload($share)) {
            return null;
        }
        $etag = $file->getEtag();
        if ($etag === '' || !$this->thumbnails->has($file->getId(), $etag)) {
            return null;
        }
        if ($share !== null) {
            return $this->urlGenerator->linkToRouteAbsolute('files_sharing.PublicPreview.getPreview', [
                'token' => $share->getToken(),
                'x' => 640,
                'y' => 360,
                'a' => 1,
            ]);
        }

        return $this->urlGenerator->linkToRouteAbsolute('core.Preview.getPreviewByFileId', [
            'fileId' => $file->getId(),
            'x' => 640,
            'y' => 360,
            'a' => 1,
        ]);
    }

    /** Whether the link is a "Copy link to this view" link: it carries a camera, shading and so on. */
    private function carriesView(string $link): bool
    {
        $query = (string) parse_url($link, PHP_URL_QUERY);
        parse_str($query, $parameters);

        return array_intersect(self::VIEW_PARAMETERS, array_keys($parameters)) !== [];
    }

    /**
     * Seam for testing: Util::humanFileSize is static and needs a live server.
     */
    protected function humanSize(int $bytes): string
    {
        return Util::humanFileSize($bytes);
    }
}

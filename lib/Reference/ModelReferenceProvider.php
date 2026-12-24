<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Reference;

use OCA\ThreeDViewer\AppInfo\Application;
use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Search\ModelSearchProvider;
use OCA\ThreeDViewer\Service\FileSettingsService;
use OCA\ThreeDViewer\Service\ServerThumbnails;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCP\Collaboration\Reference\ADiscoverableReferenceProvider;
use OCP\Collaboration\Reference\IPublicReferenceProvider;
use OCP\Collaboration\Reference\IReference;
use OCP\Collaboration\Reference\ISearchableReferenceProvider;
use OCP\Collaboration\Reference\Reference;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\IConfig;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Security\Bruteforce\IThrottler;
use OCP\Security\Bruteforce\MaxDelayReached;
use OCP\Security\RateLimiting\ILimiter;
use OCP\Security\RateLimiting\IRateLimitExceededException;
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
     * How many tokens that are no share someone signed in may look up, and in how long
     * (seconds): about what core's share page lets an address try.
     */
    public const USER_MISS_ID = 'threedviewer-share-link-miss';
    public const USER_MISS_LIMIT = 10;
    public const USER_MISS_PERIOD = 3600;

    /** The user preference that holds when an account's refused lookups end (a Unix time). */
    private const REFUSED_UNTIL = 'share_link_refused_until';

    /**
     * Each token's share of a model for each reader, or null, looked up once a request:
     * core asks a provider to match a link several times while resolving it.
     *
     * @var array<string, ?array{share: IShare, file: File, own: ?File}>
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
        private readonly IThrottler $throttler,
        private readonly ILimiter $limiter,
        private readonly IRequest $request,
        private readonly IConfig $config,
        private readonly ServerThumbnails $serverThumbnails,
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
            return $this->resolveShareLink($referenceText, $shared);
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
        $shared = $this->sharedModelOf($referenceText, true);

        return $shared === null ? null : $this->resolveShareLink($referenceText, $shared);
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
        return "\npublic\n" . $this->l10n->getLanguageCode() . "\n" . $referenceId . $this->shareStateOf($referenceId, true);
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
     * The share of a model a share link's token names, if it is one this reader may be
     * shown: a link or mail share that is live and readable
     * (ShareFileService::findValidLinkShare; core's lookup also refuses link shares while
     * link sharing is off), of a file in a model format, and, if it has a password, one
     * whose model is in the reader's own files (`own`). Anything else is not claimed, so it
     * keeps the card another provider gives it, and a password share tells someone without
     * the password nothing, not even that it is a model.
     *
     * The reader is the one signed in, or nobody on a public page (`$public`): core caches
     * a public card for every visitor, so the owner's card must never be the one it keeps.
     *
     * @return ?array{share: IShare, file: File, own: ?File}
     */
    private function sharedModelOf(string $text, bool $public = false): ?array
    {
        $token = $this->tokenOf($text);
        if ($token === null) {
            return null;
        }
        $reader = $public ? null : $this->userSession->getUser()?->getUID();
        $key = ($reader ?? '') . "\n" . $token;
        if (!array_key_exists($key, $this->sharedModels)) {
            $this->sharedModels[$key] = $this->lookUpSharedModel($token, $reader);
        }

        return $this->sharedModels[$key];
    }

    /** @return ?array{share: IShare, file: File, own: ?File} */
    private function lookUpSharedModel(string $token, ?string $reader): ?array
    {
        try {
            if (!$this->mayLookUp()) {
                return null;
            }

            $share = $this->shares->findValidLinkShare($token);
            if ($share === null) {
                $this->failedLookUp($token);

                return null;
            }

            $node = $share->getNode();
            if (!$node instanceof File || !$this->isModel($node)) {
                return null;
            }

            $own = null;
            $password = $share->getPassword();
            if ($password !== null && $password !== '') {
                $own = $reader === null ? null : $this->openableModel($node->getId(), $reader);
                if ($own === null) {
                    return null;
                }
            }

            return ['share' => $share, 'file' => $node, 'own' => $own];
        } catch (\Throwable $e) {
            // Core's resolve endpoints catch nothing: a throw would fail every link asked
            // with this one. A share whose file is gone lands here too.
            $this->logger->warning('Could not look up a 3D model share link', ['exception' => $e]);

            return null;
        }
    }

    /**
     * Whether this caller may look a token up now.
     *
     * Someone signed in has a budget of their own for tokens that are no share
     * (USER_MISS_LIMIT a USER_MISS_PERIOD, `ILimiter`); once it is spent, every lookup for
     * the account stops until the period ends, so a token that exists cannot be told from
     * one that does not. The end is kept in the account's preferences, which every server
     * of a cluster reads and no cache evicts. The dead share links on pages they read cost
     * their account, never their address, which an office shares and core's login page reads.
     *
     * A visitor who is not signed in waits out their address's brute-force delay first, as
     * on the share page.
     */
    private function mayLookUp(): bool
    {
        $uid = $this->userSession->getUser()?->getUID();
        if ($uid !== null) {
            return time() >= (int) $this->config->getUserValue($uid, Application::APP_ID, self::REFUSED_UNTIL, '0');
        }

        try {
            $this->throttler->sleepDelayOrThrowOnMax($this->request->getRemoteAddress(), self::THROTTLE_ACTION);
        } catch (MaxDelayReached) {
            return false;
        }

        return true;
    }

    /** A token that is no share: a failed attempt, for the account or for the address. */
    private function failedLookUp(string $token): void
    {
        $user = $this->userSession->getUser();
        if ($user === null) {
            $this->throttler->registerAttempt(self::THROTTLE_ACTION, $this->request->getRemoteAddress(), ['token' => $token]);

            return;
        }

        try {
            $this->limiter->registerUserRequest(self::USER_MISS_ID, self::USER_MISS_LIMIT, self::USER_MISS_PERIOD, $user);
        } catch (IRateLimitExceededException) {
            $this->config->setUserValue($user->getUID(), Application::APP_ID, self::REFUSED_UNTIL, (string) (time() + self::USER_MISS_PERIOD));
        }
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
     * A share link's card. Through the share, for anyone: its own preview, and not the
     * file's id. For a password share, which is shown only to a reader whose own files hold
     * the model, through their own file: the share's preview would ask for the password
     * they never typed, and count each card as a failed attempt for their address.
     *
     * @param array{share: IShare, file: File, own: ?File} $shared
     */
    private function resolveShareLink(string $link, array $shared): ?IReference
    {
        try {
            return $shared['own'] !== null
                ? $this->describe($link, $shared['own'])
                : $this->describe($link, $shared['file'], $shared['share']);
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
    private function shareStateOf(string $link, bool $public = false): string
    {
        $shared = $this->sharedModelOf($link, $public);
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
        $etag = $file->getEtag();
        $stored = $etag !== '' && $this->thumbnails->has($fileId, $etag);
        // One the server may make itself is asked for too: that is what makes it, and the card
        // draws its placeholder when none comes
        $mayHave = $stored || ($etag !== '' && $this->serverThumbnails->mayMake($file->getName(), $size));
        $thumbnail = $mayHave ? $this->thumbnailUrl($file, $share) : null;

        $parts = [$format, $this->humanSize($size)];
        if ($unit !== null) {
            $parts[] = $this->l10n->t('Units: %s', [$unit]);
        }
        $description = implode(' · ', $parts);

        $reference = new Reference($link);
        $reference->setTitle($file->getName());
        $reference->setDescription($description);
        $reference->setUrl($link);
        // For apps that draw a preview of their own, which would show one that fails to load
        $reference->setImageUrl($stored ? $thumbnail : null);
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
     * Nextcloud's preview of the file, for one that has a thumbnail or may get one: without,
     * there is no preview, and the card has its own placeholder for that. Through a share, the
     * share's own preview, which needs no signed-in reader, and none for a share that forbids
     * downloads, whose preview core refuses to anything but its own page.
     */
    private function thumbnailUrl(File $file, ?IShare $share): ?string
    {
        if ($share !== null && !$this->allowsDownload($share)) {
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

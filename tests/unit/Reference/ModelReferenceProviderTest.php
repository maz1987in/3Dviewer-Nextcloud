<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Reference;

use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Reference\ModelReferenceProvider;
use OCA\ThreeDViewer\Service\FileSettingsService;
use OCA\ThreeDViewer\Service\ServerThumbnails;
use OCA\ThreeDViewer\Service\ShareFileService;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\IConfig;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Security\Bruteforce\IThrottler;
use OCP\Security\Bruteforce\MaxDelayReached;
use OCP\Security\RateLimiting\ILimiter;
use OCP\Security\RateLimiting\IRateLimitExceededException;
use OCP\Share\IAttributes;
use OCP\Share\IShare;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

/**
 * Which links become a 3D model card, and what a card may say to whom.
 *
 * Two things can go wrong here and neither shows in a demo. A provider that claims too much
 * answers for links that are not its own, and Nextcloud never falls through to the next
 * provider once one has matched. A provider that is careless about the reader shows one
 * user the name and thumbnail of a file only another may open.
 */
class ModelReferenceProviderTest extends TestCase
{
    private const HOST = 'https://cloud.example.com';

    private IUserSession&MockObject $session;
    private IRootFolder&MockObject $rootFolder;
    private ThumbnailService&MockObject $thumbnails;
    private ServerThumbnails&MockObject $serverThumbnails;
    private FileSettingsService&MockObject $fileSettings;
    private LoggerInterface&MockObject $logger;
    private ShareFileService&MockObject $shares;
    private IThrottler&MockObject $throttler;
    private ILimiter&MockObject $limiter;
    /** When each user's refusal ends, as their preferences hold it across requests */
    private array $refusedUntil = [];
    private ?string $uid = 'alice';
    private string $language = 'en';

    protected function setUp(): void
    {
        $this->session = $this->createMock(IUserSession::class);
        $this->session->method('getUser')->willReturnCallback(function (): ?IUser {
            if ($this->uid === null) {
                return null;
            }
            $user = $this->createMock(IUser::class);
            $user->method('getUID')->willReturn($this->uid);

            return $user;
        });
        $this->rootFolder = $this->createMock(IRootFolder::class);
        $this->thumbnails = $this->createMock(ThumbnailService::class);
        $this->serverThumbnails = $this->createMock(ServerThumbnails::class);
        $this->fileSettings = $this->createMock(FileSettingsService::class);
        $this->fileSettings->method('settings')->willReturn(['unit' => null, 'up' => null]);
        $this->logger = $this->createMock(LoggerInterface::class);
        $this->shares = $this->createMock(ShareFileService::class);
        $this->throttler = $this->createMock(IThrottler::class);
        $this->limiter = $this->createMock(ILimiter::class);
    }

    private function provider(string $base = self::HOST): ModelReferenceProvider
    {
        $urls = $this->createMock(IURLGenerator::class);
        // What the server does: the absolute URL is the base (host and web root) plus the path
        $urls->method('getAbsoluteURL')->willReturnCallback(static fn (string $path): string => $base . $path);
        $urls->method('imagePath')->willReturnCallback(static fn (string $app, string $image): string => "/apps/$app/img/$image");
        $urls->method('linkToRouteAbsolute')->willReturnCallback(
            static fn (string $route, array $params): string => $base . '/index.php/' . $route . '?' . http_build_query($params)
        );
        $l10n = $this->createMock(IL10N::class);
        $l10n->method('t')->willReturnCallback(static fn (string $text, array $params = []): string => vsprintf($text, $params));
        $l10n->method('getLanguageCode')->willReturnCallback(fn (): string => $this->language);
        $request = $this->createMock(IRequest::class);
        $request->method('getRemoteAddress')->willReturn('203.0.113.7');
        $config = $this->createMock(IConfig::class);
        $config->method('getUserValue')->willReturnCallback(
            fn (string $uid, string $app, string $key, mixed $default = ''): string => $app === 'threedviewer' && $key === 'share_link_refused_until'
                ? ($this->refusedUntil[$uid] ?? (string) $default)
                : (string) $default
        );
        $config->method('setUserValue')->willReturnCallback(function (string $uid, string $app, string $key, string $value): void {
            $this->assertSame(['threedviewer', 'share_link_refused_until'], [$app, $key]);
            $this->refusedUntil[$uid] = $value;
        });

        return new class ($urls, $this->rootFolder, $this->session, $this->thumbnails, $this->fileSettings, $l10n, $this->logger, $this->shares, $this->throttler, $this->limiter, $request, $config, $this->serverThumbnails) extends ModelReferenceProvider {
            protected function humanSize(int $bytes): string
            {
                return $bytes . ' B';
            }
        };
    }

    // --- Which links match -------------------------------------------------------

    /** @return array<string, array{string, int}> */
    public static function ownLinks(): array
    {
        return [
            'viewer page' => [self::HOST . '/apps/threedviewer/f/123', 123],
            'viewer page through index.php' => [self::HOST . '/index.php/apps/threedviewer/f/123', 123],
            'a view link' => [self::HOST . '/apps/threedviewer/f/42?view=1.eyJjIjp7fX0', 42],
            'a view link through index.php' => [self::HOST . '/index.php/apps/threedviewer/f/42?view=1.eyJjIjp7fX0', 42],
            'an older camera link' => [self::HOST . '/apps/threedviewer/f/42?cam=1,2,3', 42],
            'the folder the viewer was opened from' => [self::HOST . '/apps/threedviewer/f/42?dir=%2FModels%2FCars', 42],
            'a view and a folder' => [self::HOST . '/apps/threedviewer/f/42?dir=%2Fa&view=1.abc', 42],
            'a fragment' => [self::HOST . '/apps/threedviewer/f/42#top', 42],
            'a query that is only a question mark' => [self::HOST . '/apps/threedviewer/f/42?', 42],
            'the largest id that always fits' => [self::HOST . '/apps/threedviewer/f/999999999999999999', 999999999999999999],
        ];
    }

    /** @dataProvider ownLinks */
    public function testTheAppsOwnViewerLinksMatch(string $link, int $fileId): void
    {
        $provider = $this->provider();

        $this->assertTrue($provider->matchReference($link));
        $this->assertSame((string) $fileId, $provider->getCachePrefix($link));
    }

    public function testAServerInASubfolderMatchesWithItsWebRoot(): void
    {
        $provider = $this->provider(self::HOST . '/nextcloud');

        $this->assertTrue($provider->matchReference(self::HOST . '/nextcloud/apps/threedviewer/f/7'));
        $this->assertTrue($provider->matchReference(self::HOST . '/nextcloud/index.php/apps/threedviewer/f/7?view=1.abc'));
        $this->assertSame('7', $provider->getCachePrefix(self::HOST . '/nextcloud/apps/threedviewer/f/7'));
        // A link that leaves the web root out is not to this server's viewer
        $this->assertFalse($provider->matchReference(self::HOST . '/apps/threedviewer/f/7'));
    }

    /** @return array<string, array{string}> */
    public static function otherLinks(): array
    {
        return [
            // Core's Files provider answers for these, for every file type, so this one must not
            'a Files link' => [self::HOST . '/f/123'],
            'a Files link through index.php' => [self::HOST . '/index.php/f/123'],
            'the Files app on a file' => [self::HOST . '/apps/files/?fileid=123'],
            'the Files app opening a file' => [self::HOST . '/apps/files/?dir=/&openfile=123'],
            'a share link to something other than a model' => [self::HOST . '/s/AbCdEf123456'],
            'an embed page' => [self::HOST . '/apps/threedviewer/embed/AbCdEf123456'],
            'the viewer without a file' => [self::HOST . '/apps/threedviewer/'],
            'the file route without an id' => [self::HOST . '/apps/threedviewer/f/'],
            'an id that is not a number' => [self::HOST . '/apps/threedviewer/f/abc'],
            'an id with trailing letters' => [self::HOST . '/apps/threedviewer/f/12abc'],
            'zero' => [self::HOST . '/apps/threedviewer/f/0'],
            'an id with leading zeros' => [self::HOST . '/apps/threedviewer/f/012'],
            'a negative id' => [self::HOST . '/apps/threedviewer/f/-1'],
            'a decimal id' => [self::HOST . '/apps/threedviewer/f/1.5'],
            'an id too long for an integer' => [self::HOST . '/apps/threedviewer/f/99999999999999999999'],
            'more path after the id' => [self::HOST . '/apps/threedviewer/f/12/extra'],
            'a trailing slash' => [self::HOST . '/apps/threedviewer/f/12/'],
            'a lookalike route' => [self::HOST . '/apps/threedviewer/file/12'],
            'another app with the same route' => [self::HOST . '/apps/other/f/12'],
            'another host' => ['https://other.example.org/apps/threedviewer/f/12'],
            'another scheme' => ['http://cloud.example.com/apps/threedviewer/f/12'],
            'a host that only starts like this one' => ['https://cloud.example.com.evil.example/apps/threedviewer/f/12'],
            'credentials that put another host after this one' => ['https://cloud.example.com@evil.example/apps/threedviewer/f/12'],
            'the route inside another address' => ['https://evil.example/?u=' . self::HOST . '/apps/threedviewer/f/12'],
            'a link in the middle of text' => ['see ' . self::HOST . '/apps/threedviewer/f/12'],
            'whitespace after the id' => [self::HOST . '/apps/threedviewer/f/12 now'],
            'a newline after the id' => [self::HOST . "/apps/threedviewer/f/12\n"],
            'nothing' => [''],
            'plain text' => ['hello'],
        ];
    }

    /** @dataProvider otherLinks */
    public function testOtherLinksDoNotMatch(string $link): void
    {
        $provider = $this->provider();

        $this->assertFalse($provider->matchReference($link));
        $this->assertSame('', $provider->getCachePrefix($link));
        // Not matching also means never reading a file for the link
        $this->rootFolder->expects($this->never())->method('getUserFolder');
        $this->assertNull($provider->resolveReference($link));
    }

    // --- Who may see a card ----------------------------------------------------------

    private function file(string $name = 'part.glb', int $id = 123, bool $readable = true): File&MockObject
    {
        $file = $this->createMock(File::class);
        $file->method('getId')->willReturn($id);
        $file->method('getName')->willReturn($name);
        $file->method('getExtension')->willReturn(pathinfo($name, PATHINFO_EXTENSION));
        $file->method('getSize')->willReturn(2048);
        $file->method('getEtag')->willReturn('etag-1');
        $file->method('isReadable')->willReturn($readable);

        return $file;
    }

    /** What each user's own file tree holds: the file for those named, nothing for anyone else. */
    private function filesVisibleTo(array $byUser): void
    {
        $this->rootFolder->method('getUserFolder')->willReturnCallback(function (string $uid) use ($byUser): Folder {
            $home = $this->createMock(IUserFolder::class);
            $home->method('getFirstNodeById')->willReturn($byUser[$uid] ?? null);

            return $home;
        });
    }

    public function testAUserWhoCanOpenTheModelGetsACard(): void
    {
        $this->filesVisibleTo(['alice' => $this->file('Engine block.STL', 123)]);
        $link = self::HOST . '/apps/threedviewer/f/123';

        $reference = $this->provider()->resolveReference($link);

        $this->assertNotNull($reference);
        $this->assertSame('Engine block.STL', $reference->getTitle());
        $this->assertSame('STL · 2048 B', $reference->getDescription());
        $this->assertSame($link, $reference->getUrl());
        $this->assertSame('threedviewer_model', $reference->getRichObjectType());
        $rich = $reference->getRichObject();
        $this->assertSame(123, $rich['id']);
        $this->assertSame('Engine block.STL', $rich['name']);
        $this->assertSame('STL', $rich['format']);
        $this->assertSame(2048, $rich['size']);
        $this->assertSame('STL · 2048 B', $rich['description']);
        $this->assertSame($link, $rich['link']);
        $this->assertFalse($rich['hasView']);
    }

    public function testAUserWithoutAccessGetsNothingAtAll(): void
    {
        // Bob has no such file in his tree: not shared with him, or not there. Alice does.
        $this->filesVisibleTo(['alice' => $this->file('secret-prototype.glb', 123)]);
        $this->uid = 'bob';

        $reference = $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');

        // Not a card with a blank name, not a flag: nothing a client could tell "not yours" from
        // "no such file" by, and nothing for the cache to keep.
        $this->assertNull($reference);
    }

    public function testNothingAboutAFileIsLookedUpForAReaderWhoCannotOpenIt(): void
    {
        $this->filesVisibleTo([]);
        $this->uid = 'bob';
        $this->thumbnails->expects($this->never())->method('has');
        $this->fileSettings->expects($this->never())->method('settings');

        $this->assertNull($this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123'));
    }

    public function testTheFileIsLookedUpInTheReadersOwnFiles(): void
    {
        $this->rootFolder->expects($this->once())->method('getUserFolder')->with('alice')
            ->willReturn($this->createMock(IUserFolder::class));

        $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');
    }

    public function testAReaderWhoIsNotSignedInGetsNothing(): void
    {
        $this->uid = null;
        $this->rootFolder->expects($this->never())->method('getUserFolder');

        $this->assertNull($this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123'));
    }

    public function testAFileTheReaderMayNotReadGetsNothing(): void
    {
        // A file-drop share puts a file in the tree without the right to read it
        $this->filesVisibleTo(['alice' => $this->file('part.glb', 123, false)]);

        $this->assertNull($this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123'));
    }

    public function testAFolderGetsNothing(): void
    {
        $this->filesVisibleTo(['alice' => $this->createMock(Folder::class)]);

        $this->assertNull($this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123'));
    }

    /** @return array<string, array{string}> */
    public static function notModels(): array
    {
        return [
            'a text file' => ['notes.txt'],
            'a PDF' => ['report.pdf'],
            'a material file, which is a companion of a model' => ['part.mtl'],
            'a texture' => ['skin.png'],
            'no extension' => ['README'],
        ];
    }

    /** @dataProvider notModels */
    public function testAFileThatIsNotAModelGetsNothing(string $name): void
    {
        // Another provider would have been the one to answer; nothing may be said about the file
        $this->filesVisibleTo(['alice' => $this->file($name, 123)]);
        $this->thumbnails->expects($this->never())->method('has');

        $this->assertNull($this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123'));
    }

    public function testEveryModelFormatGetsACard(): void
    {
        foreach (SupportedFormats::getModelExtensions() as $extension) {
            $this->rootFolder = $this->createMock(IRootFolder::class);
            $this->filesVisibleTo(['alice' => $this->file("part.$extension", 5)]);
            $provider = $this->provider();

            $this->assertNotNull($provider->resolveReference(self::HOST . '/apps/threedviewer/f/5'), $extension);
        }
    }

    public function testAFailureLeavesTheBareLinkAndSaysSo(): void
    {
        $this->rootFolder->method('getUserFolder')->willThrowException(new \RuntimeException('storage offline'));
        $this->logger->expects($this->once())->method('warning');

        $this->assertNull($this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123'));
    }

    // --- What a card says --------------------------------------------------------

    public function testTheUnitSomeoneSetForTheFileIsPartOfTheDescription(): void
    {
        $this->fileSettings = $this->createMock(FileSettingsService::class);
        $this->fileSettings->method('settings')->with(123)->willReturn(['unit' => 'mm', 'up' => null]);
        $this->filesVisibleTo(['alice' => $this->file('part.stl', 123)]);

        $reference = $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');

        $this->assertSame('STL · 2048 B · Units: mm', $reference->getDescription());
        $this->assertSame('mm', $reference->getRichObject()['unit']);
    }

    public function testAnUnreadableUnitIsLeftOutRatherThanFailingTheCard(): void
    {
        $this->fileSettings = $this->createMock(FileSettingsService::class);
        $this->fileSettings->method('settings')->willThrowException(new \RuntimeException('db down'));
        $this->filesVisibleTo(['alice' => $this->file('part.stl', 123)]);

        $reference = $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');

        $this->assertSame('STL · 2048 B', $reference->getDescription());
        $this->assertNull($reference->getRichObject()['unit']);
    }

    public function testTheThumbnailIsNextcloudsPreviewOfTheFileOnceOneIsStored(): void
    {
        $this->thumbnails->method('has')->with(123, 'etag-1')->willReturn(true);
        $this->filesVisibleTo(['alice' => $this->file('part.glb', 123)]);

        $reference = $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');

        $thumbnail = $reference->getImageUrl();
        $this->assertStringContainsString('core.Preview.getPreviewByFileId', (string) $thumbnail);
        $this->assertStringContainsString('fileId=123', (string) $thumbnail);
        $this->assertSame($thumbnail, $reference->getRichObject()['thumbnail']);
    }

    public function testWithoutAThumbnailTheCardHasNoImage(): void
    {
        // The preview would be a file-type icon, which the card draws for itself
        $this->thumbnails->method('has')->willReturn(false);
        $this->filesVisibleTo(['alice' => $this->file('part.glb', 123)]);

        $reference = $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');

        $this->assertNull($reference->getImageUrl());
        $this->assertNull($reference->getRichObject()['thumbnail']);
    }

    public function testAModelTheServerMayDrawHasAPictureBeforeAnyoneListedItsFolder(): void
    {
        // Asking for its preview is what makes the picture; the card draws a cube if none comes
        $this->thumbnails->method('has')->willReturn(false);
        $this->serverThumbnails->method('mayMake')->willReturnCallback(static fn (string $name, int $size): bool => $name === 'part.stl' && $size === 2048);
        $this->filesVisibleTo(['alice' => $this->file('part.stl', 123)]);

        $reference = $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');

        $this->assertStringContainsString('core.Preview.getPreviewByFileId', (string) $reference->getRichObject()['thumbnail']);
        // Apps that draw a preview of their own have nothing to fall back on
        $this->assertNull($reference->getImageUrl());
    }

    public function testAShareOfAModelTheServerMayDrawAsksForTheSharesPreview(): void
    {
        $this->thumbnails->method('has')->willReturn(false);
        $this->serverThumbnails->method('mayMake')->willReturn(true);
        $this->sharedByLink($this->file('bracket.stl', 123));

        $thumbnail = (string) $this->provider()->resolveReference(self::shareLink())->getRichObject()['thumbnail'];

        $this->assertStringContainsString('files_sharing.PublicPreview.getPreview', $thumbnail);
    }

    public function testAShareThatForbidsDownloadsHasNoPictureTheServerMayDrawEither(): void
    {
        $this->serverThumbnails->method('mayMake')->willReturn(true);
        $this->sharedByLink($this->file('bracket.stl', 123), null, false);

        $this->assertNull($this->provider()->resolveReference(self::shareLink())->getRichObject()['thumbnail']);
    }

    public function testAThumbnailLookupIsForTheVersionTheReaderSees(): void
    {
        $this->thumbnails->expects($this->once())->method('has')->with(123, 'etag-1')->willReturn(false);
        $this->filesVisibleTo(['alice' => $this->file('part.glb', 123)]);

        $this->provider()->resolveReference(self::HOST . '/apps/threedviewer/f/123');
    }

    /** @return array<string, array{string, bool}> */
    public static function viewLinks(): array
    {
        return [
            'a plain link' => [self::HOST . '/apps/threedviewer/f/123', false],
            'a folder only' => [self::HOST . '/apps/threedviewer/f/123?dir=%2Fa', false],
            'a view link' => [self::HOST . '/apps/threedviewer/f/123?view=1.eyJjIjp7fX0', true],
            'a view link after a folder' => [self::HOST . '/apps/threedviewer/f/123?dir=%2Fa&view=1.abc', true],
            'an older camera link' => [self::HOST . '/apps/threedviewer/f/123?cam=1,2,3', true],
            'a view link through index.php' => [self::HOST . '/index.php/apps/threedviewer/f/123?view=1.abc', true],
        ];
    }

    /** @dataProvider viewLinks */
    public function testTheCardSaysWhetherTheLinkOpensASavedView(string $link, bool $hasView): void
    {
        $this->filesVisibleTo(['alice' => $this->file('part.glb', 123)]);

        $reference = $this->provider()->resolveReference($link);

        // The link the card opens is the one that was pasted, so the view survives
        $this->assertSame($link, $reference->getUrl());
        $this->assertSame($link, $reference->getRichObject()['link']);
        $this->assertSame($hasView, $reference->getRichObject()['hasView']);
    }

    // --- The cache -------------------------------------------------------------------

    public function testCardsAreCachedPerReader(): void
    {
        $link = self::HOST . '/apps/threedviewer/f/123';

        $this->uid = 'alice';
        $forAlice = $this->provider()->getCacheKey($link);
        $this->uid = 'bob';
        $forBob = $this->provider()->getCacheKey($link);
        $this->uid = null;
        $forNobody = $this->provider()->getCacheKey($link);

        // Alice's card must never be what Bob is handed from the cache
        $this->assertNotSame($forAlice, $forBob);
        $this->assertNotSame($forAlice, $forNobody);
        $this->assertNotSame($forBob, $forNobody);
    }

    public function testEachLinkToAFileIsCachedOnItsOwn(): void
    {
        $this->uid = 'alice';
        $plain = $this->provider()->getCacheKey(self::HOST . '/apps/threedviewer/f/123');
        $withView = $this->provider()->getCacheKey(self::HOST . '/apps/threedviewer/f/123?view=1.abc');

        // A card for the plain link must not open the saved view, nor the other way round
        $this->assertNotSame($plain, $withView);
    }

    public function testACardIsNeverCachedWhereCoreKeepsItsFilesCard(): void
    {
        // Core's Files provider caches under the same prefix (the file id) with the user id
        // as the key; the manager would hand one provider's card to the other's link.
        $this->uid = 'alice';
        $this->assertNotSame('alice', $this->provider()->getCacheKey(self::HOST . '/apps/threedviewer/f/123'));
    }

    public function testCardsAreCachedUnderTheFileIdSoCoreCanDropThem(): void
    {
        // Core clears `(string) $fileId` when a file is deleted, renamed or shared
        $this->assertSame('123', $this->provider()->getCachePrefix(self::HOST . '/apps/threedviewer/f/123?view=1.abc'));
        $this->assertSame('123', ModelReferenceProvider::cachePrefixFor(123));
    }

    // --- Share links ------------------------------------------------------------------

    private const TOKEN = 'AbCdEf123456XyZ';

    /**
     * A link share of `$node`, which findValidLinkShare accepts for TOKEN and no other.
     *
     * @param bool|null $download the share's download permission; null when it sets none
     */
    private function sharedByLink(File|Folder $node, ?string $password = null, ?bool $download = null): IShare&MockObject
    {
        $share = $this->createMock(IShare::class);
        $share->method('getToken')->willReturn(self::TOKEN);
        $share->method('getNode')->willReturn($node);
        $share->method('getNodeId')->willReturn($node->getId());
        $share->method('getPassword')->willReturn($password);
        $attributes = $this->createMock(IAttributes::class);
        $attributes->method('getAttribute')->willReturnCallback(
            static fn (string $scope, string $key): ?bool => $scope === 'permissions' && $key === 'download' ? $download : null
        );
        $share->method('getAttributes')->willReturn($attributes);
        $this->shares->method('findValidLinkShare')->willReturnCallback(
            static fn (string $token): ?IShare => $token === self::TOKEN ? $share : null
        );

        return $share;
    }

    private static function shareLink(string $suffix = ''): string
    {
        return self::HOST . '/s/' . self::TOKEN . $suffix;
    }

    /** @return array<string, array{string}> */
    public static function shareLinks(): array
    {
        return [
            'a share link' => [self::HOST . '/s/' . self::TOKEN],
            'through index.php' => [self::HOST . '/index.php/s/' . self::TOKEN],
            'a view link on a share' => [self::HOST . '/s/' . self::TOKEN . '?view=1.eyJjIjp7fX0'],
            'a fragment' => [self::HOST . '/s/' . self::TOKEN . '#top'],
        ];
    }

    /** @dataProvider shareLinks */
    public function testAShareLinkToAModelMatches(string $link): void
    {
        $this->sharedByLink($this->file('bracket.stl', 123));
        $provider = $this->provider();

        $this->assertTrue($provider->matchReference($link));
        // Under the file id, so core's clearing on delete, rename and share clears it
        $this->assertSame('123', $provider->getCachePrefix($link));
    }

    public function testAShareLinkMatchesOnAServerInASubfolder(): void
    {
        $this->sharedByLink($this->file('bracket.stl', 123));
        $provider = $this->provider(self::HOST . '/nextcloud');

        $this->assertTrue($provider->matchReference(self::HOST . '/nextcloud/s/' . self::TOKEN));
        $this->assertTrue($provider->matchReference(self::HOST . '/nextcloud/index.php/s/' . self::TOKEN . '?view=1.abc'));
        $this->assertFalse($provider->matchReference(self::HOST . '/s/' . self::TOKEN));
    }

    /** @return array<string, array{string}> */
    public static function notSharePages(): array
    {
        return [
            'the download link' => [self::HOST . '/s/' . self::TOKEN . '/download'],
            'the preview link' => [self::HOST . '/s/' . self::TOKEN . '/preview'],
            'a trailing slash' => [self::HOST . '/s/' . self::TOKEN . '/'],
            'no token' => [self::HOST . '/s/'],
            'a token with an underscore' => [self::HOST . '/s/AbC_dEf'],
            'a token with an escape' => [self::HOST . '/s/AbC%20dEf'],
            'a token longer than any share holds' => [self::HOST . '/s/' . str_repeat('a', 33)],
            'another host' => ['https://other.example.org/s/' . self::TOKEN],
            'a host that only starts like this one' => ['https://cloud.example.com.evil.example/s/' . self::TOKEN],
            'whitespace after the token' => [self::HOST . '/s/' . self::TOKEN . ' now'],
            'the route inside another address' => ['https://evil.example/?u=' . self::HOST . '/s/' . self::TOKEN],
        ];
    }

    /** @dataProvider notSharePages */
    public function testALinkThatIsNotASharePageIsNotLookedUp(string $link): void
    {
        $this->shares->expects($this->never())->method('findValidLinkShare');
        $this->throttler->expects($this->never())->method('registerAttempt');
        $provider = $this->provider();

        $this->assertFalse($provider->matchReference($link));
        $this->assertSame('', $provider->getCachePrefix($link));
    }

    public function testAShareLinkToAFolderIsNotClaimed(): void
    {
        // Named like a model, but a folder: its files have no link of their own here
        $folder = $this->createMock(Folder::class);
        $folder->method('getId')->willReturn(9);
        $folder->method('getName')->willReturn('parts.stl');
        $this->sharedByLink($folder);

        $this->assertFalse($this->provider()->matchReference(self::shareLink()));
    }

    /** @dataProvider notModels */
    public function testAShareLinkToAFileThatIsNotAModelIsNotClaimed(string $name): void
    {
        // Another provider, or core's link preview, answers for it as before
        $this->sharedByLink($this->file($name, 123));

        $this->assertFalse($this->provider()->matchReference(self::shareLink()));
    }

    public function testAShareWhoseFileIsGoneIsNotClaimed(): void
    {
        // Core hands out a share whose node was deleted; reading the node then throws
        $share = $this->createMock(IShare::class);
        $share->method('getNode')->willThrowException(new \OCP\Files\NotFoundException('gone'));
        $this->shares->method('findValidLinkShare')->willReturn($share);
        $provider = $this->provider();

        $this->assertFalse($provider->matchReference(self::shareLink()));
        $this->assertSame('', $provider->getCachePrefix(self::shareLink()));
        $this->assertNull($provider->resolveReferencePublic(self::shareLink(), self::TOKEN));
    }

    public function testATokenThatIsNoShareIsAThrottledAttemptForAVisitor(): void
    {
        $this->uid = null;
        // findValidLinkShare answers null for a token that is gone, expired, upload-only or
        // not a link: the throttler is what keeps resolvePublic, a public endpoint, from
        // testing tokens faster than the share page lets anyone
        $this->shares->method('findValidLinkShare')->willReturn(null);
        $this->throttler->expects($this->once())->method('sleepDelayOrThrowOnMax')->with('203.0.113.7', 'threedviewerShareLinkCard');
        $this->throttler->expects($this->once())->method('registerAttempt')
            ->with('threedviewerShareLinkCard', '203.0.113.7', ['token' => 'NoSuchToken']);

        $this->assertFalse($this->provider()->matchReference(self::HOST . '/s/NoSuchToken'));
    }

    public function testASignedInReadersFailedLookUpsCountAgainstTheirAccountAndNeverTheirAddress(): void
    {
        // Old share links on a page are dead links, not guesses: they must not count against
        // the reader's address, which an office shares and core's login page reads
        $this->shares->method('findValidLinkShare')->willReturn(null);
        $this->throttler->expects($this->never())->method('registerAttempt');
        $this->throttler->expects($this->never())->method('sleepDelayOrThrowOnMax');
        $this->limiter->expects($this->once())->method('registerUserRequest')
            ->with('threedviewer-share-link-miss', 10, 3600, $this->isInstanceOf(IUser::class));

        $this->assertFalse($this->provider()->matchReference(self::HOST . '/s/NoSuchToken'));
    }

    public function testASignedInReadersShareThatIsFoundCostsNothing(): void
    {
        $this->sharedByLink($this->file('bracket.stl', 123));
        $this->limiter->expects($this->never())->method('registerUserRequest');

        $this->assertTrue($this->provider()->matchReference(self::shareLink()));
    }

    public function testAnAccountPastItsFailedLookUpsGetsNoneForAnHour(): void
    {
        // Ten wrong tokens an hour, about what the share page lets an address try: past it,
        // no token is looked up at all, so one that exists cannot be told from one that does not
        $this->limiter->method('registerUserRequest')->willThrowException(
            new class () extends \RuntimeException implements IRateLimitExceededException {
            }
        );
        $this->assertFalse($this->provider()->matchReference(self::HOST . '/s/NoSuchToken'));

        $this->shares = $this->createMock(ShareFileService::class);
        $this->sharedByLink($this->file('bracket.stl', 123));
        $this->shares->expects($this->never())->method('findValidLinkShare');

        $this->assertFalse($this->provider()->matchReference(self::shareLink()));
        // Someone else is not held back by it
        $this->uid = 'bob';
        $this->shares = $this->createMock(ShareFileService::class);
        $this->sharedByLink($this->file('bracket.stl', 123));
        $this->assertTrue($this->provider()->matchReference(self::shareLink()));
    }

    public function testTheRefusalIsKeptWithTheAccountForAnHour(): void
    {
        // In the account's preferences, which every server of a cluster reads and no cache evicts
        $this->limiter->method('registerUserRequest')->willThrowException(
            new class () extends \RuntimeException implements IRateLimitExceededException {
            }
        );
        $before = time();
        $this->provider()->matchReference(self::HOST . '/s/NoSuchToken');

        $until = (int) ($this->refusedUntil['alice'] ?? 0);
        $this->assertGreaterThanOrEqual($before + 3600, $until);
        $this->assertLessThanOrEqual(time() + 3600, $until);
    }

    public function testARefusalThatHasEndedHoldsNoOneBack(): void
    {
        $this->refusedUntil['alice'] = (string) (time() - 1);
        $this->sharedByLink($this->file('bracket.stl', 123));

        $this->assertTrue($this->provider()->matchReference(self::shareLink()));
    }

    public function testAnyFailureInTheLookupLeavesTheLinkUnclaimed(): void
    {
        // Core's resolve endpoints catch nothing: a throw here would fail every link asked with it
        $this->shares->method('findValidLinkShare')->willThrowException(new \RuntimeException('database gone'));
        $this->logger->expects($this->once())->method('warning');
        $provider = $this->provider();

        $this->assertFalse($provider->matchReference(self::shareLink()));
        $this->assertSame('', $provider->getCachePrefix(self::shareLink()));
    }

    public function testAShareIsNotAFailedAttempt(): void
    {
        $this->sharedByLink($this->file('report.pdf', 123));
        $this->throttler->expects($this->never())->method('registerAttempt');

        $this->provider()->matchReference(self::shareLink());
    }

    public function testAVisitorTheThrottlerRefusesGetsNoLookup(): void
    {
        $this->uid = null;
        $this->throttler->method('sleepDelayOrThrowOnMax')->willThrowException(new MaxDelayReached());
        $this->shares->expects($this->never())->method('findValidLinkShare');

        $this->assertFalse($this->provider()->matchReference(self::shareLink()));
    }

    public function testATokenIsLookedUpOnceHoweverOftenCoreAsks(): void
    {
        $share = $this->createMock(IShare::class);
        $share->method('getNode')->willReturn($this->file('bracket.stl', 123));
        $share->method('getPassword')->willReturn(null);
        $this->shares->expects($this->once())->method('findValidLinkShare')->willReturn($share);
        $provider = $this->provider();
        $link = self::shareLink();

        $provider->matchReference($link);
        $provider->getCachePrefix($link);
        $provider->getCacheKey($link);
        $provider->matchReference($link);
        $provider->resolveReference($link);
    }

    public function testAShareLinkGetsTheModelCardOpeningTheLinkItself(): void
    {
        $this->sharedByLink($this->file('bracket.stl', 123));
        $link = self::shareLink('?view=1.abc');

        $reference = $this->provider()->resolveReference($link);

        $this->assertNotNull($reference);
        $this->assertSame('bracket.stl', $reference->getTitle());
        $this->assertSame('STL · 2048 B', $reference->getDescription());
        $this->assertSame($link, $reference->getUrl());
        $rich = $reference->getRichObject();
        $this->assertSame('bracket.stl', $rich['name']);
        $this->assertSame($link, $rich['link']);
        $this->assertTrue($rich['hasView']);
        // A visitor has no use for the file's id on the server
        $this->assertArrayNotHasKey('id', $rich);
    }

    public function testAShareLinkGetsTheCardOnAPublicPage(): void
    {
        $this->uid = null;
        $this->sharedByLink($this->file('bracket.stl', 123));

        $reference = $this->provider()->resolveReferencePublic(self::shareLink(), 'PageToken1');

        $this->assertNotNull($reference);
        $this->assertSame('bracket.stl', $reference->getRichObject()['name']);
    }

    public function testAShareCardsThumbnailIsTheSharesPublicPreview(): void
    {
        $this->sharedByLink($this->file('bracket.stl', 123));
        $this->thumbnails->method('has')->with(123, 'etag-1')->willReturn(true);

        $thumbnail = (string) $this->provider()->resolveReference(self::shareLink())->getImageUrl();

        // Core's preview of a file by id needs a signed-in reader with the file; the share's
        // own preview needs only its token
        $this->assertStringContainsString('files_sharing.PublicPreview.getPreview', $thumbnail);
        $this->assertStringContainsString('token=' . self::TOKEN, $thumbnail);
        $this->assertStringNotContainsString('fileId', $thumbnail);
    }

    public function testAShareThatForbidsDownloadsHasNoThumbnail(): void
    {
        // Core refuses the share's preview to anything but its own page then
        $this->sharedByLink($this->file('bracket.stl', 123), null, false);
        $this->thumbnails->method('has')->willReturn(true);

        $reference = $this->provider()->resolveReference(self::shareLink());

        $this->assertNotNull($reference);
        $this->assertNull($reference->getImageUrl());
    }

    public function testAPasswordShareIsShownToAReaderWhoseFilesHoldTheModel(): void
    {
        $model = $this->file('bracket.stl', 123);
        $this->sharedByLink($model, 'hash-of-the-password');
        $this->filesVisibleTo(['alice' => $model]);
        $this->thumbnails->method('has')->willReturn(true);

        $reference = $this->provider()->resolveReference(self::shareLink());

        $this->assertNotNull($reference);
        // The share's own preview asks for the password the reader never typed: their own
        // file's preview is the one that loads
        $this->assertStringContainsString('core.Preview.getPreviewByFileId', (string) $reference->getImageUrl());
    }

    public function testAPasswordShareIsNotClaimedForOthers(): void
    {
        // Not even claimed: a claimed link with no card would tell a token holder without the
        // password that the share is a model, where other links get core's preview
        $this->sharedByLink($this->file('secret-prototype.stl', 123), 'hash-of-the-password');
        $this->filesVisibleTo(['alice' => $this->file('secret-prototype.stl', 123)]);
        $this->thumbnails->expects($this->never())->method('has');

        $this->uid = 'bob';
        $this->assertFalse($this->provider()->matchReference(self::shareLink()));
        $this->assertNull($this->provider()->resolveReference(self::shareLink()));
        $this->uid = null;
        $this->assertFalse($this->provider()->matchReference(self::shareLink()));
        $this->assertNull($this->provider()->resolveReferencePublic(self::shareLink(), self::TOKEN));
    }

    public function testThePublicPathIsAnonymousEvenForTheOwner(): void
    {
        // Core caches a public answer for every visitor: the owner's card must not be it
        $model = $this->file('secret-prototype.stl', 123);
        $this->sharedByLink($model, 'hash-of-the-password');
        $this->filesVisibleTo(['alice' => $model]);
        $provider = $this->provider();

        $this->assertNull($provider->resolveReferencePublic(self::shareLink(), self::TOKEN));
        $this->assertNotNull($provider->resolveReference(self::shareLink()));
    }

    public function testAViewerLinkGetsNothingOnAPublicPage(): void
    {
        // A visitor cannot open it: a card would lead to a login page
        $this->uid = null;
        $this->filesVisibleTo(['alice' => $this->file('part.glb', 123)]);
        $this->rootFolder->expects($this->never())->method('getUserFolder');

        $this->assertNull($this->provider()->resolveReferencePublic(self::HOST . '/apps/threedviewer/f/123', self::TOKEN));
    }

    public function testShareCardsAreCachedPerReaderLanguageAndShareState(): void
    {
        $link = self::shareLink();
        $key = function (?string $uid, string $language = 'en', ?string $password = null, ?bool $download = null, string $page = 'PageToken1') use ($link): string {
            $this->shares = $this->createMock(ShareFileService::class);
            $model = $this->file('bracket.stl', 123);
            $this->sharedByLink($model, $password, $download);
            $this->filesVisibleTo(['alice' => $model]);
            $this->uid = $uid;
            $this->language = $language;

            return $uid === null
                ? (string) $this->provider()->getCacheKeyPublic($link, $page)
                : (string) $this->provider()->getCacheKey($link);
        };

        $keys = [
            'alice' => $key('alice'),
            'bob' => $key('bob'),
            'public' => $key(null),
            'public in German' => $key(null, 'de'),
            'downloads forbidden' => $key(null, 'en', null, false),
            // A password share's card is the owner's alone (see testAPasswordShareIsNotClaimedForOthers)
            'alice, a password added' => $key('alice', 'en', 'hash-1'),
            'alice, the password changed' => $key('alice', 'en', 'hash-2'),
            'alice, downloads forbidden' => $key('alice', 'en', null, false),
        ];

        $this->assertSame(count($keys), count(array_unique($keys)), var_export($keys, true));
        // The page's token does not change what a share link's card says
        $this->assertSame($keys['public'], $key(null, 'en', null, null, 'AnotherPage2'));
    }

    // --- What it offers the Smart Picker -----------------------------------------------

    public function testItIsOfferedInTheSmartPickerWithAModelSearch(): void
    {
        $provider = $this->provider();

        $this->assertSame('threedviewer', $provider->getId());
        $this->assertSame('3D models', $provider->getTitle());
        $this->assertSame('/apps/threedviewer/img/app-dark.svg', $provider->getIconUrl());
        $this->assertSame(['threedviewer-models'], $provider->getSupportedSearchProviderIds());
        $this->assertSame(
            ['id' => 'threedviewer', 'title' => '3D models', 'icon_url' => '/apps/threedviewer/img/app-dark.svg', 'order' => 20, 'search_providers_ids' => ['threedviewer-models']],
            $provider->jsonSerialize(),
        );
    }
}

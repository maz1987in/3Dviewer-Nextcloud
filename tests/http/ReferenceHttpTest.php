<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Http;

require_once __DIR__ . '/HttpTestCase.php';

use OCP\Constants;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Server;

/**
 * Link previews of models, through the endpoint Talk, Text and the other apps ask
 * (`/ocs/v2.php/references/resolve`), so the reference manager's matching and caching are
 * the server's own, not a test double's.
 */
class ReferenceHttpTest extends HttpTestCase
{
    private const RESOLVE_URL = '/ocs/v2.php/references/resolve';
    private const RESOLVE_PUBLIC_URL = '/ocs/v2.php/references/resolvePublic';

    private static function viewerLink(File $file, string $suffix = ''): string
    {
        return self::base() . '/index.php/apps/threedviewer/f/' . $file->getId() . $suffix;
    }

    /**
     * The resolved reference for a link as one user sees it, or null when there is none.
     *
     * @return array<string, mixed>|null
     */
    private function resolve(string $uid, string $link): ?array
    {
        $response = $this->basic($uid)->get(self::RESOLVE_URL, [
            'query' => ['reference' => $link, 'format' => 'json'],
        ]);
        $this->assertSame(200, $response->getStatusCode(), 'the resolve endpoint answered');
        $references = self::json($response)['ocs']['data']['references'] ?? null;
        $this->assertIsArray($references);
        $this->assertArrayHasKey($link, $references);

        return $references[$link];
    }

    public function testTheOwnerGetsACardForAViewerLink(): void
    {
        $owner = $this->newUser();
        $model = $this->newModel($owner, 'bracket.stl');
        $link = self::viewerLink($model);

        $card = $this->resolve($owner, $link);

        $this->assertNotNull($card);
        $this->assertSame('threedviewer_model', $card['richObjectType']);
        $this->assertSame('bracket.stl', $card['richObject']['name']);
        $this->assertSame('STL', $card['richObject']['format']);
        $this->assertSame($link, $card['richObject']['link']);
        $this->assertSame('bracket.stl', $card['openGraphObject']['name']);
    }

    public function testARecipientOfAShareGetsTheCardToo(): void
    {
        $owner = $this->newUser();
        $reader = $this->newUser();
        $model = $this->newModel($owner, 'bracket.stl');
        $this->shareWithUser($model, $owner, $reader, Constants::PERMISSION_READ);

        $card = $this->resolve($reader, self::viewerLink($model));

        $this->assertNotNull($card);
        $this->assertSame('bracket.stl', $card['richObject']['name']);
    }

    public function testSomeoneWhoCannotOpenTheModelLearnsNothing(): void
    {
        $owner = $this->newUser();
        $stranger = $this->newUser();
        $model = $this->newModel($owner, 'secret-prototype.stl');
        $link = self::viewerLink($model);

        // The owner's card is cached first, so a cache shared between readers would show here
        $this->assertNotNull($this->resolve($owner, $link));
        $this->assertNull($this->resolve($stranger, $link));
        $this->assertStringNotContainsString('secret-prototype', (string) $this->basic($stranger)->get(self::RESOLVE_URL, [
            'query' => ['reference' => $link, 'format' => 'json'],
        ])->getBody());
    }

    public function testAFileThatIsNotAModelGetsNoCard(): void
    {
        $owner = $this->newUser();
        $text = Server::get(IRootFolder::class)->getUserFolder($owner)->newFile('notes.txt', 'hello');

        $this->assertNull($this->resolve($owner, self::viewerLink($text)));
    }

    public function testAFilesLinkAndAViewerLinkToOneModelKeepTheirOwnCards(): void
    {
        $owner = $this->newUser();
        $model = $this->newModel($owner, 'bracket.stl');
        $filesLink = self::base() . '/index.php/f/' . $model->getId();

        // Core's Files provider caches under the file id too; whichever is asked first must
        // not be what the other link is answered with.
        $files = $this->resolve($owner, $filesLink);
        $viewer = $this->resolve($owner, self::viewerLink($model));

        $this->assertNotNull($files);
        $this->assertNotSame('threedviewer_model', $files['richObjectType']);
        $this->assertNotNull($viewer);
        $this->assertSame('threedviewer_model', $viewer['richObjectType']);
    }

    public function testAViewLinkKeepsItsViewAndThePlainLinkHasNone(): void
    {
        $owner = $this->newUser();
        $model = $this->newModel($owner, 'bracket.stl');
        $plainLink = self::viewerLink($model);
        $viewLink = self::viewerLink($model, '?view=1.abc');

        $plain = $this->resolve($owner, $plainLink);
        $view = $this->resolve($owner, $viewLink);

        $this->assertFalse($plain['richObject']['hasView']);
        $this->assertSame($plainLink, $plain['richObject']['link']);
        $this->assertTrue($view['richObject']['hasView']);
        $this->assertSame($viewLink, $view['richObject']['link']);
    }

    // --- Share links ------------------------------------------------------------------
    // Core lets an anonymous caller resolve 25 links in two minutes, so these ask few.

    private static function shareLink(string $token, string $suffix = ''): string
    {
        return self::base() . '/index.php/s/' . $token . $suffix;
    }

    /**
     * The resolved reference for a link on a public page, asked by a visitor who is not
     * signed in, or null when there is none. Also returns the raw body, to check what it
     * does not say.
     *
     * @return array{0: array<string, mixed>|null, 1: string}
     */
    private function resolvePublic(string $link, string $pageToken): array
    {
        $response = $this->anonymous()->get(self::RESOLVE_PUBLIC_URL, [
            'query' => ['reference' => $link, 'sharingToken' => $pageToken, 'format' => 'json'],
            'headers' => ['OCS-APIRequest' => 'true'],
        ]);
        $this->assertSame(200, $response->getStatusCode(), 'the public resolve endpoint answered');
        $body = (string) $response->getBody();
        $references = json_decode($body, true)['ocs']['data']['references'] ?? null;
        $this->assertIsArray($references);
        $this->assertArrayHasKey($link, $references);

        return [$references[$link], $body];
    }

    public function testAVisitorOnAPublicPageGetsTheCardOfAShareLinkToAModel(): void
    {
        $owner = $this->newUser();
        $model = $this->newModel($owner, 'bracket.stl');
        $token = $this->shareByLink($model, $owner);
        $link = self::shareLink($token, '?view=1.abc');

        [$card] = $this->resolvePublic($link, $token);

        $this->assertNotNull($card);
        $this->assertSame('threedviewer_model', $card['richObjectType']);
        $this->assertSame('bracket.stl', $card['richObject']['name']);
        $this->assertSame($link, $card['richObject']['link']);
        $this->assertTrue($card['richObject']['hasView']);
        $this->assertArrayNotHasKey('id', $card['richObject']);
    }

    public function testSomeoneSignedInGetsTheCardOfAShareLinkToAModel(): void
    {
        $owner = $this->newUser();
        $reader = $this->newUser();
        $model = $this->newModel($owner, 'bracket.stl');
        $link = self::shareLink($this->shareByLink($model, $owner));

        $card = $this->resolve($reader, $link);

        $this->assertNotNull($card);
        $this->assertSame('threedviewer_model', $card['richObjectType']);
        $this->assertSame('bracket.stl', $card['richObject']['name']);
    }

    public function testAPasswordShareShowsItsModelOnlyToWhoseFilesHoldIt(): void
    {
        $owner = $this->newUser();
        $stranger = $this->newUser();
        $model = $this->newModel($owner, 'secret-prototype.stl');
        $token = $this->shareByLink($model, $owner, 'a long password 7!');
        $link = self::shareLink($token);

        // The owner's card is cached first, so a cache shared between readers would show here
        $this->assertSame('threedviewer_model', $this->resolve($owner, $link)['richObjectType'] ?? null);
        $this->assertNotSame('threedviewer_model', $this->resolve($stranger, $link)['richObjectType'] ?? null);
        [$card, $body] = $this->resolvePublic($link, $token);
        $this->assertNotSame('threedviewer_model', $card['richObjectType'] ?? null);
        $this->assertStringNotContainsString('secret-prototype', $body);
    }

    public function testAShareLinkToAFileThatIsNotAModelIsNotClaimed(): void
    {
        $owner = $this->newUser();
        $text = Server::get(IRootFolder::class)->getUserFolder($owner)->newFile('notes.txt', 'hello');
        $link = self::shareLink($this->shareByLink($text, $owner));

        $card = $this->resolve($owner, $link);

        // Whatever core's link preview makes of it, it is not this app's card
        $this->assertNotSame('threedviewer_model', $card['richObjectType'] ?? null);
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Http;

require_once __DIR__ . '/HttpTestCase.php';

use OCP\Constants;

/**
 * Saved alignments, through the real middleware: rights from both files of the pair, and
 * the request token.
 */
class AlignmentHttpTest extends HttpTestCase
{
    private const MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12.5, -3, 0.25, 1];

    private static function alignmentUrl(int $fileId, string $with): string
    {
        return self::settingsUrl($fileId) . '/alignments/' . $with;
    }

    public function testAnEditorSavesAFitAndAReaderOfBothGetsIt(): void
    {
        $owner = $this->newUser();
        $reader = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $cad = $this->newModel($owner, 'part.stl');
        $this->shareWithUser($scan, $owner, $reader, Constants::PERMISSION_READ);
        $this->shareWithUser($cad, $owner, $reader, Constants::PERMISSION_READ);
        $url = self::alignmentUrl($scan->getId(), 'file-' . $cad->getId());

        $this->assertSame(['canEdit' => true, 'alignment' => null], self::json($this->basic($owner)->get($url)));
        $saved = $this->basic($owner)->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.12, 'openScale' => 1.0]]);
        $this->assertSame(200, $saved->getStatusCode());

        $read = self::json($this->basic($reader)->get($url));
        $this->assertFalse($read['canEdit']);
        $this->assertEqualsWithDelta(self::MATRIX, $read['alignment']['matrix'], 1e-12);
        $this->assertEqualsWithDelta(0.12, $read['alignment']['medianMm'], 1e-12);
        $this->assertSame($owner, $read['alignment']['updatedBy']);
    }

    public function testAFitIsNotGivenOnceEitherFileWasUploadedAgain(): void
    {
        $owner = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $cad = $this->newModel($owner, 'part.stl');
        $url = self::alignmentUrl($scan->getId(), 'file-' . $cad->getId());
        $this->basic($owner)->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.12, 'openScale' => 1.0]]);
        $this->assertNotNull(self::json($this->basic($owner)->get($url))['alignment']);

        // Exported again, perhaps with another origin, and uploaded as a client uploads it:
        // the fit was for the old one. A second later at least, as any real export is: a file
        // rewritten within the second it was written keeps its ETag (the scanner reuses it
        // while the stored mtime is unchanged)
        sleep(1);
        $uploaded = $this->basic($owner)->put('/remote.php/dav/files/' . rawurlencode($owner) . '/part.stl', ['body' => "solid moved\nendsolid moved\n"]);
        $this->assertContains($uploaded->getStatusCode(), [201, 204]);

        $this->assertSame(['canEdit' => true, 'alignment' => null], self::json($this->basic($owner)->get($url)));
    }

    public function testAReaderOfTheModelAloneGetsNothingAboutTheOtherFile(): void
    {
        $owner = $this->newUser();
        $reader = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $cad = $this->newModel($owner, 'part.stl');
        $this->shareWithUser($scan, $owner, $reader, Constants::PERMISSION_READ);
        $url = self::alignmentUrl($scan->getId(), 'file-' . $cad->getId());
        $this->basic($owner)->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.12, 'openScale' => 1.0]]);

        $this->assertSame(404, $this->basic($reader)->get($url)->getStatusCode());
    }

    public function testAReaderCannotSaveOrForget(): void
    {
        $owner = $this->newUser();
        $reader = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $this->shareWithUser($scan, $owner, $reader, Constants::PERMISSION_READ);
        $url = self::alignmentUrl($scan->getId(), 'version-1765000000');
        $this->basic($owner)->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.1, 'openScale' => 1.0]]);

        $this->assertSame(403, $this->basic($reader)->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.5, 'openScale' => 1.0]])->getStatusCode());
        $this->assertSame(403, $this->basic($reader)->delete($url)->getStatusCode());
        $this->assertEqualsWithDelta(0.1, self::json($this->basic($owner)->get($url))['alignment']['medianMm'], 1e-12);
    }

    public function testSavingAgainReplacesAndForgettingDeletes(): void
    {
        $owner = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $url = self::alignmentUrl($scan->getId(), 'version-1765000000');
        $client = $this->basic($owner);

        $client->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.1, 'openScale' => 1.0]]);
        $client->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.3, 'openScale' => 1.0]]);
        $this->assertEqualsWithDelta(0.3, self::json($client->get($url))['alignment']['medianMm'], 1e-12);

        $this->assertSame(200, $client->delete($url)->getStatusCode());
        $this->assertNull(self::json($client->get($url))['alignment']);
    }

    public function testAMatrixThatIsNotAFitIs400(): void
    {
        $owner = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');

        $response = $this->basic($owner)->put(self::alignmentUrl($scan->getId(), 'version-1'), ['json' => ['matrix' => [1, 2, 3], 'medianMm' => 0.1, 'openScale' => 1.0]]);

        $this->assertSame(400, $response->getStatusCode());
    }

    public function testAStrangerGets404(): void
    {
        $owner = $this->newUser();
        $stranger = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $url = self::alignmentUrl($scan->getId(), 'version-1765000000');

        $this->assertSame(404, $this->basic($stranger)->get($url)->getStatusCode());
        $this->assertSame(404, $this->basic($stranger)->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.1, 'openScale' => 1.0]])->getStatusCode());
    }

    public function testASessionWriteWithoutTheRequestTokenIsRejected(): void
    {
        $owner = $this->newUser();
        $scan = $this->newModel($owner, 'scan.ply');
        $url = self::alignmentUrl($scan->getId(), 'version-1765000000');
        [$client, $token] = $this->session($owner);

        $without = $client->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.1, 'openScale' => 1.0]]);
        $with = $client->put($url, ['json' => ['matrix' => self::MATRIX, 'medianMm' => 0.1, 'openScale' => 1.0], 'headers' => ['requesttoken' => $token]]);

        $this->assertSame(412, $without->getStatusCode());
        $this->assertSame(200, $with->getStatusCode());
    }
}

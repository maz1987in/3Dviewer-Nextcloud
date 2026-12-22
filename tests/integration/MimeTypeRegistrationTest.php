<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Repair\RegisterThreeDMimeTypes;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IDBConnection;
use OCP\IUserManager;
use OCP\Migration\IOutput;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * What an update of the app does to the types of files that are already there.
 *
 * Each extension's types were written over its files one after the other, so the last one
 * stayed. Thumbnails are registered for the first: every STEP, IGES, BREP, IFC, 3DM, 3DS
 * and AMF file lost its thumbnail in Files with each update.
 */
class MimeTypeRegistrationTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private string $uid;

    private Folder $home;

    protected function setUp(): void
    {
        $this->uid = 'tdv-it-' . bin2hex(random_bytes(6));
        Server::get(IUserManager::class)->createUser($this->uid, self::PASSWORD);
        $this->home = Server::get(IRootFolder::class)->getUserFolder($this->uid);
    }

    protected function tearDown(): void
    {
        Server::get(IUserManager::class)->get($this->uid)?->delete();
    }

    /** The type in the file cache, as a new request would read it. */
    private function typeOf(int $fileId): string
    {
        $qb = Server::get(IDBConnection::class)->getQueryBuilder();
        $qb->select('m.mimetype')
            ->from('filecache', 'f')
            ->innerJoin('f', 'mimetypes', 'm', $qb->expr()->eq('m.id', 'f.mimetype'))
            ->where($qb->expr()->eq('f.fileid', $qb->createNamedParameter($fileId)));
        $result = $qb->executeQuery();
        $type = $result->fetchOne();
        $result->closeCursor();

        return (string) $type;
    }

    public function testExistingFilesKeepTheTypeTheirThumbnailIsRegisteredFor(): void
    {
        $extensions = ['step', 'iges', 'brep', 'ifc', '3dm', '3ds', 'amf', 'dxf', 'dwg', 'scad', 'stl'];
        $ids = [];
        foreach ($extensions as $ext) {
            $ids[$ext] = $this->home->newFile("model.$ext", 'content')->getId();
        }

        Server::get(RegisterThreeDMimeTypes::class)->run($this->createMock(IOutput::class));

        foreach ($ids as $ext => $id) {
            $type = $this->typeOf($id);
            $this->assertSame(SupportedFormats::EXT_MIME_MAP[$ext][0], $type, $ext);
            $this->assertMatchesRegularExpression(SupportedFormats::getPreviewMimeRegex(), $type, $ext);
        }
    }
}

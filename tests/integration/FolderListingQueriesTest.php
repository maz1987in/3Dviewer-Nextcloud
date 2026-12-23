<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OC\DB\Connection;
use OCA\ThreeDViewer\Controller\FileController;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\PathLocator;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\ITagManager;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

/**
 * Opening a folder in the app's file browser (`GET /api/files/list?folder=…`), against
 * real storage and the real index.
 *
 * The answer is the folder's whole tree of subfolders that hold models, at any depth, so
 * what it costs must not grow with the number of subfolders: a library of a few hundred
 * folders would otherwise cost the database a few hundred queries per click.
 */
class FolderListingQueriesTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private IUser $user;

    private Folder $home;

    protected function setUp(): void
    {
        $uid = 'tdv-it-' . bin2hex(random_bytes(6));
        $this->user = Server::get(IUserManager::class)->createUser($uid, self::PASSWORD);
        $this->home = Server::get(IRootFolder::class)->getUserFolder($uid);
    }

    protected function tearDown(): void
    {
        $this->user->delete();
    }

    /**
     * The tree as the browser gets it: only folders with a model in them or below them,
     * an empty folder between two levels kept, folders whose names differ only in case kept
     * apart, names and paths relative to the home, and each folder's own models only, in
     * the order they were indexed.
     */
    public function testListsTheTreeOfFoldersThatHoldModels(): void
    {
        $lib = $this->home->newFolder('lib');
        $lib->newFile('top.glb', 'glTF');
        $parts = $lib->newFolder('parts');
        $parts->newFile('gear.stl', 'solid');
        $parts->newFile('notes.txt', 'text');
        $parts->newFile('cog.stl', 'solid');
        $parts->newFolder('Parts')->newFile('axle.obj', 'o');
        $lib->newFolder('Parts')->newFile('wheel.glb', 'glTF');
        $lib->newFolder('empty')->newFolder('deep')->newFile('bolt.3mf', 'PK');
        $lib->newFolder('docs')->newFile('readme.txt', 'text');
        $this->reindex();

        $body = $this->controller(['folder' => 'lib'])->listFiles()->getData();

        $this->assertSame(['top.glb'], array_column($body['files'], 'name'));
        $this->assertSame([
            ['name' => 'Parts', 'path' => 'lib/Parts', 'files' => ['wheel.glb'], 'children' => []],
            ['name' => 'empty', 'path' => 'lib/empty', 'files' => [], 'children' => [
                ['name' => 'deep', 'path' => 'lib/empty/deep', 'files' => ['bolt.3mf'], 'children' => []],
            ]],
            ['name' => 'parts', 'path' => 'lib/parts', 'files' => ['cog.stl', 'gear.stl'], 'children' => [
                ['name' => 'Parts', 'path' => 'lib/parts/Parts', 'files' => ['axle.obj'], 'children' => []],
            ]],
        ], $this->outline($body['folders']));
        $this->assertSame('lib/parts', $body['folders'][2]['files'][0]['folder_path']);
        // A folder's files come in the order they were indexed, which depends on the database
        $indexed = array_map(
            static fn (\OCA\ThreeDViewer\Db\FileIndex $row): string => $row->getName(),
            Server::get(FileIndexMapper::class)->getFilesByFolder($this->user->getUID(), 'lib/parts'),
        );
        $this->assertSame($indexed, array_column($body['folders'][2]['files'], 'name'));
    }

    public function testCostsTheSameForAFewSubfoldersAsForMany(): void
    {
        $few = $this->libraryOf('few', 2);
        $many = $this->libraryOf('many', 12);
        $this->reindex();

        $this->assertSame(
            $this->queriesToOpen($few),
            $this->queriesToOpen($many),
            'Opening a folder spent queries for each of its subfolders',
        );
    }

    /** A folder with $count subfolders, each with a model and a subfolder with another. */
    private function libraryOf(string $name, int $count): string
    {
        $root = $this->home->newFolder($name);
        for ($i = 0; $i < $count; $i++) {
            $folder = $root->newFolder("f$i");
            $folder->newFile('a.glb', 'glTF');
            $folder->newFolder('sub')->newFile('b.stl', 'solid');
        }

        return $name;
    }

    private function queriesToOpen(string $folder): int
    {
        $controller = $this->controller(['folder' => $folder]);
        $controller->listFiles();
        $connection = Server::get(Connection::class);
        $before = $connection->getStats()['executed'];
        $controller->listFiles();

        return $connection->getStats()['executed'] - $before;
    }

    private function reindex(): void
    {
        Server::get(FileIndexService::class)->reindexUser($this->user->getUID());
    }

    /**
     * @param list<array<string, mixed>> $folders
     * @return list<array<string, mixed>>
     */
    private function outline(array $folders): array
    {
        return array_map(fn (array $folder): array => [
            'name' => $folder['name'],
            'path' => $folder['path'],
            'files' => $this->sortedNames($folder['files']),
            'children' => $this->outline($folder['children']),
        ], $folders);
    }

    /**
     * The order a re-index gives files depends on the database, so the outline sorts them;
     * the order itself is checked on its own.
     *
     * @param list<array<string, mixed>> $files
     * @return list<string>
     */
    private function sortedNames(array $files): array
    {
        $names = array_map(static fn (array $file): string => (string) $file['name'], $files);
        sort($names);

        return $names;
    }

    /** @param array<string, string> $params */
    private function controller(array $params): FileController
    {
        $request = $this->createMock(IRequest::class);
        $request->method('getParam')->willReturnCallback(
            static fn (string $key, $default = null) => $params[$key] ?? $default,
        );
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($this->user);

        return new FileController(
            'threedviewer',
            $request,
            Server::get(IRootFolder::class),
            $session,
            Server::get(FileIndexMapper::class),
            Server::get(FileIndexService::class),
            Server::get(ITagManager::class),
            Server::get(ModelFileSupport::class),
            Server::get(ResponseBuilder::class),
            Server::get(LoggerInterface::class),
            Server::get(ICacheFactory::class),
            Server::get(PathLocator::class),
            Server::get(ModelDependencyResolver::class),
        );
    }
}

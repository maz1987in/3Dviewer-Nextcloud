<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OC\DB\Connection;
use OCA\ThreeDViewer\Controller\ThumbnailController;
use OCA\ThreeDViewer\Service\ThumbnailService;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * What the Files list's thumbnail check costs the database, per model in the list.
 *
 * The list asks about up to 200 models at once, so a query spent per model is 200 queries
 * per call. The cost is taken as the difference between a call for 2N models and one for N,
 * so what Nextcloud spends once per request (the session, the user's mounts) cancels out.
 */
class ThumbnailStatusQueriesTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    /** Half the models of each call have a thumbnail stored. */
    private const MODELS = 10;

    private IUser $user;

    private Folder $models;

    protected function setUp(): void
    {
        $uid = 'tdv-it-' . bin2hex(random_bytes(6));
        $this->user = Server::get(IUserManager::class)->createUser($uid, self::PASSWORD);
        Server::get(IUserSession::class)->setUser($this->user);
        $this->models = Server::get(IRootFolder::class)->getUserFolder($uid)->newFolder('models');
    }

    protected function tearDown(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        $this->user->delete();
    }

    /** @return array<string, array{string}> */
    public static function formats(): array
    {
        return ['a model in one file' => ['glb'], 'one that names others, whose shares are looked up' => ['obj']];
    }

    #[DataProvider('formats')]
    public function testEachModelCostsAtMostFourQueries(string $extension): void
    {
        $ids = $this->createModels(2 * self::MODELS, $extension);
        $controller = Server::get(ThumbnailController::class);
        // A first call warms what Nextcloud caches for the rest of a request
        $controller->status(implode(',', $ids));

        $few = $this->queriesFor($controller, array_merge(array_slice($ids, 0, self::MODELS / 2), array_slice($ids, self::MODELS, self::MODELS / 2)));
        $many = $this->queriesFor($controller, $ids);

        $perModel = ($many - $few) / self::MODELS;
        $this->assertLessThanOrEqual(4, $perModel, sprintf('The status check spent %.1f queries per model', $perModel));
    }

    public function testTheAnswersStayTheSame(): void
    {
        $ids = $this->createModels(4);

        $files = (array) Server::get(ThumbnailController::class)->status(implode(',', $ids))->getData()['files'];

        $this->assertSame($ids, array_keys($files));
        $this->assertSame([true, true, false, false], array_column($files, 'hasThumbnail'));
        $this->assertSame([true, true, true, true], array_column($files, 'canEdit'));
        $this->assertSame('/models', $files[$ids[0]]['dir']);
    }

    /**
     * Models m0…m{count-1}; the first half of them have a thumbnail of their version.
     *
     * @return list<int>
     */
    private function createModels(int $count, string $extension = 'glb'): array
    {
        $thumbnails = Server::get(ThumbnailService::class);
        $ids = [];
        for ($i = 0; $i < $count; $i++) {
            $file = $this->models->newFile("m$i.$extension", 'glTF');
            $ids[] = $file->getId();
            if ($i < $count / 2) {
                $thumbnails->store($file->getId(), $file->getEtag(), $this->png());
            }
        }

        return $ids;
    }

    /** @param list<int> $ids */
    private function queriesFor(ThumbnailController $controller, array $ids): int
    {
        $connection = Server::get(Connection::class);
        $before = $connection->getStats()['executed'];
        $controller->status(implode(',', $ids));

        return $connection->getStats()['executed'] - $before;
    }

    private function png(): string
    {
        $image = imagecreatetruecolor(64, 64);
        ob_start();
        imagepng($image);

        return (string) ob_get_clean();
    }
}

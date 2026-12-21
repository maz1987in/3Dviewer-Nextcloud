<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Integration;

use OCA\ThreeDViewer\BackgroundJob\ClearMarkedFoldersJob;
use OCA\ThreeDViewer\BackgroundJob\IndexFolderJob;
use OCA\ThreeDViewer\Db\FileIndex;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Migration\Version032500Date20261221000000;
use OCP\BackgroundJob\IJobList;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IAppConfig;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Migration\IOutput;
use OCP\Server;
use PHPUnit\Framework\TestCase;

/**
 * A folder copied, restored or moved out of a hidden folder is indexed from its files
 * while the user's request waits. A big one would keep it open for minutes, so the request
 * indexes up to a limit and leaves the rest to a background job.
 *
 * Also the update's job that clears models indexed below a .no3d marker before the events
 * left such folders out.
 */
class FileIndexBackgroundTest extends TestCase
{
    private const PASSWORD = 'integration-suite-password-Aa1!';

    private const LIMIT_KEY = 'index_inline_limit';

    private static ?IUser $user = null;

    private Folder $home;

    private FileIndexMapper $index;

    private IJobList $jobs;

    public static function setUpBeforeClass(): void
    {
        self::$user = Server::get(IUserManager::class)->createUser('tdv-it-' . bin2hex(random_bytes(6)), self::PASSWORD);
    }

    public static function tearDownAfterClass(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        self::$user?->delete();
        self::$user = null;
    }

    protected function setUp(): void
    {
        $uid = $this->uid();
        Server::get(IUserSession::class)->setUser(self::$user);
        \OC_Util::tearDownFS();
        \OC_Util::setupFS($uid);
        self::connectFileEvents();
        $this->home = Server::get(IRootFolder::class)->getUserFolder($uid)->newFolder('t' . bin2hex(random_bytes(4)));
        $this->index = Server::get(FileIndexMapper::class);
        $this->jobs = Server::get(IJobList::class);
        // Four files and folders in a request, so a test needs only a few models
        Server::get(IAppConfig::class)->setValueInt('threedviewer', self::LIMIT_KEY, 4);
    }

    protected function tearDown(): void
    {
        Server::get(IAppConfig::class)->deleteKey('threedviewer', self::LIMIT_KEY);
        foreach ($this->jobs->getJobsIterator(IndexFolderJob::class, null, 0) as $job) {
            $this->jobs->remove($job, $job->getArgument());
        }
        foreach ($this->jobs->getJobsIterator(ClearMarkedFoldersJob::class, null, 0) as $job) {
            $this->jobs->remove($job, $job->getArgument());
        }
    }

    /** See FileIndexFollowsMovesTest: the server's test bootstrap disconnects file events */
    private static function connectFileEvents(): void
    {
        foreach (\OC_Hook::getHooks()['OC_Filesystem']['post_rename'] ?? [] as $slot) {
            if ($slot['class'] instanceof \OC\Files\Node\HookConnector) {
                return;
            }
        }
        Server::get(\OC\Files\Node\HookConnector::class)->viewToNode();
    }

    private function uid(): string
    {
        $this->assertNotNull(self::$user);

        return self::$user->getUID();
    }

    public function testABigFolderMovedOutOfAHiddenFolderIsFinishedInTheBackground(): void
    {
        $this->library($this->home->newFolder('.drafts'), 'lib');

        $this->home->get('.drafts/lib')->move($this->home->getPath() . '/lib');

        $this->assertLessThan(5, count($this->everythingListed()), 'The request indexed past its limit');
        $this->runQueuedJobs();
        $this->assertSame(self::LIBRARY, $this->everythingListed());
    }

    public function testABigCopiedFolderIsFinishedInTheBackground(): void
    {
        $this->library($this->home, 'lib');

        $this->home->get('lib')->copy($this->home->getPath() . '/copy');

        $this->assertLessThan(10, count($this->everythingListed()), 'The request indexed past its limit');
        $this->runQueuedJobs();
        $this->assertSame(array_merge(
            array_map(static fn (string $p): string => 'copy/' . substr($p, 4), self::LIBRARY),
            self::LIBRARY,
        ), $this->everythingListed());
    }

    public function testASmallFolderIsListedAtOnce(): void
    {
        $this->home->newFolder('.drafts')->newFolder('lib')->newFile('gear.stl', 'solid');

        $this->home->get('.drafts/lib')->move($this->home->getPath() . '/lib');

        $this->assertSame(['lib/gear.stl'], $this->everythingListed());
        $this->assertSame([], $this->queuedFolders());
    }

    /** The job follows the folder, not the path it had */
    public function testAFolderMovedAgainBeforeTheJobIsStillFinished(): void
    {
        $this->library($this->home->newFolder('.drafts'), 'lib');
        $this->home->get('.drafts/lib')->move($this->home->getPath() . '/lib');

        $this->home->get('lib')->move($this->home->getPath() . '/library');
        $this->runQueuedJobs();

        $this->assertSame(
            array_map(static fn (string $p): string => 'library/' . substr($p, 4), self::LIBRARY),
            $this->everythingListed(),
        );
    }

    public function testTheJobForAFolderMovedAwayMeanwhileDoesNothing(): void
    {
        $this->library($this->home->newFolder('.drafts'), 'lib');
        $this->home->get('.drafts/lib')->move($this->home->getPath() . '/lib');
        $this->home->get('lib')->move($this->home->getPath() . '/.drafts/lib');

        $this->runQueuedJobs();

        $this->assertSame([], $this->everythingListed());
    }

    /** A re-index has no limit: it is run on purpose, from occ or the settings */
    public function testAReindexIsNotLimited(): void
    {
        $this->library($this->home, 'lib');

        Server::get(\OCA\ThreeDViewer\Service\FileIndexService::class)->reindexUser($this->uid());

        $this->assertSame(self::LIBRARY, $this->everythingListed());
        $this->assertSame([], $this->queuedFolders());
    }

    public function testTheUpdateClearsModelsIndexedBelowANo3dMarker(): void
    {
        $private = $this->home->newFolder('private');
        $private->newFile('.no3d', '');
        $this->home->newFolder('public')->newFile('keep.stl', 'solid');
        // Indexed before the events left such folders out
        $this->row('private', 'gear.stl');
        $this->row('private/sub', 'axle.stl');
        $this->assertSame(['private/gear.stl', 'private/sub/axle.stl', 'public/keep.stl'], $this->everythingListed());

        (new Version032500Date20261221000000())->postSchemaChange($this->createMock(IOutput::class), static fn () => null, []);
        // One job a user: a failure, or the time limit of a web cron, costs one user only
        $argument = ['user' => $this->uid()];
        $this->assertTrue($this->jobs->has(ClearMarkedFoldersJob::class, $argument), 'The update queued no clean-up');
        $this->asCron();
        $job = Server::get(ClearMarkedFoldersJob::class);
        $job->setArgument($argument);
        $job->start($this->jobs);

        $this->assertSame(['public/keep.stl'], $this->everythingListed());
    }

    /** Five models across four folders: more than the limit of four */
    private const LIBRARY = ['lib/a/m1.stl', 'lib/a/m2.stl', 'lib/b/c/m4.stl', 'lib/b/m3.stl', 'lib/top.stl'];

    private function library(Folder $parent, string $name): void
    {
        $lib = $parent->newFolder($name);
        $lib->newFile('top.stl', 'solid');
        $a = $lib->newFolder('a');
        $a->newFile('m1.stl', 'solid');
        $a->newFile('m2.stl', 'solid');
        $b = $lib->newFolder('b');
        $b->newFile('m3.stl', 'solid');
        $b->newFolder('c')->newFile('m4.stl', 'solid');
    }

    /** Background jobs run with no signed-in user and no one's files set up */
    private function asCron(): void
    {
        Server::get(IUserSession::class)->setUser(null);
        \OC_Util::tearDownFS();
    }

    private function runQueuedJobs(): void
    {
        $this->asCron();
        foreach ($this->jobs->getJobsIterator(IndexFolderJob::class, null, 0) as $job) {
            $job->start($this->jobs);
        }
    }

    /** @return list<mixed> The folders queued for this test's user */
    private function queuedFolders(): array
    {
        $folders = [];
        foreach ($this->jobs->getJobsIterator(IndexFolderJob::class, null, 0) as $job) {
            $argument = $job->getArgument();
            if (is_array($argument) && ($argument['user'] ?? null) === $this->uid()) {
                $folders[] = $argument['folder'] ?? null;
            }
        }

        return $folders;
    }

    private function row(string $folder, string $name): void
    {
        $base = $this->home->getName() . '/';
        $row = new FileIndex();
        $row->setFileId(random_int(1_000_000, 9_999_999));
        $row->setUserId($this->uid());
        $row->setName($name);
        $row->setPath($base . $folder . '/' . $name);
        $row->setFolderPath($base . $folder);
        $row->setFolderPathHash(hash('sha256', $base . $folder));
        $row->setExtension('stl');
        $row->setMtime(1_700_000_000);
        $row->setSize(5);
        $row->setYear(2023);
        $row->setMonth(11);
        $row->setIndexedAt(1_700_000_000);
        $this->index->insert($row);
    }

    /** @return list<string> Every indexed path within the test's folder, sorted */
    private function everythingListed(): array
    {
        $base = $this->home->getName();
        $paths = array_map(
            static fn ($row): string => substr((string) $row->getPath(), strlen($base) + 1),
            $this->index->getFilesBelowFolder($this->uid(), $base),
        );
        sort($paths);

        return $paths;
    }
}

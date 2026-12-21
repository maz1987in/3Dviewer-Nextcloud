<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Migration;

use Closure;
use OCA\ThreeDViewer\BackgroundJob\ClearMarkedFoldersJob;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCP\BackgroundJob\IJobList;
use OCP\IUserManager;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;
use OCP\Server;

/**
 * Takes out of the file index the models the file events put there from hidden folders,
 * such as the copies Send to slicer leaves in .3dviewer_temp, which stayed listed after the
 * nightly clean-up deleted them. The events now leave such folders out, as a re-index does.
 *
 * Models below a .no3d marker can't be found by their path: ClearMarkedFoldersJob looks for
 * the markers after the update.
 *
 * @psalm-suppress UnusedClass Discovered by the migration runner at runtime.
 */
class Version032500Date20261221000000 extends SimpleMigrationStep
{
    public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void
    {
        // Resolved here rather than injected: the runner may build a step with `new $class()`
        $removed = Server::get(FileIndexMapper::class)->deleteInHiddenFolders();
        $output->info("Removed $removed models in hidden folders from the 3D file index");

        // One job a user, not one for everyone: see ClearMarkedFoldersJob
        $jobs = Server::get(IJobList::class);
        $users = Server::get(IUserManager::class);
        foreach (Server::get(FileIndexMapper::class)->getIndexedUserIds() as $userId) {
            if ($users->userExists($userId)) {
                $jobs->add(ClearMarkedFoldersJob::class, ['user' => $userId]);
            }
        }
    }
}

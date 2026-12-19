<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Db;

use OCA\ThreeDViewer\Db\FileIndexMapper;
use PHPUnit\Framework\TestCase;

/**
 * childFolders() turns the flat list of indexed folder paths into the immediate
 * children of one parent. folder_path is stored relative to the user's root
 * with no leading slash — "models", "models/textures" — which is what makes the
 * prefix arithmetic below load-bearing.
 */
class FileIndexMapperFolderTest extends TestCase
{
    /**
     * @param string[] $storedFolderPaths The folder paths the index holds below $parent
     * @return string[]
     */
    private function foldersFor(array $storedFolderPaths, ?string $parent): array
    {
        return FileIndexMapper::childFolders($storedFolderPaths, $parent ?? '')[$parent ?? ''] ?? [];
    }

    public function testListsTopLevelFoldersWhenNoParentIsGiven(): void
    {
        // The default listing. Anything nested must collapse to its first
        // segment, not have its separators removed.
        $this->assertSame(
            ['models', 'projects'],
            $this->foldersFor(['models', 'models/textures', 'projects/cad'], null)
        );
    }

    public function testListsImmediateChildrenOfAParent(): void
    {
        $this->assertSame(
            ['models/textures', 'models/wip'],
            $this->foldersFor(['models/textures', 'models/textures/hi-res', 'models/wip'], 'models')
        );
    }

    public function testHandlesAChildNamedAfterItsParent(): void
    {
        // "models/models" is an ordinary thing to create, and stripping every
        // occurrence of the parent name rather than just the leading one
        // reports it as "models/v2" — a folder that does not exist.
        $this->assertSame(
            ['models/models'],
            $this->foldersFor(['models/models/v2'], 'models')
        );
    }

    public function testHandlesTheParentNameRecurringDeeperInThePath(): void
    {
        $this->assertSame(
            ['a/b'],
            $this->foldersFor(['a/b/a/c'], 'a')
        );
    }

    public function testDeduplicatesChildrenReachedBySeveralDescendants(): void
    {
        $this->assertSame(
            ['models/textures'],
            $this->foldersFor(
                ['models/textures', 'models/textures/hi-res', 'models/textures/hi-res/exr'],
                'models'
            )
        );
    }

    public function testReturnsNothingWhenTheUserHasNoIndexedFolders(): void
    {
        $this->assertSame([], $this->foldersFor([], null));
    }
}

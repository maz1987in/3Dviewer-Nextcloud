<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Controller;

use OCA\ThreeDViewer\Controller\PageController;
use OCA\ThreeDViewer\Service\EmbedOrigins;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Services\IInitialState;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\Files\IUserFolder;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class PageControllerTest extends TestCase
{
    /** @var array<string, mixed> */
    private array $provided = [];

    /** @return array<string, array{bool}> */
    public static function embedding(): array
    {
        return ['a site is listed' => [true], 'no site is listed' => [false]];
    }

    #[DataProvider('embedding')]
    public function testTheAppPageSaysWhetherEmbeddingIsOn(bool $enabled): void
    {
        $this->controller($enabled)->index();

        $this->assertSame(['enabled' => $enabled], $this->provided['embed'] ?? null);
    }

    #[DataProvider('embedding')]
    public function testTheViewerPageSaysWhetherEmbeddingIsOn(bool $enabled): void
    {
        $this->controller($enabled)->viewer('42');

        $this->assertSame(['enabled' => $enabled], $this->provided['embed'] ?? null);
    }

    public function testALinkWithoutTheFilesNameOpensItByTheNameItHas(): void
    {
        $params = $this->controller(false, ['fileId' => '42'], $this->fileAt('/alice/files/Parts/bracket.step'))->index()->getParams();

        $this->assertSame(['fileId' => '42', 'filename' => 'bracket.step', 'dir' => 'Parts'], $params);
    }

    /** @return array<string, array{array<string, mixed>}> */
    public static function linksLeftToThePage(): array
    {
        return [
            'no file' => [[]],
            'a name in the link' => [['fileId' => '42', 'filename' => '/Parts/bracket.step']],
            'not a file id' => [['fileId' => '42abc']],
            'a list' => [['fileId' => ['42']]],
        ];
    }

    /** @param array<string, mixed> $query */
    #[DataProvider('linksLeftToThePage')]
    public function testTheAppPageLooksNoFileUpForOtherLinks(array $query): void
    {
        $folder = $this->createMock(IUserFolder::class);
        $folder->expects($this->never())->method('getById');

        $this->assertSame([], $this->controller(false, $query, $folder)->index()->getParams());
    }

    public function testALinkToAFileThatIsNotThereStillOpensThePage(): void
    {
        $params = $this->controller(false, ['fileId' => '42'])->index()->getParams();

        $this->assertSame(['fileId' => '42', 'filename' => null, 'dir' => null], $params);
    }

    /** Alice's files, with one of id 42 at this path. */
    private function fileAt(string $path): IUserFolder
    {
        $file = $this->createMock(File::class);
        $file->method('getName')->willReturn(basename($path));
        $file->method('getPath')->willReturn($path);
        $folder = $this->createMock(IUserFolder::class);
        $folder->method('getPath')->willReturn('/alice/files');
        $folder->method('getById')->with(42)->willReturn([$file]);

        return $folder;
    }

    /** @param array<string, mixed> $query */
    private function controller(bool $embedding, array $query = [], ?IUserFolder $folder = null): PageController
    {
        $state = $this->createMock(IInitialState::class);
        $state->method('provideInitialState')->willReturnCallback(function (string $key, mixed $value): void {
            $this->provided[$key] = $value;
        });
        $origins = $this->createMock(EmbedOrigins::class);
        $origins->method('isEnabled')->willReturn($embedding);
        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($user);
        $config = $this->createMock(IConfig::class);
        $config->method('getUserValue')->willReturnArgument(3);
        $root = $this->createMock(IRootFolder::class);
        $root->method('getUserFolder')->willReturn($folder ?? $this->createMock(IUserFolder::class));
        $request = $this->createMock(IRequest::class);
        $request->method('getParam')->willReturnCallback(static fn (string $key, mixed $default = null): mixed => $query[$key] ?? $default);

        return new PageController(
            'threedviewer',
            $request,
            new ResponseBuilder($this->createMock(ModelFileSupport::class)),
            $state,
            $config,
            $session,
            $root,
            $origins,
        );
    }
}

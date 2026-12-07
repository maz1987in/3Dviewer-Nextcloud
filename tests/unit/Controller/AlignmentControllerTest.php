<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Controller;

use OCA\ThreeDViewer\Controller\AlignmentController;
use OCA\ThreeDViewer\Service\AlignmentService;
use OCA\ThreeDViewer\Service\Exception\InvalidFileSettingException;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\NoteAccess;
use OCA\ThreeDViewer\Service\NoteAccessResult;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\Files\File;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class AlignmentControllerTest extends TestCase
{
    private const MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
    private const FIT = ['matrix' => [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 5.0, 0.0, 0.0, 1.0], 'medianMm' => 0.1, 'openScale' => 1.0, 'updatedBy' => 'alice', 'updatedAt' => 1];

    private NoteAccess&MockObject $access;
    private AlignmentService&MockObject $alignments;
    private AlignmentController $controller;
    private IRequest&MockObject $request;

    protected function setUp(): void
    {
        $this->access = $this->createMock(NoteAccess::class);
        $this->alignments = $this->createMock(AlignmentService::class);

        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($user);

        $cacheFactory = $this->createMock(ICacheFactory::class);
        $cacheFactory->method('createDistributed')->willReturn($this->createMock(ICache::class));

        $this->request = $this->createMock(IRequest::class);
        $this->controller = new AlignmentController(
            'threedviewer',
            $this->request,
            $session,
            $this->access,
            $this->alignments,
            new ResponseBuilder($this->createMock(ModelFileSupport::class)),
            $this->createMock(ModelFileSupport::class),
            $this->createMock(LoggerInterface::class),
            $cacheFactory,
        );
    }

    /**
     * The model (7) and the other file (42) as the caller may open them: null for not at all.
     *
     * @param array<int, ?bool> $canEdit File id → whether the caller may edit it, or null
     */
    private function rights(array $canEdit, string $modelEtag = 'etag-7'): void
    {
        $this->access->method('forUser')->willReturnCallback(function (int $fileId, string $uid) use ($canEdit, $modelEtag) {
            if (($canEdit[$fileId] ?? null) === null) {
                return null;
            }
            $file = $this->createMock(File::class);
            $file->method('getEtag')->willReturn($fileId === 7 ? $modelEtag : 'etag-' . $fileId);

            return new NoteAccessResult($canEdit[$fileId], 'f' . $fileId . '.ply', $file);
        });
    }

    /** The tag of the files' contents: the model's etag, and the other file's for a file pair */
    private static function tag(string $modelEtag, string $otherEtag = ''): string
    {
        return sha1($modelEtag . '|' . $otherEtag);
    }

    private function body(array $params): void
    {
        $this->request->method('getParams')->willReturn($params);
        $this->request->method('getParam')->willReturnCallback(fn (string $key) => $params[$key] ?? null);
    }

    public function testNoRouteOptsOutOfCsrf(): void
    {
        foreach ((new \ReflectionClass(AlignmentController::class))->getMethods(\ReflectionMethod::IS_PUBLIC) as $method) {
            $this->assertSame([], $method->getAttributes(NoCSRFRequired::class), $method->getName() . ' must require the CSRF token');
        }
    }

    public function testAModelTheCallerCannotOpenIs404OnEveryRoute(): void
    {
        $this->rights([42 => true]);
        $this->alignments->expects($this->never())->method('save');
        $this->alignments->expects($this->never())->method('forget');

        $this->assertSame(404, $this->controller->show(7, 'file-42')->getStatus());
        $this->assertSame(404, $this->controller->update(7, 'file-42')->getStatus());
        $this->assertSame(404, $this->controller->destroy(7, 'file-42')->getStatus());
    }

    public function testAnotherFileTheCallerCannotOpenIs404AsIfNothingWereSaved(): void
    {
        $this->rights([7 => true]);
        $this->alignments->expects($this->never())->method('find');
        $this->alignments->expects($this->never())->method('save');

        $this->assertSame(404, $this->controller->show(7, 'file-42')->getStatus());
        $this->assertSame(404, $this->controller->update(7, 'file-42')->getStatus());
        $this->assertSame(404, $this->controller->destroy(7, 'file-42')->getStatus());
    }

    public function testAKeyThatIsNotAPairIs400(): void
    {
        $this->rights([7 => true]);

        $this->assertSame(400, $this->controller->show(7, 'folder-1')->getStatus());
        $this->assertSame(400, $this->controller->update(7, 'file-x')->getStatus());
    }

    public function testAReaderOfBothGetsTheFitAndTheirRights(): void
    {
        $this->rights([7 => false, 42 => false]);
        $this->alignments->method('find')->with(7, 'file-42', self::tag('etag-7', 'etag-42'))->willReturn(self::FIT);

        $response = $this->controller->show(7, 'file-42');

        $this->assertSame(200, $response->getStatus());
        $this->assertSame(['canEdit' => false, 'alignment' => self::FIT], $response->getData());
    }

    public function testNothingSavedIsNullNotAnError(): void
    {
        $this->rights([7 => true]);
        $this->alignments->method('find')->with(7, 'version-1765000000', self::tag('etag-7'))->willReturn(null);

        $this->assertSame(['canEdit' => true, 'alignment' => null], $this->controller->show(7, 'version-1765000000')->getData());
    }

    public function testAReaderCannotSaveOrForget(): void
    {
        $this->rights([7 => false, 42 => true]);
        $this->body(['matrix' => self::MATRIX, 'medianMm' => 0.1]);
        $this->alignments->expects($this->never())->method('save');
        $this->alignments->expects($this->never())->method('forget');

        $this->assertSame(403, $this->controller->update(7, 'file-42')->getStatus());
        $this->assertSame(403, $this->controller->destroy(7, 'file-42')->getStatus());
    }

    public function testAnEditorSavesAFitAndGetsItBack(): void
    {
        $this->rights([7 => true, 42 => false]);
        $this->body(['matrix' => self::MATRIX, 'medianMm' => 0.1, 'openScale' => 25.4]);
        $this->alignments->expects($this->once())->method('save')
            ->with(7, 'file-42', self::MATRIX, 0.1, 25.4, self::tag('etag-7', 'etag-42'), 'alice')->willReturn(self::FIT);

        $response = $this->controller->update(7, 'file-42');

        $this->assertSame(200, $response->getStatus());
        $this->assertSame(['canEdit' => true, 'alignment' => self::FIT], $response->getData());
    }

    public function testAFitIsAskedForWithTheModelAsItIsNow(): void
    {
        // The model was uploaded again since: its etag is another
        $this->rights([7 => true], 'etag-7-reuploaded');
        $this->alignments->expects($this->once())->method('find')->with(7, 'version-1765000000', self::tag('etag-7-reuploaded'))->willReturn(null);

        $this->controller->show(7, 'version-1765000000');
    }

    public function testAFitTheServiceRefusesIs400(): void
    {
        $this->rights([7 => true]);
        $this->body(['matrix' => [1, 2], 'medianMm' => 0.1]);
        $this->alignments->method('save')->willThrowException(new InvalidFileSettingException('Not a fit'));

        $response = $this->controller->update(7, 'version-1765000000');

        $this->assertSame(400, $response->getStatus());
        $this->assertSame(['error' => 'Not a fit'], $response->getData());
    }

    public function testAnEditorForgetsAFit(): void
    {
        $this->rights([7 => true, 42 => false]);
        $this->alignments->expects($this->once())->method('forget')->with(7, 'file-42');

        $this->assertSame(['canEdit' => true, 'alignment' => null], $this->controller->destroy(7, 'file-42')->getData());
    }
}

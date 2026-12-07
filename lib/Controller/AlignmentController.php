<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Controller;

use OCA\ThreeDViewer\Service\AlignmentService;
use OCA\ThreeDViewer\Service\Exception\InvalidFileSettingException;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\NoteAccess;
use OCA\ThreeDViewer\Service\NoteAccessResult;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

/**
 * Align's fits saved with a model, for signed-in users, one pair at a time: anyone who can
 * open the model, and the other file for a `file-<id>` pair, reads the fit; anyone who can
 * also edit the model saves or forgets it. A pair the caller cannot open is answered as a
 * model they cannot open, so no one learns what else was compared. No route carries
 * NoCSRFRequired.
 *
 * @psalm-suppress UnusedClass Routed via attribute registration in Nextcloud runtime.
 */
class AlignmentController extends BaseController
{
    public function __construct(
        string $appName,
        IRequest $request,
        private readonly IUserSession $userSession,
        private readonly NoteAccess $access,
        private readonly AlignmentService $alignments,
        ResponseBuilder $responseBuilder,
        ModelFileSupport $modelFileSupport,
        LoggerInterface $logger,
        ICacheFactory $cacheFactory,
    ) {
        parent::__construct($appName, $request, $responseBuilder, $modelFileSupport, $logger, $cacheFactory);
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/file-settings/{fileId}/alignments/{with}')]
    public function show(int $fileId, string $with): JSONResponse
    {
        $resolved = $this->resolve($fileId, $with);
        if ($resolved instanceof JSONResponse) {
            return $resolved;
        }

        return new JSONResponse(['canEdit' => $resolved[1]->canEdit, 'alignment' => $this->alignments->find($fileId, $with)]);
    }

    /**
     * Saves the body's `matrix` (sixteen numbers, column-major, from the compared model's
     * millimetres to the model's) and `medianMm`; AlignmentService checks them.
     */
    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/file-settings/{fileId}/alignments/{with}')]
    public function update(int $fileId, string $with): JSONResponse
    {
        $resolved = $this->resolve($fileId, $with);
        if ($resolved instanceof JSONResponse) {
            return $resolved;
        }
        [$uid, $access] = $resolved;
        if (!$access->canEdit) {
            return self::viewOnly();
        }
        $params = $this->request->getParams();

        try {
            $saved = $this->alignments->save($fileId, $with, $params['matrix'] ?? null, $params['medianMm'] ?? null, $uid);
        } catch (InvalidFileSettingException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }

        return new JSONResponse(['canEdit' => true, 'alignment' => $saved]);
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'DELETE', url: '/api/file-settings/{fileId}/alignments/{with}')]
    public function destroy(int $fileId, string $with): JSONResponse
    {
        $resolved = $this->resolve($fileId, $with);
        if ($resolved instanceof JSONResponse) {
            return $resolved;
        }
        if (!$resolved[1]->canEdit) {
            return self::viewOnly();
        }
        $this->alignments->forget($fileId, $with);

        return new JSONResponse(['canEdit' => true, 'alignment' => null]);
    }

    /**
     * The caller and their rights to the model, once they may open both of the pair.
     *
     * @return array{0: string, 1: NoteAccessResult}|JSONResponse
     */
    private function resolve(int $fileId, string $with): array|JSONResponse
    {
        $uid = $this->userSession->getUser()?->getUID();
        $access = $uid === null || $fileId <= 0 ? null : $this->access->forUser($fileId, $uid);
        if ($uid === null || $access === null) {
            return self::notFound();
        }

        try {
            [$kind, $id] = AlignmentService::checkedWith($with);
        } catch (InvalidFileSettingException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
        if ($kind === 'file' && $this->access->forUser($id, $uid) === null) {
            return self::notFound();
        }

        return [$uid, $access];
    }

    /** Same answer whether the file doesn't exist or the caller can't see it. */
    private static function notFound(): JSONResponse
    {
        return new JSONResponse(['error' => 'Not found'], Http::STATUS_NOT_FOUND);
    }

    private static function viewOnly(): JSONResponse
    {
        return new JSONResponse(['error' => 'This model is view-only for you'], Http::STATUS_FORBIDDEN);
    }
}

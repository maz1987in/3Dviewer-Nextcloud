<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Controller;

use OCA\ThreeDViewer\AppInfo\Application;
use OCA\ThreeDViewer\Service\EmbedOrigins;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\OpenAPI;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\Files\File;
use OCP\Files\IRootFolder;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IUserSession;

/**
 * @psalm-suppress UnusedClass
 */
class PageController extends Controller
{
    private ResponseBuilder $responseBuilder;

    public function __construct(
        string $appName,
        IRequest $request,
        ResponseBuilder $responseBuilder,
        private IInitialState $initialState,
        private IConfig $config,
        private ?IUserSession $userSession,
        private IRootFolder $rootFolder,
        private EmbedOrigins $embedOrigins,
    ) {
        parent::__construct($appName, $request);
        $this->responseBuilder = $responseBuilder;
    }

    #[NoCSRFRequired]
    #[NoAdminRequired]
    #[OpenAPI(OpenAPI::SCOPE_IGNORE)]
    #[FrontpageRoute(verb: 'GET', url: '/')]
    public function index(): TemplateResponse
    {
        $user = $this->userSession?->getUser();
        $userId = $user?->getUID();

        // Get default sort preference
        $defaultSort = $this->config->getUserValue($userId ?? '', Application::APP_ID, 'file_sort', 'folders');
        $selectedFileId = $this->config->getUserValue($userId ?? '', Application::APP_ID, 'selected_file_id', '0');

        // Provide initial state
        $initialState = [
            'defaultSort' => $defaultSort,
            'selectedFileId' => (int) $selectedFileId,
            'userId' => $userId,
        ];

        $this->initialState->provideInitialState('navigation-initial-state', $initialState);
        $this->provideEmbedState();

        // A link that names its file by the id alone: the viewer reads the format from the name
        /** @var mixed $fileId */
        $fileId = $this->request->getParam('fileId');
        $isNameless = is_string($fileId) && preg_match('/^\d{1,18}$/D', $fileId) === 1 && !$this->request->getParam('filename');

        $response = new TemplateResponse(
            Application::APP_ID,
            'index',
            $isNameless ? $this->fileParams($fileId) : [],
        );

        // Add CSP headers for 3D viewer compatibility
        $this->responseBuilder->addCspHeaders($response);

        return $response;
    }

    /**
     * Viewer page for specific file
     * URL: /apps/threedviewer/f/{fileId}?dir=/optional/path
     * Note: Using /f/ prefix to avoid conflicts with static assets (img/, css/, js/).
     */
    #[NoCSRFRequired]
    #[NoAdminRequired]
    #[OpenAPI(OpenAPI::SCOPE_IGNORE)]
    #[FrontpageRoute(verb: 'GET', url: '/f/{fileId}')]
    public function viewer(string $fileId): TemplateResponse
    {
        $user = $this->userSession?->getUser();
        $userId = $user?->getUID();

        // Save selected file ID preference; only a file id, as ConfigController accepts it
        if ($userId && preg_match('/^\d{1,18}$/D', $fileId) === 1) {
            $this->config->setUserValue($userId, Application::APP_ID, 'selected_file_id', $fileId);
        }

        // Get default sort preference
        $defaultSort = $this->config->getUserValue($userId ?? '', Application::APP_ID, 'file_sort', 'folders');

        // Provide initial state
        $initialState = [
            'defaultSort' => $defaultSort,
            'selectedFileId' => (int) $fileId,
            'userId' => $userId,
        ];

        $this->initialState->provideInitialState('navigation-initial-state', $initialState);
        $this->provideEmbedState();

        $response = new TemplateResponse(
            Application::APP_ID,
            'index',
            $this->fileParams($fileId),
        );

        // Add CSP headers for 3D viewer compatibility
        $this->responseBuilder->addCspHeaders($response);

        return $response;
    }

    /**
     * What the page says about the file it opens. The name and the folder are null for a file
     * that is gone or not the user's: the page opens all the same, and says so itself.
     *
     * @return array{fileId: string, filename: ?string, dir: ?string}
     */
    private function fileParams(string $fileId): array
    {
        $params = ['fileId' => $fileId, 'filename' => null, 'dir' => null];
        $user = $this->userSession?->getUser();
        if (!$user) {
            return $params;
        }

        try {
            $userFolder = $this->rootFolder->getUserFolder($user->getUID());
            $file = $userFolder->getById((int) $fileId)[0] ?? null;
            if (!$file instanceof File) {
                return $params;
            }
            $params['filename'] = $file->getName();
            $filePath = $file->getPath();
            $userPath = $userFolder->getPath();
            if (str_starts_with($filePath, $userPath)) {
                // Within the user's files, without the slash; null for their top folder
                $dir = ltrim(dirname(substr($filePath, strlen($userPath))), '/');
                $params['dir'] = $dir === '.' || $dir === '' ? null : $dir;
            }
        } catch (\Throwable) {
            // As for a file that is gone
        }

        return $params;
    }

    /** Whether "Copy embed code" can be offered: some site is allowed to embed. */
    private function provideEmbedState(): void
    {
        $this->initialState->provideInitialState('embed', ['enabled' => $this->embedOrigins->isEnabled()]);
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Controller;

use OCA\ThreeDViewer\Constants\SupportedFormats;
use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Service\DownloadLimit;
use OCA\ThreeDViewer\Service\FileIndexService;
use OCA\ThreeDViewer\Service\ModelDependencyResolver;
use OCA\ThreeDViewer\Service\ModelFileSupport;
use OCA\ThreeDViewer\Service\PathLocator;
use OCA\ThreeDViewer\Service\ResponseBuilder;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\StreamResponse;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\ICacheFactory;
use OCP\IRequest;
use OCP\ITagManager;
use OCP\ITags;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

/**
 * Controller for serving 3D files using Nextcloud filesystem API.
 */
class FileController extends BaseController
{
    public function __construct(
        string $appName,
        IRequest $request,
        private readonly IRootFolder $rootFolder,
        private readonly IUserSession $userSession,
        private readonly FileIndexMapper $fileIndexMapper,
        private readonly FileIndexService $fileIndexService,
        private readonly ITagManager $tagManager,
        ModelFileSupport $modelFileSupport,
        ResponseBuilder $responseBuilder,
        LoggerInterface $logger,
        ICacheFactory $cacheFactory,
        private readonly PathLocator $pathLocator,
        private readonly ModelDependencyResolver $dependencies,
    ) {
        parent::__construct($appName, $request, $responseBuilder, $modelFileSupport, $logger, $cacheFactory);
    }

    /**
     * Test endpoint to verify routing is working.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/test')]
    public function test(): JSONResponse
    {
        $user = $this->userSession->getUser();

        return new JSONResponse([
            'status' => 'ok',
            'message' => 'FileController is working',
            'timestamp' => time(),
            'user' => $user ? $user->getUID() : 'anonymous',
            'routes' => [
                'test' => '/apps/threedviewer/api/test',
                'file' => '/apps/threedviewer/api/file/{fileId}',
                'files_list' => '/apps/threedviewer/api/files/list',
                'files_find' => '/apps/threedviewer/api/files/find',
            ],
        ]);
    }

    /**
     * Diagnostic endpoint to test file access by ID.
     * Useful for debugging 404 errors.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/file/{fileId}/diagnostic')]
    public function diagnosticFile(int $fileId): JSONResponse
    {
        try {
            $user = $this->userSession->getUser();
            if ($user === null) {
                return new JSONResponse([
                    'status' => 'error',
                    'error' => 'User not authenticated',
                    'fileId' => $fileId,
                ], Http::STATUS_UNAUTHORIZED);
            }

            $userFolder = $this->rootFolder->getUserFolder($user->getUID());
            $files = $userFolder->getById($fileId);

            if (empty($files)) {
                return new JSONResponse([
                    'status' => 'error',
                    'error' => 'File not found',
                    'fileId' => $fileId,
                    'userId' => $user->getUID(),
                    'userFolderPath' => $userFolder->getPath(),
                    'suggestion' => 'The file may have been deleted or you may not have access to it.',
                ], Http::STATUS_NOT_FOUND);
            }

            $file = $files[0];
            $isFile = $file instanceof \OCP\Files\File;

            return new JSONResponse([
                'status' => 'ok',
                'fileId' => $fileId,
                'found' => true,
                'isFile' => $isFile,
                'fileName' => $isFile ? $file->getName() : 'N/A',
                'filePath' => $file->getPath(),
                'fileSize' => $isFile ? $file->getSize() : 0,
                'extension' => $isFile ? strtolower($file->getExtension()) : 'N/A',
                'mimeType' => $isFile ? $file->getMimeType() : 'N/A',
                'readable' => $isFile ? $file->isReadable() : false,
                'userId' => $user->getUID(),
            ]);
        } catch (\Throwable $e) {
            return new JSONResponse([
                'status' => 'error',
                'error' => $e->getMessage(),
                'exception' => get_class($e),
                'fileId' => $fileId,
            ], Http::STATUS_INTERNAL_SERVER_ERROR);
        }
    }

    /** The companions that are pictures, which people open for their own sake too. */
    private const PICTURE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'tga', 'bmp', 'webp'];

    /**
     * Serve a 3D file by ID using Nextcloud filesystem API.
     *
     * @param int $model The model a texture is asked for, which a share without download on
     *                   Nextcloud 31 needs: see mayShow()
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/file/{fileId}')]
    public function serveFile(int $fileId, int $model = 0): StreamResponse|JSONResponse
    {
        try {
            // Log route access for debugging
            $this->logger->info('FileController::serveFile called', [
                'fileId' => $fileId,
                'requestUri' => $this->request->getRequestUri(),
                'method' => $this->request->getMethod(),
            ]);

            // Validate file ID
            $fileId = $this->validateFileId($fileId);

            // Check authentication
            $user = $this->userSession->getUser();
            if ($user === null) {
                $this->logger->warning('FileController::serveFile - User not authenticated', [
                    'fileId' => $fileId,
                ]);

                return $this->responseBuilder->createUnauthorizedResponse('User not authenticated');
            }

            $this->logger->debug('FileController::serveFile - User authenticated', [
                'fileId' => $fileId,
                'userId' => $user->getUID(),
            ]);

            // Get user's folder and find file
            $userFolder = $this->rootFolder->getUserFolder($user->getUID());
            /**
             * @var Folder $userFolder as in listFolderWithDependencies()
             * @psalm-suppress UnnecessaryVarAnnotation
             */
            $files = $userFolder->getById($fileId);

            if (empty($files)) {
                $this->logger->warning('FileController::serveFile - File not found', [
                    'fileId' => $fileId,
                    'userId' => $user->getUID(),
                    'userFolderPath' => $userFolder->getPath(),
                ]);

                return $this->responseBuilder->createNotFoundResponse(
                    "File not found (ID: {$fileId}). The file may have been deleted or you may not have access to it."
                );
            }

            $places = array_values(array_filter($files, static fn (Node $node): bool => $node instanceof File));
            if ($places === []) {
                $this->logger->warning('FileController::serveFile - Not a file', [
                    'fileId' => $fileId,
                    'nodeType' => get_class($files[0]),
                ]);

                return $this->responseBuilder->createBadRequestResponse('Not a file');
            }

            $file = DownloadLimit::leastLimited($places);
            if (!$this->mayShow($file, $userFolder, $model)) {
                return $this->responseBuilder->createErrorResponse('This file was shared with you without permission to download it', Http::STATUS_FORBIDDEN);
            }

            // Validate file (skip validation for dependency files like bin, png, jpg, etc.)
            $extension = strtolower($file->getExtension());
            $dependencyExtensions = ['bin', ...self::PICTURE_EXTENSIONS];

            if (!in_array($extension, $dependencyExtensions)) {
                $this->validateFile($file);
            }

            // Check file size: scans and splats are thinned, so they may be larger
            $maxSize = match (true) {
                in_array($extension, SupportedFormats::POINT_CLOUD_EXTENSIONS, true) => SupportedFormats::SCAN_MAX_BYTES,
                in_array($extension, SupportedFormats::SPLAT_EXTENSIONS, true) => SupportedFormats::SPLAT_MAX_BYTES,
                default => 500 * 1024 * 1024,
            };
            if (!$this->isFileSizeAcceptable($file, $maxSize)) {
                return $this->responseBuilder->createErrorResponse(
                    'File too large',
                    Http::STATUS_REQUEST_ENTITY_TOO_LARGE,
                    [
                        'file_size' => $this->formatFileSize($file->getSize()),
                        'max_size' => $this->formatFileSize($maxSize),
                    ]
                );
            }

            // Log file access
            $this->logFileAccess($file, 'serve', [
                'size_category' => $this->getFileSizeCategory($file),
                'client_ip' => $this->getClientIp(),
                'is_mobile' => $this->isMobileRequest(),
            ]);

            $this->logger->info('FileController::serveFile - File found and validated', [
                'fileId' => $fileId,
                'fileName' => $file->getName(),
                'fileSize' => $file->getSize(),
                'extension' => strtolower($file->getExtension()),
            ]);

            // Build and return response
            $extension = strtolower($file->getExtension());

            return $this->responseBuilder->buildStreamResponse($file, $extension);
        } catch (\InvalidArgumentException $e) {
            $this->logger->error('FileController::serveFile - Invalid argument', [
                'fileId' => $fileId,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return $this->handleException($e);
        } catch (\OCP\Files\NotFoundException $e) {
            $this->logger->error('FileController::serveFile - File not found exception', [
                'fileId' => $fileId,
                'error' => $e->getMessage(),
            ]);

            return $this->responseBuilder->createNotFoundResponse(
                "File not found: {$e->getMessage()}"
            );
        } catch (\Throwable $e) {
            $this->logger->error('FileController::serveFile - Unexpected error', [
                'fileId' => $fileId,
                'error' => $e->getMessage(),
                'exception' => get_class($e),
                'trace' => $e->getTraceAsString(),
            ]);

            return $this->handleException($e);
        }
    }

    /**
     * Whether a file's content may be sent, as Nextcloud decides it for a share without
     * download (DownloadLimit).
     *
     * Nextcloud 31 has only the one answer for showing and downloading, and refuses both.
     * People have opened such models in the viewer all along, so those are still sent there,
     * with the pictures they name. Any other picture has its own app to be shown in.
     *
     * @param int $modelId The model a texture is asked for, 0 for none
     */
    private function mayShow(File $file, Folder $userFolder, int $modelId): bool
    {
        $allowed = DownloadLimit::allowsViewing($file);
        if ($allowed !== null || !in_array(strtolower($file->getExtension()), self::PICTURE_EXTENSIONS, true)) {
            return $allowed ?? true;
        }

        foreach ($modelId > 0 ? $userFolder->getById($modelId) : [] as $model) {
            try {
                if ($model instanceof File
                    && ModelDependencyResolver::onSameMount($file, $model)
                    && $this->dependencies->resolve($model, $file->getName())->getId() === $file->getId()) {
                    return true;
                }
            } catch (NotFoundException) {
                // Not one of its pictures
            }
        }

        return false;
    }

    /**
     * Trigger indexing of all 3D files for the current user.
     *
     * @param bool $onlyChanges Look only where something changed since the last time, as the
     *                          browser asks for when it opens; `changed` says whether the
     *                          list is another now
     */
    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'POST', url: '/api/files/index')]
    public function indexFiles(bool $onlyChanges = false): JSONResponse
    {
        try {
            $user = $this->userSession->getUser();
            if ($user === null) {
                return $this->responseBuilder->createUnauthorizedResponse('User not authenticated');
            }

            $userId = $user->getUID();
            if ($onlyChanges) {
                return new JSONResponse([
                    'status' => 'success',
                    'changed' => $this->fileIndexService->refreshUser($userId),
                ]);
            }

            $this->logger->info('Starting file indexing', ['user_id' => $userId]);

            $this->fileIndexService->reindexUser($userId);

            $this->logger->info('File indexing completed', ['user_id' => $userId]);

            return new JSONResponse([
                'status' => 'success',
                'message' => 'Files indexed successfully',
            ]);
        } catch (\Throwable $e) {
            return $this->handleException($e);
        }
    }

    /**
     * Return current indexing progress for the logged-in user.
     * Poll this while POST /api/files/index is in flight to show a progress bar.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/files/index-status')]
    public function indexStatus(): JSONResponse
    {
        try {
            $user = $this->userSession->getUser();
            if ($user === null) {
                return $this->responseBuilder->createUnauthorizedResponse('User not authenticated');
            }
            $status = $this->fileIndexService->getIndexProgress($user->getUID());

            return new JSONResponse([
                'status' => 'success',
                'data' => $status,
            ]);
        } catch (\Throwable $e) {
            return $this->handleException($e);
        }
    }

    /**
     * List 3D files in user's folder.
     * Supports sorting: folders, type, date, favorites.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/files/list')]
    public function listFiles(): JSONResponse
    {
        try {
            // Check authentication
            $user = $this->userSession->getUser();
            if ($user === null) {
                return $this->responseBuilder->createUnauthorizedResponse('User not authenticated');
            }

            $userId = $user->getUID();
            $sort = $this->request->getParam('sort', 'folders'); // folders, type, date, favorites
            $filterFavorites = $this->request->getParam('filter') === 'favorites';
            $folderPath = $this->request->getParam('folder'); // Optional folder path filter
            $includeDependencies = filter_var($this->request->getParam('includeDependencies'), FILTER_VALIDATE_BOOLEAN);

            // Get favorites file IDs if needed
            $favoriteFileIds = [];
            if ($filterFavorites || $sort === 'favorites') {
                $favoriteFileIds = $this->getFavoriteFileIds($userId);
                if (empty($favoriteFileIds) && ($filterFavorites || $sort === 'favorites')) {
                    // No favorites, return empty result
                    return $this->responseBuilder->createFileListResponse([], 0);
                }
            }

            // If folder path is specified, get files and subfolders from that folder
            if ($folderPath !== null && $folderPath !== '') {
                if ($includeDependencies) {
                    $folderData = $this->listFolderWithDependencies($userId, $folderPath);

                    return new JSONResponse($folderData);
                }

                // Get files directly in this folder
                $files = $this->fileIndexMapper->getFilesByFolder($userId, $folderPath);

                $filteredFiles = array_values(array_filter($files, function ($file) {
                    $ext = strtolower($file->getExtension() ?? '');

                    // Only include supported 3D model extensions
                    return $this->modelFileSupport->isModel($ext);
                }));

                $formattedFiles = array_map(function ($file) use ($favoriteFileIds) {
                    return $this->formatFileIndex($file, $favoriteFileIds);
                }, $filteredFiles);

                // Build folder structure for subfolders recursively
                $subfolders = $this->buildFolderStructureForPath($userId, $folderPath, $favoriteFileIds);

                return new JSONResponse([
                    'files' => $formattedFiles,
                    'folders' => $subfolders,
                ]);
            }

            // Query database index based on sort mode
            $files = $this->queryFilesFromIndex($userId, $sort, $favoriteFileIds);

            // Build hierarchical structure based on sort mode
            $response = $this->buildHierarchicalResponse($files, $sort, $userId, $favoriteFileIds);

            // The tree has folders only, and the models of the home itself are in none of
            // them. Asked for by the app's browser: without it, the answer is the list alone.
            if ($sort === 'folders' && filter_var($this->request->getParam('home'), FILTER_VALIDATE_BOOLEAN)) {
                return new JSONResponse([
                    'folders' => $response,
                    'files' => $this->homeFiles($files, $favoriteFileIds),
                ]);
            }

            return new JSONResponse($response);
        } catch (\Throwable $e) {
            return $this->handleException($e);
        }
    }

    /**
     * IDs of the files the user has starred.
     *
     * Favorites are per-user tags on the `files` type, the same data the Files app
     * shows and WebDAV exposes as `oc:favorite`. They are not system tags.
     *
     * @return int[]
     */
    private function getFavoriteFileIds(string $userId): array
    {
        try {
            /**
             * @var ITags|null $tags ITagManager::load() is declared non-null before NC 35 and
             * nullable from 35; it returns null only when there is no user, and one is passed.
             * @psalm-suppress UnnecessaryVarAnnotation
             */
            $tags = $this->tagManager->load('files', [], false, $userId);
            $favorites = $tags?->getFavorites();
            if (!is_array($favorites)) {
                return [];
            }

            return array_map('intval', $favorites);
        } catch (\Throwable $e) {
            $this->logger->error('Failed to get favorite file IDs: ' . $e->getMessage(), [
                'exception' => $e,
            ]);

            return [];
        }
    }

    /**
     * Query files from database index based on sort mode.
     * @param string $userId
     * @param string $sort
     * @param int[] $favoriteFileIds
     * @return \OCA\ThreeDViewer\Db\FileIndex[]
     */
    private function queryFilesFromIndex(string $userId, string $sort, array $favoriteFileIds = []): array
    {
        $allFiles = [];

        switch ($sort) {
            case 'type':
                // Get all extensions
                $extensions = $this->fileIndexMapper->getExtensions($userId);
                foreach ($extensions as $extension) {
                    $files = $this->fileIndexMapper->getFilesByExtension($userId, strtolower($extension));
                    $allFiles = array_merge($allFiles, $files);
                }
                break;

            case 'date':
            case 'favorites':
                // Get all files for date/favorites sorting
                $allFiles = $this->fileIndexMapper->getFilesByUser($userId);
                break;

            case 'folders':
            default:
                // Get all files for folder sorting
                $allFiles = $this->fileIndexMapper->getFilesByUser($userId);
                break;
        }

        // Filter by favorites if needed
        if (!empty($favoriteFileIds)) {
            $allFiles = array_filter($allFiles, function ($file) use ($favoriteFileIds) {
                return in_array($file->getFileId(), $favoriteFileIds);
            });
        }

        return array_values($allFiles);
    }

    /**
     * List all files and subfolders for dependency loading (includes non-3D assets like textures).
     */
    private function listFolderWithDependencies(string $userId, string $folderPath): array
    {
        $files = [];
        $folders = [];

        try {
            $userFolder = $this->rootFolder->getUserFolder($userId);
            /**
             * @var \OCP\Files\Folder $userFolder psalm cannot resolve IRootFolder's
             * parents before the NC 35 stubs, so it reads getUserFolder() as mixed.
             * The interface declares a Folder return. From 35 it resolves on its own,
             * and the matrix runs both.
             * @psalm-suppress UnnecessaryVarAnnotation
             */
            $normalizedPath = ltrim($folderPath, '/');
            // Same reason as findFileByPath: the folder here comes from a path a model
            // declared, and `Textures/wood.png` beside a folder saved as `textures` is
            // what an MTL written on Windows looks like.
            $currentFolder = $normalizedPath === '' ? $userFolder : $this->pathLocator->locate($userFolder, $normalizedPath);

            if (!$currentFolder instanceof \OCP\Files\Folder) {
                return [
                    'files' => [],
                    'folders' => [],
                ];
            }

            foreach ($currentFolder->getDirectoryListing() as $node) {
                if ($node instanceof \OCP\Files\File) {
                    $files[] = [
                        'id' => $node->getId(),
                        'name' => $node->getName(),
                        'path' => $normalizedPath,
                        'size' => $node->getSize(),
                        'extension' => strtolower((string) $node->getExtension()),
                        'mime' => $node->getMimeType(),
                        'mtime' => $node->getMTime(),
                    ];
                } elseif ($node instanceof \OCP\Files\Folder) {
                    $childPath = $normalizedPath === ''
                        ? $node->getName()
                        : $normalizedPath . '/' . $node->getName();

                    $folders[] = [
                        'name' => $node->getName(),
                        'path' => $childPath,
                    ];
                }
            }
        } catch (\Throwable $e) {
            $this->logger->warning('Failed to list folder for dependencies', [
                'folder_path' => $folderPath,
                'exception' => $e,
            ]);
        }

        return [
            'files' => $files,
            'folders' => $folders,
        ];
    }

    /**
     * Build hierarchical response structure.
     */
    private function buildHierarchicalResponse(array $files, string $sort, string $userId, array $favoriteFileIds = []): array
    {
        switch ($sort) {
            case 'folders':
                return $this->buildFolderStructure($files, $userId, $favoriteFileIds);

            case 'type':
                return $this->buildTypeStructure($files, $favoriteFileIds);

            case 'date':
                return $this->buildDateStructure($files, $favoriteFileIds);

            case 'favorites':
                // Favorites are just a flat list
                return $this->buildFileList($files, $userId, $favoriteFileIds);

            default:
                return $this->buildFileList($files, $userId, $favoriteFileIds);
        }
    }

    /**
     * Build folder tree structure.
     */
    private function buildFolderStructure(array $files, string $userId, array $favoriteFileIds = []): array
    {
        // Build folder tree from files (this ensures all folders with files are included)
        $tree = [];

        // First, add all folders that contain files
        foreach ($files as $file) {
            $folderPath = $file->getFolderPath();
            if ($folderPath === '') {
                // Root level files - we don't show root as a folder (see homeFiles)
                continue;
            } else {
                // Build the folder path structure
                $pathParts = explode('/', $folderPath);
                $current = &$tree;
                $currentPath = '';

                foreach ($pathParts as $part) {
                    if ($part === '') {
                        continue;
                    }
                    $currentPath = $currentPath === '' ? $part : $currentPath . '/' . $part;

                    if (!isset($current[$part])) {
                        $current[$part] = [
                            'name' => $part,
                            'path' => $currentPath,
                            'children' => [],
                            'files' => [],
                        ];
                    }
                    $current = &$current[$part]['children'];
                }
            }
        }

        // Now add files to their folders (filter out image files)
        foreach ($files as $file) {
            $ext = strtolower($file->getExtension() ?? '');
            // Only include supported 3D model extensions
            if (!$this->modelFileSupport->isModel($ext)) {
                continue;
            }

            $folderPath = $file->getFolderPath();
            if ($folderPath === '') {
                // Root level files - skip (we don't show root as a folder)
                continue;
            } else {
                // Add file to its folder
                $this->addFileToFolder($tree, $folderPath, $this->formatFileIndex($file, $favoriteFileIds));
            }
        }

        // Convert tree to flat list structure
        $flattened = $this->flattenFolderTree($tree);

        // Filter out folders without 3D files
        $filtered = $this->filterFoldersWith3DFiles($flattened);

        return $filtered;
    }

    /**
     * The models of the home itself, which the folder tree leaves out.
     *
     * @param \OCA\ThreeDViewer\Db\FileIndex[] $files
     */
    private function homeFiles(array $files, array $favoriteFileIds): array
    {
        $home = [];
        foreach ($files as $file) {
            if ($file->getFolderPath() === '' && $this->modelFileSupport->isModel($file->getExtension())) {
                $home[] = $this->formatFileIndex($file, $favoriteFileIds);
            }
        }

        return $home;
    }

    /**
     * Add file to folder in tree.
     */
    private function addFileToFolder(array &$tree, string $folderPath, array $file): void
    {
        if ($folderPath === '') {
            // Root files - we don't add them to tree anymore
            return;
        }

        $pathParts = explode('/', $folderPath);
        $current = &$tree;
        $count = count($pathParts);
        $index = 0;

        foreach ($pathParts as $part) {
            if ($part === '') {
                $index++;
                continue;
            }

            // Ensure node exists
            if (!isset($current[$part])) {
                // Should have been created in first pass, but safeguard
                $current[$part] = [
                    'name' => $part,
                    'path' => '', // We can't easily reconstruct full path here without tracking, but purely structural integrity is key
                    'children' => [],
                    'files' => [],
                ];
            }

            if ($index === $count - 1) {
                // Target folder reached
                $current[$part]['files'][] = $file;
            } else {
                // Go deeper
                $current = &$current[$part]['children'];
            }
            $index++;
        }
    }

    /**
     * Flatten folder tree to list.
     */
    private function flattenFolderTree(array $tree): array
    {
        $result = [];
        foreach ($tree as $key => $node) {
            if ($key === '__root__') {
                // Root files go first (but we don't include root as a folder in the list)
                // Root files are handled separately if needed
                continue;
            } else {
                $result[] = [
                    'type' => 'folder',
                    'name' => $node['name'],
                    'path' => $node['path'],
                    'children' => $this->flattenFolderTree($node['children']),
                    'files' => $node['files'],
                ];
            }
        }

        return $result;
    }

    /**
     * Build type structure (grouped by extension).
     */
    private function buildTypeStructure(array $files, array $favoriteFileIds = []): array
    {
        $types = [];
        foreach ($files as $file) {
            $ext = strtolower($file->getExtension() ?? '');
            // Only include supported 3D model extensions
            if (!$this->modelFileSupport->isModel($ext)) {
                continue;
            }

            $extension = strtoupper($file->getExtension());
            if (!isset($types[$extension])) {
                $types[$extension] = [
                    'type' => 'type',
                    'name' => $extension,
                    'extension' => $file->getExtension(),
                    'files' => [],
                ];
            }
            $types[$extension]['files'][] = $this->formatFileIndex($file, $favoriteFileIds);
        }

        return array_values($types);
    }

    /**
     * Build date structure (year -> month -> files).
     */
    private function buildDateStructure(array $files, array $favoriteFileIds = []): array
    {
        $years = [];
        foreach ($files as $file) {
            $ext = strtolower($file->getExtension() ?? '');
            // Only include supported 3D model extensions
            if (!$this->modelFileSupport->isModel($ext)) {
                continue;
            }
            $year = $file->getYear();
            if (!isset($years[$year])) {
                $years[$year] = [
                    'type' => 'year',
                    'name' => (string) $year,
                    'year' => $year,
                    'months' => [],
                ];
            }

            $month = $file->getMonth();
            $monthName = date('F', mktime(0, 0, 0, $month, 1, $year)); // e.g., "January"
            $monthKey = $month;

            if (!isset($years[$year]['months'][$monthKey])) {
                $years[$year]['months'][$monthKey] = [
                    'type' => 'month',
                    'name' => $monthName . ' ' . $year,
                    'year' => $year,
                    'month' => $month,
                    'files' => [],
                ];
            }

            $years[$year]['months'][$monthKey]['files'][] = $this->formatFileIndex($file, $favoriteFileIds);
        }

        // Sort years descending, months descending
        krsort($years);
        foreach ($years as &$yearData) {
            krsort($yearData['months']);
            $yearData['months'] = array_values($yearData['months']);
        }

        return array_values($years);
    }

    /**
     * Build simple file list.
     */
    private function buildFileList(array $files, string $userId, array $favoriteFileIds = []): array
    {
        return [
            'type' => 'list',
            'files' => array_map(function ($file) use ($favoriteFileIds) {
                return $this->formatFileIndex($file, $favoriteFileIds);
            }, $files),
        ];
    }

    /**
     * Build folder structure for a specific folder path (recursive)
     * Returns immediate children folders with their files and nested children
     * Only includes folders that have 3D files directly or in any descendant folder.
     */
    private function buildFolderStructureForPath(string $userId, string $parentPath, array $favoriteFileIds = []): array
    {
        // The whole tree in one query, then folder by folder in memory: asking the
        // database for each subfolder cost two queries per folder, so a library of a
        // few hundred folders took a few hundred queries to open.
        $filesByFolder = [];
        foreach ($this->fileIndexMapper->getFilesBelowFolder($userId, $parentPath) as $file) {
            $filesByFolder[$file->getFolderPath()][] = $file;
        }
        $childFolders = FileIndexMapper::childFolders(array_map('strval', array_keys($filesByFolder)), $parentPath);

        return $this->buildFolderLevel($parentPath, $childFolders, $filesByFolder, $favoriteFileIds);
    }

    /**
     * One level of the folder tree, and every level below it.
     *
     * @param array<string, list<string>> $childFolders Child folder paths, by folder path
     * @param array<string, list<\OCA\ThreeDViewer\Db\FileIndex>> $filesByFolder Each folder's own files
     */
    private function buildFolderLevel(string $parentPath, array $childFolders, array $filesByFolder, array $favoriteFileIds): array
    {
        // Normalize parent path (handle empty/root case)
        $normalizedParentPath = $parentPath === '' ? null : $parentPath;

        // Immediate child folders, intermediate folders included
        $subfolderPaths = $childFolders[$parentPath] ?? [];

        $folders = [];
        foreach ($subfolderPaths as $subfolderPath) {
            // Extract immediate child name (first part after parent path)
            if ($normalizedParentPath === null || $normalizedParentPath === '') {
                // Root level - extract first part
                $pathParts = explode('/', $subfolderPath);
                $childName = $pathParts[0];
            } else {
                // Child level - strip only the leading parent prefix. Removing
                // every occurrence mislabels a child that repeats its parent's
                // name, e.g. "models/models" listed as "v2".
                $prefix = $normalizedParentPath . '/';
                $relativePath = str_starts_with($subfolderPath, $prefix)
                    ? substr($subfolderPath, strlen($prefix))
                    : $subfolderPath;
                $childName = explode('/', $relativePath)[0];
            }

            // Get files in this folder (may be empty if it's an intermediate folder)
            $childFiles = $filesByFolder[$subfolderPath] ?? [];

            $filteredChildFiles = array_values(array_filter($childFiles, function ($file) {
                $ext = strtolower($file->getExtension() ?? '');

                // Only include supported 3D model extensions
                return $this->modelFileSupport->isModel($ext);
            }));

            $childFormattedFiles = array_map(function ($file) use ($favoriteFileIds) {
                return $this->formatFileIndex($file, $favoriteFileIds);
            }, $filteredChildFiles);

            // Recursively get nested children (this will find subfolder3 even if subfolder2 has no files)
            $nestedChildren = $this->buildFolderLevel($subfolderPath, $childFolders, $filesByFolder, $favoriteFileIds);

            // Check if this folder has 3D files directly (filter out non-3D files)
            $has3DFilesDirectly = false;
            foreach ($childFormattedFiles as $file) {
                $ext = strtolower($file['extension'] ?? $file['type'] ?? '');
                if ($this->modelFileSupport->isModel($ext)) {
                    $has3DFilesDirectly = true;
                    break;
                }
            }

            // Check if any descendant has 3D files
            $has3DFilesInDescendants = $this->has3DFilesInDescendants($nestedChildren);

            // Only include folder if it has 3D files directly OR in any descendant
            if ($has3DFilesDirectly || $has3DFilesInDescendants) {
                // Ensure files is always an array (not an object)
                $filesArray = is_array($childFormattedFiles) ? $childFormattedFiles : array_values((array) $childFormattedFiles);
                $folders[] = [
                    'name' => $childName,
                    'path' => $subfolderPath,
                    'children' => $nestedChildren,
                    'files' => $filesArray,
                ];
            }
        }

        return $folders;
    }

    /**
     * Check if any folder in the tree (recursively) has 3D files.
     *
     * @param array $folders Array of folder structures
     * @return bool True if any folder has 3D files
     */
    private function has3DFilesInDescendants(array $folders): bool
    {
        foreach ($folders as $folder) {
            // Check if this folder has 3D files directly (not just any files)
            if (isset($folder['files']) && is_array($folder['files'])) {
                foreach ($folder['files'] as $file) {
                    $ext = strtolower($file['extension'] ?? $file['type'] ?? '');
                    if ($this->modelFileSupport->isModel($ext)) {
                        return true;
                    }
                }
            }

            // Recursively check children
            if (isset($folder['children']) && is_array($folder['children']) && count($folder['children']) > 0) {
                if ($this->has3DFilesInDescendants($folder['children'])) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Filter folders to only include those with 3D files (directly or in descendants).
     *
     * @param array $folders Array of folder structures
     * @return array Filtered folders
     */
    private function filterFoldersWith3DFiles(array $folders): array
    {
        $filtered = [];

        foreach ($folders as $folder) {
            $folderName = $folder['name'] ?? 'unknown';
            $folderPath = $folder['path'] ?? 'unknown';

            // Check if this folder has 3D files directly (not just any files)
            $has3DFiles = false;
            $fileExtensions = [];
            if (isset($folder['files']) && is_array($folder['files']) && count($folder['files']) > 0) {
                foreach ($folder['files'] as $file) {
                    // Handle both array and object formats, and check multiple possible extension fields
                    $ext = '';
                    if (is_array($file)) {
                        // Try extension first, then type (which might be uppercase)
                        $ext = $file['extension'] ?? $file['type'] ?? '';
                        if (is_string($ext)) {
                            $ext = strtolower(trim($ext));
                            // Remove leading dot if present
                            $ext = ltrim($ext, '.');
                        } else {
                            $ext = '';
                        }
                        // If still empty, try to extract from filename
                        if (empty($ext) && isset($file['name'])) {
                            $fileName = $file['name'];
                            $ext = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
                        }
                    } elseif (is_object($file)) {
                        // Handle object format if needed
                        if (method_exists($file, 'getExtension')) {
                            $ext = strtolower(trim($file->getExtension() ?? ''));
                        } elseif (isset($file->extension)) {
                            $ext = strtolower(trim($file->extension ?? ''));
                        } elseif (isset($file->name)) {
                            $ext = strtolower(pathinfo($file->name, PATHINFO_EXTENSION));
                        }
                    }

                    if (!empty($ext)) {
                        $fileExtensions[] = $ext;

                        if ($this->modelFileSupport->isModel($ext)) {
                            $has3DFiles = true;
                        }
                    }
                }
            }

            // Recursively filter children FIRST (before checking if we should include this folder)
            $filteredChildren = [];
            if (isset($folder['children']) && is_array($folder['children'])) {
                $filteredChildren = $this->filterFoldersWith3DFiles($folder['children']);
            }

            // Only include folder if it has 3D files OR has filtered children with files
            // This ensures intermediate folders that lead to 3D files are included
            $shouldInclude = $has3DFiles || count($filteredChildren) > 0;

            if ($shouldInclude) {
                // Ensure files is always an array (not an object)
                if (isset($folder['files'])) {
                    $folder['files'] = is_array($folder['files']) ? $folder['files'] : array_values((array) $folder['files']);
                } else {
                    $folder['files'] = [];
                }
                $folder['children'] = $filteredChildren;
                $filtered[] = $folder;
            }
        }

        return $filtered;
    }

    /**
     * Format file index to response format.
     */
    private function formatFileIndex(\OCA\ThreeDViewer\Db\FileIndex $file, array $favoriteFileIds = []): array
    {
        $isFavorite = in_array($file->getFileId(), $favoriteFileIds);

        return [
            'id' => $file->getFileId(),
            'name' => $file->getName(),
            'path' => $file->getPath(),
            'folder_path' => $file->getFolderPath(),
            'extension' => $file->getExtension(),
            'type' => strtoupper($file->getExtension()),
            'size' => $file->getSize(),
            'mtime' => $file->getMtime(),
            'year' => $file->getYear(),
            'month' => $file->getMonth(),
            'formatted_size' => $this->formatFileSize($file->getSize()),
            'formatted_date' => date('Y-m-d H:i:s', $file->getMtime()),
            'isFavorite' => $isFavorite,
        ];
    }

    /**
     * Recursively find 3D files in a folder.
     */
    private function find3DFiles(\OCP\Files\Folder $folder, array &$files): void
    {
        $children = $folder->getDirectoryListing();

        foreach ($children as $node) {
            if ($node instanceof \OCP\Files\File) {
                $extension = strtolower($node->getExtension());
                if ($this->modelFileSupport->isSupported($extension)) {
                    $files[] = [
                        'id' => $node->getId(),
                        'name' => $node->getName(),
                        'path' => $node->getPath(),
                        'size' => $node->getSize(),
                        'mtime' => $node->getMTime(),
                        'extension' => $extension,
                        'size_category' => $this->getFileSizeCategory($node),
                        'formatted_size' => $this->formatFileSize($node->getSize()),
                    ];
                }
            } elseif ($node instanceof \OCP\Files\Folder) {
                $this->find3DFiles($node, $files);
            }
        }
    }

    /**
     * Find a file by path (including dependency files like MTL, textures, etc.)
     * This is used to find files that aren't indexed as 3D models.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/files/find')]
    public function findFileByPath(): JSONResponse
    {
        try {
            $user = $this->userSession->getUser();
            if ($user === null) {
                return $this->responseBuilder->createUnauthorizedResponse('User not authenticated');
            }

            $filePath = $this->request->getParam('path');
            if (!$filePath || $filePath === '') {
                return $this->responseBuilder->createBadRequestResponse('Path parameter is required');
            }

            $userFolder = $this->rootFolder->getUserFolder($user->getUID());
            /**
             * @var \OCP\Files\Folder $userFolder psalm cannot resolve IRootFolder's
             * parents before the NC 35 stubs, so it reads getUserFolder() as mixed.
             * The interface declares a Folder return. From 35 it resolves on its own,
             * and the matrix runs both.
             * @psalm-suppress UnnecessaryVarAnnotation
             */

            // Normalize path (remove leading slash if present)
            $normalizedPath = ltrim($filePath, '/');

            // Located rather than fetched: the client sends the path a model declared, and
            // exporters write those in whatever case they please. See PathLocator.
            $node = $this->pathLocator->locate($userFolder, $normalizedPath);

            if (!$node instanceof \OCP\Files\File) {
                // Also the answer for a path storage refuses outright — `../../etc/passwd`
                // used to raise NotPermittedException, which this method did not catch, so
                // probing the endpoint produced a 500 and a logged stack trace apiece.
                return $this->responseBuilder->createNotFoundResponse('File not found: ' . $filePath);
            }

            return new JSONResponse([
                'id' => $node->getId(),
                'name' => $node->getName(),
                'path' => $filePath,
                'size' => $node->getSize(),
                'mtime' => $node->getMTime(),
            ]);
        } catch (\Throwable $e) {
            return $this->handleException($e);
        }
    }
}

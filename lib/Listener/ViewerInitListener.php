<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Listener;

use OCA\ThreeDViewer\AppInfo\Application;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\ServerVersion;
use OCP\Util;

/**
 * Registers the model handler with the viewer of Nextcloud 36 and later.
 *
 * Nextcloud 36 has no Viewer app. The server puts its own viewer on every page a file can
 * be opened from, and reads the handlers that init scripts register when the first file
 * is opened. Older servers keep the Viewer app, whose handler the main script registers,
 * so they get nothing from here.
 *
 * @template-implements IEventListener<Event>
 */
class ViewerInitListener implements IEventListener
{
    public function __construct(
        private readonly ServerVersion $serverVersion,
    ) {
    }

    public function handle(Event $event): void
    {
        if (!$event instanceof BeforeTemplateRenderedEvent || $this->majorVersion() < 36) {
            return;
        }

        // The themed error page renders through here too, and nothing on it opens a file
        if ($event->getResponse()->getRenderAs() === TemplateResponse::RENDER_AS_ERROR) {
            return;
        }

        $this->addInitScript();
    }

    /**
     * Seam for testing: ServerVersion is a readonly class from Nextcloud 33 on, which
     * PHPUnit cannot double.
     */
    protected function majorVersion(): int
    {
        return $this->serverVersion->getMajorVersion();
    }

    /**
     * Seam for testing: Util::addInitScript is static and needs a live server.
     */
    protected function addInitScript(): void
    {
        Util::addInitScript(Application::APP_ID, 'threedviewer-viewer-init');
    }
}

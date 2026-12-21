<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Listener;

use OCA\ThreeDViewer\Listener\ViewerInitListener;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\EventDispatcher\Event;
use OCP\ServerVersion;
use PHPUnit\Framework\TestCase;

/**
 * Nextcloud 36 has no Viewer app: its own viewer reads handlers that init scripts
 * register, on any page a file can be opened from. Older servers keep the Viewer app's
 * handler, registered by the main script, so they must not get a second one.
 */
class ViewerInitListenerTest extends TestCase
{
    private function listener(int $major, int &$loads): ViewerInitListener
    {
        $version = $this->createMock(ServerVersion::class);
        $version->method('getMajorVersion')->willReturn($major);

        return new class ($version, $loads) extends ViewerInitListener {
            public function __construct(ServerVersion $version, private int &$loads)
            {
                parent::__construct($version);
            }

            protected function addInitScript(): void
            {
                $this->loads++;
            }
        };
    }

    private function page(string $renderAs = TemplateResponse::RENDER_AS_USER, bool $loggedIn = true): BeforeTemplateRenderedEvent
    {
        return new BeforeTemplateRenderedEvent($loggedIn, new TemplateResponse('files', 'index', [], $renderAs));
    }

    public function testRegistersTheHandlerOnNextcloud36(): void
    {
        $loads = 0;

        $this->listener(36, $loads)->handle($this->page());

        $this->assertSame(1, $loads);
    }

    public function testRegistersItOnLaterServersToo(): void
    {
        $loads = 0;

        $this->listener(37, $loads)->handle($this->page());

        $this->assertSame(1, $loads);
    }

    public function testRegistersItOnAPublicPageWithNoOneLoggedIn(): void
    {
        $loads = 0;

        $this->listener(36, $loads)->handle($this->page(TemplateResponse::RENDER_AS_PUBLIC, false));

        $this->assertSame(1, $loads);
    }

    public function testLeavesNextcloud35ToTheViewerApp(): void
    {
        $loads = 0;

        $this->listener(35, $loads)->handle($this->page());
        $this->listener(31, $loads)->handle($this->page());

        $this->assertSame(0, $loads);
    }

    public function testSkipsTheErrorPage(): void
    {
        $loads = 0;

        $this->listener(36, $loads)->handle($this->page(TemplateResponse::RENDER_AS_ERROR));

        $this->assertSame(0, $loads);
    }

    public function testIgnoresEveryOtherEvent(): void
    {
        $loads = 0;

        $this->listener(36, $loads)->handle(new Event());

        $this->assertSame(0, $loads);
    }
}

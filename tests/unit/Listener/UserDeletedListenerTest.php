<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Listener;

use OCA\ThreeDViewer\Db\FileIndexMapper;
use OCA\ThreeDViewer\Listener\UserDeletedListener;
use OCP\EventDispatcher\Event;
use OCP\IUser;
use OCP\User\Events\UserDeletedEvent;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

class UserDeletedListenerTest extends TestCase
{
    private function deleted(): UserDeletedEvent
    {
        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('ada');

        return new UserDeletedEvent($user);
    }

    public function testDeletesTheUsersList(): void
    {
        $index = $this->createMock(FileIndexMapper::class);
        $index->expects($this->once())->method('deleteByUser')->with('ada');

        $listener = new UserDeletedListener($index, $this->createMock(LoggerInterface::class));
        $listener->handle($this->deleted());
        $listener->handle(new Event());
    }

    public function testAFailureDoesNotStopTheDeletionOfTheAccount(): void
    {
        $index = $this->createMock(FileIndexMapper::class);
        $index->method('deleteByUser')->willThrowException(new \RuntimeException('database is locked'));
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects($this->once())->method('warning');

        (new UserDeletedListener($index, $logger))->handle($this->deleted());
    }
}

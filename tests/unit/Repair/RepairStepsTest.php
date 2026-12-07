<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Repair;

use PHPUnit\Framework\TestCase;

/**
 * When Nextcloud runs the app's repair steps, as appinfo/info.xml lists them.
 *
 * The MIME types were registered on install only. A site that upgraded to a version with a
 * new format (USDZ, a splat, an E57 scan) kept the types it had: an upload of the new kind
 * was application/octet-stream, which Files did not open in the viewer and which got no
 * thumbnail. The step keeps any type the site maps on its own, so running it after every
 * upgrade only adds what is missing.
 */
class RepairStepsTest extends TestCase
{
    /**
     * @return list<string> The steps listed under one of the repair-steps phases
     */
    private function steps(string $phase): array
    {
        $info = simplexml_load_file(__DIR__ . '/../../../appinfo/info.xml');
        $this->assertNotFalse($info);

        return array_map('strval', iterator_to_array($info->{'repair-steps'}->{$phase}->step ?? [], false));
    }

    public function testMimeTypesAreRegisteredOnInstall(): void
    {
        $this->assertContains('OCA\ThreeDViewer\Repair\RegisterThreeDMimeTypes', $this->steps('install'));
    }

    public function testMimeTypesAreRegisteredAfterEveryUpgrade(): void
    {
        $this->assertContains('OCA\ThreeDViewer\Repair\RegisterThreeDMimeTypes', $this->steps('post-migration'));
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\Mesh;
use OCA\ThreeDViewer\Service\Drawing\ThreeMfReader;
use OCA\ThreeDViewer\Service\ZipEntryReader;
use PHPUnit\Framework\Attributes\DataProvider;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * A 3MF without a picture of itself. The colours expected are those of the browser's
 * thumbnail of the same cube.
 */
class ThreeMfReaderTest extends DrawingTestCase
{
    private const OPEN = '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"'
        . ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02"'
        . ' xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">';
    private const ORANGE = '<basematerials id="5"><base name="PLA" displaycolor="#FF8000FF"/></basematerials>';

    private static function mesh(string $triangleEnd = ''): string
    {
        $xml = '<mesh><vertices>';
        foreach (self::corners() as [$x, $y, $z]) {
            $xml .= "<vertex x=\"{$x}\" y=\"{$y}\" z=\"{$z}\"/>";
        }
        $xml .= '</vertices><triangles>';
        foreach (self::triangles() as [$a, $b, $c]) {
            $xml .= "<triangle v1=\"{$a}\" v2=\"{$b}\" v3=\"{$c}\"{$triangleEnd}/>";
        }

        return $xml . '</triangles></mesh>';
    }

    private static function model(string $resources, string $items = '<item objectid="1"/>'): string
    {
        return '<?xml version="1.0"?>' . self::OPEN . "<resources>{$resources}</resources><build>{$items}</build></model>";
    }

    /** @param array<string, string> $parts */
    private static function read(array $parts): ?Mesh
    {
        $path = (string) tempnam(sys_get_temp_dir(), '3mf');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        foreach ($parts as $name => $content) {
            $zip->addFromString($name, $content);
        }
        $zip->close();
        $stream = fopen($path, 'rb');

        try {
            return ThreeMfReader::read(new ZipEntryReader($stream), self::deadline());
        } finally {
            fclose($stream);
            unlink($path);
        }
    }

    private static function readModel(string $resources, string $items = '<item objectid="1"/>'): ?Mesh
    {
        return self::read(['3D/3dmodel.model' => self::model($resources, $items)]);
    }

    private static function object(string $attributes = '', string $triangleEnd = ''): string
    {
        return "<object id=\"1\" type=\"model\"{$attributes}>" . self::mesh($triangleEnd) . '</object>';
    }

    public function testACubeLooksAsTheBrowserDrawsIt(): void
    {
        $png = self::draw(self::readModel(self::object()));

        self::assertColor([176, 176, 176], $png, self::FRONT);
        self::assertColor([227, 227, 227], $png, self::TOP);
        self::assertColor([227, 227, 227], $png, self::RIGHT);
    }

    public function testColorsOfAnObjectAndOfATriangle(): void
    {
        $byObject = self::draw(self::readModel(self::ORANGE . self::object(' pid="5" pindex="0"')));
        $byTriangle = self::draw(self::readModel(
            '<m:colorgroup id="7"><m:color color="#FFFFFF"/><m:color color="#FF8000"/></m:colorgroup>'
            . self::object('', ' pid="7" p1="1"')
        ));

        self::assertColor([176, 86, 0], $byObject, self::FRONT);
        self::assertColor([227, 113, 0], $byObject, self::TOP);
        $this->assertSame($byObject, $byTriangle);
    }

    public function testCopiesArePlacedAndCountedAndMirrorsKeepTheirFront(): void
    {
        $assembly = self::object() . '<object id="2"><components><component objectid="1"/>'
            . '<component objectid="1" transform="1 0 0 0 1 0 0 0 1 40 0 0"/></components></object>';
        $mesh = self::readModel($assembly, '<item objectid="2"/><item objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 90"/>');
        $mirrored = self::readModel(self::object(), '<item objectid="1" transform="-1 0 0 0 1 0 0 0 1 20 0 0"/>');

        $this->assertNotNull($mesh);
        $this->assertSame(36, $mesh->count());
        $png = self::draw($mirrored);
        self::assertColor([176, 176, 176], $png, self::FRONT);
        self::assertColor([227, 227, 227], $png, self::RIGHT);
    }

    public function testAnObjectInAPartOfItsOwn(): void
    {
        $mesh = self::read([
            '3D/3dmodel.model' => self::model('<object id="8"><components><component p:path="/3D/Objects/a.model" objectid="1"/></components></object>', '<item objectid="8"/>'),
            '3D/Objects/a.model' => self::model(self::object(), ''),
        ]);

        $this->assertSame(12, $mesh?->count());
    }

    /** @return array<string, array{string, string}> */
    public static function leftToTheBrowser(): array
    {
        $item = '<item objectid="1"/>';
        $copies = str_repeat('<component objectid="%d"/>', 10);
        $nested = self::object();
        for ($n = 2; $n < 12; $n++) {
            $nested .= "<object id=\"{$n}\"><components>" . str_replace('%d', (string) ($n - 1), $copies) . '</components></object>';
        }

        return [
            'a texture' => ['<m:texture2dgroup id="3" texid="4"/>' . self::object(), $item],
            'a lattice' => ['<object id="1"><mesh><vertices/><triangles/><b:beamlattice xmlns:b="urn:b"/></mesh></object>', $item],
            'a colour there is not' => [self::ORANGE . self::object(' pid="6"'), $item],
            'a colour past the last' => [self::ORANGE . self::object(' pid="5" pindex="3"'), $item],
            'a corner there is not' => [str_replace('v3="7"', 'v3="8"', self::object()), $item],
            'an object there is not' => [self::object(), '<item objectid="9"/>'],
            'an object within itself' => ['<object id="1"><components><component objectid="1"/></components></object>', $item],
            'ten billion copies' => [$nested, '<item objectid="11"/>'],
            'nothing on the plate' => [self::object(), ''],
            'a placement cut short' => [self::object(), '<item objectid="1" transform="1 0 0"/>'],
            'damaged' => [self::object() . '<object', $item],
        ];
    }

    #[DataProvider('leftToTheBrowser')]
    public function testIsLeftToTheBrowser(string $resources, string $items): void
    {
        $this->assertNull(self::readModel($resources, $items));
    }

    /** @return array<string, array{string}> */
    public static function slicerSettings(): array
    {
        return [
            'the parts of Bambu Studio and OrcaSlicer' => ['Metadata/model_settings.config'],
            'their filaments' => ['Metadata/project_settings.config'],
            'the parts of PrusaSlicer' => ['Metadata/Slic3r_PE_model.config'],
            'its filaments' => ['Metadata/Slic3r_PE.config'],
        ];
    }

    #[DataProvider('slicerSettings')]
    public function testASlicersProjectIsLeftToTheBrowserWhichReadsItsSettings(string $settings): void
    {
        $this->assertNull(self::read(['3D/3dmodel.model' => self::model(self::object()), $settings => '']));
    }

    public function testNothingOutsideTheFileIsReadNorEntitiesUnpacked(): void
    {
        $secret = (string) tempnam(sys_get_temp_dir(), 'secret');
        file_put_contents($secret, self::object());
        $model = '<?xml version="1.0"?><!DOCTYPE model [<!ENTITY o SYSTEM "file://' . $secret . '">]>' . self::OPEN
            . '<resources>&o;</resources><build><item objectid="1"/></build></model>';

        try {
            $this->assertNull(self::read(['3D/3dmodel.model' => $model]));
        } finally {
            unlink($secret);
        }
    }

    public function testGivesNoneWithoutAModel(): void
    {
        $this->assertNull(self::read(['Metadata/plate_1.gcode' => 'G1 X1']));
        $this->assertNull(self::read(['3D/3dmodel.model' => '']));
    }
}

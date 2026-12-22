<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service\Drawing;

use OCA\ThreeDViewer\Service\Drawing\MtlReader;
use OCA\ThreeDViewer\Service\Drawing\Surface;
use OCA\ThreeDViewer\Service\Drawing\Texture;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;

require_once __DIR__ . '/DrawingTestCase.php';

/**
 * An OBJ's material library, read as the browser's OBJ loader reads it
 * (parseMtlManually in src/loaders/types/obj.js): Phong materials drawn from both sides, in
 * the colours written, and nothing for a library the browser would draw otherwise.
 */
class MtlReaderTest extends DrawingTestCase
{
    /** three's MeshPhongMaterial: specular 0x111111, as linear light. */
    private const SPECULAR = 0.0056;

    /**
     * @return array<string, Surface>
     */
    private static function read(string $mtl): array
    {
        $materials = MtlReader::read($mtl);
        self::assertNotNull($materials, 'Refused');

        return $materials;
    }

    private static function assertRgb(array $expected, array $actual, float $delta = 1e-4): void
    {
        foreach ($expected as $channel => $value) {
            self::assertEqualsWithDelta($value, $actual[$channel], $delta, implode(', ', $actual));
        }
    }

    public function testAMaterialIsTheColoursWrittenFromBothSides(): void
    {
        $red = self::read("newmtl red\nKd 0.8 0 0\nKs 0.5 0.25 0\nNs 250\n")['red'];

        self::assertTrue($red->phong);
        self::assertTrue($red->doubleSided);
        self::assertRgb([0.8, 0.0, 0.0], $red->color);
        self::assertRgb([0.5, 0.25, 0.0], $red->specular);
        self::assertSame(250.0, $red->shininess);
    }

    public function testWhatAMaterialDoesNotSayIsThreesDefault(): void
    {
        $plain = self::read("newmtl plain\n")['plain'];

        self::assertRgb([1.0, 1.0, 1.0], $plain->color);
        self::assertRgb([self::SPECULAR, self::SPECULAR, self::SPECULAR], $plain->specular);
        self::assertSame(30.0, $plain->shininess);
    }

    /**
     * @return array<string, array{string, list<float>}>
     */
    public static function colours(): array
    {
        return [
            'black' => ['Kd 0.000000 0.000000 0.000000', [0.0, 0.0, 0.0]],
            'a grey given once' => ['Kd 0.5', [0.5, 0.5, 0.5]],
            'no number is white' => ['Kd x', [1.0, 1.0, 1.0]],
            // As the format has it, green and blue that are not given are the red
            'green and blue not given' => ['Kd 0.2 x', [0.2, 0.2, 0.2]],
            'given twice' => ['Kd 0.2 0.4', [0.2, 0.4, 0.2]],
            'with a comment after it' => ['Kd 0.5 # grey', [0.5, 0.5, 0.5]],
            'decimal commas' => ['Kd 0,8 0,8 0,8', [0.8, 0.8, 0.8]],
            'numbers run into words, as parseFloat reads them' => ['Kd 0.5abc .25 1e-1', [0.5, 0.25, 0.1]],
            'not a finite number' => ['Kd Infinity 0 0', [1.0, 0.0, 0.0]],
            'tabs between' => ["Kd\t0.1\t0.2\t0.3", [0.1, 0.2, 0.3]],
            'brighter than white' => ['Kd 2 0 0', [2.0, 0.0, 0.0]],
            'the last one written' => ["Kd 0 0 1\nKd 0 1 0", [0.0, 1.0, 0.0]],
        ];
    }

    #[DataProvider('colours')]
    public function testAColourIsReadAsTheBrowserReadsIt(string $line, array $expected): void
    {
        self::assertRgb($expected, self::read("newmtl m\n$line\n")['m']->color);
    }

    public function testASpecularColourWithNoNumberIsBlack(): void
    {
        self::assertRgb([0.0, 0.0, 0.0], self::read("newmtl m\nKs x\n")['m']->specular);
        self::assertRgb([0.3, 0.3, 0.3], self::read("newmtl m\nKs 0.3 x x\n")['m']->specular);
        self::assertRgb([0.5, 0.0, 0.25], self::read("newmtl m\nKs 0.5 0 0.25\n")['m']->specular);
    }

    public function testAShininessOfNothingIsThirty(): void
    {
        self::assertSame(30.0, self::read("newmtl m\nNs 0\n")['m']->shininess);
        self::assertSame(30.0, self::read("newmtl m\nNs x\n")['m']->shininess);
        self::assertSame(5.5, self::read("newmtl m\nNs 5.5\n")['m']->shininess);
        // parseFloat stops at the comma
        self::assertSame(96.0, self::read("newmtl m\nNs 96,078431\n")['m']->shininess);
    }

    public function testWhatTheBrowserIgnoresChangesNothing(): void
    {
        $plain = self::read("newmtl m\nKd 0.5 0.5 0.5\n")['m'];
        $more = self::read("# Blender MTL File\n\nnewmtl m\nKa 1 1 1\nKd 0.5 0.5 0.5\nKe 1 0 0\nNi 1.45\nd 1.000000\nTr 0\nillum 2\nmap_d alpha.png\nrefl env.png\nkd 0 0 0\n")['m'];

        self::assertEquals($plain, $more);
    }

    public function testNamesAreTheirWordsAndTheFirstComesFirst(): void
    {
        $materials = self::read("\u{FEFF}newmtl wood  dark\nKd 0.1 0.1 0.1\r\n  newmtl light\t\nKd 0.9 0.9 0.9\nnewmtl\n");

        self::assertSame(['wood dark', 'light', ''], self::names($materials));
    }

    // In the order a JavaScript object lists its keys, which the browser takes the first of
    public function testNamesThatAreNumbersComeFirstInOrder(): void
    {
        $materials = self::read("newmtl b\nnewmtl 10\nnewmtl 02\nnewmtl 2\nnewmtl -1\nnewmtl 0\n");

        self::assertSame(['0', '2', '10', 'b', '02', '-1'], self::names($materials));
    }

    public function testAMaterialNamedTwiceIsTheLaterOneWhereTheFirstWas(): void
    {
        $materials = self::read("newmtl a\nKd 1 0 0\nnewmtl b\nnewmtl a\nKd 0 1 0\n");

        self::assertSame(['a', 'b'], self::names($materials));
        self::assertRgb([0.0, 1.0, 0.0], $materials['a']->color);
    }

    public function testAnEmptyMapDoesNothing(): void
    {
        self::assertRgb([0.5, 0.5, 0.5], self::read("newmtl m\nKd 0.5 0.5 0.5\nmap_Kd\nbump  \n")['m']->color);
    }

    /**
     * @param array<array-key, Surface> $materials
     * @return list<string>
     */
    private static function names(array $materials): array
    {
        return array_map('strval', array_keys($materials));
    }

    /**
     * @return array<string, array{string}>
     */
    public static function refused(): array
    {
        return [
            'no material' => ["# nothing\nKd 1 0 0\n"],
            'see-through' => ["newmtl glass\nd 0.5\n"],
            'see-through, the other way' => ["newmtl glass\nTr 0.2\n"],
            // Without a way to open it
            'a texture' => ["newmtl wood\nmap_Kd wood.png\n"],
            'a negative shininess' => ["newmtl wood\nNs -2\n"],
            'a second material see-through' => ["newmtl a\nKd 1 0 0\nnewmtl b\nd 0.2\n"],
            'see-through, as d 0,5' => ["newmtl glass\nd 0,5\n"],
            'an endless shininess' => ["newmtl wood\nNs Infinity\n"],
            // Read differently where JavaScript's text and spaces are not PHP's
            'a name not in ASCII' => ["newmtl b\u{00E4}r\n"],
            'a space not in ASCII' => ["newmtl m\nKd 0.5\u{00A0}0 0\n"],
            'text in UTF-16' => ["\xFF\xFEn\0e\0w\0m\0t\0l\0 \0m\0\n\0"],
            // A property of every JavaScript object
            'a material named __proto__' => ["newmtl __proto__\n"],
        ];
    }

    #[DataProvider('refused')]
    public function testALibraryTheBrowserDrawsOtherwiseIsRefused(string $mtl): void
    {
        self::assertNull(MtlReader::read($mtl));
    }

    public function testTextOutsideASCIIInACommentIsFine(): void
    {
        self::assertArrayHasKey('m', self::read("# Exporté par \u{4E2D}\nnewmtl m\n"));
    }

    public function testAPropertyBeforeAnyMaterialIsIgnored(): void
    {
        self::assertRgb([1.0, 1.0, 1.0], self::read("map_Kd wood.png\nd 0.1\nnewmtl m\n")['m']->color);
    }

    public function testMapsTheBrowserNeverLoadsAreIgnored(): void
    {
        // It loads bump and specular maps only beside a texture line
        $materials = self::read("newmtl wood\nKd 0.5 0.5 0.5\nbump wood.png\nmap_Bump wood.png\nmap_bump wood.png\nmap_Ks shine.png\nmap_Ns shine.png\nmap_Ka a.png\nmap_d d.png\n");

        self::assertRgb([0.5, 0.5, 0.5], $materials['wood']->color);
        self::assertNull($materials['wood']->maps);
    }

    /**
     * The library read with a way to open its textures, each a grey picture.
     *
     * @param list<string> $asked The textures it opened
     * @return ?array<array-key, Surface>
     */
    private static function textured(string $mtl, array &$asked = [], bool $opens = true): ?array
    {
        return MtlReader::read($mtl, static function (string $reference) use (&$asked, $opens): ?Texture {
            $asked[] = $reference;

            return $opens ? Texture::open(self::picture([[[128, 128, 128]]])) : null;
        });
    }

    #[RequiresPhpExtension('gd')]
    public function testATextureIsOpenedAndDrawnOnWhite(): void
    {
        $asked = [];
        $materials = self::textured("newmtl wood\nKd 0.8 0.6 0.4\nmap_Kd textures/wood.png\n", $asked);

        self::assertNotNull($materials);
        self::assertSame(['textures/wood.png'], $asked);
        $wood = $materials['wood'];
        self::assertNotNull($wood->maps?->color);
        self::assertSame(0, $wood->maps->color->set);
        self::assertRgb([1.0, 1.0, 1.0], $wood->color);
        self::assertTrue($wood->phong);
        self::assertTrue($wood->doubleSided);
    }

    /**
     * @return array<string, array{string, list<float>}>
     */
    public static function texturedColours(): array
    {
        return [
            'none written' => ['', [1.0, 1.0, 1.0]],
            'a light one' => ['Kd 0.2 0.1 0.05', [1.0, 1.0, 1.0]],
            // An exporter's black beside a texture
            'black' => ['Kd 0 0 0', [1.0, 1.0, 1.0]],
            'near black' => ['Kd 0.03 0.03 0.03', [0.03, 0.03, 0.03]],
            'a dark red' => ['Kd 0.15 0 0', [0.15, 0.0, 0.0]],
        ];
    }

    /**
     * @param list<float> $expected
     */
    #[RequiresPhpExtension('gd')]
    #[DataProvider('texturedColours')]
    public function testATexturedColourIsWhiteUnlessNearBlack(string $line, array $expected): void
    {
        $materials = self::textured("newmtl m\n{$line}\nmap_Kd t.png\n");

        self::assertNotNull($materials);
        self::assertRgb($expected, $materials['m']->color);
    }

    #[RequiresPhpExtension('gd')]
    public function testATextureOfTwoMaterialsIsOpenedOnce(): void
    {
        $asked = [];
        $materials = self::textured("newmtl a\nmap_Kd t.png\nnewmtl b\nmap_Kd t.png\nnewmtl c\nKd 1 0 0\n", $asked);

        self::assertNotNull($materials);
        self::assertSame(['t.png'], $asked);
        self::assertNotNull($materials['b']->maps);
        self::assertNull($materials['c']->maps);
    }

    #[RequiresPhpExtension('gd')]
    public function testTheLastTextureOfAMaterialIsTheOne(): void
    {
        $asked = [];
        self::textured("newmtl m\nmap_Kd a.png\nmap_Kd b.png\n", $asked);

        self::assertSame(['b.png'], $asked);
    }

    #[RequiresPhpExtension('gd')]
    public function testABumpMapWithOptionsIsNeverFound(): void
    {
        // The browser looks for a file named "-bm 1.0 normal.png"
        $asked = [];
        $materials = self::textured("newmtl m\nmap_Kd t.png\nmap_Bump -bm 1.0 normal.png\nmap_Ks -o 1 1 shine.png\nbump\n", $asked);

        self::assertNotNull($materials);
        self::assertSame(['t.png'], $asked);
    }

    #[RequiresPhpExtension('gd')]
    public function testOtherMapsOfOtherNamesOrAfterItChangeNothing(): void
    {
        $asked = [];
        $materials = self::textured("newmtl a\nmap_Ka ao/wood.png\nmap_Kd t.png\nmap_d t.png\nmap_Ka x/t.png\n", $asked);

        self::assertNotNull($materials);
        self::assertSame(['t.png'], $asked);
    }

    public function testAnEmptyTextureAfterOneLeavesNone(): void
    {
        $asked = [];
        $materials = self::textured("newmtl m\nKd 0.5 0.5 0.5\nmap_Kd a.png\nmap_Kd\n", $asked, false);

        self::assertNotNull($materials);
        self::assertSame([], $asked);
        self::assertRgb([0.5, 0.5, 0.5], $materials['m']->color);
        self::assertNull($materials['m']->maps);
    }

    public function testATextureOfAMaterialNamedAgainIsGone(): void
    {
        $asked = [];
        $materials = self::textured("newmtl a\nmap_Kd t.png\nbump n.png\nnewmtl a\nKd 1 0 0\n", $asked, false);

        self::assertNotNull($materials);
        self::assertSame([], $asked);
        self::assertRgb([1.0, 0.0, 0.0], $materials['a']->color);
    }

    public function testATextureThatDoesNotOpenRefusesTheLibrary(): void
    {
        $asked = [];
        self::assertNull(self::textured("newmtl a\nKd 1 0 0\nnewmtl b\nmap_Kd t.png\n", $asked, false));
        self::assertSame(['t.png'], $asked);
    }

    /**
     * @return array<string, array{string}>
     */
    public static function texturesTheBrowserFindsOtherwise(): array
    {
        return [
            // Looked for by the whole line, which names no file
            'options' => ["newmtl m\nmap_Kd -s 1 1 1 t.png\n"],
            'a percent sign' => ["newmtl m\nmap_Kd my%20t.png\n"],
            'a drive' => ["newmtl m\nmap_Kd C:/textures/t.png\n"],
            'a URL' => ["newmtl m\nmap_Kd file:///textures/t.png\n"],
            // Fetched as written, looked for with one space
            'two spaces' => ["newmtl m\nmap_Kd my  t.png\n"],
            'a tab' => ["newmtl m\nmap_Kd my\tt.png\n"],
            // The browser finds one of them for both
            'one name in two folders' => ["newmtl a\nmap_Kd x/t.png\nnewmtl b\nmap_Kd y/t.png\n"],
            'one name in two cases' => ["newmtl a\nmap_Kd t.png\nnewmtl b\nmap_Kd T.png\n"],
            'one name with a backslash' => ["newmtl a\nmap_Kd t.png\nnewmtl b\nmap_Kd x\\t.png\n"],
            // Loaded beside a texture line, and not drawn here
            'a bump map' => ["newmtl m\nmap_Kd t.png\nbump n.png\n"],
            'a bump map, as map_Bump' => ["newmtl m\nmap_Kd t.png\nmap_Bump n.png\n"],
            'a bump map, as map_bump' => ["newmtl m\nmap_Kd t.png\nmap_bump n.png\n"],
            'a specular map' => ["newmtl m\nmap_Kd t.png\nmap_Ks s.png\n"],
            'a shininess map' => ["newmtl m\nmap_Kd t.png\nmap_Ns s.png\n"],
            'a bump map of another material' => ["newmtl a\nmap_Kd t.png\nnewmtl b\nbump n.png\n"],
            'a bump map beside an empty texture line' => ["newmtl m\nmap_Kd\nbump n.png\n"],
            // Its name after the folder is found
            'a bump map with options and a folder' => ["newmtl m\nmap_Kd t.png\nmap_Bump -bm 1 maps/n.png\n"],
            // The thumbnail fetches every map's picture in turn, and takes the first of a name
            'another map of the name before it' => ["newmtl a\nmap_Ka ao/t.png\nnewmtl b\nmap_Kd t.png\n"],
            'another map of the name in another case' => ["newmtl a\nmap_d maps/T.png\nnewmtl b\nmap_Kd maps/t.png\n"],
            'a bump map of the name, with options' => ["newmtl a\nbump -bm 1 x/t.png\nnewmtl b\nmap_Kd t.png\n"],
            'a reflection of the name' => ["newmtl a\nrefl -type sphere x/t.png\nnewmtl b\nmap_Kd t.png\n"],
            'a map of the name before any material' => ["map_Ka x/t.png\nnewmtl b\nmap_Kd t.png\n"],
            'a map of the name in a material named again' => ["newmtl b\nmap_Ka x/t.png\nnewmtl b\nmap_Kd t.png\n"],
            'a map of the name after an old Mac line end' => ["newmtl b\nKd 1 1 1\rmap_Ka x/t.png\nmap_Kd t.png\n"],
        ];
    }

    #[DataProvider('texturesTheBrowserFindsOtherwise')]
    public function testATextureTheBrowserFindsOtherwiseIsRefusedBeforeOpening(string $mtl): void
    {
        $asked = [];
        self::assertNull(self::textured($mtl, $asked));
        self::assertSame([], $asked);
    }
}

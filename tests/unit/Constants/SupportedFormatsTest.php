<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Constants;

use OCA\ThreeDViewer\Constants\SupportedFormats;
use PHPUnit\Framework\TestCase;

/**
 * Test suite to verify format synchronization across the application.
 *
 * This test ensures that:
 * 1. All formats in SupportedFormats are properly defined
 * 2. Format lists are consistent across different parts of the application
 * 3. No formats are missing from any definition
 */
class SupportedFormatsTest extends TestCase
{
    /**
     * Test that all model extensions have MIME type mappings.
     */
    public function testAllModelExtensionsHaveMimeTypes(): void
    {
        $modelExtensions = SupportedFormats::getModelExtensions();
        $this->assertNotEmpty($modelExtensions, 'Model extensions list should not be empty');

        foreach ($modelExtensions as $ext) {
            $mimeTypes = SupportedFormats::getMimeTypes($ext);
            $this->assertNotEmpty(
                $mimeTypes,
                "Extension '$ext' should have at least one MIME type defined"
            );
        }
    }

    /**
     * Test that all supported extensions have content types.
     */
    public function testAllSupportedExtensionsHaveContentTypes(): void
    {
        $allExtensions = SupportedFormats::getAllSupportedExtensions();
        $this->assertNotEmpty($allExtensions, 'All supported extensions list should not be empty');

        foreach ($allExtensions as $ext) {
            $contentType = SupportedFormats::getContentType($ext);
            $this->assertNotEmpty(
                $contentType,
                "Extension '$ext' should have a content type defined"
            );
            $this->assertNotEquals(
                '',
                $contentType,
                "Content type for '$ext' should not be empty"
            );
        }
    }

    /**
     * Test that critical 3D model formats are present.
     */
    public function testCriticalFormatsArePresent(): void
    {
        $criticalFormats = ['glb', 'gltf', 'obj', 'stl', 'ply', 'dae', 'fbx', '3mf', '3ds', 'x3d', 'vrml', 'wrl'];
        $modelExtensions = SupportedFormats::getModelExtensions();

        foreach ($criticalFormats as $format) {
            $this->assertContains(
                $format,
                $modelExtensions,
                "Critical format '$format' should be in the model extensions list"
            );
            $this->assertTrue(
                SupportedFormats::isModelFormat($format),
                "Critical format '$format' should be recognized as a model format"
            );
        }
    }

    /**
     * Test that dependency files are properly supported.
     */
    public function testDependencyFilesAreSupported(): void
    {
        $dependencies = ['mtl', 'bin'];

        foreach ($dependencies as $dep) {
            $this->assertTrue(
                SupportedFormats::isSupported($dep),
                "Dependency file type '$dep' should be supported"
            );
            $this->assertNotEmpty(
                SupportedFormats::getContentType($dep),
                "Dependency file type '$dep' should have a content type"
            );
        }
    }

    /**
     * Test that texture formats are properly supported.
     */
    public function testTextureFormatsAreSupported(): void
    {
        $textureFormats = ['png', 'jpg', 'jpeg', 'tga', 'bmp', 'webp'];

        foreach ($textureFormats as $format) {
            $this->assertTrue(
                SupportedFormats::isSupported($format),
                "Texture format '$format' should be supported"
            );
            $contentType = SupportedFormats::getContentType($format);
            $this->assertStringStartsWith(
                'image/',
                $contentType,
                "Texture format '$format' should have an image content type, got '$contentType'"
            );
        }
    }

    /**
     * Test that MIME type mappings are valid.
     */
    public function testMimeTypeMappingsAreValid(): void
    {
        $extMimeMap = SupportedFormats::EXT_MIME_MAP;

        foreach ($extMimeMap as $ext => $mimes) {
            $this->assertIsArray($mimes, "MIME types for '$ext' should be an array");
            $this->assertNotEmpty($mimes, "MIME types array for '$ext' should not be empty");

            foreach ($mimes as $mime) {
                $this->assertIsString($mime, "MIME type for '$ext' should be a string");
                $this->assertStringContainsString(
                    '/',
                    $mime,
                    "MIME type '$mime' for '$ext' should contain a forward slash"
                );
            }
        }
    }

    /**
     * Test case-insensitive extension handling.
     */
    public function testCaseInsensitiveExtensionHandling(): void
    {
        $testCases = [
            ['glb', 'GLB', 'Glb'],
            ['obj', 'OBJ', 'Obj'],
            ['stl', 'STL', 'Stl'],
        ];

        foreach ($testCases as $cases) {
            $contentTypes = [];
            foreach ($cases as $ext) {
                $contentTypes[] = SupportedFormats::getContentType($ext);
            }

            // All case variations should return the same content type
            $this->assertCount(
                1,
                array_unique($contentTypes),
                'Content type should be the same for all case variations of extension: ' . implode(', ', $cases)
            );
        }
    }

    /**
     * Test that unsupported extensions return default content type.
     */
    public function testUnsupportedExtensionsReturnDefault(): void
    {
        $unsupportedExtensions = ['qqq', 'unknown', 'test'];

        foreach ($unsupportedExtensions as $ext) {
            $this->assertFalse(
                SupportedFormats::isSupported($ext),
                "Extension '$ext' should not be supported"
            );
            $this->assertEquals(
                'application/octet-stream',
                SupportedFormats::getContentType($ext),
                "Unsupported extension '$ext' should return default content type"
            );
        }
    }

    /**
     * Test that EXT_MIME_MAP and CONTENT_TYPE_MAP are synchronized for model formats.
     */
    public function testMimeMapAndContentTypeMapSync(): void
    {
        foreach (SupportedFormats::EXT_MIME_MAP as $ext => $mimes) {
            $this->assertArrayHasKey(
                $ext,
                SupportedFormats::CONTENT_TYPE_MAP,
                "Extension '$ext' from EXT_MIME_MAP should exist in CONTENT_TYPE_MAP"
            );

            // Content type should be one of the registered MIME types
            $contentType = SupportedFormats::CONTENT_TYPE_MAP[$ext];
            $this->assertContains(
                $contentType,
                $mimes,
                "Content type '$contentType' for '$ext' should be in the MIME types list"
            );
        }
    }

    /**
     * Test that specific format MIME types match expected values.
     */
    public function testSpecificFormatMimeTypes(): void
    {
        $expectedMimeTypes = [
            'glb' => 'model/gltf-binary',
            'gltf' => 'model/gltf+json',
            'obj' => 'model/obj',
            'stl' => 'model/stl',
            'ply' => 'model/ply',
            'dae' => 'model/vnd.collada+xml',
            'x3d' => 'model/x3d+xml',
            'vrml' => 'model/vrml',
            'wrl' => 'model/vrml',
            '3mf' => 'model/3mf',
            'mtl' => 'text/plain',
        ];

        foreach ($expectedMimeTypes as $ext => $expectedMime) {
            $mimes = SupportedFormats::getMimeTypes($ext);
            $this->assertContains(
                $expectedMime,
                $mimes,
                "Extension '$ext' should have MIME type '$expectedMime'"
            );
        }
    }

    /**
     * Thumbnails are generated for exactly the model formats, never companion files.
     */
    public function testThumbnailExtensionsAreTheModelExtensions(): void
    {
        $this->assertSame(SupportedFormats::getModelExtensions(), SupportedFormats::getThumbnailExtensions());
        $this->assertNotContains('mtl', SupportedFormats::getThumbnailExtensions());
    }

    /**
     * The preview provider regex must claim the primary MIME type of every model extension.
     */
    public function testPreviewRegexMatchesEveryModelPrimaryMime(): void
    {
        $regex = SupportedFormats::getPreviewMimeRegex();

        foreach (SupportedFormats::getModelExtensions() as $ext) {
            $mime = SupportedFormats::EXT_MIME_MAP[$ext][0];
            $this->assertSame(
                1,
                preg_match($regex, $mime),
                "Preview regex should match '$mime' (primary MIME type of '$ext')"
            );
        }
    }

    /**
     * Generic types must never be claimed, or unrelated files would get 3D previews.
     */
    public function testPreviewRegexIgnoresGenericTypes(): void
    {
        $regex = SupportedFormats::getPreviewMimeRegex();

        $this->assertSame(0, preg_match($regex, 'application/octet-stream'));
        $this->assertSame(0, preg_match($regex, 'text/plain'));
        $this->assertSame(0, preg_match($regex, 'image/png'));
    }

    /**
     * A site that already maps an extension to a type of its own (a chemistry server's
     * .xyz as chemical/x-xyz) keeps it: the app neither claims nor resets it.
     */
    public function testExtensionsAnotherTypeClaimsAreLeftAlone(): void
    {
        $mappable = SupportedFormats::mappableExtensions(['xyz' => ['chemical/x-xyz'], 'stl' => ['model/stl'], 'pdf' => ['application/pdf']]);

        $this->assertArrayNotHasKey('xyz', $mappable);
        $this->assertSame(SupportedFormats::EXT_MIME_MAP['stl'], $mappable['stl']);
        $this->assertArrayHasKey('las', $mappable);
        $this->assertSame(SupportedFormats::EXT_MIME_MAP, SupportedFormats::mappableExtensions([]));
        $this->assertSame(SupportedFormats::EXT_MIME_MAP, SupportedFormats::mappableExtensions(['xyz' => 'application/x-xyz-pointcloud']));
    }

    /** Gaussian splats: the antimatter15 .splat, Niantic's .spz, .ksplat and PlayCanvas's .sog (src/splats/). */
    public function testSplatFormatsAreRegistered(): void
    {
        $this->assertSame(['model/x-gaussian-splat'], SupportedFormats::EXT_MIME_MAP['splat']);
        $this->assertSame(['model/x-spz'], SupportedFormats::EXT_MIME_MAP['spz']);
        $this->assertSame('model/x-gaussian-splat', SupportedFormats::CONTENT_TYPE_MAP['splat']);
        $this->assertSame('model/x-spz', SupportedFormats::CONTENT_TYPE_MAP['spz']);
        foreach (['ksplat' => 'model/x-ksplat', 'sog' => 'model/x-sog'] as $ext => $mime) {
            $this->assertSame([$mime], SupportedFormats::EXT_MIME_MAP[$ext]);
            $this->assertSame($mime, SupportedFormats::CONTENT_TYPE_MAP[$ext]);
            $this->assertTrue(SupportedFormats::isSupported($ext));
            $this->assertMatchesRegularExpression(SupportedFormats::getPreviewMimeRegex(), $mime);
        }
        $this->assertSame(['splat', 'spz', 'ksplat', 'sog'], SupportedFormats::SPLAT_EXTENSIONS);
        $this->assertSame(1024 ** 3, SupportedFormats::SPLAT_MAX_BYTES);
    }

    /** DWG drawings, under the type AutoCAD gives them; the registered image/vnd.dwg is taken too, but not given, as picture apps would claim it. */
    public function testDwgIsSupported(): void
    {
        $this->assertSame('application/acad', SupportedFormats::EXT_MIME_MAP['dwg'][0]);
        $this->assertContains('image/vnd.dwg', SupportedFormats::EXT_MIME_MAP['dwg']);
        $this->assertSame('application/acad', SupportedFormats::CONTENT_TYPE_MAP['dwg']);
        $this->assertTrue(SupportedFormats::isSupported('dwg'));
        $this->assertMatchesRegularExpression(SupportedFormats::getPreviewMimeRegex(), 'application/acad');
    }

    /** OpenSCAD designs, under the type they are known by; none is registered (src/openscad/). */
    public function testOpenScadIsSupported(): void
    {
        $this->assertSame(['application/x-openscad'], SupportedFormats::EXT_MIME_MAP['scad']);
        $this->assertSame('application/x-openscad', SupportedFormats::CONTENT_TYPE_MAP['scad']);
        $this->assertTrue(SupportedFormats::isSupported('scad'));
        $this->assertMatchesRegularExpression(SupportedFormats::getPreviewMimeRegex(), 'application/x-openscad');
    }

    /** USDZ, the package phones and AR tools save, under IANA's type (src/loaders/types/usdz.js). */
    public function testUsdzIsRegistered(): void
    {
        $this->assertSame(['model/vnd.usdz+zip'], SupportedFormats::EXT_MIME_MAP['usdz']);
        $this->assertSame('model/vnd.usdz+zip', SupportedFormats::CONTENT_TYPE_MAP['usdz']);
        $this->assertTrue(SupportedFormats::isSupported('usdz'));
        $this->assertMatchesRegularExpression(SupportedFormats::getPreviewMimeRegex(), 'model/vnd.usdz+zip');
    }

    /**
     * Loose USD stages (src/loaders/types/usd.js): USDA under IANA's type; USD and USDC have
     * none, so they take the app's unregistered names, as SPZ does.
     *
     * @return array<string, array{0: string, 1: string}>
     */
    public static function looseUsdProvider(): array
    {
        return [
            'usd' => ['usd', 'model/x-usd'],
            'usda' => ['usda', 'model/vnd.usda'],
            'usdc' => ['usdc', 'model/x-usdc'],
        ];
    }

    /**
     * @dataProvider looseUsdProvider
     */
    public function testLooseUsdIsRegistered(string $extension, string $mime): void
    {
        $this->assertSame([$mime], SupportedFormats::EXT_MIME_MAP[$extension]);
        $this->assertSame($mime, SupportedFormats::CONTENT_TYPE_MAP[$extension]);
        $this->assertTrue(SupportedFormats::isSupported($extension));
        $this->assertMatchesRegularExpression(SupportedFormats::getPreviewMimeRegex(), $mime);
        // A layer is a model: never served on a public share by being named
        $this->assertFalse(SupportedFormats::isDependencyFormat($extension));
    }

    public function testASitesOwnSplatMappingIsLeftAlone(): void
    {
        $mappable = SupportedFormats::mappableExtensions(['splat' => ['application/x-other-splat']]);

        $this->assertArrayNotHasKey('splat', $mappable);
        $this->assertArrayHasKey('spz', $mappable);
    }
}

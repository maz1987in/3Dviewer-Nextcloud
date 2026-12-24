<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

use OCA\ThreeDViewer\Service\ZipEntryReader;

/**
 * 3MF, for files that carry no picture of themselves: CAD programs mostly save none.
 *
 * Objects, the objects they are put together from, where the plate has them, and their
 * colours. Textures and beam lattices are left to the browser, and so is a file sliced
 * for the printer, which shows its toolpath rather than its model. A slicer's project is
 * too: the colours of its filaments and which volumes are no parts are in the slicer's own
 * settings, which only the browser reads (slicerProject.js).
 *
 * @psalm-type ModelObject = array{triangles: string, colors: ?string, components: list<array{string, list<float>}>}
 */
final class ThreeMfReader
{
    /** The largest model part read, uncompressed. */
    private const MAX_MODEL_BYTES = 67108864;

    /** The most model parts in a file, the most placed objects, and how deep they nest. */
    private const MAX_MODELS = 64;
    private const MAX_PLACED = 2000;
    private const MAX_DEPTH = 16;

    /** The most triangles, every copy counted. */
    private const MAX_TRIANGLES = 1500000;

    /** Elements between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    private const MAIN_MODEL = '3D/3dmodel.model';
    private const ROOT_MODEL = '#^3D/[^/]*\.model$#';

    /** Where Bambu Studio and OrcaSlicer, and PrusaSlicer, keep theirs: as in slicerProject.js. */
    private const SLICER_SETTINGS = [
        'Metadata/model_settings.config',
        'Metadata/project_settings.config',
        'Metadata/Slic3r_PE_model.config',
        'Metadata/Slic3r_PE.config',
    ];

    /** @var array<string, ModelObject> By part and id */
    private array $objects = [];

    /** @var array<string, true> The model parts read */
    private array $models = [];

    private string $triangles = '';
    private string $colors = '';
    private bool $coloured = false;
    private int $placed = 0;
    private int $bytesLeft = self::MAX_MODEL_BYTES;

    /**
     * @return ?Mesh The model, or null to leave the file to the browser
     */
    public static function read(ZipEntryReader $zip, Deadline $deadline): ?Mesh
    {
        return (new self($zip, $deadline))->mesh();
    }

    private function __construct(
        private readonly ZipEntryReader $zip,
        private readonly Deadline $deadline,
    ) {
    }

    private function mesh(): ?Mesh
    {
        $names = $this->zip->names();
        if (array_intersect(self::SLICER_SETTINGS, $names) !== []) {
            return null;
        }
        $roots = array_values(array_filter($names, static fn (string $name): bool => preg_match(self::ROOT_MODEL, $name) === 1));
        $root = in_array(self::MAIN_MODEL, $roots, true) ? self::MAIN_MODEL : ($roots[0] ?? null);
        if ($root === null || ($root !== self::MAIN_MODEL && count($roots) > 1)) {
            return null;
        }
        $items = $this->readModel($root);
        if ($items === null) {
            return null;
        }
        foreach ($items as [$key, $matrix]) {
            if (!$this->place($key, $matrix, 0)) {
                return null;
            }
        }
        if ($this->triangles === '') {
            return null;
        }

        return new Mesh([new Part(
            $this->triangles,
            intdiv(strlen($this->triangles), Part::TRIANGLE_SIZE),
            Surface::phong([1.0, 1.0, 1.0], false),
            null,
            $this->coloured ? str_pad($this->colors, strlen($this->triangles), pack('g3', 1, 1, 1)) : null,
        )], true);
    }

    /**
     * Adds an object, or what it is put together from, where a placement has it.
     *
     * @param list<float> $matrix
     */
    private function place(string $key, array $matrix, int $depth): bool
    {
        if ($depth > self::MAX_DEPTH || ++$this->placed > self::MAX_PLACED || $this->deadline->passed()) {
            return false;
        }
        if (!isset($this->objects[$key])) {
            // In a model part of its own, as Bambu Studio and OrcaSlicer save them
            $model = substr($key, 0, (int) strrpos($key, '#'));
            if (isset($this->models[$model]) || $this->readModel($model) === null || !isset($this->objects[$key])) {
                return false;
            }
        }
        $object = $this->objects[$key];
        if ($object['triangles'] !== '') {
            if (strlen($this->triangles) + strlen($object['triangles']) > self::MAX_TRIANGLES * Part::TRIANGLE_SIZE) {
                return false;
            }
            $triangles = Matrix::place($matrix, $object['triangles']);
            $colors = $object['colors'];
            if (Matrix::mirrors($matrix)) {
                $triangles = Matrix::rewind($triangles);
                $colors = $colors === null ? null : Matrix::rewind($colors);
            }
            if ($colors !== null) {
                // White up to here, for the objects before that have no colours
                $this->colors = str_pad($this->colors, strlen($this->triangles), pack('g3', 1, 1, 1)) . $colors;
                $this->coloured = true;
            }
            $this->triangles .= $triangles;
        }
        foreach ($object['components'] as [$component, $inner]) {
            if (!$this->place($component, Matrix::multiply($matrix, $inner), $depth + 1)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Reads a model part's objects.
     *
     * @return ?list<array{string, list<float>}> The objects on its plate and where, or null
     *   when it can't be read or has something in it that isn't drawn here
     */
    private function readModel(string $name): ?array
    {
        if (count($this->models) >= self::MAX_MODELS) {
            return null;
        }
        $this->models[$name] = true;
        $text = $this->zip->read($name, $this->bytesLeft);
        if ($text === null || $text === '') {
            return null;
        }
        $length = strlen($text);
        $this->bytesLeft -= $length;

        $xml = new \XMLReader();
        $before = libxml_use_internal_errors(true);

        try {
            // Neither entities nor anything outside the file are read
            return $xml->XML($text, null, LIBXML_NONET | LIBXML_COMPACT) === true ? $this->readElements($xml, $name, $length) : null;
        } finally {
            $xml->close();
            libxml_clear_errors();
            libxml_use_internal_errors($before);
        }
    }

    /**
     * @return ?list<array{string, list<float>}>
     */
    private function readElements(\XMLReader $xml, string $model, int $length): ?array
    {
        $items = [];
        /** @var array<string, list<string>> $palettes Packed colours by the id of their group */
        $palettes = [];
        $palette = '';
        $id = '';
        $group = null;
        $index = 0;
        $vertices = $triangles = $colors = '';
        $count = 0;
        $read = 0;
        $seen = 0;
        $white = pack('g3', 1, 1, 1);

        while ($xml->read()) {
            $type = $xml->nodeType;
            if ($type === \XMLReader::END_ELEMENT) {
                if ($xml->localName === 'mesh' && isset($this->objects[$id])) {
                    $this->objects[$id]['triangles'] = $triangles;
                    $this->objects[$id]['colors'] = $colors === '' ? null : str_pad($colors, strlen($triangles), $white);
                    $vertices = $triangles = $colors = '';
                }
                continue;
            }
            if ($type === \XMLReader::DOC_TYPE) {
                return null;
            }
            if ($type !== \XMLReader::ELEMENT) {
                continue;
            }

            if (++$read % self::CLOCK_EVERY === 0) {
                // A triangle or a vertex takes some 45 characters at the least
                if (!$this->deadline->keepsUp(min(1.0, $read * 45 / $length), 0.7)) {
                    return null;
                }
            }

            switch ($xml->localName) {
                case 'vertex':
                    $vertices .= pack('g3', (float) $xml->getAttribute('x'), (float) $xml->getAttribute('y'), (float) $xml->getAttribute('z'));
                    $count++;
                    break;

                case 'triangle':
                    $a = (int) $xml->getAttribute('v1');
                    $b = (int) $xml->getAttribute('v2');
                    $c = (int) $xml->getAttribute('v3');
                    if (min($a, $b, $c) < 0 || max($a, $b, $c) >= $count) {
                        return null;
                    }
                    $pid = $palettes === [] ? null : ($xml->getAttribute('pid') ?? $group);
                    if ($pid !== null) {
                        $first = $xml->getAttribute('p1') ?? $index;
                        $chosen = '';
                        foreach ([$first, $xml->getAttribute('p2') ?? $first, $xml->getAttribute('p3') ?? $first] as $place) {
                            $chosen .= $palettes[$pid][(int) $place] ?? '';
                        }
                        if (strlen($chosen) !== Part::TRIANGLE_SIZE) {
                            return null;
                        }
                        // White up to here, for the triangles before that have none
                        if (strlen($colors) < strlen($triangles)) {
                            $colors = str_pad($colors, strlen($triangles), $white);
                        }
                        $colors .= $chosen;
                    }
                    $triangles .= substr($vertices, $a * 12, 12) . substr($vertices, $b * 12, 12) . substr($vertices, $c * 12, 12);
                    break;

                case 'object':
                    $id = $model . '#' . (string) $xml->getAttribute('id');
                    $group = $xml->getAttribute('pid');
                    $index = (int) $xml->getAttribute('pindex');
                    $this->objects[$id] = ['triangles' => '', 'colors' => null, 'components' => []];
                    $count = 0;
                    break;

                case 'component':
                case 'item':
                    $matrix = self::matrix($xml->getAttribute('transform'));
                    if ($matrix === null || ++$seen > self::MAX_PLACED) {
                        return null;
                    }
                    $placed = [$this->target($xml, $model), $matrix];
                    if ($xml->localName === 'item') {
                        $items[] = $placed;
                    } elseif (isset($this->objects[$id])) {
                        $this->objects[$id]['components'][] = $placed;
                    }
                    break;

                case 'basematerials':
                case 'colorgroup':
                    $palette = (string) $xml->getAttribute('id');
                    $palettes[$palette] = [];
                    break;

                case 'base':
                case 'color':
                    $color = self::color((string) $xml->getAttribute($xml->localName === 'base' ? 'displaycolor' : 'color'));
                    // A metal is drawn otherwise
                    if ($color === null || $xml->getAttribute('displaypropertiesid') !== null) {
                        return null;
                    }
                    $palettes[$palette][] = $color;
                    break;

                case 'texture2dgroup':
                case 'compositematerials':
                case 'multiproperties':
                case 'beamlattice':
                    return null;
            }
        }

        // read() stops at damage as it does at the end
        return libxml_get_last_error() === false ? $items : null;
    }

    /**
     * The object an <item> or <component> places, in the part it names, else in its own.
     */
    private function target(\XMLReader $xml, string $model): string
    {
        $id = (string) $xml->getAttribute('objectid');
        $path = $xml->getAttributeNs('path', 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06');

        return ($path === null || $path === '' ? $model : ltrim($path, '/')) . '#' . $id;
    }

    /**
     * @return ?list<float>
     */
    private static function matrix(?string $transform): ?array
    {
        if ($transform === null || trim($transform) === '') {
            return Matrix::IDENTITY;
        }
        $numbers = preg_split('/\s+/', trim($transform)) ?: [];

        return count($numbers) === 12 ? array_map('floatval', $numbers) : null;
    }

    /**
     * @param string $color #RRGGBB, with or without an alpha, which the browser doesn't show either
     * @return ?string Packed, as linear light
     */
    private static function color(string $color): ?string
    {
        if (preg_match('/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/i', $color, $match) !== 1) {
            return null;
        }

        return pack(
            'g3',
            Surface::linear(hexdec($match[1]) / 255),
            Surface::linear(hexdec($match[2]) / 255),
            Surface::linear(hexdec($match[3]) / 255)
        );
    }
}

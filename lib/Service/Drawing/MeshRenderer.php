<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service\Drawing;

/**
 * Draws a model as the browser's thumbnail of it looks, without a browser or a GPU.
 *
 * The camera and the lights are those of src/thumbnails/renderThumbnail.js, and the
 * surfaces are three's: keep them alike. A model is drawn at twice the size into a depth
 * buffer and averaged down, for smooth edges. A smooth surface is shaded at each corner
 * and blended between them, and a large triangle that bends much also within. One with
 * textures is shaded last, once for each pixel it is seen in, as a graphics card does.
 */
final class MeshRenderer
{
    /** Width and height of the picture. */
    public const SIZE = 384;

    /** Samples a pixel has each way. */
    private const SAMPLES = 2;

    /** Triangles between looks at the clock. */
    private const CLOCK_EVERY = 4096;

    /** The camera's vertical field of view in degrees, and how far it stands off (cameraFit.js). */
    private const FIELD_OF_VIEW = 75.0;
    private const DISTANCE = 0.75;

    /** The way to the directional light, (10, 10, 5) at length 1, and the ambient light's strength (lightingPresets.js). */
    private const LIGHT = [2 / 3, 2 / 3, 1 / 3];
    private const AMBIENT = 0.1025;

    /** What three's MeshPhongMaterial reflects straight on: 0x111111. */
    private const MIN_ROUGHNESS = 0.045;

    /** The light a non-metal's gloss takes from the colour under it, about what three works out for it, by how much it reflects. */
    private const GLOSS_TAKES = 1.125;

    /**
     * How much light gets away from a rough metal at once, of three's table (DFGLUTData.js):
     * by roughness in quarters, then by how far the surface faces the camera in eighths.
     */
    private const ESCAPES = [
        [0.999, 1.000, 1.000, 1.000, 1.000, 1.000, 1.000, 1.000, 1.000],
        [0.901, 0.909, 0.958, 0.979, 0.987, 0.991, 0.993, 0.995, 0.995],
        [0.944, 0.880, 0.841, 0.843, 0.857, 0.874, 0.890, 0.903, 0.912],
        [0.931, 0.828, 0.745, 0.695, 0.663, 0.644, 0.633, 0.628, 0.627],
        [0.899, 0.742, 0.619, 0.537, 0.477, 0.431, 0.395, 0.365, 0.345],
    ];

    /** What is more of a metal than this reflects a room, this strongly (metalReflections.js, renderThumbnail.js). */
    private const METAL_ABOVE = 0.1;
    private const REFLECTION_STRENGTH = 0.25;

    /** Steps in the table that turns linear light into sRGB; the last is white. */
    private const SHADES = 8191;

    /** A triangle of no more samples than this, about, is drawn in one colour. */
    private const SMALL = 6.0;

    /**
     * One of more than this is shaded within when its corners face further apart than this
     * cosine, and then every so many samples along a row.
     */
    private const LARGE = 100.0;
    private const BENT = 0.995;
    private const SHADED_EVERY = 8;

    /**
     * A pixel of the browser's thumbnail (renderThumbnail.js) next to one here. Textures are
     * read for the pixels here, as detail only its smaller ones can hold would be moiré. A
     * mask is cut out for its pixels: thin leaves and wires are gone from a smaller copy.
     */
    private const BROWSER_PIXEL = self::SIZE / 512;

    /** @var list<int> sRGB, 0 to 255, by linear light */
    private readonly array $shown;

    /** @var list<float> The linear light of each value of a coloured texture, 0 to 255, and of one of plain numbers */
    private readonly array $light;
    /** @var list<float> */
    private readonly array $number;

    /** @var array{float, float, float} Where the camera is, the model's middle being the origin and its longest side 1 */
    private readonly array $eye;

    private readonly View $view;

    public function __construct()
    {
        $distance = self::DISTANCE / sin(deg2rad(self::FIELD_OF_VIEW / 2));
        $this->eye = [$distance * 0.5, $distance * 0.5, $distance];
        $this->view = new View($this->eye, self::SIZE * self::SAMPLES, deg2rad(self::FIELD_OF_VIEW / 2));

        $shown = [];
        for ($n = 0; $n <= self::SHADES; $n++) {
            $light = $n / self::SHADES;
            $shown[] = (int) round(255 * ($light <= 0.0031308 ? $light * 12.92 : 1.055 * $light ** (1 / 2.4) - 0.055));
        }
        $this->shown = $shown;
        $this->light = array_map(static fn (int $value): float => Surface::linear($value / 255), range(0, 255));
        $this->number = array_map(static fn (int $value): float => $value / 255, range(0, 255));
    }

    /**
     * @return ?string A transparent PNG, or null when there is nothing to draw or no time to
     */
    public function render(Mesh $mesh, Deadline $deadline): ?string
    {
        $box = $this->bounds($mesh, $deadline);
        $samples = $box === null ? null : $this->draw($mesh, $box, $deadline);

        return $samples === null ? null : $this->toPng($samples);
    }

    /**
     * @return ?array{float, float, float, float} The middle of the model and its longest side
     */
    private function bounds(Mesh $mesh, Deadline $deadline): ?array
    {
        $minX = $minY = $minZ = INF;
        $maxX = $maxY = $maxZ = -INF;
        $start = microtime(true);
        $left = $deadline->left();
        $total = $mesh->count();
        $done = 0;
        foreach ($mesh->parts as $part) {
            $triangles = $part->triangles;
            $stride = $part->stride;
            for ($n = 0, $at = $part->offset; $n < $part->count; $n++, $at += $stride) {
                /** @var array<int, float> $t */
                $t = unpack('g9', $triangles, $at);
                [1 => $x1, 2 => $y1, 3 => $z1, 4 => $x2, 5 => $y2, 6 => $z2, 7 => $x3, 8 => $y3, 9 => $z3] = $t;
                // Plain comparisons: twice as fast as min() and max() here
                if ($x1 < $minX) {
                    $minX = $x1;
                }
                if ($x1 > $maxX) {
                    $maxX = $x1;
                }
                if ($x2 < $minX) {
                    $minX = $x2;
                }
                if ($x2 > $maxX) {
                    $maxX = $x2;
                }
                if ($x3 < $minX) {
                    $minX = $x3;
                }
                if ($x3 > $maxX) {
                    $maxX = $x3;
                }
                if ($y1 < $minY) {
                    $minY = $y1;
                }
                if ($y1 > $maxY) {
                    $maxY = $y1;
                }
                if ($y2 < $minY) {
                    $minY = $y2;
                }
                if ($y2 > $maxY) {
                    $maxY = $y2;
                }
                if ($y3 < $minY) {
                    $minY = $y3;
                }
                if ($y3 > $maxY) {
                    $maxY = $y3;
                }
                if ($z1 < $minZ) {
                    $minZ = $z1;
                }
                if ($z1 > $maxZ) {
                    $maxZ = $z1;
                }
                if ($z2 < $minZ) {
                    $minZ = $z2;
                }
                if ($z2 > $maxZ) {
                    $maxZ = $z2;
                }
                if ($z3 < $minZ) {
                    $minZ = $z3;
                }
                if ($z3 > $maxZ) {
                    $maxZ = $z3;
                }

                // Drawing takes about four times as long as this does. A server too slow for a
                // model finds out here, early, rather than at the deadline on every request
                if (++$done % self::CLOCK_EVERY === 0 && (microtime(true) - $start) * $total / $done * 5 > $left) {
                    return null;
                }
            }
        }

        if ($mesh->box !== null) {
            [$fromX, $fromY, $fromZ, $toX, $toY, $toZ] = $mesh->box;
            $slack = 0.001 * max($toX - $fromX, $toY - $fromY, $toZ - $fromZ);
            if (min($minX - $fromX, $minY - $fromY, $minZ - $fromZ, $toX - $maxX, $toY - $maxY, $toZ - $maxZ) < -$slack) {
                return null;
            }
            [$minX, $minY, $minZ, $maxX, $maxY, $maxZ] = $mesh->box;
        }
        $side = max($maxX - $minX, $maxY - $minY, $maxZ - $minZ);
        if (!is_finite($side) || $side <= 0) {
            return null;
        }

        return [($minX + $maxX) / 2, ($minY + $maxY) / 2, ($minZ + $maxZ) / 2, $side];
    }

    /**
     * @param array{float, float, float, float} $box
     * @return ?array<int, int> The colour of each sample covered, 0xRRGGBB, by its place
     */
    private function draw(Mesh $mesh, array $box, Deadline $deadline): ?array
    {
        [$midX, $midY, $midZ, $side] = $box;
        $width = self::SIZE * self::SAMPLES;
        $middle = $width / 2;
        $view = $this->view;
        $far = $view->far;
        $focal = $view->focal;
        [$backX, $backY, $backZ] = $view->back;
        [$rightX, , $rightZ] = $view->right;
        [$upX, $upY, $upZ] = $view->up;

        $depth = array_fill(0, $width * $width, 0.0);
        $samples = [];
        $shown = $this->shown;
        $zUp = $mesh->zUp;
        $done = 0;

        foreach ($mesh->parts as $part) {
            $triangles = $part->triangles;
            $stride = $part->stride;
            $surface = $part->surface;
            $doubleSided = $surface->doubleSided;
            // One colour a face, unless its corners differ
            $plain = $part->normals === null && $part->colors === null;
            $textured = $surface->maps !== null;
            // Cut out where its colour texture is clear enough
            $mask = $surface->cutoff !== null ? $surface->maps?->color : null;

            for ($n = 0, $at = $part->offset; $n < $part->count; $n++, $at += $stride) {
                if ($done++ % self::CLOCK_EVERY === 0 && $deadline->passed()) {
                    return null;
                }
                /** @var array<int, float> $t */
                $t = unpack('g9', $triangles, $at);
                if ($zUp) {
                    $ax = ($t[1] - $midX) / $side;
                    $ay = ($t[3] - $midZ) / $side;
                    $az = ($midY - $t[2]) / $side;
                    $bx = ($t[4] - $midX) / $side;
                    $by = ($t[6] - $midZ) / $side;
                    $bz = ($midY - $t[5]) / $side;
                    $cx = ($t[7] - $midX) / $side;
                    $cy = ($t[9] - $midZ) / $side;
                    $cz = ($midY - $t[8]) / $side;
                } else {
                    $ax = ($t[1] - $midX) / $side;
                    $ay = ($t[2] - $midY) / $side;
                    $az = ($t[3] - $midZ) / $side;
                    $bx = ($t[4] - $midX) / $side;
                    $by = ($t[5] - $midY) / $side;
                    $bz = ($t[6] - $midZ) / $side;
                    $cx = ($t[7] - $midX) / $side;
                    $cy = ($t[8] - $midY) / $side;
                    $cz = ($t[9] - $midZ) / $side;
                }

                // One over the distance in front of the camera, which is linear across the picture
                $aw = 1 / ($far - $ax * $backX - $ay * $backY - $az * $backZ);
                $bw = 1 / ($far - $bx * $backX - $by * $backY - $bz * $backZ);
                $cw = 1 / ($far - $cx * $backX - $cy * $backY - $cz * $backZ);
                $ay2 = $middle - ($ax * $upX + $ay * $upY + $az * $upZ) * $focal * $aw;
                $by2 = $middle - ($bx * $upX + $by * $upY + $bz * $upZ) * $focal * $bw;
                $cy2 = $middle - ($cx * $upX + $cy * $upY + $cz * $upZ) * $focal * $cw;

                if (!is_finite($ay2 + $by2 + $cy2)) {
                    continue;
                }

                // Rows whose middle the triangle covers; a small one often covers none
                $top = (int) ceil(min($ay2, $by2, $cy2) - 0.5);
                $bottom = (int) ceil(max($ay2, $by2, $cy2) - 0.5) - 1;
                if ($top > $bottom) {
                    continue;
                }
                $ax2 = $middle + ($ax * $rightX + $az * $rightZ) * $focal * $aw;
                $bx2 = $middle + ($bx * $rightX + $bz * $rightZ) * $focal * $bw;
                $cx2 = $middle + ($cx * $rightX + $cz * $rightZ) * $focal * $cw;
                // Below 0 when its corners go round anticlockwise, which is the front
                $area = ($bx2 - $ax2) * ($cy2 - $ay2) - ($cx2 - $ax2) * ($by2 - $ay2);
                // Also false for an x that is not a number
                if (!(abs($area) > 1e-9) || ($area > 0 && !$doubleSided)) {
                    continue;
                }
                $stepX = (($bw - $aw) * ($cy2 - $ay2) - ($cw - $aw) * ($by2 - $ay2)) / $area;
                $stepY = (($cw - $aw) * ($bx2 - $ax2) - ($bw - $aw) * ($cx2 - $ax2)) / $area;

                // A few thousand that each fill the picture would take far longer than others do
                $large = abs($area) > self::LARGE;
                if ($large && $deadline->passed()) {
                    return null;
                }

                // One with textures leaves its number, below 0, until what is seen of it is known
                $color = $textured ? -$done : null;
                // Whether each pixel shows it, where it is cut out
                $facet = null;
                $shows = [];
                $blend = null;
                $bend = !$plain && !$textured && $large
                    ? $this->bend($part, $n, [[$ax, $ay, $az], [$bx, $by, $bz], [$cx, $cy, $cz]], [$ax2, $ay2, $aw, $bx2, $by2, $bw, $cx2, $cy2, $cw], $area, $zUp)
                    : null;
                $top = max(0, $top);
                $bottom = min($width - 1, $bottom);
                for ($y = $top; $y <= $bottom; $y++) {
                    $row = $y + 0.5;
                    // Where the row crosses the edges
                    $from = INF;
                    $to = -INF;
                    if (($ay2 <= $row) !== ($by2 <= $row)) {
                        $x = $ax2 + ($row - $ay2) * ($bx2 - $ax2) / ($by2 - $ay2);
                        $from = $x;
                        $to = $x;
                    }
                    if (($by2 <= $row) !== ($cy2 <= $row)) {
                        $x = $bx2 + ($row - $by2) * ($cx2 - $bx2) / ($cy2 - $by2);
                        $from = min($from, $x);
                        $to = max($to, $x);
                    }
                    if (($cy2 <= $row) !== ($ay2 <= $row)) {
                        $x = $cx2 + ($row - $cy2) * ($ax2 - $cx2) / ($ay2 - $cy2);
                        $from = min($from, $x);
                        $to = max($to, $x);
                    }
                    if ($from > $to) {
                        continue;
                    }
                    $left = max(0, (int) ceil($from - 0.5));
                    $right = min($width, (int) ceil($to - 0.5));
                    if ($left >= $right) {
                        continue;
                    }
                    $w = $aw + ($left + 0.5 - $ax2) * $stepX + ($row - $ay2) * $stepY;
                    if ($bend !== null) {
                        $this->drawBentRow($surface, $bend, $y, $left, $right, $w, $stepX, $depth, $samples);
                        continue;
                    }
                    for ($place = $y * $width + $left, $end = $y * $width + $right; $place < $end; $place++, $w += $stepX) {
                        if ($w <= $depth[$place]) {
                            continue;
                        }
                        if ($mask !== null) {
                            // Once a pixel, at its middle, as a graphics card runs a fragment
                            // once for the samples of a pixel a triangle covers
                            $across = intdiv($place - $y * $width, self::SAMPLES);
                            $pixel = intdiv($y, self::SAMPLES) * self::SIZE + $across;
                            if (!isset($shows[$pixel])) {
                                $facet ??= new Facet($part, $n, $zUp, $box, $view);
                                $facet->look(($across + 0.5) * self::SAMPLES, (intdiv($y, self::SAMPLES) + 0.5) * self::SAMPLES, self::SAMPLES * self::BROWSER_PIXEL);
                                $shows[$pixel] = $mask->alpha($facet->places[$mask->set]) >= (float) $surface->cutoff;
                            }
                            if (!$shows[$pixel]) {
                                continue;
                            }
                        }
                        if ($color === null) {
                            // Worked out only for a triangle that is seen
                            $corners = [[$ax, $ay, $az], [$bx, $by, $bz], [$cx, $cy, $cz]];
                            $light = $plain
                                ? $this->shade($surface, $this->normalOf($corners), $corners[0], [1.0, 1.0, 1.0])
                                : $this->shadeCorners($part, $n, $corners, $zUp, $area > 0, abs($area) <= self::SMALL);
                            if (count($light) === 3) {
                                $color = ($shown[(int) $light[0]] << 16) | ($shown[(int) $light[1]] << 8) | $shown[(int) $light[2]];
                            } else {
                                $color = 0;
                                $blend = [];
                                foreach ([0, 1, 2] as $channel) {
                                    // Over the distance, like $w, as that is what is linear across the picture
                                    $a = $light[$channel] * $aw;
                                    $toB = $light[3 + $channel] * $bw - $a;
                                    $toC = $light[6 + $channel] * $cw - $a;
                                    $across = ($toB * ($cy2 - $ay2) - $toC * ($by2 - $ay2)) / $area;
                                    $down = ($toC * ($bx2 - $ax2) - $toB * ($cx2 - $ax2)) / $area;
                                    // Its value at the picture's corner, and the steps
                                    array_push($blend, $a + (0.5 - $ax2) * $across + (0.5 - $ay2) * $down, $across, $down);
                                }
                            }
                        }
                        $depth[$place] = $w;
                        if ($blend !== null) {
                            $x = $place - $y * $width;
                            $r = (int) (($blend[0] + $x * $blend[1] + $y * $blend[2]) / $w);
                            $g = (int) (($blend[3] + $x * $blend[4] + $y * $blend[5]) / $w);
                            $b = (int) (($blend[6] + $x * $blend[7] + $y * $blend[8]) / $w);
                            $color = ($shown[$r < 0 ? 0 : ($r > self::SHADES ? self::SHADES : $r)] << 16)
                                | ($shown[$g < 0 ? 0 : ($g > self::SHADES ? self::SHADES : $g)] << 8)
                                | $shown[$b < 0 ? 0 : ($b > self::SHADES ? self::SHADES : $b)];
                        }
                        $samples[$place] = $color;
                    }
                }
            }
        }

        return $samples === [] || !$this->texture($mesh, $box, $samples, $deadline) ? null : $samples;
    }

    /**
     * Give the samples of triangles with textures their colours: one for all those of a
     * triangle in a pixel, as three's antialiasing does.
     *
     * @param array{float, float, float, float} $box
     * @param array<int, int> $samples Minus the number of a triangle, from 1, where one is seen
     * @return bool Whether there was time for it
     */
    private function texture(Mesh $mesh, array $box, array &$samples, Deadline $deadline): bool
    {
        // The numbers of each part's triangles
        $ranges = [];
        $first = 1;
        foreach ($mesh->parts as $part) {
            if ($part->surface->maps !== null && $part->count > 0) {
                $ranges[] = [$first, $first + $part->count, $part];
            }
            $first += $part->count;
        }
        if ($ranges === []) {
            return true;
        }

        $width = self::SIZE * self::SAMPLES;
        $shown = $this->shown;
        $range = $ranges[0];
        // Triangles seen in this row of pixels and in the one above
        $facets = $above = [];
        for ($y = 0; $y < $width; $y += self::SAMPLES) {
            if ($y % 16 === 0 && $deadline->passed()) {
                return false;
            }
            $above = $facets;
            $facets = [];
            for ($x = 0; $x < $width; $x += self::SAMPLES) {
                $seen = [];
                for ($down = 0; $down < self::SAMPLES; $down++) {
                    for ($across = 0; $across < self::SAMPLES; $across++) {
                        $place = ($y + $down) * $width + $x + $across;
                        $number = $samples[$place] ?? 0;
                        if ($number < 0) {
                            $seen[-$number][] = $place;
                        }
                    }
                }
                foreach ($seen as $number => $places) {
                    if ($number < $range[0] || $number >= $range[1]) {
                        foreach ($ranges as $range) {
                            if ($number < $range[1]) {
                                break;
                            }
                        }
                    }
                    $facet = $facets[$number] ??= $above[$number] ?? new Facet($range[2], $number - $range[0], $mesh->zUp, $box, $this->view);
                    $middleX = $middleY = 0.0;
                    foreach ($places as $place) {
                        $middleX += $place % $width;
                        $middleY += intdiv($place, $width);
                    }
                    $light = $this->shadeTextured($range[2]->surface, $facet, $middleX / count($places) + 0.5, $middleY / count($places) + 0.5);
                    $color = ($shown[(int) $light[0]] << 16) | ($shown[(int) $light[1]] << 8) | $shown[(int) $light[2]];
                    foreach ($places as $place) {
                        $samples[$place] = $color;
                    }
                }
            }
        }

        return true;
    }

    /**
     * @param float $x The point, in samples
     * @return array{float, float, float} As shade() gives it
     */
    private function shadeTextured(Surface $surface, Facet $facet, float $x, float $y): array
    {
        /** @var Maps $maps */
        $maps = $surface->maps;
        // A mask's colour goes with what is cut out: a smaller copy mixes in more of what is clear
        $facet->look($x, $y, $surface->cutoff === null ? self::SAMPLES : self::SAMPLES * self::BROWSER_PIXEL);
        $normal = $facet->normal;
        $color = $facet->color;
        if ($maps->color !== null) {
            $texel = $maps->color->at($facet->places[$maps->color->set], $this->light, true);
            $color = [$color[0] * $texel[0], $color[1] * $texel[1], $color[2] * $texel[2]];
        }
        $color = [$color[0] * $surface->color[0], $color[1] * $surface->color[1], $color[2] * $surface->color[2]];
        if (!$surface->lit) {
            return $this->shade($surface->at($color, 0.0, 1.0, $surface->emissive), $normal, $facet->at, [1.0, 1.0, 1.0]);
        }

        $metalness = $surface->metalness;
        $roughness = $surface->roughness;
        if ($maps->rough !== null) {
            $texel = $maps->rough->at($facet->places[$maps->rough->set], $this->number);
            $roughness *= $texel[1];
            $metalness *= $texel[2];
        }
        $emissive = $surface->emissive;
        if ($maps->emissive !== null) {
            $texel = $maps->emissive->at($facet->places[$maps->emissive->set], $this->light, true);
            $emissive = [$emissive[0] * $texel[0], $emissive[1] * $texel[1], $emissive[2] * $texel[2]];
        }
        $open = 1.0;
        if ($maps->open !== null) {
            $open = 1 + ($maps->open->at($facet->places[$maps->open->set], $this->number)[0] - 1) * $maps->openStrength;
        }
        // Where it curves within a pixel of the browser's, a highlight is spread as if it were rougher
        $roughness = min(1.0, max(self::MIN_ROUGHNESS, $roughness) + $facet->curve * ($surface->cutoff === null ? self::BROWSER_PIXEL : 1));
        if ($maps->normal !== null) {
            $texel = $maps->normal->at($facet->places[$maps->normal->set], $this->number);
            $normal = $facet->tilted($maps->normal, ($texel[0] * 2 - 1) * $maps->normalStrength, ($texel[1] * 2 - 1) * $maps->normalStrength, $texel[2] * 2 - 1);
        }

        return $this->shade($surface->at($color, $metalness, $roughness, $emissive), $normal, $facet->at, [1.0, 1.0, 1.0], $open);
    }

    /**
     * A triangle's colours where its corners face their own way or have their own colour.
     *
     * @param array{array{float, float, float}, array{float, float, float}, array{float, float, float}} $corners
     * @param bool $behind Whether its back is seen
     * @param bool $small Whether one colour will do
     * @return list<float> As shade() gives them: three for the triangle, or three for each corner
     */
    private function shadeCorners(Part $part, int $n, array $corners, bool $zUp, bool $behind, bool $small): array
    {
        $normals = $this->normalsOf($part, $n, $corners, $zUp, $behind);
        $colors = $this->colorsOf($part, $n);

        if ($small) {
            return $this->shade($part->surface, self::unit(self::mean($normals)), $corners[0], self::mean($colors));
        }

        return [
            ...$this->shade($part->surface, $normals[0], $corners[0], $colors[0]),
            ...$this->shade($part->surface, $normals[1], $corners[1], $colors[1]),
            ...$this->shade($part->surface, $normals[2], $corners[2], $colors[2]),
        ];
    }

    /**
     * The way each corner of a triangle faces: its own, or that of the flat face.
     *
     * @param array{array{float, float, float}, array{float, float, float}, array{float, float, float}} $corners
     * @param bool $behind Whether the back of the triangle is seen, which faces the other way
     * @return array{array{float, float, float}, array{float, float, float}, array{float, float, float}} At length 1
     */
    private function normalsOf(Part $part, int $n, array $corners, bool $zUp, bool $behind): array
    {
        if ($part->normals === null) {
            $face = $this->normalOf($corners);

            return [$face, $face, $face];
        }
        /** @var array<int, float> $v */
        $v = unpack('g9', $part->normals, $n * Part::TRIANGLE_SIZE);
        $sign = $behind ? -1.0 : 1.0;

        return $zUp
            ? [
                self::unit([$sign * $v[1], $sign * $v[3], -$sign * $v[2]]),
                self::unit([$sign * $v[4], $sign * $v[6], -$sign * $v[5]]),
                self::unit([$sign * $v[7], $sign * $v[9], -$sign * $v[8]]),
            ]
            : [
                self::unit([$sign * $v[1], $sign * $v[2], $sign * $v[3]]),
                self::unit([$sign * $v[4], $sign * $v[5], $sign * $v[6]]),
                self::unit([$sign * $v[7], $sign * $v[8], $sign * $v[9]]),
            ];
    }

    /**
     * @return array{array{float, float, float}, array{float, float, float}, array{float, float, float}}
     */
    private function colorsOf(Part $part, int $n): array
    {
        if ($part->colors === null) {
            return [[1.0, 1.0, 1.0], [1.0, 1.0, 1.0], [1.0, 1.0, 1.0]];
        }
        /** @var array<int, float> $v */
        $v = unpack('g9', $part->colors, $n * Part::TRIANGLE_SIZE);

        return [[$v[1], $v[2], $v[3]], [$v[4], $v[5], $v[6]], [$v[7], $v[8], $v[9]]];
    }

    /**
     * How the normal, the place and the colour run across the picture of a triangle that
     * blending its corners' shades won't do for: they face apart, or it is of a metal, whose
     * shade isn't in step with its colour or what it reflects.
     *
     * @param array{array{float, float, float}, array{float, float, float}, array{float, float, float}} $corners
     * @param array{float, float, float, float, float, float, float, float, float} $seen Each
     *   corner's x and y in the picture and one over its distance
     * @return ?list<array{float, float, float}> Nine values over the distance, each at the
     *   picture's corner and its steps across and down; null when blending will do
     */
    private function bend(Part $part, int $n, array $corners, array $seen, float $area, bool $zUp): ?array
    {
        $normals = $this->normalsOf($part, $n, $corners, $zUp, $area > 0);
        if (($part->surface->metalness === 0.0 || ($part->colors === null && $part->surface->metalness <= self::METAL_ABOVE))
            && min(self::dot($normals[0], $normals[1]), self::dot($normals[1], $normals[2]), self::dot($normals[2], $normals[0])) > self::BENT) {
            return null;
        }
        $colors = $this->colorsOf($part, $n);
        [$ax, $ay, $aw, $bx, $by, $bw, $cx, $cy, $cw] = $seen;
        $bend = [];
        foreach ([$normals, $corners, $colors] as $values) {
            foreach ([0, 1, 2] as $axis) {
                $a = $values[0][$axis] * $aw;
                $toB = $values[1][$axis] * $bw - $a;
                $toC = $values[2][$axis] * $cw - $a;
                $across = ($toB * ($cy - $ay) - $toC * ($by - $ay)) / $area;
                $down = ($toC * ($bx - $ax) - $toB * ($cx - $ax)) / $area;
                $bend[] = [$a + (0.5 - $ax) * $across + (0.5 - $ay) * $down, $across, $down];
            }
        }

        return $bend;
    }

    /**
     * @param list<array{float, float, float}> $bend
     * @param float $w One over the distance at the row's first sample, and its step
     * @param array<int, float> $depth
     * @param array<int, int> $samples
     */
    private function drawBentRow(Surface $surface, array $bend, int $y, int $left, int $right, float $w, float $stepX, array &$depth, array &$samples): void
    {
        $shown = $this->shown;
        $row = $y * self::SIZE * self::SAMPLES;
        $light = $this->shadeWithin($surface, $bend, $left, $y, $w);
        for ($x = $left; $x < $right; $x = $next) {
            $next = min($right, $x + self::SHADED_EVERY);
            // The last sample at most, as past the edge the normal may be anything
            $last = min($right - 1, $next);
            $ahead = $last === $x ? $light : $this->shadeWithin($surface, $bend, $last, $y, $w + ($last - $x) * $stepX);
            $steps = max(1, $last - $x);
            [$r, $g, $b] = $light;
            $stepR = ($ahead[0] - $r) / $steps;
            $stepG = ($ahead[1] - $g) / $steps;
            $stepB = ($ahead[2] - $b) / $steps;
            for ($place = $row + $x, $end = $row + $next; $place < $end; $place++, $w += $stepX, $r += $stepR, $g += $stepG, $b += $stepB) {
                if ($w > $depth[$place]) {
                    $depth[$place] = $w;
                    // Adding up the steps may end a hair below 0
                    $samples[$place] = ($shown[max(0, (int) $r)] << 16) | ($shown[max(0, (int) $g)] << 8) | $shown[max(0, (int) $b)];
                }
            }
            $light = $ahead;
        }
    }

    /**
     * @param list<array{float, float, float}> $bend
     * @param float $w One over the distance there
     * @return array{float, float, float} As shade() gives it
     */
    private function shadeWithin(Surface $surface, array $bend, int $x, int $y, float $w): array
    {
        /** @var array<int, float> $v */
        $v = [];
        foreach ($bend as [$start, $across, $down]) {
            $v[] = ($start + $x * $across + $y * $down) / $w;
        }

        return $this->shade($surface, self::unit([$v[0], $v[1], $v[2]]), [$v[3], $v[4], $v[5]], [$v[6], $v[7], $v[8]]);
    }

    /**
     * The way a flat face is turned, on the side the camera sees.
     *
     * @param array{array{float, float, float}, array{float, float, float}, array{float, float, float}} $corners
     * @return array{float, float, float}
     */
    private function normalOf(array $corners): array
    {
        [$a, $b, $c] = $corners;
        $ux = $b[0] - $a[0];
        $uy = $b[1] - $a[1];
        $uz = $b[2] - $a[2];
        $vx = $c[0] - $a[0];
        $vy = $c[1] - $a[1];
        $vz = $c[2] - $a[2];
        $x = $uy * $vz - $uz * $vy;
        $y = $uz * $vx - $ux * $vz;
        $z = $ux * $vy - $uy * $vx;
        if ($x * ($this->eye[0] - $a[0]) + $y * ($this->eye[1] - $a[1]) + $z * ($this->eye[2] - $a[2]) < 0) {
            return self::unit([-$x, -$y, -$z]);
        }

        return self::unit([$x, $y, $z]);
    }

    /**
     * @param array{float, float, float} $v
     * @return array{float, float, float} At length 1, or zero
     */
    private static function unit(array $v): array
    {
        $length = sqrt($v[0] * $v[0] + $v[1] * $v[1] + $v[2] * $v[2]);

        return $length > 0 ? [$v[0] / $length, $v[1] / $length, $v[2] / $length] : [0.0, 0.0, 0.0];
    }

    /**
     * @param array{float, float, float} $u
     * @param array{float, float, float} $v
     */
    private static function dot(array $u, array $v): float
    {
        return $u[0] * $v[0] + $u[1] * $v[1] + $u[2] * $v[2];
    }

    /**
     * @param array{array{float, float, float}, array{float, float, float}, array{float, float, float}} $of
     * @return array{float, float, float}
     */
    private static function mean(array $of): array
    {
        return [
            ($of[0][0] + $of[1][0] + $of[2][0]) / 3,
            ($of[0][1] + $of[1][1] + $of[2][1]) / 3,
            ($of[0][2] + $of[1][2] + $of[2][2]) / 3,
        ];
    }

    /**
     * A point of a surface as three's materials show it under the thumbnail's lights.
     *
     * @param array{float, float, float} $normal At length 1, or zero where it isn't known
     * @param array{float, float, float} $at
     * @param array{float, float, float} $tint A colour over the surface's own
     * @param float $open How much of the light around reaches it, 0 to 1
     * @return array{float, float, float} Red, green and blue as linear light, from 0 to SHADES
     */
    private function shade(Surface $surface, array $normal, array $at, array $tint, float $open = 1.0): array
    {
        $diffuse = 0.0;
        // What a highlight is of, before the surface's colour has its say, and for a metal
        // what it gains from light that bounces more than once in its roughness
        $shine = 0.0;
        $bounced = 0.0;
        $lit = $normal[0] * self::LIGHT[0] + $normal[1] * self::LIGHT[1] + $normal[2] * self::LIGHT[2];
        if ($lit > 0) {
            $diffuse = $lit;
            $ex = $this->eye[0] - $at[0];
            $ey = $this->eye[1] - $at[1];
            $ez = $this->eye[2] - $at[2];
            $away = sqrt($ex * $ex + $ey * $ey + $ez * $ez);
            // Half-way between the light and the eye, where a highlight is
            $hx = self::LIGHT[0] + $ex / $away;
            $hy = self::LIGHT[1] + $ey / $away;
            $hz = self::LIGHT[2] + $ez / $away;
            $half = ($normal[0] * $hx + $normal[1] * $hy + $normal[2] * $hz) / sqrt($hx * $hx + $hy * $hy + $hz * $hz);
            if ($surface->phong) {
                $shininess = $surface->shininess;
                $shine = $half > 0 ? $lit * 0.25 * ($shininess / 2 + 1) * $half ** $shininess : 0.0;
            } else {
                // GGX
                $rough = max(self::MIN_ROUGHNESS, $surface->roughness);
                $towards = max(1e-4, ($normal[0] * $ex + $normal[1] * $ey + $normal[2] * $ez) / $away);
                $alpha = $rough ** 4;
                $spread = $half * $half * ($alpha - 1) + 1;
                $masked = $lit * sqrt($alpha + (1 - $alpha) * $towards * $towards) + $towards * sqrt($alpha + (1 - $alpha) * $lit * $lit);
                $shine = $lit * $alpha / ($spread * $spread) * 0.5 / $masked;
                if ($surface->metalness > 0) {
                    $bounced = 1 / self::escaping($rough, $towards) - 1;
                }
            }
        }

        $light = [0.0, 0.0, 0.0];
        $metal = $surface->metalness;
        $room = $surface->lit && $surface->mirrors > self::METAL_ABOVE ? $this->room($surface, $normal, $at, $open) : null;
        foreach ([0, 1, 2] as $channel) {
            $color = $surface->color[$channel] * $tint[$channel];
            if (!$surface->lit) {
                $shade = $color;
            } elseif ($surface->phong) {
                $shade = $color * ($diffuse + self::AMBIENT) + $shine * $surface->specular[$channel];
            } else {
                // A metal reflects in its own colour and scatters nothing
                $gloss = $surface->gloss[$channel];
                $reflects = $gloss * (1 - $metal) + $color * $metal;
                $shade = $color * (1 - $metal) * ($diffuse + self::AMBIENT * $open) * max(0.0, 1 - $gloss * self::GLOSS_TAKES)
                    + $shine * $reflects * (1 + $reflects * $bounced)
                    + $surface->emissive[$channel];
                if ($room !== null) {
                    $shade += self::reflected($room, $metal, $color, $gloss);
                }
            }
            // Nothing below black, above white or that is not a number
            $light[$channel] = $shade > 0 ? min(1.0, $shade) * self::SHADES : 0.0;
        }

        return $light;
    }

    /**
     * What the room is to a point of a metal.
     *
     * @param array{float, float, float} $normal
     * @param array{float, float, float} $at
     * @param float $open How much of it reaches the point, 0 to 1
     * @return array{float, float, float, float, float} The light it mirrors and the light it gathers,
     *   how much it reflects at once: of its colour, and whatever its colour; and the light
     *   gathered that it scatters
     */
    private function room(Surface $surface, array $normal, array $at, float $open): array
    {
        $rough = max(self::MIN_ROUGHNESS, $surface->roughness);
        $eye = self::unit([$this->eye[0] - $at[0], $this->eye[1] - $at[1], $this->eye[2] - $at[2]]);
        $towards = self::dot($normal, $eye);
        // The rougher, the more it mirrors what it faces rather than what the eye would see in it
        $facing = $rough ** 4;
        $mirrored = [0.0, 0.0, 0.0];
        foreach ([0, 1, 2] as $axis) {
            $mirrored[$axis] = (2 * $towards * $normal[$axis] - $eye[$axis]) * (1 - $facing) + $normal[$axis] * $facing;
        }
        $towards = max(0.0, min(1.0, $towards));
        $strength = self::REFLECTION_STRENGTH * $surface->mirrors;
        $always = Room::grazing($rough, $towards);
        $gathered = Room::light($normal, 1.0) * $strength;
        // A mirror shows less of what is hidden from it than a rough surface (three's computeSpecularOcclusion)
        $mirrors = $open < 1 ? max(0.0, min(1.0, ($towards + $open) ** (2 ** (-16 * $rough - 1)) - 1 + $open)) : 1.0;

        return [
            Room::light(self::unit($mirrored), $rough) * $strength * $mirrors,
            $gathered * $mirrors,
            self::escaping($rough, $towards) - $always,
            $always,
            $gathered * $open,
        ];
    }

    /**
     * What a metal shows of the room in one channel, as three's RE_IndirectSpecular_Physical has it.
     *
     * @param array{float, float, float, float, float} $room
     * @param float $gloss What it reflects straight on where it is no metal
     */
    private static function reflected(array $room, float $metal, float $color, float $gloss): float
    {
        [$mirrored, $gathered, $colored, $always, $scattered] = $room;
        $trapped = 1 - $colored - $always;
        $once = [];
        $again = [];
        foreach ([$gloss, $color] as $reflects) {
            $first = $reflects * $colored + $always;
            $mean = $reflects + (1 - $reflects) / 21;
            $once[] = $first;
            $again[] = $first * $mean / (1 - $trapped * $mean) * $trapped;
        }

        return $mirrored * ($once[0] * (1 - $metal) + $once[1] * $metal)
            + $gathered * ($again[0] * (1 - $metal) + $again[1] * $metal)
            + $scattered * $color * (1 - $metal) * (1 - $once[0] - $again[0]);
    }

    /**
     * Between the values of ESCAPES.
     */
    private static function escaping(float $rough, float $towards): float
    {
        $row = max(0, min(3, (int) ($rough * 4)));
        $column = max(0, min(7, (int) ($towards * 8)));
        $down = $rough * 4 - $row;
        $across = $towards * 8 - $column;
        $above = self::ESCAPES[$row];
        $below = self::ESCAPES[$row + 1];

        return ($above[$column] * (1 - $across) + $above[$column + 1] * $across) * (1 - $down)
            + ($below[$column] * (1 - $across) + $below[$column + 1] * $across) * $down;
    }

    /**
     * The samples averaged into a transparent PNG, written here so it needs no GD.
     *
     * @param array<int, int> $samples
     */
    private function toPng(array $samples): ?string
    {
        $width = self::SIZE * self::SAMPLES;
        $all = self::SAMPLES ** 2;
        // The channels side by side in one number, far enough apart not to run into each other
        $sums = [];
        $hits = [];
        foreach ($samples as $place => $color) {
            $pixel = intdiv(intdiv($place, $width), self::SAMPLES) * self::SIZE + intdiv($place % $width, self::SAMPLES);
            $sums[$pixel] = ($sums[$pixel] ?? 0) + ((($color & 0xFF0000) << 16) | (($color & 0xFF00) << 8) | ($color & 0xFF));
            $hits[$pixel] = ($hits[$pixel] ?? 0) + 1;
        }

        $rows = '';
        for ($y = 0, $pixel = 0; $y < self::SIZE; $y++) {
            // Each row begins with its filter: 0, none
            $rows .= "\0";
            for ($x = 0; $x < self::SIZE; $x++, $pixel++) {
                $hit = $hits[$pixel] ?? 0;
                if ($hit === 0) {
                    $rows .= "\0\0\0\0";
                    continue;
                }
                $sum = $sums[$pixel];
                $rows .= chr(intdiv($sum >> 32, $hit)) . chr(intdiv(($sum >> 16) & 0xFFFF, $hit)) . chr(intdiv($sum & 0xFFFF, $hit)) . chr(intdiv($hit * 255, $all));
            }
        }
        $data = gzcompress($rows, 6);
        if ($data === false) {
            return null;
        }
        $chunk = static fn (string $type, string $bytes): string => pack('N', strlen($bytes)) . $type . $bytes . pack('N', crc32($type . $bytes));

        // 8 bits a channel, colour with alpha
        return "\x89PNG\r\n\x1A\n"
            . $chunk('IHDR', pack('NNCCCCC', self::SIZE, self::SIZE, 8, 6, 0, 0, 0))
            . $chunk('IDAT', $data)
            . $chunk('IEND', '');
    }
}

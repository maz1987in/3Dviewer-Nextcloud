<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Service\Exception\InvalidNoteException;

/**
 * The shape of a stored note, checked before anything reaches the database.
 *
 * Unknown keys are refused rather than ignored: a field that is silently dropped today is
 * a field some client starts depending on tomorrow.
 */
final class NotePayload
{
    /**
     * An angle is a type of its own rather than a measurement with a third point: a viewer
     * that predates angles skips a type it does not know, where it would have drawn a
     * three-point measurement as a distance between the first two. A diameter is one for the
     * same reason: three points on its circle, the first two opposite each other.
     */
    public const TYPES = ['annotation', 'measurement', 'angle', 'diameter'];

    public const MAX_TEXT_CHARS = 2000;

    /**
     * Set above what MAX_TEXT_CHARS can need — 2,000 four-byte characters, or 2,000
     * characters that each escape to two — so the byte cap never rejects a note the
     * character cap allows.
     */
    public const MAX_BYTES = 10240;

    private const ENCODE_FLAGS = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

    /**
     * @param bool $allowScene only the legacy migration writes scene-space points
     * @return array<string, mixed> the normalized payload
     * @throws InvalidNoteException
     */
    public static function validate(string $type, mixed $payload, bool $allowScene = false): array
    {
        if (!in_array($type, self::TYPES, true)) {
            throw new InvalidNoteException('Unknown note type');
        }
        if (!is_array($payload)) {
            throw new InvalidNoteException('Payload must be an object');
        }
        if ($payload !== [] && array_is_list($payload)) {
            throw new InvalidNoteException('Payload must be an object');
        }

        $space = $payload['space'] ?? null;
        if (!in_array($space, $allowScene ? ['model', 'scene'] : ['model'], true)) {
            throw new InvalidNoteException('Invalid coordinate space');
        }

        if ($type === 'annotation') {
            self::onlyKeys($payload, ['space', 'point', 'text']);
            $text = $payload['text'] ?? null;
            if (!is_string($text)) {
                throw new InvalidNoteException('Annotation text must be a string');
            }
            if (mb_strlen($text) > self::MAX_TEXT_CHARS) {
                throw new InvalidNoteException('Annotation text is too long');
            }
            $normalized = ['space' => $space, 'point' => self::point($payload['point'] ?? null), 'text' => $text];
        } else {
            // A distance is two points; an angle is point, corner, point; a diameter is three
            // on its circle
            $count = $type === 'measurement' ? 2 : 3;
            self::onlyKeys($payload, ['space', 'points']);
            $points = $payload['points'] ?? null;
            if (!is_array($points) || !array_is_list($points) || count($points) !== $count) {
                throw new InvalidNoteException(match ($type) {
                    'angle' => 'An angle needs exactly three points',
                    'diameter' => 'A diameter needs exactly three points',
                    default => 'A measurement needs exactly two points',
                });
            }
            $normalized = ['space' => $space, 'points' => array_map(self::point(...), $points)];
        }

        if (strlen(self::encode($normalized)) > self::MAX_BYTES) {
            throw new InvalidNoteException('Note is too large');
        }

        return $normalized;
    }

    /**
     * The text of a stored payload, or an empty string for one that has none (a measurement).
     */
    public static function textOf(?string $encoded): string
    {
        /** @psalm-suppress MixedAssignment json_decode's result is checked before it is used */
        $payload = json_decode($encoded ?? '', true);
        /** @psalm-suppress MixedAssignment checked below */
        $text = is_array($payload) ? ($payload['text'] ?? null) : null;

        return is_string($text) ? $text : '';
    }

    /**
     * The text of a reply, checked before anything reaches the database. A reply has no
     * payload — no position, no type — so this is all there is to check.
     *
     * @throws InvalidNoteException
     */
    public static function replyText(mixed $text): string
    {
        if (!is_string($text)) {
            throw new InvalidNoteException('A reply must be text');
        }
        if (trim($text) === '') {
            throw new InvalidNoteException('A reply needs some text');
        }
        if (mb_strlen($text) > self::MAX_TEXT_CHARS) {
            throw new InvalidNoteException('The reply is too long');
        }

        return $text;
    }

    /**
     * @param array<string, mixed> $normalized output of validate()
     */
    public static function encode(array $normalized): string
    {
        return json_encode($normalized, self::ENCODE_FLAGS);
    }

    /**
     * @param array<array-key, mixed> $data
     * @param list<string> $allowed
     */
    private static function onlyKeys(array $data, array $allowed): void
    {
        $extra = array_diff(array_map('strval', array_keys($data)), $allowed);
        if ($extra !== []) {
            throw new InvalidNoteException('Unknown field: ' . implode(', ', $extra));
        }
    }

    /**
     * @return array{x: float, y: float, z: float}
     */
    private static function point(mixed $point): array
    {
        if (!is_array($point)) {
            throw new InvalidNoteException('Point must be an object');
        }
        self::onlyKeys($point, ['x', 'y', 'z']);

        $out = [];
        foreach (['x', 'y', 'z'] as $axis) {
            $value = $point[$axis] ?? null;
            if (!is_int($value) && !is_float($value)) {
                throw new InvalidNoteException("Coordinate $axis must be a number");
            }
            if (!is_finite((float) $value)) {
                throw new InvalidNoteException("Coordinate $axis must be finite");
            }
            $out[$axis] = (float) $value;
        }

        return $out;
    }
}

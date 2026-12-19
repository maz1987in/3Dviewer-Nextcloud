<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

/**
 * Reads single small entries out of a ZIP through a seekable stream.
 *
 * ZipArchive wants a local file, so on external or encrypted storage it would need a copy
 * of the whole model to get at a picture of a few kilobytes. This reads the directory at
 * the end of the file and then only the entry asked for. Everything it reads was written
 * by whoever uploaded the file, so every length is checked against a limit first.
 *
 * ZIP64 and encrypted entries are not read: a model with a picture in it has neither.
 */
final class ZipEntryReader
{
    private const END_SIGNATURE = "PK\x05\x06";
    private const CENTRAL_SIGNATURE = "PK\x01\x02";
    private const LOCAL_SIGNATURE = "PK\x03\x04";

    private const END_SIZE = 22;
    private const CENTRAL_SIZE = 46;
    private const LOCAL_SIZE = 30;

    /** The end record and the longest comment that can follow it. */
    private const TAIL_BYTES = self::END_SIZE + 65535;

    private const MAX_DIRECTORY_BYTES = 4194304;

    /** @var array<string, array{method: int, compressed: int, size: int, offset: int}> */
    private array $entries = [];

    /**
     * @param resource $stream The ZIP, opened for reading
     */
    public function __construct(
        private $stream,
    ) {
        $this->readDirectory();
    }

    /**
     * @return list<string> The names of the entries; empty when it is not a ZIP
     */
    public function names(): array
    {
        // PHP turns a name that is a number into an int key
        return array_map('strval', array_keys($this->entries));
    }

    /**
     * @param int $maxBytes The largest entry to read, uncompressed
     * @return ?string The entry's contents, or null when it can't or shouldn't be read
     */
    public function read(string $name, int $maxBytes): ?string
    {
        $entry = $this->entries[$name] ?? null;
        if ($entry === null || $entry['size'] > $maxBytes || $entry['compressed'] > $maxBytes) {
            return null;
        }

        $local = $this->readAt($entry['offset'], self::LOCAL_SIZE);
        if ($local === null || !str_starts_with($local, self::LOCAL_SIGNATURE)) {
            return null;
        }
        // Its name and extra field, which may differ in length from the directory's
        $skip = self::u16((string) $local, 26) + self::u16((string) $local, 28);
        $data = $this->readAt($entry['offset'] + self::LOCAL_SIZE + $skip, $entry['compressed']);
        if ($data === null) {
            return null;
        }

        if ($entry['method'] === 0) {
            return $data;
        }
        if ($entry['method'] !== 8) {
            return null;
        }
        $inflated = @gzinflate($data, $maxBytes);

        return $inflated === false ? null : $inflated;
    }

    private function readDirectory(): void
    {
        if (fseek($this->stream, 0, SEEK_END) !== 0) {
            return;
        }
        $size = ftell($this->stream);
        if ($size === false || $size < self::END_SIZE) {
            return;
        }

        $tail = $this->readAt(max(0, $size - self::TAIL_BYTES), min($size, self::TAIL_BYTES));
        $end = $tail === null ? false : strrpos($tail, self::END_SIGNATURE);
        if ($tail === null || $end === false || strlen($tail) - $end < self::END_SIZE) {
            return;
        }

        $bytes = self::u32($tail, $end + 12);
        if ($bytes > self::MAX_DIRECTORY_BYTES) {
            return;
        }
        $directory = $this->readAt(self::u32($tail, $end + 16), $bytes);
        if ($directory === null) {
            return;
        }

        $at = 0;
        while ($at + self::CENTRAL_SIZE <= $bytes && substr($directory, $at, 4) === self::CENTRAL_SIGNATURE) {
            $nameLength = self::u16($directory, $at + 28);
            $encrypted = (self::u16($directory, $at + 8) & 1) === 1;
            if (!$encrypted) {
                $this->entries[substr($directory, $at + self::CENTRAL_SIZE, $nameLength)] = [
                    'method' => self::u16($directory, $at + 10),
                    'compressed' => self::u32($directory, $at + 20),
                    'size' => self::u32($directory, $at + 24),
                    'offset' => self::u32($directory, $at + 42),
                ];
            }
            $at += self::CENTRAL_SIZE + $nameLength + self::u16($directory, $at + 30) + self::u16($directory, $at + 32);
        }
    }

    /**
     * @return ?string Exactly $length bytes from $offset, or null when they aren't there
     */
    private function readAt(int $offset, int $length): ?string
    {
        if ($length === 0) {
            return '';
        }
        if (fseek($this->stream, $offset) !== 0) {
            return null;
        }
        $data = stream_get_contents($this->stream, $length);

        return $data === false || strlen($data) !== $length ? null : $data;
    }

    private static function u16(string $data, int $at): int
    {
        return ord($data[$at]) | (ord($data[$at + 1]) << 8);
    }

    private static function u32(string $data, int $at): int
    {
        return self::u16($data, $at) | (self::u16($data, $at + 2) << 16);
    }
}

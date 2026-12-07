<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

/**
 * Texture declarations from the two binary model formats.
 *
 * OBJ, glTF, COLLADA and X3D all name their textures in readable text, so a public
 * client can parse them and ask for each by name. FBX and 3DS keep theirs in binary
 * structures — which is why they were the last two formats rendering untextured on a
 * share, with nothing for the dependency route to authorise against.
 *
 * Both formats are walked structurally rather than searched for their marker bytes. A
 * model's mesh data is supplied by whoever uploaded it, and `RelativeFilename` occurring
 * inside a vertex array is not a declaration — treating it as one would let a crafted
 * model name any file beside it. Walking also keeps a large mesh cheap: property lists
 * and geometry chunks are stepped over by their declared length, never read.
 */
final class BinaryModelScanner
{
    /**
     * How many textures one model may declare.
     *
     * A crafted document can hold hundreds of thousands of declarations, and each one
     * costs work on a route that has no rate limit. Real exporters emit a handful.
     */
    public const MAX_TEXTURES = 64;

    /**
     * Unconditional bound on the walk.
     *
     * The per-record checks below reject the shapes that would stall a cursor, but they
     * are checks on values the document supplies. This does not depend on getting every
     * one of them right.
     */
    private const MAX_NODES = 50000;

    private const MAX_DEPTH = 16;

    private const FBX_MAGIC = 'Kaydara FBX Binary';

    /** 21-byte magic, the 0x1A 0x00 pair, then a 4-byte version. */
    private const FBX_HEADER_BYTES = 27;

    private const FBX_VERSION_OFFSET = 23;

    /** FBX 7.5 widened the three node-record length fields from 32 to 64 bits. */
    private const FBX_WIDE_VERSION = 7500;

    /** `RelativeFilename: "textures/wood.png"` in an ASCII document. */
    private const FBX_ASCII_RELATIVE = '/^[^\S\r\n]*RelativeFilename\s*:\s*"([^"]*)"/m';

    /** The opening line of an ASCII `Video` node. */
    private const FBX_ASCII_VIDEO_OPEN = '/^[^\S\r\n]*Video\s*:[^{]*\{\s*$/';

    /** A `RelativeFilename` line on its own, for reading one inside a `Video` node. */
    private const FBX_ASCII_RELATIVE_LINE = '/^[^\S\r\n]*RelativeFilename\s*:\s*"([^"]*)"/';

    /** A `Filename` line on its own: a `Video` node's other name for its image. */
    private const FBX_ASCII_FILENAME_LINE = '/^[^\S\r\n]*Filename\s*:\s*"([^"]*)"/';

    private const THREE_DS_MAIN = 0x4d4d;

    private const USD_CRATE_MAGIC = 'PXR-USDC';

    /** Magic, version and the table of contents' offset: the start of a crate's 88-byte bootstrap. */
    private const USD_BOOTSTRAP_BYTES = 24;

    /** A crate has six or seven sections; a table claiming more is not one OpenUSD wrote. */
    private const USD_MAX_SECTIONS = 32;

    /**
     * How long a crate's token table may be once decompressed. Every name, attribute and
     * asset path of the stage is one token, so a stage of thousands of prims holds a few
     * hundred kilobytes; the bound keeps a crafted size from being decompressed.
     */
    private const USD_MAX_TOKEN_BYTES = 4 * 1024 * 1024;

    /** The images three's package reader keeps and the server serves; mirrors COMPANION in src/loaders/usdCompanions.js. */
    private const USD_IMAGE = '/\.(?:png|jpe?g)$/i';

    private const THREE_DS_MAPNAME = 0xa300;

    /**
     * Chunks worth descending into: the file root, the editor block, a material, and the
     * texture slots a material can carry. Everything else — meshes, keyframes — is
     * stepped over whole, so bytes inside it are never read as chunks.
     */
    private const THREE_DS_CONTAINERS = [
        0x4d4d, // M3DMAGIC
        0x3d3d, // MDATA
        0xafff, // MAT_ENTRY
        0xa200, // MAT_TEXMAP
        0xa204, // MAT_SPECMAP
        0xa210, // MAT_OPACMAP
        0xa220, // MAT_REFLMAP
        0xa230, // MAT_BUMPMAP
        0xa33a, // MAT_TEX2MAP
        0xa33c, // MAT_SHINMAP
        0xa33e, // MAT_SELFIMAP
    ];

    /** An ASCII FBX declares its textures in the header; the rest is vertex text. */
    private const ASCII_SCAN_BYTES = 4 * 1024 * 1024;

    /** Only reached when the storage hands back a stream that cannot seek. */
    private const UNSEEKABLE_SCAN_BYTES = 16 * 1024 * 1024;

    /** @var resource */
    private $handle;

    private bool $seekable;

    /** Holds the model only when the stream cannot seek; empty otherwise. */
    private string $buffer = '';

    private int $size;

    private int $budget = self::MAX_NODES;

    /** @var list<string> */
    private array $found = [];

    /**
     * Seeking is what keeps this cheap — a 200 MB mesh costs a few hundred small reads
     * rather than 200 MB through memory, on a route that reparses per dependency
     * request. Object storage can hand back a stream that will not seek, so that case
     * falls back to a bounded read; declarations past the bound are simply not served.
     *
     * @param resource $handle
     */
    private function __construct($handle)
    {
        $this->handle = $handle;

        $meta = stream_get_meta_data($handle);
        $this->seekable = ($meta['seekable'] ?? false) === true && fseek($handle, 0, SEEK_END) === 0;

        if ($this->seekable) {
            $end = ftell($handle);
            $this->size = $end === false ? 0 : $end;

            return;
        }

        $buffer = stream_get_contents($handle, self::UNSEEKABLE_SCAN_BYTES);
        $this->buffer = $buffer === false ? '' : $buffer;
        $this->size = strlen($this->buffer);
    }

    /**
     * Texture paths an FBX declares, in document order.
     *
     * `RelativeFilename` names the file. three's FBXLoader asks for a `Video` node's
     * `RelativeFilename || Filename`, so where a video's `RelativeFilename` is empty or
     * missing, its `Filename` is read instead. An absolute name falls back to its bare
     * file name downstream, in ModelDependencyResolver::normalise(). A `Texture` node's
     * `FileName` is never asked for, so it authorises nothing. Mirrors
     * parseFbxTextures() in src/loaders/binaryModelDependencies.js.
     *
     * @param resource $handle
     *
     * @return list<string>
     */
    public static function fbxTexturePaths($handle): array
    {
        return (new self($handle))->scanFbx();
    }

    /**
     * Texture paths a 3DS declares, in document order.
     *
     * @param resource $handle
     *
     * @return list<string>
     */
    public static function threeDsTexturePaths($handle): array
    {
        return (new self($handle))->scanThreeDs();
    }

    /**
     * The image paths a binary USD layer (a crate) names, in token order.
     *
     * A crate keeps every name, token and asset path of the stage once, in its TOKENS
     * section, which crates since 0.4.0 compress with LZ4 (OpenUSD's TfFastCompression).
     * An asset value refers to its token, so the table holds every texture the layer names;
     * the paths ending in an image extension are taken, as the viewer's own reader takes
     * them (src/loaders/usdCompanions.js), whichever field holds them. The section is
     * found through the table of contents at the end of the file, so a large crate costs
     * three small reads and the table itself.
     *
     * @param resource $handle
     *
     * @return list<string>
     */
    public static function usdTexturePaths($handle): array
    {
        return (new self($handle))->scanUsdCrate();
    }

    /** @return list<string> */
    private function scanUsdCrate(): array
    {
        $tokens = $this->readUsdTokens();
        if ($tokens === null) {
            return [];
        }
        foreach (explode("\0", $tokens) as $token) {
            if (count($this->found) >= self::MAX_TEXTURES) {
                break;
            }
            // The viewer trims a value before reading it as a path
            if (preg_match(self::USD_IMAGE, trim($token, " \t\n\r\v\f")) === 1) {
                $this->found[] = $token;
            }
        }

        return $this->found;
    }

    /** The crate's TOKENS section, decompressed: the tokens, each ended by a NUL; null when it is not one. */
    private function readUsdTokens(): ?string
    {
        $bootstrap = $this->read(0, self::USD_BOOTSTRAP_BYTES);
        if (strlen($bootstrap) < self::USD_BOOTSTRAP_BYTES || !str_starts_with($bootstrap, self::USD_CRATE_MAGIC)) {
            return null;
        }
        $compressed = !(ord($bootstrap[8]) === 0 && ord($bootstrap[9]) < 4);
        $toc = self::uint64(substr($bootstrap, 16, 8));
        if ($toc === null || $toc > $this->size) {
            return null;
        }
        $count = self::uint64($this->read($toc, 8));
        if ($count === null || $count > self::USD_MAX_SECTIONS) {
            return null;
        }

        // The last TOKENS entry, as three's reader keeps the last section of each name
        $entries = $this->read($toc + 8, $count * 32);
        $tokens = null;
        for ($i = 0; $i + 32 <= strlen($entries); $i += 32) {
            if (rtrim(substr($entries, $i, 16), "\0") === 'TOKENS') {
                $tokens = $i;
            }
        }
        if ($tokens === null) {
            return null;
        }
        $start = self::uint64(substr($entries, $tokens + 16, 8));
        $length = self::uint64(substr($entries, $tokens + 24, 8));
        if ($start === null || $length === null || $length > $this->size - $start) {
            return null;
        }

        return $compressed ? $this->compressedUsdTokens($start, $length) : $this->plainUsdTokens($start, $length);
    }

    /** Before 0.4.0: the count, the length, then the tokens as they are. */
    private function plainUsdTokens(int $start, int $length): ?string
    {
        $bytes = self::uint64($this->read($start + 8, 8));
        if ($bytes === null || $bytes > $length - 16 || $bytes > self::USD_MAX_TOKEN_BYTES) {
            return null;
        }

        return $this->read($start + 16, $bytes);
    }

    /**
     * Since 0.4.0: the count, the decompressed and compressed lengths, then the LZ4 data.
     *
     * The compressed length is bounded by what its output could need before anything is
     * read: an LZ4 block is at most its output, a 255th of it and a few bytes more (LZ4's
     * own LZ4_COMPRESSBOUND), plus TfFastCompression's leading byte. Bounded only by the
     * file, a crafted crate had every request read the whole model into memory.
     */
    private function compressedUsdTokens(int $start, int $length): ?string
    {
        $sizes = $this->read($start + 8, 16);
        $plain = self::uint64(substr($sizes, 0, 8));
        $packed = self::uint64(substr($sizes, 8, 8));
        if ($plain === null || $packed === null || $plain > self::USD_MAX_TOKEN_BYTES
            || $packed < 1 || $packed > $length - 24 || $packed > $plain + intdiv($plain, 255) + 16 + 1) {
            return null;
        }
        $data = $this->read($start + 24, $packed);
        // TfFastCompression: a leading 0 is one LZ4 block; more chunks only past 2 GB
        if (strlen($data) !== $packed || $data[0] !== "\0") {
            return null;
        }

        return self::lz4Block($data, 1, $plain);
    }

    /**
     * Decompress one LZ4 block (the block format, no frame), to at most $limit bytes.
     *
     * Every length is checked against what is left of the input and of the limit before
     * it is used, so a crafted block ends in null rather than a read out of bounds or an
     * output past the limit. A match that overlaps what it copies (an offset shorter than
     * its length) repeats the bytes it starts on, as LZ4 defines it.
     */
    private static function lz4Block(string $input, int $at, int $limit): ?string
    {
        $output = '';
        $end = strlen($input);
        while ($at < $end) {
            $token = ord($input[$at++]);
            $literals = self::lz4Length($input, $at, $token >> 4);
            if ($literals === null || $literals > $end - $at || strlen($output) + $literals > $limit) {
                return null;
            }
            $output .= substr($input, $at, $literals);
            $at += $literals;
            if ($at >= $end) {
                break;
            }
            if ($end - $at < 2) {
                return null;
            }
            $offset = ord($input[$at]) | (ord($input[$at + 1]) << 8);
            $at += 2;
            $match = self::lz4Length($input, $at, $token & 0x0f);
            if ($match === null) {
                return null;
            }
            $match += 4;
            $written = strlen($output);
            if ($offset === 0 || $offset > $written || $written + $match > $limit) {
                return null;
            }
            $from = substr($output, $written - $offset, min($offset, $match));
            $output .= $match <= $offset ? $from : substr(str_repeat($from, intdiv($match, $offset) + 1), 0, $match);
        }

        return $output;
    }

    /** A literal or match length: the nibble, and while it is 15, each byte after it added on. */
    private static function lz4Length(string $input, int &$at, int $nibble): ?int
    {
        $length = $nibble;
        if ($nibble === 15) {
            $end = strlen($input);
            do {
                if ($at >= $end) {
                    return null;
                }
                $byte = ord($input[$at++]);
                $length += $byte;
            } while ($byte === 255);
        }

        return $length;
    }

    /** A little-endian unsigned 64-bit value, or null when it is short or does not fit a PHP int. */
    private static function uint64(string $bytes): ?int
    {
        if (strlen($bytes) !== 8) {
            return null;
        }
        /** @var array{1: int} $value */
        $value = unpack('P', $bytes);

        return $value[1] >= 0 ? $value[1] : null;
    }

    /** @return list<string> */
    private function scanFbx(): array
    {
        if ($this->size < self::FBX_HEADER_BYTES) {
            return $this->scanAsciiFbx();
        }

        $header = $this->read(0, self::FBX_HEADER_BYTES);
        if (substr($header, 0, strlen(self::FBX_MAGIC)) !== self::FBX_MAGIC) {
            return $this->scanAsciiFbx();
        }

        $version = unpack('V', substr($header, self::FBX_VERSION_OFFSET, 4));
        $wide = is_array($version) && (int) $version[1] >= self::FBX_WIDE_VERSION;

        $this->readFbxNodeList(self::FBX_HEADER_BYTES, $this->size, $wide, 0);

        return $this->found;
    }

    /** @return list<string> */
    private function scanAsciiFbx(): array
    {
        $text = $this->read(0, min($this->size, self::ASCII_SCAN_BYTES));

        /** @var array<int, array<int, string>> $matches */
        $matches = [];
        $relative = preg_match_all(self::FBX_ASCII_RELATIVE, $text, $matches) > 0 ? $matches[1] : [];

        return array_slice([...$relative, ...self::asciiVideoFilenames($text)], 0, self::MAX_TEXTURES);
    }

    /**
     * The `Filename` of each ASCII `Video` node whose `RelativeFilename` is empty or
     * missing: the name three's FBXLoader asks for then. One pass over the lines, the
     * node's extent followed by its braces, which inside a quoted name are not structure.
     *
     * @return list<string>
     */
    private static function asciiVideoFilenames(string $text): array
    {
        if (!str_contains($text, 'Video') || !str_contains($text, 'Filename')) {
            return [];
        }

        $names = [];
        // Nesting below the Video node's opening line; 0 while outside one.
        $depth = 0;
        $relative = null;
        $filename = null;
        foreach (preg_split('/\r\n|\r|\n/', $text) ?: [] as $line) {
            if ($depth === 0) {
                if (preg_match(self::FBX_ASCII_VIDEO_OPEN, $line) === 1) {
                    $depth = 1;
                    $relative = null;
                    $filename = null;
                }
                continue;
            }

            // Only the Video node's own properties; Properties70 and the like sit deeper.
            if ($depth === 1) {
                if (preg_match(self::FBX_ASCII_RELATIVE_LINE, $line, $match) === 1) {
                    $relative = $match[1];
                }
                if (preg_match(self::FBX_ASCII_FILENAME_LINE, $line, $match) === 1) {
                    $filename = $match[1];
                }
            }

            $bare = preg_replace('/"[^"]*"/', '', $line) ?? $line;
            $depth += substr_count($bare, '{') - substr_count($bare, '}');
            if ($depth <= 0) {
                if (($relative === null || $relative === '') && $filename !== null && $filename !== '') {
                    $names[] = $filename;
                }
                $depth = 0;
            }
        }

        return $names;
    }

    /** @return list<string> */
    private function scanThreeDs(): array
    {
        if ($this->size < 6) {
            return [];
        }

        $magic = unpack('v', $this->read(0, 2));
        if (!is_array($magic) || (int) $magic[1] !== self::THREE_DS_MAIN) {
            return [];
        }

        $this->read3dsChunks(0, $this->size, 0);

        return $this->found;
    }

    private function read(int $offset, int $length): string
    {
        if ($length <= 0 || $offset < 0) {
            return '';
        }

        if (!$this->seekable) {
            return substr($this->buffer, $offset, $length);
        }

        if (fseek($this->handle, $offset) !== 0) {
            return '';
        }
        $data = fread($this->handle, $length);

        return $data === false ? '' : $data;
    }

    private function exhausted(): bool
    {
        return $this->budget < 1 || count($this->found) >= self::MAX_TEXTURES;
    }

    /**
     * Walk a run of sibling node records.
     */
    private function readFbxNodeList(int $start, int $end, bool $wide, int $depth): void
    {
        if ($depth > self::MAX_DEPTH) {
            return;
        }

        $fieldSize = $wide ? 8 : 4;
        $headerSize = $fieldSize * 3 + 1;
        $format = $wide ? 'Pend/Pcount/Pbytes' : 'Vend/Vcount/Vbytes';
        $cursor = $start;

        while ($cursor + $headerSize <= $end && !$this->exhausted()) {
            $this->budget--;

            $header = $this->read($cursor, $headerSize);
            if (strlen($header) < $headerSize) {
                return;
            }

            $fields = unpack($format, substr($header, 0, $fieldSize * 3));
            if (!is_array($fields)) {
                return;
            }
            $endOffset = (int) $fields['end'];
            $propertyCount = (int) $fields['count'];
            $propertyBytes = (int) $fields['bytes'];
            $nameLength = ord($header[$fieldSize * 3]);

            // A record of all zeroes terminates the list.
            if ($endOffset === 0) {
                return;
            }
            // Anything that would not advance the cursor, or reaches past this run, is
            // malformed — stop rather than resynchronise onto whatever follows.
            if ($endOffset <= $cursor || $endOffset > $end) {
                return;
            }

            $nameStart = $cursor + $headerSize;
            $nameEnd = $nameStart + $nameLength;
            if ($nameEnd > $end) {
                return;
            }

            $name = $this->read($nameStart, $nameLength);
            $propertiesEnd = $nameEnd + $propertyBytes;

            if ($name === 'RelativeFilename' && $propertyCount > 0 && $propertiesEnd <= $end) {
                $value = $this->readFbxStringProperty($nameEnd, $propertiesEnd);
                if ($value !== null) {
                    $this->found[] = $value;
                }
            } elseif ($name === 'Video' && $propertiesEnd < $endOffset) {
                $this->readFbxVideo($propertiesEnd, $endOffset, $wide, $depth + 1);
            } elseif ($propertiesEnd < $endOffset) {
                // Stepping over the property list is what keeps a large mesh cheap.
                $this->readFbxNodeList($propertiesEnd, $endOffset, $wide, $depth + 1);
            }

            $cursor = $endOffset;
        }
    }

    /**
     * A `Video` node's children. Its `RelativeFilename` is declared as anywhere else; where
     * that is empty or missing, its `Filename` is, the name three's FBXLoader then asks
     * for. Other children are walked as any node's are.
     */
    private function readFbxVideo(int $start, int $end, bool $wide, int $depth): void
    {
        if ($depth > self::MAX_DEPTH) {
            return;
        }

        $fieldSize = $wide ? 8 : 4;
        $headerSize = $fieldSize * 3 + 1;
        $format = $wide ? 'Pend/Pcount/Pbytes' : 'Vend/Vcount/Vbytes';
        $cursor = $start;
        $relative = null;
        $filename = null;

        while ($cursor + $headerSize <= $end && !$this->exhausted()) {
            $this->budget--;

            $header = $this->read($cursor, $headerSize);
            if (strlen($header) < $headerSize) {
                break;
            }
            $fields = unpack($format, substr($header, 0, $fieldSize * 3));
            if (!is_array($fields)) {
                break;
            }
            $endOffset = (int) $fields['end'];
            $propertyCount = (int) $fields['count'];
            $propertyBytes = (int) $fields['bytes'];
            $nameLength = ord($header[$fieldSize * 3]);
            if ($endOffset === 0 || $endOffset <= $cursor || $endOffset > $end) {
                break;
            }
            $nameEnd = $cursor + $headerSize + $nameLength;
            if ($nameEnd > $end) {
                break;
            }
            $name = $this->read($cursor + $headerSize, $nameLength);
            $propertiesEnd = $nameEnd + $propertyBytes;

            if ($name === 'RelativeFilename' && $propertyCount > 0 && $propertiesEnd <= $end) {
                // readFbxStringProperty() reads an empty string as none
                $relative = $this->readFbxStringProperty($nameEnd, $propertiesEnd) ?? $relative;
            } elseif ($name === 'Filename' && $propertyCount > 0 && $propertiesEnd <= $end) {
                $filename = $this->readFbxStringProperty($nameEnd, $propertiesEnd) ?? $filename;
            } elseif ($propertiesEnd < $endOffset) {
                $this->readFbxNodeList($propertiesEnd, $endOffset, $wide, $depth + 1);
            }

            $cursor = $endOffset;
        }

        $chosen = $relative ?? $filename;
        if ($chosen !== null && count($this->found) < self::MAX_TEXTURES) {
            $this->found[] = $chosen;
        }
    }

    /**
     * The value of a node's first property, when that property is a string.
     */
    private function readFbxStringProperty(int $start, int $end): ?string
    {
        // 'S' — a 4-byte length then the bytes. Every other type tag is a number or an
        // array, neither of which names a file.
        if ($start + 5 > $end) {
            return null;
        }

        $head = $this->read($start, 5);
        if (strlen($head) < 5 || $head[0] !== 'S') {
            return null;
        }

        $parsed = unpack('V', substr($head, 1, 4));
        $length = is_array($parsed) ? (int) $parsed[1] : 0;
        if ($length < 1 || $start + 5 + $length > $end) {
            return null;
        }

        return $this->read($start + 5, $length);
    }

    private function read3dsChunks(int $start, int $end, int $depth): void
    {
        if ($depth > self::MAX_DEPTH) {
            return;
        }

        $cursor = $start;

        while ($cursor + 6 <= $end && !$this->exhausted()) {
            $this->budget--;

            $header = $this->read($cursor, 6);
            if (strlen($header) < 6) {
                return;
            }

            $fields = unpack('vid/Vlength', $header);
            if (!is_array($fields)) {
                return;
            }
            $id = (int) $fields['id'];
            $length = (int) $fields['length'];

            // A chunk shorter than its own header advances the cursor by nothing; one
            // running past the end is truncated. Either way the structure ends here.
            if ($length < 6 || $cursor + $length > $end) {
                return;
            }

            if ($id === self::THREE_DS_MAPNAME) {
                $this->found[] = self::readCString($this->read($cursor + 6, $length - 6));
            } elseif (in_array($id, self::THREE_DS_CONTAINERS, true)) {
                $this->read3dsChunks($cursor + 6, $cursor + $length, $depth + 1);
            }

            $cursor += $length;
        }
    }

    private static function readCString(string $raw): string
    {
        $stop = strpos($raw, chr(0));

        return $stop === false ? $raw : substr($raw, 0, $stop);
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Service;

use OCA\ThreeDViewer\Db\Alignment;
use OCA\ThreeDViewer\Db\AlignmentMapper;
use OCA\ThreeDViewer\Service\Exception\InvalidFileSettingException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception;

/**
 * Align's fits, saved per pair: a model and another file or one of its versions. Callers
 * check the rights to both (NoteAccess); this checks the values.
 *
 * @psalm-type SavedFit = array{matrix: list<float>, medianMm: float, openScale: float, updatedBy: string, updatedAt: int}
 */
class AlignmentService
{
    /** Fits a model keeps; one more is refused, so a client cannot fill the table. */
    public const MAX_PER_MODEL = 100;

    /** No real fit moves a model a million kilometres, in millimetres. */
    private const LARGEST_VALUE = 1e9;

    /** @psalm-suppress PossiblyUnusedMethod Constructed by the DI container */
    public function __construct(
        private readonly AlignmentMapper $mapper,
        private readonly ITimeFactory $time,
    ) {
    }

    /**
     * What was fitted to a model: another file (`file-<fileId>`) or one of the model's own
     * versions (`version-<versionId>`, its timestamp).
     *
     * @return array{0: 'file'|'version', 1: int}
     * @throws InvalidFileSettingException for anything else
     */
    public static function checkedWith(mixed $with): array
    {
        if (!is_string($with) || preg_match('/^(file|version)-([1-9][0-9]{0,17})$/', $with, $match) !== 1) {
            throw new InvalidFileSettingException('Unknown pair');
        }
        /** @var 'file'|'version' $kind */
        $kind = $match[1];

        return [$kind, (int) $match[2]];
    }

    /**
     * The fit saved for the pair, unless it was found for other contents of the files.
     *
     * @param string $contentTag The files' contents now (see the controller)
     * @return SavedFit|null
     */
    public function find(int $fileId, string $with, string $contentTag): ?array
    {
        $alignment = $this->mapper->findPair($fileId, $with);

        return $alignment === null || !hash_equals($alignment->getContentTag(), $contentTag) ? null : self::fit($alignment);
    }

    /**
     * Save a fit for the pair, replacing one saved before.
     *
     * @return SavedFit
     * @param mixed $openScale Millimetres in one unit of the model's root
     * @param string $contentTag The files' contents the fit was found for
     * @throws InvalidFileSettingException for a matrix that is not sixteen finite numbers, a
     *                                     median that is not a size, a scale that is not one, or
     *                                     a model with too many fits
     * @throws Exception for a database failure other than a concurrent first save
     */
    public function save(int $fileId, string $with, mixed $matrix, mixed $medianMm, mixed $openScale, string $contentTag, string $uid): array
    {
        $json = self::checkedMatrix($matrix);
        if (!is_int($medianMm) && !is_float($medianMm) || !is_finite((float) $medianMm) || $medianMm < 0) {
            throw new InvalidFileSettingException('Not a fit');
        }
        if (!is_int($openScale) && !is_float($openScale) || !is_finite((float) $openScale) || $openScale <= 0 || $openScale > self::LARGEST_VALUE) {
            throw new InvalidFileSettingException('Not a fit');
        }
        $median = (float) $medianMm;
        $fit = ['matrix' => $json, 'median' => $median, 'openScale' => (float) $openScale, 'contentTag' => $contentTag];

        $existing = $this->mapper->findPair($fileId, $with);
        if ($existing !== null) {
            return $this->write($existing, $fit, $uid, false);
        }
        if ($this->mapper->countByFile($fileId) >= self::MAX_PER_MODEL) {
            throw new InvalidFileSettingException('Too many saved alignments');
        }

        $alignment = new Alignment();
        $alignment->setFileId($fileId);
        $alignment->setWithKey($with);

        try {
            return $this->write($alignment, $fit, $uid, true);
        } catch (Exception $e) {
            // Another editor saved this pair between the read and the insert: theirs is
            // replaced, so the last save wins rather than the second failing
            $raced = $e->getReason() === Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION ? $this->mapper->findPair($fileId, $with) : null;
            if ($raced === null) {
                throw $e;
            }

            return $this->write($raced, $fit, $uid, false);
        }
    }

    public function forget(int $fileId, string $with): void
    {
        $this->mapper->deletePair($fileId, $with);
    }

    /** @throws InvalidFileSettingException */
    private static function checkedMatrix(mixed $matrix): string
    {
        if (!is_array($matrix) || !array_is_list($matrix) || count($matrix) !== 16) {
            throw new InvalidFileSettingException('Not a fit');
        }
        foreach ($matrix as $value) {
            if (!is_int($value) && !is_float($value) || !is_finite((float) $value) || abs((float) $value) > self::LARGEST_VALUE) {
                throw new InvalidFileSettingException('Not a fit');
            }
        }

        return json_encode(array_map('floatval', $matrix), JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
    }

    /**
     * @param array{matrix: string, median: float, openScale: float, contentTag: string} $fit
     * @return SavedFit
     */
    private function write(Alignment $alignment, array $fit, string $uid, bool $new): array
    {
        $alignment->setMatrix($fit['matrix']);
        $alignment->setMedianMm($fit['median']);
        $alignment->setOpenScale($fit['openScale']);
        $alignment->setContentTag($fit['contentTag']);
        $alignment->setUpdatedBy($uid);
        $alignment->setUpdatedAt($this->time->getTime());
        $saved = $new ? $this->mapper->insert($alignment) : $this->mapper->update($alignment);

        return self::fit($saved);
    }

    /** @return SavedFit */
    private static function fit(Alignment $alignment): array
    {
        /** @var list<float> $matrix */
        $matrix = array_map('floatval', (array) json_decode($alignment->getMatrix(), true));

        return [
            'matrix' => $matrix,
            'medianMm' => $alignment->getMedianMm(),
            'openScale' => $alignment->getOpenScale(),
            'updatedBy' => $alignment->getUpdatedBy(),
            'updatedAt' => $alignment->getUpdatedAt(),
        ];
    }
}

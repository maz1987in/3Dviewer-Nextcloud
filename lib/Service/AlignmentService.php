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
 * @psalm-type SavedFit = array{matrix: list<float>, medianMm: float, updatedBy: string, updatedAt: int}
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

    /** @return SavedFit|null */
    public function find(int $fileId, string $with): ?array
    {
        $alignment = $this->mapper->findPair($fileId, $with);

        return $alignment === null ? null : self::fit($alignment);
    }

    /**
     * Save a fit for the pair, replacing one saved before.
     *
     * @return SavedFit
     * @throws InvalidFileSettingException for a matrix that is not sixteen finite numbers, a
     *                                     median that is not a size, or a model with too many fits
     * @throws Exception for a database failure other than a concurrent first save
     */
    public function save(int $fileId, string $with, mixed $matrix, mixed $medianMm, string $uid): array
    {
        $json = self::checkedMatrix($matrix);
        if (!is_int($medianMm) && !is_float($medianMm) || !is_finite((float) $medianMm) || $medianMm < 0) {
            throw new InvalidFileSettingException('Not a fit');
        }
        $median = (float) $medianMm;

        $existing = $this->mapper->findPair($fileId, $with);
        if ($existing !== null) {
            return $this->write($existing, $json, $median, $uid, false);
        }
        if ($this->mapper->countByFile($fileId) >= self::MAX_PER_MODEL) {
            throw new InvalidFileSettingException('Too many saved alignments');
        }

        $alignment = new Alignment();
        $alignment->setFileId($fileId);
        $alignment->setWithKey($with);

        try {
            return $this->write($alignment, $json, $median, $uid, true);
        } catch (Exception $e) {
            // Another editor saved this pair between the read and the insert: theirs is
            // replaced, so the last save wins rather than the second failing
            $raced = $e->getReason() === Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION ? $this->mapper->findPair($fileId, $with) : null;
            if ($raced === null) {
                throw $e;
            }

            return $this->write($raced, $json, $median, $uid, false);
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

    /** @return SavedFit */
    private function write(Alignment $alignment, string $matrix, float $median, string $uid, bool $new): array
    {
        $alignment->setMatrix($matrix);
        $alignment->setMedianMm($median);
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
            'medianMm' => (float) $alignment->getMedianMm(),
            'updatedBy' => $alignment->getUpdatedBy(),
            'updatedAt' => $alignment->getUpdatedAt(),
        ];
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Db;

use OCP\AppFramework\Db\Entity;

/**
 * Align's fit of something compared to a model, saved for everyone who can open both.
 *
 * `withKey` is `file-<fileId>` or `version-<versionId>`; `matrix` is sixteen numbers as JSON,
 * column-major, from the compared model's millimetres to the model's. `openScale` is millimetres
 * in one unit of the model's root when it was saved, and `contentTag` a sha1 of the model's
 * etag and, for another file, that file's: the contents the fit was found for.
 *
 * @method int getFileId()
 * @method void setFileId(int $fileId)
 * @method string getWithKey()
 * @method void setWithKey(string $withKey)
 * @method string getMatrix()
 * @method void setMatrix(string $matrix)
 * @method float getMedianMm()
 * @method void setMedianMm(float $medianMm)
 * @method float getOpenScale()
 * @method void setOpenScale(float $openScale)
 * @method string getContentTag()
 * @method void setContentTag(string $contentTag)
 * @method string getUpdatedBy()
 * @method void setUpdatedBy(string $updatedBy)
 * @method int getUpdatedAt()
 * @method void setUpdatedAt(int $updatedAt)
 */
class Alignment extends Entity
{
    protected $fileId;
    protected $withKey;
    protected $matrix;
    protected $medianMm;
    protected $openScale;
    protected $contentTag;
    protected $updatedBy;
    protected $updatedAt;

    public function __construct()
    {
        $this->addType('fileId', 'integer');
        $this->addType('withKey', 'string');
        $this->addType('matrix', 'string');
        $this->addType('medianMm', 'float');
        $this->addType('openScale', 'float');
        $this->addType('contentTag', 'string');
        $this->addType('updatedBy', 'string');
        $this->addType('updatedAt', 'integer');
    }
}

<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Creates the table of saved alignments: a row per pair, the model (its file id) and what
 * was fitted to it (`with_key`: `file-<id>` or `version-<id>`), holding Align's matrix in
 * millimetres as JSON text, so no database rounds its sixteen numbers.
 *
 * @psalm-suppress UnusedClass Discovered by the migration runner at runtime.
 */
class Version031600Date20261207000000 extends SimpleMigrationStep
{
    /**
     * @param Closure $schemaClosure The `\Closure` returns a `ISchemaWrapper`
     * @return null|ISchemaWrapper
     */
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options)
    {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if ($schema->hasTable('threedviewer_alignments')) {
            return $schema;
        }

        $table = $schema->createTable('threedviewer_alignments');
        $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
        $table->addColumn('file_id', Types::BIGINT, ['notnull' => true]);
        $table->addColumn('with_key', Types::STRING, ['notnull' => true, 'length' => 32]);
        $table->addColumn('matrix', Types::TEXT, ['notnull' => true]);
        $table->addColumn('median_mm', Types::FLOAT, ['notnull' => true]);
        // Millimetres in one unit of the model's root when saved: a version is in the model's
        // unit, so its fit is laid again in the unit chosen since
        $table->addColumn('open_scale', Types::FLOAT, ['notnull' => true]);
        // A sha1 of the model's etag and the other file's: a fit is for those contents
        $table->addColumn('content_tag', Types::STRING, ['notnull' => true, 'length' => 40]);
        $table->addColumn('updated_by', Types::STRING, ['notnull' => true, 'length' => 64]);
        $table->addColumn('updated_at', Types::BIGINT, ['notnull' => true]);
        // Named, as the settings table's are: Nextcloud 31 and 32 refuse long default names
        $table->setPrimaryKey(['id'], 'tdv_align_pk');
        $table->addUniqueIndex(['file_id', 'with_key'], 'tdv_align_pair');

        return $schema;
    }
}

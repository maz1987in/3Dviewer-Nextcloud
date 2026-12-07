<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Migration;

use OCA\ThreeDViewer\Migration\Version031600Date20261207000000;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

/**
 * The migration that creates the table of saved alignments.
 */
class Version031600Date20261207000000Test extends TestCase
{
    /** Named as strings: both interfaces only exist from NC 35. */
    private const ITABLE = 'OCP\\DB\\Schema\\ITable';
    private const ICOLUMN = 'OCP\\DB\\Schema\\IColumn';

    /** A table double; see Version030600Date20260928000000Test for why it takes two forms. */
    private function table(): MockObject
    {
        if (interface_exists(self::ITABLE)) {
            return $this->createMock(self::ITABLE);
        }

        return $this->getMockBuilder(\stdClass::class)
            ->addMethods(['addColumn', 'setPrimaryKey', 'addUniqueIndex'])
            ->getMock();
    }

    private function column(): ?MockObject
    {
        return interface_exists(self::ICOLUMN) ? $this->createMock(self::ICOLUMN) : null;
    }

    public function testCreatesTheAlignmentsTableWithOneRowPerPair(): void
    {
        $recorded = ['columns' => [], 'unique' => [], 'primary' => []];

        $table = $this->table();
        $column = $this->column();
        $table->method('addColumn')->willReturnCallback(
            function (string $name, string $type, array $spec = []) use (&$recorded, $column) {
                $recorded['columns'][$name] = ['type' => $type, 'spec' => $spec];

                return $column;
            }
        );
        $table->method('setPrimaryKey')->willReturnCallback(
            function (array $columns, $name = false) use (&$recorded, $table) {
                $recorded['primary'] = $columns;
                $recorded['primaryName'] = $name;

                return $table;
            }
        );
        $table->method('addUniqueIndex')->willReturnCallback(
            function (array $columns, string $name) use (&$recorded, $table) {
                $recorded['unique'][$name] = $columns;

                return $table;
            }
        );

        $schema = $this->createMock(ISchemaWrapper::class);
        $schema->method('hasTable')->with('threedviewer_alignments')->willReturn(false);
        $schema->expects($this->once())->method('createTable')->with('threedviewer_alignments')->willReturn($table);

        (new Version031600Date20261207000000())->changeSchema(
            $this->createMock(IOutput::class),
            fn () => $schema,
            []
        );

        $this->assertSame(['id', 'file_id', 'with_key', 'matrix', 'median_mm', 'open_scale', 'content_tag', 'updated_by', 'updated_at'], array_keys($recorded['columns']));
        // Millimetres in one unit of the model's root when saved: a version's fit follows the
        // file's unit
        $this->assertSame(Types::FLOAT, $recorded['columns']['open_scale']['type']);
        // A sha1 of the files' etags: a fit found for other contents is not laid
        $this->assertSame(40, $recorded['columns']['content_tag']['spec']['length']);
        $this->assertSame(Types::BIGINT, $recorded['columns']['file_id']['type']);
        $this->assertSame(32, $recorded['columns']['with_key']['spec']['length']);
        // Sixteen numbers as JSON text, so no database rounds them
        $this->assertSame(Types::TEXT, $recorded['columns']['matrix']['type']);
        $this->assertSame(Types::FLOAT, $recorded['columns']['median_mm']['type']);
        $this->assertSame(64, $recorded['columns']['updated_by']['spec']['length']);
        $this->assertSame(['id'], $recorded['primary']);
        $this->assertIsString($recorded['primaryName']);
        $this->assertLessThanOrEqual(30, strlen($recorded['primaryName']));
        $this->assertSame(['file_id', 'with_key'], $recorded['unique']['tdv_align_pair']);
    }

    public function testLeavesAnExistingTableAlone(): void
    {
        $schema = $this->createMock(ISchemaWrapper::class);
        $schema->method('hasTable')->with('threedviewer_alignments')->willReturn(true);
        $schema->expects($this->never())->method('createTable');

        (new Version031600Date20261207000000())->changeSchema(
            $this->createMock(IOutput::class),
            fn () => $schema,
            []
        );
    }
}

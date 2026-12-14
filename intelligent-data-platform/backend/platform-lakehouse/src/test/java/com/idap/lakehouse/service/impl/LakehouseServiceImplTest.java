package com.idap.lakehouse.service.impl;

import com.idap.common.exception.BizException;
import com.idap.lakehouse.client.IcebergCatalogFactory;
import com.idap.lakehouse.client.IcebergDataScanner;
import com.idap.lakehouse.client.SparkSqlRunnerClient;
import com.idap.lakehouse.dto.LakehouseQueryRequest;
import com.idap.lakehouse.dto.MaintenanceRequest;
import com.idap.lakehouse.dto.MaintenanceResultVO;
import com.idap.lakehouse.dto.QueryResultVO;
import com.idap.lakehouse.dto.TableVO;
import com.idap.lakehouse.entity.DeIcebergCatalog;
import com.idap.lakehouse.entity.DeIcebergTable;
import com.idap.lakehouse.mapper.DeIcebergCatalogMapper;
import com.idap.lakehouse.mapper.DeIcebergTableMapper;
import org.apache.iceberg.PartitionSpec;
import org.apache.iceberg.Snapshot;
import org.apache.iceberg.Table;
import org.apache.iceberg.TableMetadata;
import org.apache.iceberg.TableOperations;
import org.apache.iceberg.catalog.Catalog;
import org.apache.iceberg.catalog.Namespace;
import org.apache.iceberg.catalog.TableIdentifier;
import org.apache.iceberg.exceptions.NoSuchTableException;
import org.apache.iceberg.types.Types;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 湖仓服务单元测试（Mockito：Iceberg Catalog/Table、扫描器、Spark REST 全部 mock，
 * 不依赖 PostgreSQL/MinIO/Spark）。
 * 重点：表详情 schema/partitions/snapshots 组装、查询只读约束、维护提交参数、登记校验。
 */
@ExtendWith(MockitoExtension.class)
class LakehouseServiceImplTest {

    @Mock
    private DeIcebergCatalogMapper catalogMapper;

    @Mock
    private DeIcebergTableMapper tableMapper;

    @Mock
    private IcebergCatalogFactory catalogFactory;

    @Mock
    private IcebergDataScanner dataScanner;

    @Mock
    private SparkSqlRunnerClient sparkSqlRunnerClient;

    private LakehouseServiceImpl service() {
        return new LakehouseServiceImpl(catalogMapper, tableMapper, catalogFactory,
                dataScanner, sparkSqlRunnerClient,
                "/opt/spark-jobs/sql/maintenance", 7, 3);
    }

    private DeIcebergCatalog catalog() {
        DeIcebergCatalog catalog = new DeIcebergCatalog();
        catalog.setId(1L);
        catalog.setName("default");
        catalog.setCatalogType("JDBC");
        catalog.setUri("jdbc:postgresql://postgres:5432/iceberg_catalog");
        catalog.setWarehouse("s3://warehouse/");
        catalog.setS3Endpoint("http://minio:9000");
        catalog.setStatus(1);
        return catalog;
    }

    private DeIcebergTable table() {
        DeIcebergTable table = new DeIcebergTable();
        table.setId(10L);
        table.setCatalogId(1L);
        table.setDatabaseName("dwd");
        table.setTableName("order_detail");
        table.setPrimaryKeys("order_id");
        table.setLayer("DWD");
        table.setStatus(1);
        return table;
    }

    private org.apache.iceberg.Schema icebergSchema() {
        return new org.apache.iceberg.Schema(
                Types.NestedField.required(1, "order_id", Types.LongType.get()),
                Types.NestedField.optional(2, "amount", Types.DecimalType.of(18, 2)),
                Types.NestedField.optional(3, "create_time", Types.TimestampType.withoutZone()));
    }

    @Test
    void tableDetailShouldAssembleSchemaPartitionsSnapshots() {
        when(tableMapper.selectById(10L)).thenReturn(table());
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        Catalog catalog = mock(Catalog.class);
        Table table = mock(Table.class);
        when(catalogFactory.open(any())).thenReturn(catalog);
        when(catalog.loadTable(TableIdentifier.of("dwd", "order_detail"))).thenReturn(table);
        when(table.schema()).thenReturn(icebergSchema());
        PartitionSpec spec = PartitionSpec.builderFor(icebergSchema()).day("create_time").build();
        when(table.specs()).thenReturn(Set.of(spec));
        Snapshot snapshot = mock(Snapshot.class);
        when(snapshot.snapshotId()).thenReturn(100L);
        when(snapshot.timestampMillis()).thenReturn(1790000000000L);
        when(snapshot.operation()).thenReturn(Snapshot.Operation.APPEND);
        when(snapshot.summary()).thenReturn(Map.of("total-records", "5"));
        when(table.snapshots()).thenReturn(List.of(snapshot));
        when(table.currentSnapshot()).thenReturn(snapshot);
        TableOperations ops = mock(TableOperations.class);
        TableMetadata metadata = mock(TableMetadata.class);
        when(table.ops()).thenReturn(ops);
        when(ops.current()).thenReturn(metadata);
        when(metadata.formatVersion()).thenReturn(2);
        when(table.location()).thenReturn("s3://warehouse/dwd/order_detail");
        when(dataScanner.countRecords(table)).thenReturn(5L);

        TableVO vo = service().tableDetail(10L);

        assertEquals(3, vo.getSchema().size());
        assertEquals(true, vo.getSchema().get(0).getPrimaryKey());
        assertTrue(vo.getPartitions().get(0).startsWith("days(create_time)"));
        assertEquals(100L, vo.getSnapshots().get(0).getSnapshotId());
        assertEquals("APPEND", vo.getSnapshots().get(0).getOperation());
        assertEquals(5L, vo.getRecordCount());
        assertEquals(2, vo.getFormatVersion());
    }

    @Test
    void queryShouldRejectNonSelect() {
        BizException e = assertThrows(BizException.class, () -> {
            LakehouseQueryRequest request = new LakehouseQueryRequest();
            request.setSql("UPDATE dwd.order_detail SET amount = 0");
            service().query(request);
        });
        assertEquals(40000, e.getCode());
    }

    @Test
    void queryShouldScanParsedProjection() {
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        Catalog catalog = mock(Catalog.class);
        Table table = mock(Table.class);
        when(catalogFactory.open(any())).thenReturn(catalog);
        when(catalog.loadTable(TableIdentifier.of("dwd", "order_detail"))).thenReturn(table);
        QueryResultVO result = new QueryResultVO();
        result.setColumns(List.of("order_id"));
        result.setRows(List.of(List.of(1L)));
        result.setRowCount(1);
        when(dataScanner.scan(eq(table), eq(List.of("order_id")), anyInt())).thenReturn(result);

        LakehouseQueryRequest request = new LakehouseQueryRequest();
        request.setCatalogId(1L);
        request.setSql("SELECT order_id FROM dwd.order_detail LIMIT 5");
        QueryResultVO vo = service().query(request);

        assertEquals(1, vo.getRowCount());
        verify(dataScanner).scan(eq(table), eq(List.of("order_id")), eq(5));
    }

    @Test
    void maintenanceCompactShouldSubmitSparkSqlRunnerWithVars() {
        when(tableMapper.selectById(10L)).thenReturn(table());
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        when(sparkSqlRunnerClient.submit(anyString(), any())).thenReturn("driver-2026");

        MaintenanceRequest request = new MaintenanceRequest();
        request.setAction("COMPACT");
        MaintenanceResultVO vo = service().maintenance(10L, request);

        assertEquals(true, vo.getSuccess());
        assertEquals("driver-2026", vo.getDetail());
        ArgumentCaptor<List<String>> captor = ArgumentCaptor.forClass(List.class);
        verify(sparkSqlRunnerClient).submit(anyString(), captor.capture());
        List<String> args = captor.getValue();
        // 与 data-engineering/batch/spark/README.md 的 SparkSqlRunnerJob 参数约定一致
        assertTrue(args.containsAll(List.of("--sql-file",
                "/opt/spark-jobs/sql/maintenance/01_rewrite_data_files.sql",
                "--var", "TABLE=dwd.order_detail", "--var", "TARGET_FILE_SIZE=134217728")));
    }

    @Test
    void maintenanceExpireShouldComputeDefaultOlderThan() {
        when(tableMapper.selectById(10L)).thenReturn(table());
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        when(sparkSqlRunnerClient.submit(anyString(), any())).thenReturn("driver-x");

        MaintenanceRequest request = new MaintenanceRequest();
        request.setAction("EXPIRE_SNAPSHOTS");
        service().maintenance(10L, request);

        ArgumentCaptor<List<String>> captor = ArgumentCaptor.forClass(List.class);
        verify(sparkSqlRunnerClient).submit(anyString(), captor.capture());
        List<String> args = captor.getValue();
        assertTrue(args.contains("/opt/spark-jobs/sql/maintenance/02_expire_snapshots.sql"));
        assertTrue(args.stream().anyMatch(a -> a.startsWith("OLDER_THAN=")));
        assertTrue(args.contains("RETAIN_LAST=5"));
    }

    @Test
    void tableCreateMissingInCatalogShouldFail40000() {
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        when(tableMapper.selectCount(any())).thenReturn(0L);
        Catalog catalog = mock(Catalog.class);
        when(catalogFactory.open(any())).thenReturn(catalog);
        when(catalog.loadTable(TableIdentifier.of("dwd", "absent")))
                .thenThrow(new NoSuchTableException("no such table"));

        BizException e = assertThrows(BizException.class, () -> {
            com.idap.lakehouse.dto.TableRequest request = new com.idap.lakehouse.dto.TableRequest();
            request.setCatalogId(1L);
            request.setDatabase("dwd");
            request.setName("absent");
            service().tableCreate(request);
        });
        assertEquals(40000, e.getCode());
    }

    @Test
    void tableCreateShouldRegisterWhenCatalogUnreachable() {
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        when(tableMapper.selectCount(any())).thenReturn(0L);
        when(catalogFactory.open(any())).thenThrow(new BizException(
                com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE, "Iceberg Catalog 不可达"));

        com.idap.lakehouse.dto.TableRequest request = new com.idap.lakehouse.dto.TableRequest();
        request.setCatalogId(1L);
        request.setDatabase("dwd");
        request.setName("order_detail");
        TableVO vo = service().tableCreate(request);

        // catalog 不可达时仍完成登记（不造假 schema）
        verify(tableMapper).insert(any(DeIcebergTable.class));
        assertEquals("dwd", vo.getDatabase());
    }

    @Test
    void catalogDeleteWithTablesShouldFail40000() {
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        when(tableMapper.selectCount(any())).thenReturn(3L);
        BizException e = assertThrows(BizException.class, () -> service().catalogDelete(1L));
        assertEquals(40000, e.getCode());
    }

    @Test
    void databasesShouldListNamespaces() {
        when(catalogMapper.selectById(1L)).thenReturn(catalog());
        Catalog catalog = mock(Catalog.class);
        when(catalogFactory.open(any())).thenReturn(catalog);
        when(catalog.listNamespaces()).thenReturn(List.of(Namespace.of("ods"), Namespace.of("dwd")));

        assertEquals(List.of("ods", "dwd"), service().databases(1L));
    }
}

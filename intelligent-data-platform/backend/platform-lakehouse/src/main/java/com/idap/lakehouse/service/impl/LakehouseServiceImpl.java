package com.idap.lakehouse.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.lakehouse.client.IcebergCatalogFactory;
import com.idap.lakehouse.client.IcebergDataScanner;
import com.idap.lakehouse.client.SparkSqlRunnerClient;
import com.idap.lakehouse.dto.CatalogQuery;
import com.idap.lakehouse.dto.CatalogRequest;
import com.idap.lakehouse.dto.CatalogVO;
import com.idap.lakehouse.dto.ColumnVO;
import com.idap.lakehouse.dto.LakehouseQueryRequest;
import com.idap.lakehouse.dto.MaintenanceRequest;
import com.idap.lakehouse.dto.MaintenanceResultVO;
import com.idap.lakehouse.dto.QueryResultVO;
import com.idap.lakehouse.dto.SnapshotVO;
import com.idap.lakehouse.dto.TableQuery;
import com.idap.lakehouse.dto.TableRequest;
import com.idap.lakehouse.dto.TableVO;
import com.idap.lakehouse.entity.DeIcebergCatalog;
import com.idap.lakehouse.entity.DeIcebergTable;
import com.idap.lakehouse.mapper.DeIcebergCatalogMapper;
import com.idap.lakehouse.mapper.DeIcebergTableMapper;
import com.idap.lakehouse.service.LakehouseService;
import com.idap.lakehouse.util.LakehouseSqlParser;
import lombok.extern.slf4j.Slf4j;
import org.apache.iceberg.PartitionField;
import org.apache.iceberg.PartitionSpec;
import org.apache.iceberg.Snapshot;
import org.apache.iceberg.catalog.Catalog;
import org.apache.iceberg.catalog.Namespace;
import org.apache.iceberg.catalog.TableIdentifier;
import org.apache.iceberg.exceptions.NoSuchNamespaceException;
import org.apache.iceberg.exceptions.NoSuchTableException;
import org.apache.iceberg.types.Types;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 湖仓服务实现（契约 §8：Iceberg 1.5.2 JdbcCatalog + iceberg-data/parquet 扫描）。
 *
 * <p>元数据（库/表/schema/分区/快照）全部经 Iceberg API 实时读取，登记信息存 de_iceberg_*；
 * 预览/查询用 TableScan.taskFiles + Parquet 读取（limit N，不应用删除文件，见 README）；
 * 维护经 Spark REST 提交 SparkSqlRunnerJob 模板作业。</p>
 */
@Slf4j
@Service
public class LakehouseServiceImpl implements LakehouseService {

    /** 预览/查询默认行数 */
    private static final int DEFAULT_LIMIT = 20;

    /** 预览/查询硬上限 */
    private static final int MAX_LIMIT = 1000;

    /** 快照列表最大返回数 */
    private static final int MAX_SNAPSHOTS = 100;

    /** Spark 会话时区（data-engineering 口径 UTC） */
    private static final DateTimeFormatter SPARK_TS =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC);

    private final DeIcebergCatalogMapper catalogMapper;

    private final DeIcebergTableMapper tableMapper;

    private final IcebergCatalogFactory catalogFactory;

    private final IcebergDataScanner dataScanner;

    private final SparkSqlRunnerClient sparkSqlRunnerClient;

    /** 维护 SQL 模板目录（共享卷 spark-jobs） */
    private final String maintenanceDir;

    /** 快照过期默认保留天数（02_expire_snapshots 模板语义） */
    private final int expireRetentionDays;

    /** 孤儿文件默认保留天数（03_remove_orphan_files 模板语义） */
    private final int orphanRetentionDays;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public LakehouseServiceImpl(DeIcebergCatalogMapper catalogMapper,
                                DeIcebergTableMapper tableMapper,
                                IcebergCatalogFactory catalogFactory,
                                IcebergDataScanner dataScanner,
                                SparkSqlRunnerClient sparkSqlRunnerClient,
                                @Value("${SPARK_SQL_MAINTENANCE_DIR:/opt/spark-jobs/sql/maintenance}")
                                String maintenanceDir,
                                @Value("${IDAP_LAKEHOUSE_EXPIRE_DAYS:7}") int expireRetentionDays,
                                @Value("${IDAP_LAKEHOUSE_ORPHAN_DAYS:3}") int orphanRetentionDays) {
        this.catalogMapper = catalogMapper;
        this.tableMapper = tableMapper;
        this.catalogFactory = catalogFactory;
        this.dataScanner = dataScanner;
        this.sparkSqlRunnerClient = sparkSqlRunnerClient;
        this.maintenanceDir = maintenanceDir;
        this.expireRetentionDays = expireRetentionDays;
        this.orphanRetentionDays = orphanRetentionDays;
    }

    // ================= Catalog =================

    @Override
    public PageResult<CatalogVO> catalogPage(CatalogQuery query) {
        LambdaQueryWrapper<DeIcebergCatalog> wrapper = new LambdaQueryWrapper<DeIcebergCatalog>()
                .like(StringUtils.hasText(query.getName()), DeIcebergCatalog::getName, query.getName())
                .eq(StringUtils.hasText(query.getType()), DeIcebergCatalog::getCatalogType, query.getType())
                .orderByAsc(DeIcebergCatalog::getId);
        Page<DeIcebergCatalog> page = catalogMapper.selectPage(query.toPage(), wrapper);
        return new PageResult<>(page.getRecords().stream().map(this::toCatalogVo).toList(),
                page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public CatalogVO catalogGet(Long id) {
        return toCatalogVo(requireCatalog(id));
    }

    @Override
    public CatalogVO catalogCreate(CatalogRequest request) {
        checkCatalogNameUnique(request.getName(), null);
        DeIcebergCatalog entity = new DeIcebergCatalog();
        applyCatalog(entity, request);
        catalogMapper.insert(entity);
        log.info("创建 Iceberg Catalog name={} id={}", entity.getName(), entity.getId());
        return toCatalogVo(entity);
    }

    @Override
    public CatalogVO catalogUpdate(Long id, CatalogRequest request) {
        DeIcebergCatalog entity = requireCatalog(id);
        checkCatalogNameUnique(request.getName(), id);
        applyCatalog(entity, request);
        catalogMapper.updateById(entity);
        return toCatalogVo(entity);
    }

    @Override
    public void catalogDelete(Long id) {
        requireCatalog(id);
        Long refs = tableMapper.selectCount(new LambdaQueryWrapper<DeIcebergTable>()
                .eq(DeIcebergTable::getCatalogId, id));
        if (refs != null && refs > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "Catalog 下存在登记表 " + refs + " 张，请先删除表登记");
        }
        catalogMapper.deleteById(id);
        log.info("删除 Iceberg Catalog id={}", id);
    }

    @Override
    public List<String> databases(Long catalogId) {
        Catalog catalog = catalogFactory.open(requireCatalog(catalogId));
        List<String> result = new ArrayList<>();
        for (Namespace namespace : catalog.listNamespaces()) {
            result.add(namespace.level(0));
        }
        return result;
    }

    @Override
    public List<TableVO> tables(Long catalogId, String database) {
        DeIcebergCatalog catalogEntity = requireCatalog(catalogId);
        Catalog catalog = catalogFactory.open(catalogEntity);
        Set<String> names = new LinkedHashSet<>();
        try {
            for (TableIdentifier identifier : catalog.listTables(Namespace.of(database))) {
                names.add(identifier.name());
            }
        } catch (NoSuchNamespaceException e) {
            throw new BizException(ErrorCode.NOT_FOUND, "命名空间不存在: " + database);
        }
        // 登记信息补充 id/layer 等
        Map<String, DeIcebergTable> registered = new java.util.HashMap<>();
        for (DeIcebergTable row : tableMapper.selectList(new LambdaQueryWrapper<DeIcebergTable>()
                .eq(DeIcebergTable::getCatalogId, catalogId)
                .eq(DeIcebergTable::getDatabaseName, database))) {
            registered.put(row.getTableName(), row);
        }
        List<TableVO> tables = new ArrayList<>();
        for (String name : names) {
            DeIcebergTable row = registered.remove(name);
            TableVO vo = new TableVO();
            vo.setCatalogId(catalogId);
            vo.setCatalogName(catalogEntity.getName());
            vo.setDatabase(database);
            vo.setName(name);
            if (row != null) {
                vo.setId(row.getId());
                vo.setLayer(row.getLayer());
                vo.setPrimaryKeys(row.getPrimaryKeys());
                vo.setDescription(row.getDescription());
                vo.setStatus(row.getStatus());
            }
            tables.add(vo);
        }
        // 登记但 catalog 中不存在的表（catalog 不可达时已单独抛错，这里仅同步滞后场景）
        for (DeIcebergTable row : registered.values()) {
            tables.add(toTableVo(row, catalogEntity.getName()));
        }
        return tables;
    }

    // ================= 表 =================

    @Override
    public PageResult<TableVO> tablePage(TableQuery query) {
        LambdaQueryWrapper<DeIcebergTable> wrapper = new LambdaQueryWrapper<DeIcebergTable>()
                .eq(query.getCatalogId() != null, DeIcebergTable::getCatalogId, query.getCatalogId())
                .eq(StringUtils.hasText(query.getDatabase()), DeIcebergTable::getDatabaseName, query.getDatabase())
                .like(StringUtils.hasText(query.getName()), DeIcebergTable::getTableName, query.getName())
                .eq(StringUtils.hasText(query.getLayer()), DeIcebergTable::getLayer, query.getLayer())
                .orderByAsc(DeIcebergTable::getCatalogId)
                .orderByAsc(DeIcebergTable::getDatabaseName)
                .orderByAsc(DeIcebergTable::getTableName);
        Page<DeIcebergTable> page = tableMapper.selectPage(query.toPage(), wrapper);
        return new PageResult<>(page.getRecords().stream()
                .map(row -> toTableVo(row, catalogName(row.getCatalogId()))).toList(),
                page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public TableVO tableCreate(TableRequest request) {
        DeIcebergCatalog catalogEntity = requireCatalog(request.getCatalogId());
        checkTableUnique(request.getCatalogId(), request.getDatabase(), request.getName(), null);
        DeIcebergTable entity = new DeIcebergTable();
        entity.setCatalogId(request.getCatalogId());
        entity.setDatabaseName(request.getDatabase());
        entity.setTableName(request.getName());
        entity.setLayer(request.getLayer());
        entity.setPrimaryKeys(request.getPrimaryKeys());
        entity.setDescription(request.getDescription());
        entity.setStatus(request.getStatus());
        entity.setFormatVersion(2);
        // 可达时同步运行时元数据（schema/location/快照）；catalog 不可达不阻断登记
        try {
            org.apache.iceberg.Table table = catalogFactory.open(catalogEntity)
                    .loadTable(TableIdentifier.of(request.getDatabase(), request.getName()));
            syncRuntime(entity, table);
        } catch (NoSuchTableException e) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "Iceberg Catalog 中不存在该表: " + request.getDatabase() + "." + request.getName());
        } catch (BizException e) {
            if (e.getCode() == 50300) {
                log.warn("Catalog 不可达，仅登记不表信息 id={}: {}", request.getCatalogId(), e.getMessage());
            } else {
                throw e;
            }
        }
        tableMapper.insert(entity);
        log.info("登记 Iceberg 表 {}.{} catalog={} id={}",
                entity.getDatabaseName(), entity.getTableName(), catalogEntity.getName(), entity.getId());
        return toTableVo(entity, catalogEntity.getName());
    }

    @Override
    public TableVO tableUpdate(Long id, TableRequest request) {
        DeIcebergTable entity = requireTable(id);
        checkTableUnique(request.getCatalogId(), request.getDatabase(), request.getName(), id);
        entity.setCatalogId(request.getCatalogId());
        entity.setDatabaseName(request.getDatabase());
        entity.setTableName(request.getName());
        entity.setLayer(request.getLayer());
        entity.setPrimaryKeys(request.getPrimaryKeys());
        entity.setDescription(request.getDescription());
        entity.setStatus(request.getStatus());
        tableMapper.updateById(entity);
        return toTableVo(entity, catalogName(entity.getCatalogId()));
    }

    @Override
    public void tableDelete(Long id) {
        requireTable(id);
        // 仅删除平台登记，不删除 Iceberg 数据（数据生命周期由维护/作业管理）
        tableMapper.deleteById(id);
        log.info("删除 Iceberg 表登记 id={}", id);
    }

    @Override
    public TableVO tableDetail(Long id) {
        DeIcebergTable entity = requireTable(id);
        DeIcebergCatalog catalogEntity = requireCatalog(entity.getCatalogId());
        TableVO vo = toTableVo(entity, catalogEntity.getName());
        org.apache.iceberg.Table table = loadRuntimeTable(catalogEntity, entity);
        // schema（primaryKeys 标记）
        Set<String> pkSet = splitKeys(entity.getPrimaryKeys());
        List<ColumnVO> columns = new ArrayList<>();
        for (Types.NestedField field : table.schema().columns()) {
            columns.add(new ColumnVO(field.name(), field.type().toString(),
                    field.isOptional(), pkSet.contains(field.name()), field.doc()));
        }
        vo.setSchema(columns);
        // 分区规格描述
        List<String> partitions = new ArrayList<>();
        for (PartitionSpec spec : table.specs()) {
            for (PartitionField field : spec.fields()) {
                String source = table.schema().findColumnName(field.sourceId());
                partitions.add(field.transform().toString()
                        + "(" + (source == null ? "#" + field.sourceId() : source) + ")");
            }
        }
        vo.setPartitions(partitions.stream().distinct().toList());
        // 快照（时间倒序，最多 100）
        List<SnapshotVO> snapshots = new ArrayList<>();
        for (Snapshot snapshot : table.snapshots()) {
            SnapshotVO sv = new SnapshotVO();
            sv.setSnapshotId(snapshot.snapshotId());
            sv.setParentId(snapshot.parentId());
            sv.setTimestampMs(snapshot.timestampMillis());
            sv.setOperation(snapshot.operation() == null ? null : snapshot.operation().toString());
            sv.setSummary(snapshot.summary());
            snapshots.add(sv);
        }
        snapshots.sort(Comparator.comparingLong(SnapshotVO::getTimestampMs).reversed());
        vo.setSnapshots(snapshots.size() > MAX_SNAPSHOTS ? snapshots.subList(0, MAX_SNAPSHOTS) : snapshots);
        vo.setCurrentSnapshotId(table.currentSnapshot() == null
                ? null : table.currentSnapshot().snapshotId());
        vo.setLocation(table.location());
        vo.setFormatVersion(table.ops().current().formatVersion());
        vo.setRecordCount(dataScanner.countRecords(table));
        return vo;
    }

    @Override
    public QueryResultVO preview(Long id, int limit) {
        DeIcebergTable entity = requireTable(id);
        DeIcebergCatalog catalogEntity = requireCatalog(entity.getCatalogId());
        org.apache.iceberg.Table table = loadRuntimeTable(catalogEntity, entity);
        return dataScanner.scan(table, null, clamp(limit <= 0 ? DEFAULT_LIMIT : limit, 1, MAX_LIMIT));
    }

    @Override
    public List<Map<String, Object>> sampleRows(Long catalogId, String database, String table, int limit) {
        DeIcebergCatalog catalogEntity = resolveCatalog(catalogId);
        Catalog catalog = catalogFactory.open(catalogEntity);
        org.apache.iceberg.Table icebergTable;
        try {
            icebergTable = catalog.loadTable(TableIdentifier.of(database, table));
        } catch (NoSuchTableException e) {
            throw new BizException(ErrorCode.NOT_FOUND, "Iceberg 表不存在: " + database + "." + table);
        }
        QueryResultVO scanned = dataScanner.scan(icebergTable, null,
                clamp(limit <= 0 ? DEFAULT_LIMIT : limit, 1, MAX_LIMIT));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (List<Object> row : scanned.getRows()) {
            Map<String, Object> map = new java.util.LinkedHashMap<>();
            for (int i = 0; i < scanned.getColumns().size() && i < row.size(); i++) {
                map.put(scanned.getColumns().get(i), row.get(i));
            }
            rows.add(map);
        }
        return rows;
    }

    @Override
    public QueryResultVO query(LakehouseQueryRequest request) {
        LakehouseSqlParser.ParsedSelect parsed = LakehouseSqlParser.parseSelect(request.getSql());
        DeIcebergCatalog catalogEntity = resolveCatalog(request.getCatalogId());
        Catalog catalog = catalogFactory.open(catalogEntity);
        org.apache.iceberg.Table table;
        try {
            table = catalog.loadTable(TableIdentifier.of(parsed.namespace(), parsed.table()));
        } catch (NoSuchTableException e) {
            throw new BizException(ErrorCode.NOT_FOUND, "Iceberg 表不存在: "
                    + parsed.namespace() + "." + parsed.table());
        }
        int limit = clamp(request.getLimit() != null ? request.getLimit()
                : (parsed.limit() != null ? parsed.limit() : DEFAULT_LIMIT), 1, MAX_LIMIT);
        return dataScanner.scan(table, parsed.selectAll() ? null : parsed.columns(), limit);
    }

    // ================= 维护 =================

    @Override
    public MaintenanceResultVO maintenance(Long id, MaintenanceRequest request) {
        DeIcebergTable entity = requireTable(id);
        DeIcebergCatalog catalogEntity = requireCatalog(entity.getCatalogId());
        String fullTable = entity.getDatabaseName() + "." + entity.getTableName();
        String sqlFile;
        List<String> args = new ArrayList<>();
        switch (request.getAction().toUpperCase(Locale.ROOT)) {
            case "COMPACT" -> {
                sqlFile = maintenanceDir + "/01_rewrite_data_files.sql";
                args.add("--var");
                args.add("TARGET_FILE_SIZE=" + (request.getTargetFileSizeBytes() == null
                        ? 134217728L : request.getTargetFileSizeBytes()));
            }
            case "EXPIRE_SNAPSHOTS" -> {
                sqlFile = maintenanceDir + "/02_expire_snapshots.sql";
                long olderThan = request.getOlderThanMs() != null ? request.getOlderThanMs()
                        : System.currentTimeMillis() - expireRetentionDays * 86_400_000L;
                args.add("--var");
                args.add("OLDER_THAN=" + SPARK_TS.format(Instant.ofEpochMilli(olderThan)));
                args.add("--var");
                args.add("RETAIN_LAST=" + (request.getRetainLast() == null ? 5 : request.getRetainLast()));
            }
            case "REMOVE_ORPHAN_FILES" -> {
                sqlFile = maintenanceDir + "/03_remove_orphan_files.sql";
                long olderThan = request.getOlderThanMs() != null ? request.getOlderThanMs()
                        : System.currentTimeMillis() - orphanRetentionDays * 86_400_000L;
                args.add("--var");
                args.add("ORPHAN_OLDER_THAN=" + SPARK_TS.format(Instant.ofEpochMilli(olderThan)));
            }
            default -> throw new BizException(ErrorCode.BAD_REQUEST, "不支持的维护动作: " + request.getAction());
        }
        // 参数顺序与 README 示例一致：--sql-file 在前，--var TABLE 随后
        List<String> appArgs = new ArrayList<>();
        appArgs.add("--sql-file");
        appArgs.add(sqlFile);
        appArgs.add("--var");
        appArgs.add("TABLE=" + fullTable);
        appArgs.addAll(args);
        String submissionId = sparkSqlRunnerClient.submit(
                "IDAP-Maintenance-" + request.getAction() + "-" + fullTable, appArgs);
        // 回写当前快照 ID（尽力而为，catalog 不可达不影响维护提交结果）
        try {
            org.apache.iceberg.Table table = loadRuntimeTable(catalogEntity, entity);
            if (table.currentSnapshot() != null) {
                entity.setCurrentSnapshotId(table.currentSnapshot().snapshotId());
                tableMapper.updateById(entity);
            }
        } catch (Exception e) {
            log.warn("维护提交后同步快照失败（忽略）: {}", e.getMessage());
        }
        return new MaintenanceResultVO(true, request.getAction(),
                "已提交 Spark 维护作业（SparkSqlRunnerJob）", submissionId);
    }

    // ================= 内部工具 =================

    /** 同步运行时元数据到登记实体（schema_json/location/current_snapshot_id/format_version/partition_spec） */
    private void syncRuntime(DeIcebergTable entity, org.apache.iceberg.Table table) {
        entity.setLocation(table.location());
        entity.setFormatVersion(table.ops().current().formatVersion());
        if (table.currentSnapshot() != null) {
            entity.setCurrentSnapshotId(table.currentSnapshot().snapshotId());
        }
        try {
            entity.setSchemaJson(org.apache.iceberg.SchemaParser.toJson(table.schema()));
        } catch (Exception e) {
            log.warn("schema JSON 序列化失败（忽略）: {}", e.getMessage());
        }
        List<String> specs = new ArrayList<>();
        for (PartitionField field : table.spec().fields()) {
            String source = table.schema().findColumnName(field.sourceId());
            specs.add(field.transform().toString() + "(" + (source == null ? "#" : source) + ")");
        }
        entity.setPartitionSpec(String.join(",", specs));
    }

    /** 加载运行时表（NoSuchTableException → 40400；catalog 不可达由工厂抛 50300） */
    private org.apache.iceberg.Table loadRuntimeTable(DeIcebergCatalog catalogEntity, DeIcebergTable entity) {
        try {
            return catalogFactory.open(catalogEntity)
                    .loadTable(TableIdentifier.of(entity.getDatabaseName(), entity.getTableName()));
        } catch (NoSuchTableException e) {
            throw new BizException(ErrorCode.NOT_FOUND,
                    "Iceberg 表不存在: " + entity.getDatabaseName() + "." + entity.getTableName());
        }
    }

    private DeIcebergCatalog requireCatalog(Long id) {
        DeIcebergCatalog entity = id == null ? null : catalogMapper.selectById(id);
        if (entity == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "Iceberg Catalog 不存在: " + id);
        }
        return entity;
    }

    private DeIcebergTable requireTable(Long id) {
        DeIcebergTable entity = tableMapper.selectById(id);
        if (entity == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "Iceberg 表登记不存在: " + id);
        }
        return entity;
    }

    /** 查询缺省 Catalog：指定 ID 或第一个启用 Catalog */
    private DeIcebergCatalog resolveCatalog(Long catalogId) {
        if (catalogId != null) {
            return requireCatalog(catalogId);
        }
        List<DeIcebergCatalog> enabled = catalogMapper.selectList(new LambdaQueryWrapper<DeIcebergCatalog>()
                .eq(DeIcebergCatalog::getStatus, 1)
                .orderByAsc(DeIcebergCatalog::getId)
                .last("LIMIT 1"));
        if (enabled.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "未登记任何启用的 Iceberg Catalog");
        }
        return enabled.get(0);
    }

    private String catalogName(Long catalogId) {
        DeIcebergCatalog catalog = catalogId == null ? null : catalogMapper.selectById(catalogId);
        return catalog == null ? null : catalog.getName();
    }

    private void checkCatalogNameUnique(String name, Long excludeId) {
        Long count = catalogMapper.selectCount(new LambdaQueryWrapper<DeIcebergCatalog>()
                .eq(DeIcebergCatalog::getName, name)
                .ne(excludeId != null, DeIcebergCatalog::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "Catalog 名称已存在: " + name);
        }
    }

    private void checkTableUnique(Long catalogId, String database, String table, Long excludeId) {
        Long count = tableMapper.selectCount(new LambdaQueryWrapper<DeIcebergTable>()
                .eq(DeIcebergTable::getCatalogId, catalogId)
                .eq(DeIcebergTable::getDatabaseName, database)
                .eq(DeIcebergTable::getTableName, table)
                .ne(excludeId != null, DeIcebergTable::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "表已登记: " + database + "." + table);
        }
    }

    private void applyCatalog(DeIcebergCatalog entity, CatalogRequest request) {
        entity.setName(request.getName());
        entity.setCatalogType("JDBC"); // 契约固定 JdbcCatalog
        entity.setUri(request.getUri());
        entity.setWarehouse(request.getWarehouse());
        entity.setS3Endpoint(request.getS3Endpoint());
        entity.setDescription(request.getDescription());
        entity.setStatus(request.getStatus() == null ? 1 : request.getStatus());
        try {
            entity.setProperties(request.getProperties() == null || request.getProperties().isEmpty()
                    ? null : objectMapper.writeValueAsString(request.getProperties()));
        } catch (Exception e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "properties 序列化失败");
        }
    }

    private CatalogVO toCatalogVo(DeIcebergCatalog entity) {
        CatalogVO vo = new CatalogVO();
        vo.setId(entity.getId());
        vo.setName(entity.getName());
        vo.setType(entity.getCatalogType());
        vo.setUri(entity.getUri());
        vo.setWarehouse(entity.getWarehouse());
        vo.setS3Endpoint(entity.getS3Endpoint());
        vo.setDescription(entity.getDescription());
        vo.setStatus(entity.getStatus());
        vo.setCreateTime(entity.getCreateTime());
        vo.setUpdateTime(entity.getUpdateTime());
        if (StringUtils.hasText(entity.getProperties())) {
            try {
                vo.setProperties(objectMapper.readValue(entity.getProperties(),
                        new TypeReference<Map<String, String>>() {
                        }));
            } catch (Exception e) {
                log.warn("Catalog properties 解析失败 id={}: {}", entity.getId(), e.getMessage());
            }
        }
        return vo;
    }

    private TableVO toTableVo(DeIcebergTable entity, String catalogName) {
        TableVO vo = new TableVO();
        vo.setId(entity.getId());
        vo.setCatalogId(entity.getCatalogId());
        vo.setCatalogName(catalogName);
        vo.setDatabase(entity.getDatabaseName());
        vo.setName(entity.getTableName());
        vo.setLocation(entity.getLocation());
        vo.setLayer(entity.getLayer());
        vo.setPrimaryKeys(entity.getPrimaryKeys());
        vo.setFormatVersion(entity.getFormatVersion());
        vo.setCurrentSnapshotId(entity.getCurrentSnapshotId());
        vo.setDescription(entity.getDescription());
        vo.setStatus(entity.getStatus());
        vo.setCreateTime(entity.getCreateTime());
        vo.setUpdateTime(entity.getUpdateTime());
        if (StringUtils.hasText(entity.getPartitionSpec())) {
            vo.setPartitions(List.of(entity.getPartitionSpec().split(",")));
        }
        return vo;
    }

    private Set<String> splitKeys(String primaryKeys) {
        Set<String> set = new LinkedHashSet<>();
        if (StringUtils.hasText(primaryKeys)) {
            for (String key : primaryKeys.split(",")) {
                if (StringUtils.hasText(key)) {
                    set.add(key.trim());
                }
            }
        }
        return set;
    }

    private int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(value, max));
    }
}

package com.idap.lakehouse.client;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.lakehouse.dto.QueryResultVO;
import lombok.extern.slf4j.Slf4j;
import org.apache.iceberg.DataFile;
import org.apache.iceberg.FileScanTask;
import org.apache.iceberg.Schema;
import org.apache.iceberg.Table;
import org.apache.iceberg.data.Record;
import org.apache.iceberg.data.parquet.GenericReader;
import org.apache.iceberg.io.CloseableIterable;
import org.apache.iceberg.parquet.Parquet;
import org.apache.iceberg.types.Types;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Iceberg 数据扫描器（契约 §8：数据预览用 iceberg-data+parquet 扫描 limit N）。
 *
 * <p>不依赖 Spark：TableScan.taskFiles() 取当前快照数据文件，Parquet 逐文件读取
 * （GenericReader），读到 limit 行即止。局限（README 注明）：
 * 不应用删除文件（equality delete 表预览行数可能偏多）、不评估残留过滤条件，
 * 仅用于小样本预览/质量抽样，非完整 SQL 引擎。</p>
 */
@Slf4j
@Component
public class IcebergDataScanner {

    /** 单文件读取行数安全上限（防止无 limit 全文件载入） */
    private static final int FILE_READ_GUARD = 100_000;

    /**
     * 扫描表数据（limit 行）。
     *
     * @param table    Iceberg 表
     * @param columns  投影列（null/空 = 全部列）
     * @param limit    行数上限
     */
    public QueryResultVO scan(Table table, List<String> columns, int limit) {
        long start = System.currentTimeMillis();
        Schema projected = resolveProjection(table.schema(), columns);
        QueryResultVO result = new QueryResultVO();
        List<String> columnNames = new ArrayList<>();
        projected.columns().forEach(field -> columnNames.add(field.name()));
        result.setColumns(columnNames);
        List<List<Object>> rows = new ArrayList<>();
        try (CloseableIterable<FileScanTask> files = table.newScan().project(projected).limit(limit).taskFiles()) {
            for (FileScanTask fileTask : files) {
                if (rows.size() >= limit) {
                    break;
                }
                readParquetFile(table, fileTask, projected, limit - rows.size(), rows);
            }
        } catch (IOException e) {
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Iceberg 数据扫描失败（MinIO/元数据不可达）: " + e.getMessage(), e);
        }
        result.setRows(rows);
        result.setRowCount(rows.size());
        result.setCostMs(System.currentTimeMillis() - start);
        return result;
    }

    /** 当前快照数据文件行数合计（登记同步/详情用；失败返回 null 不阻断） */
    public Long countRecords(Table table) {
        try (CloseableIterable<FileScanTask> files = table.newScan().taskFiles()) {
            long total = 0;
            for (FileScanTask fileTask : files) {
                DataFile file = fileTask.file();
                total += file.recordCount();
            }
            return total;
        } catch (Exception e) {
            log.warn("Iceberg 行数统计失败（忽略）: {}", e.getMessage());
            return null;
        }
    }

    /** 读取单个 Parquet 数据文件（最多 max 行） */
    private void readParquetFile(Table table, FileScanTask fileTask, Schema projected,
                                 int max, List<List<Object>> rows) throws IOException {
        DataFile file = fileTask.file();
        org.apache.iceberg.io.InputFile inputFile = table.io().newInputFile(file.path().toString());
        var reader = Parquet.read(inputFile)
                .project(projected)
                .caseSensitive(false)
                .createReaderFunc(fileSchema -> GenericReader.create(projected, fileSchema))
                .build();
        int guard = 0;
        try {
            while (reader.hasNext() && rows.size() < max && guard++ < FILE_READ_GUARD) {
                Record record = reader.next();
                List<Object> row = new ArrayList<>(record.size());
                for (int i = 0; i < record.size(); i++) {
                    row.add(normalizeValue(record.get(i)));
                }
                rows.add(row);
            }
        } finally {
            reader.close();
        }
    }

    /** 投影列解析（大小写不敏感校验列存在） */
    private Schema resolveProjection(Schema schema, List<String> columns) {
        if (columns == null || columns.isEmpty()) {
            return schema;
        }
        List<String> resolved = new ArrayList<>();
        for (String column : columns) {
            Types.NestedField field = schema.caseInsensitiveFindField(column);
            if (field == null) {
                throw new BizException(ErrorCode.BAD_REQUEST, "列不存在: " + column);
            }
            resolved.add(field.name());
        }
        return schema.select(resolved);
    }

    /** Record 值 → JSON 友好类型（Decimal/日期/二进制转字符串） */
    private Object normalizeValue(Object value) {
        if (value == null || value instanceof Number || value instanceof String
                || value instanceof Boolean) {
            return value;
        }
        return value.toString();
    }
}

package com.idap.batch.util;

import org.apache.spark.api.java.function.ForeachPartitionFunction;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.types.DataTypes;
import org.apache.spark.sql.types.StructField;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

import static org.apache.spark.sql.functions.col;
import static org.apache.spark.sql.functions.date_format;

/**
 * Dataset&lt;Row&gt; → Doris Stream Load 批量写入工具。
 * 时间列先格式化为 Doris 可解析的字符串（DATETIME/DATE），再按分区攒批提交。
 * 目标表为 Unique Key 模型，重复写入为幂等覆盖。
 */
public final class DorisStreamLoader {

    private DorisStreamLoader() {
    }

    public static void load(Dataset<Row> df, DorisLoadConfig config) {
        Dataset<String> json = prepare(df).toJSON();
        json.foreachPartition((ForeachPartitionFunction<String>) iterator -> {
            // 每个分区一个客户端；config 可序列化，随闭包分发到 executor
            DorisStreamLoadClient client = new DorisStreamLoadClient(config);
            List<String> batch = new ArrayList<>();
            while (iterator.hasNext()) {
                batch.add(iterator.next());
                if (batch.size() >= config.batchSize) {
                    flush(client, batch, config);
                }
            }
            if (!batch.isEmpty()) {
                flush(client, batch, config);
            }
        });
    }

    /** 提交一批（JSON 数组），每批使用唯一 label */
    private static void flush(DorisStreamLoadClient client, List<String> batch,
                              DorisLoadConfig config) throws IOException {
        String body = "[" + String.join(",", batch) + "]";
        client.load(body, DorisStreamLoadClient.newLabel(config.labelPrefix, config.table));
        batch.clear();
    }

    /**
     * 时间类型预处理：TimestampType → 'yyyy-MM-dd HH:mm:ss'，DateType → 'yyyy-MM-dd'。
     * Doris Stream Load JSON 导入按字符串解析 DATETIME/DATE，直接序列化毫秒数会失败。
     */
    static Dataset<Row> prepare(Dataset<Row> df) {
        Dataset<Row> result = df;
        for (StructField field : df.schema().fields()) {
            if (DataTypes.TimestampType.equals(field.dataType())) {
                result = result.withColumn(field.name(),
                        date_format(col(field.name()), "yyyy-MM-dd HH:mm:ss"));
            } else if (DataTypes.DateType.equals(field.dataType())) {
                result = result.withColumn(field.name(),
                        date_format(col(field.name()), "yyyy-MM-dd"));
            }
        }
        return result;
    }
}
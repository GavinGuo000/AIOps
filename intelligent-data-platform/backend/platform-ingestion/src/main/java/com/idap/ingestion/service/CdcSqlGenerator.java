package com.idap.ingestion.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.ingestion.dto.SourceColumnMeta;
import com.idap.ingestion.entity.DeDataTask;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.sql.Types;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/**
 * CDC SQL 生成器（契约 §9/§11）：根据任务配置与源表结构生成
 * mysql-cdc 源表 + kafka sink 表（debezium-json）+ INSERT INTO，
 * checkpoint EXACTLY_ONCE + Kafka 事务写（端到端精确一次由幂等写保证）。
 * 纯逻辑组件，便于单元测试。
 */
@Slf4j
@Component
public class CdcSqlGenerator {

    private final ObjectMapper objectMapper = new ObjectMapper();

    /**
     * 生成按序执行的 SQL 语句列表（SET 配置 → 源表 → sink 表 → INSERT）。
     *
     * @param task           采集任务
     * @param host           源库主机
     * @param port           源库端口
     * @param username       源库账号
     * @param password       源库密码
     * @param columns        源表字段（含主键）
     * @param kafkaBootstrap Kafka bootstrap servers
     */
    public List<String> generate(DeDataTask task, String host, int port, String username, String password,
                                 List<SourceColumnMeta> columns, String kafkaBootstrap) {
        if (columns == null || columns.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "源表字段为空，无法生成 CDC SQL");
        }
        long interval = task.getCheckpointIntervalMs() == null ? 60000L : task.getCheckpointIntervalMs();
        int parallelism = task.getParallelism() == null ? 1 : task.getParallelism();
        String startupMode = StringUtils.hasText(task.getStartupMode()) ? task.getStartupMode() : "initial";
        String serverId = resolveServerId(task);

        List<String> pks = columns.stream().filter(SourceColumnMeta::isPrimaryKey)
                .map(SourceColumnMeta::getName).toList();
        String columnDefs = columns.stream()
                .map(c -> "    `" + c.getName() + "` " + flinkType(c))
                .collect(Collectors.joining(",\n"));
        String pkClause = pks.isEmpty() ? ""
                : ",\n    PRIMARY KEY (" + pks.stream().map(k -> "`" + k + "`").collect(Collectors.joining(", "))
                        + ") NOT ENFORCED";
        String columnList = columns.stream().map(c -> "`" + c.getName() + "`").collect(Collectors.joining(", "));

        List<String> statements = new ArrayList<>();
        // 作业级配置：checkpoint 语义（断点恢复依赖 checkpoint 中的 binlog 位点）
        statements.add("SET 'execution.checkpointing.interval' = '" + interval + "ms'");
        statements.add("SET 'execution.checkpointing.mode' = 'EXACTLY_ONCE'");
        statements.add("SET 'execution.checkpointing.externalized-checkpoint-retention' = 'RETAIN_ON_CANCELLATION'");
        statements.add("SET 'parallelism.default' = '" + parallelism + "'");
        statements.add("SET 'pipeline.name' = 'idap-cdc-" + task.getName() + "'");

        // mysql-cdc 源表（全量快照 + 增量 binlog 无缝衔接）
        statements.add("CREATE TEMPORARY TABLE cdc_source (\n" + columnDefs + pkClause + "\n) WITH (\n"
                + "    'connector' = 'mysql-cdc',\n"
                + "    'hostname' = '" + host + "',\n"
                + "    'port' = '" + port + "',\n"
                + "    'username' = '" + username + "',\n"
                + "    'password' = '" + password + "',\n"
                + "    'database-name' = '" + task.getSourceDatabase() + "',\n"
                + "    'table-name' = '" + task.getSourceTable() + "',\n"
                + "    'server-id' = '" + serverId + "',\n"
                + "    'scan.startup.mode' = '" + startupMode + "',\n"
                + "    'server-time-zone' = 'Asia/Shanghai',\n"
                + "    'scan.incremental.snapshot.enabled' = 'true'\n"
                + ")");

        // kafka sink 表：debezium-json 信封 {before,after,op,source,ts_ms}，key=主键 JSON
        StringBuilder sinkWith = new StringBuilder()
                .append("    'connector' = 'kafka',\n")
                .append("    'topic' = '").append(task.getTargetTopic()).append("',\n")
                .append("    'properties.bootstrap.servers' = '").append(kafkaBootstrap).append("',\n")
                .append("    'format' = 'debezium-json',\n");
        if (!pks.isEmpty()) {
            sinkWith.append("    'key.format' = 'json',\n")
                    .append("    'key.fields' = '").append(String.join(";", pks)).append("',\n");
        }
        sinkWith.append("    'sink.delivery-guarantee' = 'exactly-once',\n")
                .append("    'sink.transactional-id-prefix' = 'idap-cdc-").append(task.getId()).append("',\n")
                .append("    'properties.transaction.timeout.ms' = '900000'");
        statements.add("CREATE TEMPORARY TABLE kafka_sink (\n" + columnDefs + pkClause + "\n) WITH (\n"
                + sinkWith + "\n)");

        // 采集链路：源表全列写入 sink
        statements.add("INSERT INTO kafka_sink SELECT " + columnList + " FROM cdc_source");
        return statements;
    }

    /** server-id 区间：config_json.serverId 优先，缺省 5401-5404（并行度 >1 时区间内分配） */
    private String resolveServerId(DeDataTask task) {
        if (StringUtils.hasText(task.getConfigJson())) {
            try {
                JsonNode node = objectMapper.readTree(task.getConfigJson());
                String serverId = node.path("serverId").asText(null);
                if (StringUtils.hasText(serverId)) {
                    return serverId;
                }
            } catch (Exception e) {
                log.warn("任务 config_json 解析失败 taskId={}: {}", task.getId(), e.getMessage());
            }
        }
        return "5401-5404";
    }

    /** JDBC 类型 → Flink SQL 类型 */
    public String flinkType(SourceColumnMeta column) {
        return switch (column.getJdbcType()) {
            case Types.BIGINT -> "BIGINT";
            case Types.INTEGER, Types.SMALLINT, Types.TINYINT -> "INT";
            case Types.BOOLEAN, Types.BIT -> "BOOLEAN";
            case Types.DOUBLE, Types.FLOAT -> "DOUBLE";
            case Types.REAL -> "FLOAT";
            case Types.DECIMAL, Types.NUMERIC -> {
                int p = column.getPrecision() > 0 ? Math.min(column.getPrecision(), 38) : 18;
                int s = Math.max(column.getScale(), 0);
                yield "DECIMAL(" + p + "," + Math.min(s, p) + ")";
            }
            case Types.DATE -> "DATE";
            case Types.TIME -> "TIME(0)";
            case Types.TIMESTAMP, Types.TIMESTAMP_WITH_TIMEZONE -> "TIMESTAMP(3)";
            case Types.BINARY, Types.VARBINARY, Types.LONGVARBINARY, Types.BLOB -> "BYTES";
            default -> "STRING";
        };
    }
}

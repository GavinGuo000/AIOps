package com.idap.streaming.util;

import org.apache.flink.api.common.restartstrategy.RestartStrategies;
import org.apache.flink.api.common.time.Time;
import org.apache.flink.api.java.utils.ParameterTool;
import org.apache.flink.configuration.Configuration;
import org.apache.flink.runtime.state.hashmap.HashMapStateBackend;
import org.apache.flink.streaming.api.CheckpointingMode;
import org.apache.flink.streaming.api.environment.CheckpointConfig;
import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;

/**
 * 作业参数化配置：--key value 命令行参数 > 环境变量 > dev 默认值。
 * 默认值与根 .env.example 一致；生产通过提交参数注入，禁止硬编码真实密钥。
 */
public class JobConfig {

    private final ParameterTool params;

    private JobConfig(ParameterTool params) {
        this.params = params;
    }

    public static JobConfig fromArgs(String[] args) {
        return new JobConfig(ParameterTool.fromArgs(args));
    }

    public ParameterTool params() {
        return params;
    }

    private String get(String key, String envKey, String defaultValue) {
        String v = params.get(key);
        if (v != null) {
            return v;
        }
        String env = System.getenv(envKey);
        return env != null && !env.isBlank() ? env : defaultValue;
    }

    // ---------- Kafka ----------
    public String kafkaBootstrap() {
        return get("kafka.bootstrap", "KAFKA_BOOTSTRAP_SERVERS", "kafka:9092");
    }

    // ---------- Checkpoint / 运行时 ----------
    public long checkpointIntervalMs() {
        return params.getLong("checkpoint.interval.ms", 30000L);
    }

    public String checkpointDir() {
        return get("checkpoint.dir", "FLINK_CHECKPOINT_DIR", "file:///tmp/flink-checkpoints");
    }

    public int parallelism() {
        return params.getInt("parallelism", 1);
    }

    public String groupId(String defaultGroup) {
        return params.get("group.id", defaultGroup);
    }

    // ---------- Doris（JDBC，MySQL 协议 9030） ----------
    public String dorisUrl() {
        return get("doris.url", "DORIS_JDBC_URL",
                "jdbc:mysql://doris-fe:9030/ads?useServerPrepStmts=false&rewriteBatchedStatements=true");
    }

    public String dorisUser() {
        return get("doris.user", "DORIS_USER", "root");
    }

    public String dorisPassword() {
        return get("doris.password", "DORIS_PASSWORD", "");
    }

    // ---------- Iceberg JdbcCatalog + MinIO ----------
    public String icebergUri() {
        return get("iceberg.uri", "ICEBERG_CATALOG_URI", "jdbc:postgresql://postgres:5432/iceberg_catalog");
    }

    public String icebergWarehouse() {
        return get("iceberg.warehouse", "ICEBERG_WAREHOUSE", "s3://warehouse/");
    }

    public String icebergJdbcUser() {
        return get("iceberg.jdbc.user", "POSTGRES_USER", "idap");
    }

    public String icebergJdbcPassword() {
        return get("iceberg.jdbc.password", "POSTGRES_PASSWORD", "idap_dev_pwd");
    }

    public String s3Endpoint() {
        return get("s3.endpoint", "MINIO_ENDPOINT", "http://minio:9000");
    }

    public String s3AccessKey() {
        return get("s3.access.key", "AWS_ACCESS_KEY_ID", "minioadmin");
    }

    public String s3SecretKey() {
        return get("s3.secret.key", "AWS_SECRET_ACCESS_KEY", "minioadmin_dev_pwd");
    }

    public String s3PathStyle() {
        return get("s3.path.style", "S3_PATH_STYLE_ACCESS", "true");
    }

    // ---------- 质量检查 ----------
    /** ERROR 级规则处理策略：route-dirty（路由脏数据通道，默认）| fail-job（失败阻断） */
    public String qualityErrorPolicy() {
        return params.get("quality.error-policy", "route-dirty");
    }

    /**
     * 统一 checkpoint 配置：EXACTLY_ONCE、外部化保留、固定延迟重启。
     */
    public void configureEnvironment(StreamExecutionEnvironment env) {
        env.setParallelism(parallelism());
        env.getConfig().setGlobalJobParameters(params);

        env.enableCheckpointing(checkpointIntervalMs(), CheckpointingMode.EXACTLY_ONCE);
        CheckpointConfig cp = env.getCheckpointConfig();
        cp.setMinPauseBetweenCheckpoints(10_000L);
        cp.setCheckpointTimeout(120_000L);
        cp.setTolerableCheckpointFailureNumber(3);
        cp.setExternalizedCheckpointCleanup(CheckpointConfig.ExternalizedCheckpointCleanup.RETAIN_ON_CANCELLATION);
        env.setStateBackend(new HashMapStateBackend());
        cp.setCheckpointStorage(checkpointDir());

        // 失败自动重启：3 次、间隔 10s；超过后作业失败，需人工介入（从 checkpoint/savepoint 恢复）
        env.setRestartStrategy(RestartStrategies.fixedDelayRestart(3, Time.seconds(10)));
    }

    /** 供 Flink Web UI 展示的 Configuration（保留参数以便排查） */
    public Configuration toConfiguration() {
        Configuration conf = new Configuration();
        params.toMap().forEach(conf::setString);
        return conf;
    }
}

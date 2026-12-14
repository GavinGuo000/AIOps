# ============================================================
# IDAP Flink 连接器镜像（契约 §2 固定版本，禁止 latest）
# 基于官方 flink:1.18.1，向 /opt/flink/lib 追加：
#   - flink-sql-connector-kafka 3.1.0-1.18   CDC SQL 的 Kafka sink / DWD 源
#   - flink-sql-connector-mysql-cdc 3.0.1    ingestion CDC SQL（mysql-cdc 源表）
#   - flink-connector-jdbc 3.1.2-1.18        Doris JDBC upsert（DwdToDwsJob）
#   - iceberg-flink-runtime-1.18 1.5.2       Iceberg SQL DDL/Catalog
#   - iceberg-aws-bundle 1.5.2               S3FileIO → MinIO
#   - postgresql 42.7.3                      JdbcCatalog 元数据库驱动
#   - flink-metrics-prometheus（发行包 opt/）Prometheus reporter（9249）
# 用途：flink-jobmanager / flink-taskmanager / flink-sql-gateway 共用；
#   DataStream 作业 jar（flink-jobs 卷）自带依赖，本镜像主要服务 SQL Gateway
#   的表工厂发现（SQL 连接器必须位于 classpath 而非 --jar）。
# 构建（Docker 宿主机）：docker build -t idap/flink:1.18.1-connectors infrastructure/docker/flink
# ============================================================

FROM flink:1.18.1

USER root
RUN set -eux; \
    apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*; \
    cp /opt/flink/opt/flink-metrics-prometheus_*.jar /opt/flink/lib/ 2>/dev/null \
      || cp /opt/flink/opt/flink-metrics-prometheus-1.18.1.jar /opt/flink/lib/; \
    cd /opt/flink/lib; \
    curl -fsSL -o flink-sql-connector-kafka-3.1.0-1.18.jar \
      https://repo1.maven.org/maven2/org/apache/flink/flink-sql-connector-kafka/3.1.0-1.18/flink-sql-connector-kafka-3.1.0-1.18.jar; \
    curl -fsSL -o flink-connector-jdbc-3.1.2-1.18.jar \
      https://repo1.maven.org/maven2/org/apache/flink/flink-connector-jdbc/3.1.2-1.18/flink-connector-jdbc-3.1.2-1.18.jar; \
    curl -fsSL -o flink-sql-connector-mysql-cdc-3.0.1.jar \
      https://repo1.maven.org/maven2/com/ververica/flink-sql-connector-mysql-cdc/3.0.1/flink-sql-connector-mysql-cdc-3.0.1.jar; \
    curl -fsSL -o iceberg-flink-runtime-1.18-1.5.2.jar \
      https://repo1.maven.org/maven2/org/apache/iceberg/iceberg-flink-runtime-1.18/1.5.2/iceberg-flink-runtime-1.18-1.5.2.jar; \
    curl -fsSL -o iceberg-aws-bundle-1.5.2.jar \
      https://repo1.maven.org/maven2/org/apache/iceberg/iceberg-aws-bundle/1.5.2/iceberg-aws-bundle-1.5.2.jar; \
    curl -fsSL -o postgresql-42.7.3.jar \
      https://repo1.maven.org/maven2/org/postgresql/postgresql/42.7.3/postgresql-42.7.3.jar; \
    chown -R flink:flink /opt/flink/lib
USER flink

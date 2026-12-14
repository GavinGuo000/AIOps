# ============================================================
# IDAP Spark 作业 init 镜像（契约 §12）
# 多阶段构建：maven 构建 fat-jar -> 拷贝到共享卷 spark-jobs（挂载点 /opt/spark-jobs）
# compose.infra/spark 中以 init 容器运行：
#   volumes: spark-jobs:/opt/spark-jobs
# spark-master/spark-worker/backend 通过同一命名卷读取 jar，
# 经 spark-submit 或 REST 6066 提交（cluster 模式要求 jar 路径各节点可见）
# 同时分发 SQL 模板目录到 /opt/spark-jobs/sql/（SparkSqlRunnerJob --sql-file 使用；
# 模板源自 src/main/resources/sql/，与 lakehouse/maintenance 保持同步）
# 构建（Docker 宿主机）：docker build -t idap/spark-jobs-init:1.0.0 .
# ============================================================

# ---------- 构建阶段 ----------
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
# 先拷贝 pom 利用依赖层缓存
COPY pom.xml .
RUN mvn -q -DskipTests dependency:go-offline
COPY src ./src
RUN mvn -q -DskipTests package
# 从 fat-jar 提取 SQL 模板资源（sql/maintenance/*.sql），供 init 分发到共享卷
RUN mkdir -p /build/dist && cd /build/dist && jar xf /build/target/idap-spark-jobs-1.0.0.jar sql

# ---------- 产物分发阶段（init 镜像） ----------
FROM alpine:3.19
# jar 与 SQL 模板先烘焙在镜像内，启动时拷贝到挂载的共享卷
COPY --from=build /build/target/idap-spark-jobs-1.0.0.jar /opt/spark-jobs-dist/
COPY --from=build /build/dist/sql /opt/spark-jobs-dist/sql
CMD ["sh", "-c", "cp -f /opt/spark-jobs-dist/*.jar /opt/spark-jobs/ && mkdir -p /opt/spark-jobs/sql && cp -rf /opt/spark-jobs-dist/sql/. /opt/spark-jobs/sql/ && echo '[spark-jobs-init] jar 与 SQL 模板已分发到共享卷 /opt/spark-jobs' && ls -l /opt/spark-jobs /opt/spark-jobs/sql"]
# ============================================================
# IDAP Spark 镜像（契约 §2：Spark 3.5.1 / Scala 2.12，禁止 latest）
# 基于 bitnami/spark:3.5.1，追加 s3a 支持所需 jar（契约矩阵未列，
# 但 Spark 作业写 s3a://warehouse/features/... 必需，偏差已在
# compose/README.md 注明）：
#   - hadoop-aws 3.3.4（S3AFileSystem，与 Spark 3.5 内嵌 Hadoop 版本一致）
#   - aws-java-sdk-bundle 1.12.262
# Iceberg runtime 由作业 fat-jar（idap-spark-jobs-1.0.0.jar）自带，不重复入镜像。
# 构建（Docker 宿主机）：docker build -t idap/spark:3.5.1-idap infrastructure/docker/spark
# ============================================================

FROM bitnami/spark:3.5.1

USER root
RUN set -eux; \
    cd /opt/bitnami/spark/jars; \
    curl -fsSL -o hadoop-aws-3.3.4.jar \
      https://repo1.maven.org/maven2/org/apache/hadoop/hadoop-aws/3.3.4/hadoop-aws-3.3.4.jar; \
    curl -fsSL -o aws-java-sdk-bundle-1.12.262.jar \
      https://repo1.maven.org/maven2/com/amazonaws/aws-java-sdk-bundle/1.12.262/aws-java-sdk-bundle-1.12.262.jar; \
    chown 1001:1001 hadoop-aws-3.3.4.jar aws-java-sdk-bundle-1.12.262.jar
USER 1001

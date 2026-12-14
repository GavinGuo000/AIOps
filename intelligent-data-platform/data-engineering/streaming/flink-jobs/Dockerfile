# ============================================================
# IDAP Flink 作业 init 镜像（契约 §12）
# 多阶段构建：maven 构建 fat-jar -> 拷贝到共享卷 flink-jobs（挂载点 /opt/flink-jobs）
# compose.infra/flink 中以 init 容器运行：
#   volumes: flink-jobs:/opt/flink-jobs
# jobmanager/taskmanager/backend 通过同一命名卷读取 jar 并经 REST 上传提交
# 构建（Docker 宿主机）：docker build -t idap/flink-jobs-init:1.0.0 .
# ============================================================

# ---------- 构建阶段 ----------
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
# 先拷贝 pom 利用依赖层缓存
COPY pom.xml .
RUN mvn -q -DskipTests dependency:go-offline
COPY src ./src
RUN mvn -q -DskipTests package

# ---------- 产物分发阶段（init 镜像） ----------
FROM alpine:3.19
# jar 先烘焙在镜像内，启动时拷贝到挂载的共享卷
COPY --from=build /build/target/idap-flink-jobs-1.0.0.jar /opt/flink-jobs-dist/
CMD ["sh", "-c", "cp -f /opt/flink-jobs-dist/*.jar /opt/flink-jobs/ && echo '[flink-jobs-init] jar 已分发到共享卷 /opt/flink-jobs' && ls -l /opt/flink-jobs"]

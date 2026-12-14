# ============================================================
# IDAP 后端镜像（契约 §12 多阶段：maven:3.9-eclipse-temurin-21 →
#   eclipse-temurin:21-jre-jammy）
# 构建上下文 = backend/（Maven 多模块，platform-web-api 为唯一启动模块）
# 构建（Docker 宿主机，仓库根目录）：
#   docker build -t idap/backend:1.0.0 backend
# ============================================================

# ---------- 构建阶段 ----------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
# 先拷贝父 pom 与各模块 pom，利用依赖层缓存
COPY pom.xml ./
COPY platform-common/pom.xml platform-common/
COPY platform-auth/pom.xml platform-auth/
COPY platform-system/pom.xml platform-system/
COPY platform-datasource/pom.xml platform-datasource/
COPY platform-ingestion/pom.xml platform-ingestion/
COPY platform-streaming/pom.xml platform-streaming/
COPY platform-lakehouse/pom.xml platform-lakehouse/
COPY platform-batch/pom.xml platform-batch/
COPY platform-serving/pom.xml platform-serving/
COPY platform-governance/pom.xml platform-governance/
COPY platform-scheduler/pom.xml platform-scheduler/
COPY platform-ml/pom.xml platform-ml/
COPY platform-ai/pom.xml platform-ai/
COPY platform-web-api/pom.xml platform-web-api/
RUN mvn -q -DskipTests dependency:go-offline || true
# 拷贝源码并打包（跳过测试；测试在 CI/宿主机执行）
COPY . .
RUN mvn -q -DskipTests package

# ---------- 运行阶段 ----------
FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
# 非 root 运行；curl 供 compose healthcheck 使用
RUN groupadd -r idap && useradd -r -g idap -d /app idap \
    && apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /build/platform-web-api/target/idap-backend.jar /app/app.jar
RUN mkdir -p /opt/idap/config && chown -R idap:idap /app /opt/idap
USER idap
EXPOSE 8080
ENV JAVA_OPTS="-XX:MaxRAMPercentage=70 -XX:+UseG1GC" \
    TZ=Asia/Shanghai
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]

# ============================================================
# IDAP Doris 初始化容器（一次性，compose.doris.yml 的 doris-init 服务）
# 基于 mysql:8.0.36（自带 mysql 客户端，与契约 MySQL 版本一致）
# 职责：等待 doris-fe 9030 可连 → 确认 BE 注册 Alive →
#       幂等执行 /sql/doris/01_ads.sql（挂载自仓库 sql/doris）
# 构建（Docker 宿主机）：docker build -t idap/doris-init:1.0.0 infrastructure/docker/doris-init
# ============================================================

FROM mysql:8.0.36

COPY init-doris.sh /usr/local/bin/init-doris.sh
RUN chmod +x /usr/local/bin/init-doris.sh

# 环境变量（compose 注入）：DORIS_FE_HOST / DORIS_QUERY_PORT / DORIS_USER / DORIS_PASSWORD
ENTRYPOINT ["/usr/local/bin/init-doris.sh"]

# ============================================================
# IDAP 统一部署入口
# 所有 Compose 文件共享 project name=idap、外部网络 idap-net
# 每个服务域可独立启动，互不阻塞
# ============================================================
COMPOSE := docker compose -p idap
COMPOSE_DIR := infrastructure/compose

.PHONY: help network infra-up kafka-up flink-up spark-up doris-up backend-up frontend-up ml-up ai-up monitoring-up \
        up down restart status logs build test health init sql-init clean

help:
	@echo "IDAP 常用命令："
	@echo "  make network        创建共享网络 idap-net"
	@echo "  make infra-up       启动 PostgreSQL/Redis/MinIO/MySQL"
	@echo "  make kafka-up       启动 Kafka"
	@echo "  make flink-up       启动 Flink JobManager/TaskManager"
	@echo "  make spark-up       启动 Spark Master/Worker"
	@echo "  make doris-up       启动 Doris FE/BE"
	@echo "  make ml-up          启动 MLflow/ml-api/model-serving"
	@echo "  make ai-up          启动 ai-api（可选 Ollama/Milvus：--profile）"
	@echo "  make backend-up     启动 Spring Boot 管理后端"
	@echo "  make frontend-up    启动 React 门户（Nginx）"
	@echo "  make monitoring-up  启动 Prometheus/Grafana/Loki"
	@echo "  make up             按依赖顺序启动全部服务"
	@echo "  make down           停止全部服务"
	@echo "  make status         查看服务状态"
	@echo "  make logs s=backend 查看指定服务日志"
	@echo "  make build          构建全部应用镜像"
	@echo "  make test           运行各域测试"
	@echo "  make health         健康检查"
	@echo "  make init           初始化存储桶/Topic/示例数据"

network:
	@docker network create idap-net 2>/dev/null || true

infra-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.infra.yml up -d

kafka-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.kafka.yml up -d

flink-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.flink.yml up -d

spark-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.spark.yml up -d

doris-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.doris.yml up -d

backend-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.backend.yml up -d

frontend-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.frontend.yml up -d

ml-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.ml.yml up -d

ai-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.ai.yml up -d

monitoring-up: network
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.monitoring.yml up -d

up: infra-up kafka-up flink-up spark-up doris-up ml-up ai-up backend-up frontend-up monitoring-up

down:
	@for f in $(COMPOSE_DIR)/compose.*.yml; do $(COMPOSE) -f $$f down --remove-orphans 2>/dev/null || true; done

restart: down up

status:
	@for f in $(COMPOSE_DIR)/compose.*.yml; do echo "== $$f =="; $(COMPOSE) -f $$f ps; done

logs:
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.$(s).yml logs -f --tail=200

build:
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.backend.yml build
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.frontend.yml build
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.ml.yml build
	$(COMPOSE) -f $(COMPOSE_DIR)/compose.ai.yml build

test:
	cd backend && mvn -q test
	cd frontend && npm test -- --run
	cd services/ml-api && python -m pytest -q
	cd services/ai-api && python -m pytest -q
	cd ml-platform && python -m pytest -q
	cd ai-platform && python -m pytest -q

health:
	bash scripts/health/check-all.sh

init:
	bash scripts/init/init-all.sh

sql-init:
	bash scripts/init/init-postgres.sh

clean:
	@for f in $(COMPOSE_DIR)/compose.*.yml; do $(COMPOSE) -f $$f down -v --remove-orphans 2>/dev/null || true; done

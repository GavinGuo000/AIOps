"""ml-api 配置（契约 §4：os.environ 封装，dev 默认值，密钥只从环境变量读取）。"""

from __future__ import annotations

from ml_platform import env


class Settings:
    """服务配置（环境变量封装，与根 .env.example 对齐）。"""

    def __init__(self):
        self.service_name = "ml-api"
        self.version = "1.0.0"
        self.host = env.env("ML_API_HOST", "0.0.0.0")
        self.port = env.env_int("ML_API_PORT", 8002)
        self.log_level = env.env("LOG_LEVEL", "INFO")
        # JWT（契约 §6：与 Java 共享 JWT_SECRET，HS256）
        self.jwt_secret = env.env("JWT_SECRET", "idap_dev_jwt_secret_change_me_in_prod_0123456789")
        self.jwt_expire_minutes = env.env_int("JWT_EXPIRE_MINUTES", 720)
        # 推理服务（部署启动时健康探测）
        self.model_serving_base_url = env.env("MODEL_SERVING_BASE_URL", "http://model-serving:8003").rstrip("/")
        # 数据/特征/模型文件目录
        self.upload_dir = env.env("ML_UPLOAD_DIR", "./data/ml/uploads")
        self.feature_dir = env.env("ML_FEATURE_DIR", "./data/ml/features")
        # 训练线程池
        self.training_workers = env.env_int("ML_TRAINING_WORKERS", 2)
        # 评估/预览单次最大行数
        self.max_eval_rows = env.env_int("ML_MAX_EVAL_ROWS", 100000)

    def database_url(self) -> str:
        """PostgreSQL 连接串（DATABASE_URL 可整体覆盖，测试用 sqlite）。"""
        override = env.env("DATABASE_URL")
        if override:
            return override
        return (
            f"postgresql+psycopg2://{env.postgres_user()}:{env.postgres_password()}"
            f"@{env.postgres_host()}:{env.postgres_port()}/{env.env('POSTGRES_DB', 'idap')}"
        )


settings = Settings()
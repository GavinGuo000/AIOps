"""ml-platform 统一异常定义。

服务层（ml-api / model-serving）捕获这些异常后映射为统一响应码：
- ServiceUnavailableError -> 50300（外部服务未连接）
- DatasetLoadError        -> 40000/50300（数据加载失败）
- ModelLoadError          -> 40400/50300（模型不存在或存储不可达）
- TrainingStoppedError    -> 训练被主动停止（状态 STOPPED，非错误）
"""


class MlPlatformError(Exception):
    """ml-platform 基础异常。"""


class ServiceUnavailableError(MlPlatformError):
    """外部服务（Spark/Iceberg/Doris/MLflow/MinIO）不可用或未配置。"""


class DatasetLoadError(MlPlatformError):
    """数据集加载失败（文件不存在、格式错误、SQL 非法等）。"""


class ModelLoadError(MlPlatformError):
    """模型加载失败（路径不存在、格式不识别、反序列化失败）。"""


class TrainingStoppedError(MlPlatformError):
    """训练任务被停止事件中断（正常控制流，非故障）。"""


class FeaturePipelineError(MlPlatformError):
    """特征工程配置非法或拟合失败。"""

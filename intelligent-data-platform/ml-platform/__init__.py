"""IDAP MLOps 算法与训练库（导入名 ml_platform）。

目录名 ml-platform 含连字符，无法直接作为 Python 包导入：
- 安装方式：pip install ./ml-platform（pyproject.toml 中做了包名映射）；
- 免安装方式：参见 tests/conftest.py 中的 bootstrap_ml_platform()。

子模块：
- datasets    数据集加载（CSV/Parquet/Iceberg/Doris）、预览、统计、划分
- features    Scikit-learn Pipeline 特征工程与版本保存
- algorithms  算法中心（sklearn/xgboost/pytorch/spark-ml）
- training    统一训练器
- evaluation  分类/回归/聚类评估指标
- experiments MLflow 实验封装
- registry    MLflow Model Registry 封装
- inference   模型加载与预测客户端
- monitoring  推理统计与漂移检测
"""

__version__ = "1.0.0"

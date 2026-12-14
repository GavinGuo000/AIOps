"""算法目录（元数据与参数说明的单一事实来源）。

- 每个算法条目包含：framework / task_type / description / module / class / params；
- params 为参数说明列表：{name, type, default, description, choices?, min?, max?}；
- 算法封装类的 get_params_spec() 直接引用本目录，避免两处维护；
- list_algorithms() 只读本目录（纯数据），不触发 torch/xgboost/pyspark 等重依赖导入。
"""

from __future__ import annotations


def _p(name: str, type_: str, default, description: str, choices=None, min_=None, max_=None) -> dict:
    """构造单个参数说明。"""
    spec = {"name": name, "type": type_, "default": default, "description": description}
    if choices is not None:
        spec["choices"] = choices
    if min_ is not None:
        spec["min"] = min_
    if max_ is not None:
        spec["max"] = max_
    return spec


# 训练通用参数（PyTorch 系列共用）
_TORCH_COMMON = [
    _p("epochs", "int", 50, "训练轮数", min_=1, max_=10000),
    _p("batch_size", "int", 32, "批大小", min_=1, max_=4096),
    _p("learning_rate", "float", 0.001, "Adam 学习率", min_=1e-6, max_=1.0),
    _p("weight_decay", "float", 0.0, "L2 正则系数", min_=0.0, max_=1.0),
    _p("task", "str", "regression", "任务类型（决定输出层与损失函数）", choices=["regression", "classification"]),
    _p("num_classes", "int", 2, "分类类别数（task=classification 时生效）", min_=2, max_=1000),
    _p("early_stop_patience", "int", 10, "早停耐心轮数（0 表示关闭早停）", min_=0, max_=1000),
    _p("random_state", "int", 42, "随机种子（保证 CPU 训练可复现）"),
]

ALGORITHM_CATALOG: dict[str, dict] = {
    # ---------------- Scikit-learn（7 个） ----------------
    "linear_regression": {
        "framework": "sklearn",
        "task_type": "regression",
        "description": "线性回归（普通最小二乘）。输入：数值特征矩阵 X (n_samples, n_features)，连续目标 y；输出：连续预测值。",
        "module": ".sklearn.linear_regression",
        "class": "LinearRegressionAlgorithm",
        "params": [
            _p("fit_intercept", "bool", True, "是否拟合截距"),
            _p("positive", "bool", False, "是否强制系数非负"),
            _p("copy_X", "bool", True, "是否复制 X（避免原地修改）"),
        ],
    },
    "logistic_regression": {
        "framework": "sklearn",
        "task_type": "classification",
        "description": "逻辑回归（线性分类）。输入：数值特征矩阵 X，离散标签 y；输出：类别标签，predict_proba 输出概率。",
        "module": ".sklearn.logistic_regression",
        "class": "LogisticRegressionAlgorithm",
        "params": [
            _p("C", "float", 1.0, "正则化强度倒数（越小正则越强）", min_=1e-6, max_=1e6),
            _p("penalty", "str", "l2", "正则化类型", choices=["l1", "l2", "elasticnet", "none"]),
            _p("solver", "str", "lbfgs", "优化求解器", choices=["lbfgs", "liblinear", "saga", "sag", "newton-cg"]),
            _p("max_iter", "int", 200, "最大迭代次数", min_=1, max_=10000),
        ],
    },
    "decision_tree": {
        "framework": "sklearn",
        "task_type": "classification",
        "description": "决策树（CART）。task=classification 用分类树（gini/entropy），task=regression 用回归树（squared_error）。输入：数值/编码后特征 X；输出：类别或连续值。",
        "module": ".sklearn.decision_tree",
        "class": "DecisionTreeAlgorithm",
        "params": [
            _p("task", "str", "classification", "任务类型", choices=["classification", "regression"]),
            _p("criterion", "str", "gini", "划分准则（回归树自动改用 squared_error）", choices=["gini", "entropy", "log_loss"]),
            _p("max_depth", "int", None, "最大树深（None 不限制）", min_=1, max_=100),
            _p("min_samples_split", "int", 2, "内部节点再划分所需最小样本数", min_=2),
            _p("min_samples_leaf", "int", 1, "叶节点最小样本数", min_=1),
            _p("random_state", "int", 42, "随机种子"),
        ],
    },
    "random_forest": {
        "framework": "sklearn",
        "task_type": "classification",
        "description": "随机森林（Bagging 集成）。task 支持分类/回归。输入：特征矩阵 X；输出：类别/连续值，分类可输出概率。",
        "module": ".sklearn.random_forest",
        "class": "RandomForestAlgorithm",
        "params": [
            _p("task", "str", "classification", "任务类型", choices=["classification", "regression"]),
            _p("n_estimators", "int", 100, "树数量", min_=1, max_=5000),
            _p("criterion", "str", "gini", "划分准则（回归树自动改用 squared_error）", choices=["gini", "entropy", "log_loss"]),
            _p("max_depth", "int", None, "最大树深（None 不限制）", min_=1, max_=100),
            _p("min_samples_split", "int", 2, "内部节点再划分所需最小样本数", min_=2),
            _p("random_state", "int", 42, "随机种子"),
            _p("n_jobs", "int", 1, "并行作业数（-1 用全部 CPU）"),
        ],
    },
    "kmeans": {
        "framework": "sklearn",
        "task_type": "clustering",
        "description": "K-Means 聚类（无监督）。输入：数值特征矩阵 X（无需 y）；输出：簇标签 0..k-1；评估：Silhouette/Davies-Bouldin。",
        "module": ".sklearn.kmeans",
        "class": "KMeansAlgorithm",
        "params": [
            _p("n_clusters", "int", 8, "簇数量 k", min_=2, max_=1000),
            _p("init", "str", "k-means++", "初始化方法", choices=["k-means++", "random"]),
            _p("n_init", "int", 10, "不同初始化的运行次数", min_=1, max_=100),
            _p("max_iter", "int", 300, "单次运行最大迭代", min_=1, max_=10000),
            _p("random_state", "int", 42, "随机种子"),
        ],
    },
    "pca": {
        "framework": "sklearn",
        "task_type": "decomposition",
        "description": "主成分分析（降维，无监督）。输入：数值特征矩阵 X；输出：降维后矩阵 (n_samples, n_components)；评估：解释方差比。",
        "module": ".sklearn.pca",
        "class": "PCAAlgorithm",
        "params": [
            _p("n_components", "int", 2, "保留主成分数（整数；0<float<1 表示累计解释方差比例）", min_=1),
            _p("whiten", "bool", False, "是否白化（成分方差归一）"),
            _p("svd_solver", "str", "auto", "SVD 求解器", choices=["auto", "full", "covariance_eigh", "arpack", "randomized"]),
        ],
    },
    "isolation_forest": {
        "framework": "sklearn",
        "task_type": "anomaly",
        "description": "孤立森林（异常检测，无监督）。输入：数值特征矩阵 X；输出：1 正常 / -1 异常；decision_function 输出异常得分（越小越异常）。",
        "module": ".sklearn.isolation_forest",
        "class": "IsolationForestAlgorithm",
        "params": [
            _p("n_estimators", "int", 100, "孤立树数量", min_=1, max_=5000),
            _p("contamination", "float", "auto", "异常比例（'auto' 或 (0, 0.5]）"),
            _p("max_samples", "str", "auto", "每棵树采样数（'auto' 或整数）"),
            _p("random_state", "int", 42, "随机种子"),
        ],
    },
    # ---------------- XGBoost（2 个） ----------------
    "xgb_regressor": {
        "framework": "xgboost",
        "task_type": "regression",
        "description": "XGBoost 梯度提升回归。输入：数值特征矩阵 X（DataFrame/ndarray），连续目标 y；输出：连续预测值。销售额预测案例默认算法。",
        "module": ".xgboost.xgb_regressor",
        "class": "XGBRegressorAlgorithm",
        "params": [
            _p("n_estimators", "int", 100, " boosting 轮数（树数量）", min_=1, max_=10000),
            _p("max_depth", "int", 6, "单棵树最大深度", min_=1, max_=30),
            _p("learning_rate", "float", 0.1, "学习率（eta）", min_=1e-4, max_=1.0),
            _p("subsample", "float", 1.0, "行采样比例", min_=0.1, max_=1.0),
            _p("colsample_bytree", "float", 1.0, "列采样比例", min_=0.1, max_=1.0),
            _p("reg_lambda", "float", 1.0, "L2 正则", min_=0.0),
            _p("objective", "str", "reg:squarederror", "目标函数", choices=["reg:squarederror", "reg:absoluteerror", "reg:pseudohubererror"]),
            _p("random_state", "int", 42, "随机种子"),
            _p("n_jobs", "int", 1, "并行线程数"),
        ],
    },
    "xgb_classifier": {
        "framework": "xgboost",
        "task_type": "classification",
        "description": "XGBoost 梯度提升分类。输入：数值特征矩阵 X，离散标签 y（0..K-1）；输出：类别标签，predict_proba 输出概率。",
        "module": ".xgboost.xgb_classifier",
        "class": "XGBClassifierAlgorithm",
        "params": [
            _p("n_estimators", "int", 100, "boosting 轮数", min_=1, max_=10000),
            _p("max_depth", "int", 6, "单棵树最大深度", min_=1, max_=30),
            _p("learning_rate", "float", 0.1, "学习率（eta）", min_=1e-4, max_=1.0),
            _p("subsample", "float", 1.0, "行采样比例", min_=0.1, max_=1.0),
            _p("colsample_bytree", "float", 1.0, "列采样比例", min_=0.1, max_=1.0),
            _p("reg_lambda", "float", 1.0, "L2 正则", min_=0.0),
            _p("objective", "str", "binary:logistic", "目标函数（多分类自动切 multi:softprob）", choices=["binary:logistic", "multi:softmax"]),
            _p("eval_metric", "str", "logloss", "评估指标"),
            _p("random_state", "int", 42, "随机种子"),
            _p("n_jobs", "int", 1, "并行线程数"),
        ],
    },
    # ---------------- PyTorch（6 个，CPU 可跑） ----------------
    "torch_mlp": {
        "framework": "pytorch",
        "task_type": "regression",
        "description": "多层感知机（全连接网络）。输入：X (n_samples, input_dim) 数值矩阵；task=regression 输出连续值，classification 输出类别。CPU 训练。",
        "module": ".pytorch.mlp",
        "class": "MLPAlgorithm",
        "params": [
            _p("hidden_dims", "list[int]", [64, 32], "各隐藏层维度"),
            _p("dropout", "float", 0.1, "Dropout 比例", min_=0.0, max_=0.9),
            *_TORCH_COMMON,
        ],
    },
    "torch_cnn": {
        "framework": "pytorch",
        "task_type": "regression",
        "description": "一维卷积网络（序列/定长向量）。输入：X (n_samples, seq_len, n_channels) 或扁平 (n_samples, L)（视为单通道）；两层 Conv1d+池化后接全连接输出。CPU 训练。",
        "module": ".pytorch.cnn",
        "class": "CNNAlgorithm",
        "params": [
            _p("num_filters", "int", 16, "卷积核数量", min_=1, max_=512),
            _p("kernel_size", "int", 3, "卷积核大小", min_=1, max_=15),
            _p("hidden_dim", "int", 32, "输出全连接隐藏层维度", min_=1, max_=1024),
            _p("dropout", "float", 0.1, "Dropout 比例", min_=0.0, max_=0.9),
            *_TORCH_COMMON,
        ],
    },
    "torch_rnn": {
        "framework": "pytorch",
        "task_type": "regression",
        "description": "循环神经网络（Vanilla RNN，多对一）。输入：X (n_samples, seq_len, input_size)；取最后时刻隐状态接全连接输出。CPU 训练。",
        "module": ".pytorch.rnn",
        "class": "RNNAlgorithm",
        "params": [
            _p("hidden_dim", "int", 32, "隐状态维度", min_=1, max_=1024),
            _p("num_layers", "int", 1, "RNN 层数", min_=1, max_=8),
            _p("bidirectional", "bool", False, "是否双向"),
            _p("dropout", "float", 0.0, "层间 Dropout（num_layers>1 时生效）", min_=0.0, max_=0.9),
            *_TORCH_COMMON,
        ],
    },
    "torch_lstm": {
        "framework": "pytorch",
        "task_type": "regression",
        "description": "长短期记忆网络（LSTM，多对一）。输入：X (n_samples, seq_len, input_size)；取最后时刻隐状态输出。CPU 训练。",
        "module": ".pytorch.lstm",
        "class": "LSTMAlgorithm",
        "params": [
            _p("hidden_dim", "int", 32, "隐状态维度", min_=1, max_=1024),
            _p("num_layers", "int", 1, "LSTM 层数", min_=1, max_=8),
            _p("bidirectional", "bool", False, "是否双向"),
            _p("dropout", "float", 0.0, "层间 Dropout（num_layers>1 时生效）", min_=0.0, max_=0.9),
            *_TORCH_COMMON,
        ],
    },
    "torch_gru": {
        "framework": "pytorch",
        "task_type": "regression",
        "description": "门控循环单元（GRU，多对一）。输入：X (n_samples, seq_len, input_size)；取最后时刻隐状态输出。CPU 训练。",
        "module": ".pytorch.gru",
        "class": "GRUAlgorithm",
        "params": [
            _p("hidden_dim", "int", 32, "隐状态维度", min_=1, max_=1024),
            _p("num_layers", "int", 1, "GRU 层数", min_=1, max_=8),
            _p("bidirectional", "bool", False, "是否双向"),
            _p("dropout", "float", 0.0, "层间 Dropout（num_layers>1 时生效）", min_=0.0, max_=0.9),
            *_TORCH_COMMON,
        ],
    },
    "torch_transformer": {
        "framework": "pytorch",
        "task_type": "regression",
        "description": "Transformer Encoder（位置编码 + 多头自注意力，多对一）。输入：X (n_samples, seq_len, input_size)，input_size 需能被 d_model 整除或经线性投影；均值池化后输出。CPU 训练。",
        "module": ".pytorch.transformer",
        "class": "TransformerAlgorithm",
        "params": [
            _p("d_model", "int", 32, "模型维度", min_=2, max_=1024),
            _p("nhead", "int", 2, "注意力头数（需整除 d_model）", min_=1, max_=16),
            _p("num_layers", "int", 1, "Encoder 层数", min_=1, max_=12),
            _p("dim_feedforward", "int", 64, "前馈层维度", min_=1, max_=4096),
            _p("dropout", "float", 0.1, "Dropout 比例", min_=0.0, max_=0.9),
            *_TORCH_COMMON,
        ],
    },
    # ---------------- Spark MLlib（5 个示例） ----------------
    "spark_logistic_regression": {
        "framework": "spark-ml",
        "task_type": "classification",
        "description": "Spark MLlib 逻辑回归（分布式）。输入：pandas/Spark DataFrame（特征列自动 VectorAssembler 为 features 向量，标签列 label）；输出：预测 DataFrame（prediction/probability）。需要 pyspark==3.5.1 与 Java。",
        "module": ".spark_ml.logistic_regression",
        "class": "SparkLogisticRegressionAlgorithm",
        "params": [
            _p("max_iter", "int", 100, "最大迭代次数", min_=1, max_=1000),
            _p("reg_param", "float", 0.0, "正则化系数", min_=0.0),
            _p("elastic_net_param", "float", 0.0, "L1/L2 混合比例（0=L2，1=L1）", min_=0.0, max_=1.0),
            _p("family", "str", "auto", "标签分布族", choices=["auto", "binomial", "multinomial"]),
            _p("label_col", "str", "label", "标签列名"),
        ],
    },
    "spark_random_forest": {
        "framework": "spark-ml",
        "task_type": "classification",
        "description": "Spark MLlib 随机森林（分布式，分类/回归）。输入：DataFrame（特征列自动组装）；输出：预测 DataFrame。需要 pyspark 与 Java。",
        "module": ".spark_ml.random_forest",
        "class": "SparkRandomForestAlgorithm",
        "params": [
            _p("task", "str", "classification", "任务类型", choices=["classification", "regression"]),
            _p("num_trees", "int", 20, "树数量", min_=1, max_=1000),
            _p("max_depth", "int", 5, "最大树深", min_=1, max_=30),
            _p("seed", "int", 42, "随机种子"),
            _p("label_col", "str", "label", "标签列名"),
        ],
    },
    "spark_gbt": {
        "framework": "spark-ml",
        "task_type": "classification",
        "description": "Spark MLlib 梯度提升树 GBT（分布式，分类/回归）。输入：DataFrame；输出：预测 DataFrame。需要 pyspark 与 Java。",
        "module": ".spark_ml.gbt",
        "class": "SparkGBTAlgorithm",
        "params": [
            _p("task", "str", "classification", "任务类型", choices=["classification", "regression"]),
            _p("max_iter", "int", 20, "boosting 轮数", min_=1, max_=1000),
            _p("max_depth", "int", 5, "最大树深", min_=1, max_=30),
            _p("step_size", "float", 0.1, "学习率", min_=1e-4, max_=1.0),
            _p("seed", "int", 42, "随机种子"),
            _p("label_col", "str", "label", "标签列名"),
        ],
    },
    "spark_kmeans": {
        "framework": "spark-ml",
        "task_type": "clustering",
        "description": "Spark MLlib K-Means（分布式聚类）。输入：DataFrame（无需标签）；输出：簇标签 DataFrame（prediction）。评估用 ClusteringEvaluator（Silhouette）。需要 pyspark 与 Java。",
        "module": ".spark_ml.kmeans",
        "class": "SparkKMeansAlgorithm",
        "params": [
            _p("k", "int", 2, "簇数量", min_=2, max_=1000),
            _p("max_iter", "int", 20, "最大迭代", min_=1, max_=1000),
            _p("seed", "int", 42, "随机种子"),
        ],
    },
    "spark_als": {
        "framework": "spark-ml",
        "task_type": "recommendation",
        "description": "Spark MLlib ALS 协同过滤（隐式/显式评分推荐）。输入：评分 DataFrame（user_id/item_id/rating 三列，整数 ID）；输出：推荐 DataFrame（user, item, prediction）。评估：RMSE。需要 pyspark 与 Java。",
        "module": ".spark_ml.als",
        "class": "SparkALSAlgorithm",
        "params": [
            _p("rank", "int", 10, "隐因子维度", min_=1, max_=500),
            _p("max_iter", "int", 10, "迭代次数", min_=1, max_=100),
            _p("reg_param", "float", 0.1, "正则化系数", min_=0.0),
            _p("user_col", "str", "user_id", "用户列名"),
            _p("item_col", "str", "item_id", "物品列名"),
            _p("rating_col", "str", "rating", "评分列名"),
            _p("cold_start_strategy", "str", "drop", "冷启动策略", choices=["drop", "nan"]),
        ],
    },
}


def get_meta(name: str) -> dict:
    """获取算法元数据（不存在时抛 KeyError）。"""
    if name not in ALGORITHM_CATALOG:
        raise KeyError(f"未知算法: {name}（可用: {sorted(ALGORITHM_CATALOG)}）")
    return ALGORITHM_CATALOG[name]

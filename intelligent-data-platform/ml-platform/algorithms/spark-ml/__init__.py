"""Spark MLlib 算法示例（5 个）：LogisticRegression/RandomForest/GBT/KMeans/ALS。

依赖 pyspark==3.5.1 与 Java（可选依赖，未安装时抛 ServiceUnavailableError）。
统一接口与 sklearn 系列一致：get_params_spec/train/evaluate/predict/save/load；
区别：predict 返回 Spark 预测 DataFrame（含 prediction 列）。
"""

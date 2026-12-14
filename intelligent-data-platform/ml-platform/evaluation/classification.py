"""分类评估指标：Accuracy / Precision / Recall / F1 / ROC-AUC / 混淆矩阵。

输入:
    y_true: 真实标签（array-like）
    y_pred: 预测标签（array-like）
    y_score: 可选预测概率/得分（正类概率或 decision_function；多分类为 (n, n_classes)）
输出:
    dict（全部 JSON 安全）:
    {
      "accuracy": float,
      "precisionMacro"/"recallMacro"/"f1Macro": float,
      "precisionWeighted"/"recallWeighted"/"f1Weighted": float,
      "rocAuc": float | None（未提供 y_score 时为 None）,
      "confusionMatrix": [[int]], "labels": [...],
      "perClass": {label: {"precision","recall","f1","support"}}
    }
"""

from __future__ import annotations

import numpy as np
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    precision_recall_fscore_support,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
)


def classification_metrics(y_true, y_pred, y_score=None, labels=None) -> dict:
    """计算分类全套指标（zero_division=0，避免空类别告警）。"""
    y_true = np.asarray(y_true)
    y_pred = np.asarray(y_pred)
    if y_true.shape[0] != y_pred.shape[0]:
        raise ValueError("y_true 与 y_pred 长度不一致")
    if labels is None:
        labels = np.unique(np.concatenate([y_true, y_pred])).tolist()

    precision, recall, f1, support = precision_recall_fscore_support(
        y_true, y_pred, labels=labels, zero_division=0
    )
    result: dict = {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precisionMacro": float(precision_score(y_true, y_pred, average="macro", zero_division=0)),
        "recallMacro": float(recall_score(y_true, y_pred, average="macro", zero_division=0)),
        "f1Macro": float(f1_score(y_true, y_pred, average="macro", zero_division=0)),
        "precisionWeighted": float(precision_score(y_true, y_pred, average="weighted", zero_division=0)),
        "recallWeighted": float(recall_score(y_true, y_pred, average="weighted", zero_division=0)),
        "f1Weighted": float(f1_score(y_true, y_pred, average="weighted", zero_division=0)),
        "confusionMatrix": confusion_matrix(y_true, y_pred, labels=labels).tolist(),
        "labels": [label.item() if hasattr(label, "item") else label for label in labels],
        "perClass": {
            str(label): {
                "precision": float(precision[i]),
                "recall": float(recall[i]),
                "f1": float(f1[i]),
                "support": int(support[i]),
            }
            for i, label in enumerate(labels)
        },
        "rocAuc": None,
    }

    if y_score is not None:
        y_score = np.asarray(y_score)
        try:
            if y_score.ndim == 1 or (y_score.ndim == 2 and y_score.shape[1] == 1):
                # 二分类：正类概率
                score = y_score.ravel()
                result["rocAuc"] = float(roc_auc_score(y_true, score))
            elif y_score.ndim == 2 and y_score.shape[1] == 2:
                result["rocAuc"] = float(roc_auc_score(y_true, y_score[:, 1]))
            else:
                result["rocAuc"] = float(
                    roc_auc_score(y_true, y_score, multi_class="ovr", average="macro", labels=labels)
                )
        except ValueError:
            # 单类别等无法计算 AUC 的场景：显式置 None，不伪造数值
            result["rocAuc"] = None
    return result

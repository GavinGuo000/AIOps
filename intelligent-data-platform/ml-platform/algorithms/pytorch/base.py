"""PyTorch 算法通用基类：CPU 训练循环、早停、停止事件、保存/加载。

子类只需实现 _build_model(input_shape) 返回 nn.Module：
- 回归输出 (batch, 1)，分类输出 (batch, num_classes)。
训练支持 stop_event（threading.Event）：每轮/每批检查，触发即抛 TrainingStoppedError，
供统一训练器实现“停止训练任务”。
"""

from __future__ import annotations

import logging
import os
from abc import abstractmethod

import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from ...exceptions import ModelLoadError, TrainingStoppedError
from ...evaluation import classification_metrics, regression_metrics
from ..base import BaseAlgorithm

logger = logging.getLogger(__name__)

# 契约：CPU 可跑，禁止依赖 GPU
DEVICE = torch.device("cpu")


class TorchAlgorithmBase(BaseAlgorithm):
    """PyTorch 监督模型基类（task 参数切换回归/分类）。"""

    framework = "pytorch"
    task_type = "regression"

    def __init__(self, **params):
        super().__init__(**params)
        self.task_type = self.params.get("task", "regression")
        self.input_shape_: tuple | None = None

    # ---------- 子类钩子 ----------
    @abstractmethod
    def _build_model(self, input_shape: tuple) -> nn.Module:
        """根据输入形状（不含 batch 维）构建网络。"""

    def _prepare_X(self, X) -> np.ndarray:
        """输入预处理（默认转 float32 数组；CNN 覆写以支持扁平输入）。"""
        return np.asarray(X, dtype=np.float32)

    # ---------- 训练 ----------
    def train(self, X, y=None, stop_event=None, **kwargs) -> dict:
        """训练入口（CPU）。

        输入: X 特征数组；y 目标（回归 float / 分类 int 标签）；
              stop_event 可选停止事件（每批检查）。
        输出: {"epochsRun","finalLoss","lossHistory","device","inputShape","nSamples"}
        """
        if y is None:
            raise ValueError("PyTorch 监督模型训练需要目标 y")
        p = self.params
        torch.manual_seed(int(p["random_state"]))
        np.random.seed(int(p["random_state"]))

        X_arr = self._prepare_X(X)
        y_arr = np.asarray(y)
        if X_arr.shape[0] != y_arr.shape[0]:
            raise ValueError("X 与 y 样本数不一致")
        self.input_shape_ = tuple(X_arr.shape[1:])

        model = self._build_model(self.input_shape_).to(DEVICE)
        optimizer = torch.optim.Adam(
            model.parameters(), lr=float(p["learning_rate"]), weight_decay=float(p["weight_decay"])
        )
        if self.task_type == "classification":
            loss_fn = nn.CrossEntropyLoss()
            y_tensor = torch.tensor(y_arr, dtype=torch.long)
        else:
            loss_fn = nn.MSELoss()
            y_tensor = torch.tensor(y_arr, dtype=torch.float32).reshape(-1)

        dataset = TensorDataset(torch.tensor(X_arr, dtype=torch.float32), y_tensor)
        loader = DataLoader(dataset, batch_size=int(p["batch_size"]), shuffle=True)

        best_loss = float("inf")
        bad_epochs = 0
        patience = int(p["early_stop_patience"])
        history: list[float] = []
        epochs_run = 0

        for epoch in range(int(p["epochs"])):
            self._check_stop(stop_event)
            model.train()
            total_loss, total_n = 0.0, 0
            for xb, yb in loader:
                self._check_stop(stop_event)
                xb, yb = xb.to(DEVICE), yb.to(DEVICE)
                optimizer.zero_grad()
                out = model(xb)
                if self.task_type == "regression":
                    out = out.reshape(-1)
                loss = loss_fn(out, yb)
                loss.backward()
                optimizer.step()
                total_loss += float(loss.item()) * len(xb)
                total_n += len(xb)
            epoch_loss = total_loss / max(total_n, 1)
            history.append(round(epoch_loss, 6))
            epochs_run = epoch + 1

            # 早停（基于训练损失；独立验证集评估由统一训练器完成）
            if epoch_loss < best_loss - 1e-6:
                best_loss = epoch_loss
                bad_epochs = 0
            else:
                bad_epochs += 1
                if patience > 0 and bad_epochs >= patience:
                    logger.info("%s 早停于 epoch %d (loss=%.6f)", self.name, epochs_run, epoch_loss)
                    break

        model.eval()
        self.model = model
        self.is_fitted = True
        self.training_info = {
            "algorithm": self.name,
            "epochsRun": epochs_run,
            "finalLoss": history[-1] if history else None,
            "lossHistory": history,
            "device": "cpu",
            "inputShape": list(self.input_shape_),
            "nSamples": int(X_arr.shape[0]),
        }
        logger.info("训练完成: %s epochs=%d loss=%.6f", self.name, epochs_run, history[-1] if history else -1)
        return dict(self.training_info)

    @staticmethod
    def _check_stop(stop_event):
        if stop_event is not None and stop_event.is_set():
            raise TrainingStoppedError("训练任务已被停止")

    # ---------- 预测 ----------
    def _forward(self, X) -> np.ndarray:
        self._check_fitted()
        X_arr = self._prepare_X(X)
        model = self.model.eval()
        outputs = []
        with torch.no_grad():
            for start in range(0, len(X_arr), 256):
                xb = torch.tensor(X_arr[start: start + 256], dtype=torch.float32, device=DEVICE)
                outputs.append(model(xb).cpu().numpy())
        return np.concatenate(outputs, axis=0) if outputs else np.empty((0,))

    def predict(self, X):
        """回归 → (n,) 连续值；分类 → (n,) 类别标签。"""
        out = self._forward(X)
        if self.task_type == "classification":
            return np.argmax(out, axis=1)
        return out.reshape(-1)

    def predict_proba(self, X) -> np.ndarray:
        """分类概率 (n, num_classes)（softmax）。"""
        if self.task_type != "classification":
            raise ValueError("仅分类任务支持 predict_proba")
        out = self._forward(X)
        shifted = out - out.max(axis=1, keepdims=True)
        exp = np.exp(shifted)
        return exp / exp.sum(axis=1, keepdims=True)

    # ---------- 评估 ----------
    def evaluate(self, X, y=None) -> dict:
        if y is None:
            raise ValueError("评估需要真实目标 y")
        if self.task_type == "classification":
            return classification_metrics(y, self.predict(X), y_score=self.predict_proba(X))
        return regression_metrics(y, self.predict(X))

    # ---------- 持久化 ----------
    def save(self, path: str) -> str:
        """保存 state_dict + 结构参数（torch.save，CPU 权重）。"""
        self._check_fitted()
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        torch.save(
            {
                "algorithm": self.name,
                "framework": self.framework,
                "taskType": self.task_type,
                "params": self.params,
                "stateDict": self.model.state_dict(),
                "inputShape": list(self.input_shape_ or ()),
                "trainingInfo": self.training_info,
            },
            path,
        )
        logger.info("PyTorch 模型已保存: %s (%s)", path, self.name)
        return path

    @classmethod
    def load(cls, path: str) -> "TorchAlgorithmBase":
        """加载 torch 模型文件并重建网络结构。"""
        if not os.path.isfile(path):
            raise ModelLoadError(f"模型文件不存在: {path}")
        try:
            payload = torch.load(path, map_location=DEVICE)
        except Exception as exc:
            raise ModelLoadError(f"PyTorch 模型反序列化失败: {path}: {exc}") from exc
        if not isinstance(payload, dict) or "stateDict" not in payload:
            raise ModelLoadError(f"PyTorch 模型文件格式不识别: {path}")
        instance = cls(**payload.get("params", {}))
        instance.input_shape_ = tuple(payload.get("inputShape", ()))
        instance.model = instance._build_model(instance.input_shape_).to(DEVICE)
        instance.model.load_state_dict(payload["stateDict"])
        instance.model.eval()
        instance.is_fitted = True
        instance.training_info = payload.get("trainingInfo", {})
        return instance

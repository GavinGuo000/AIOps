"""MLP 多层感知机（PyTorch，CPU）。

参数说明: hidden_dims/dropout + 通用训练参数（epochs/batch_size/learning_rate/
          weight_decay/task/num_classes/early_stop_patience/random_state）。
输入格式: X (n_samples, input_dim) float 矩阵；y 连续值（回归）或 int 标签（分类）。
输出格式: predict → (n_samples,)；分类 predict_proba → (n_samples, num_classes)。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

import torch
from torch import nn

from .base import TorchAlgorithmBase


class MLPNet(nn.Module):
    """全连接网络：Linear-ReLU-Dropout 堆叠 + 输出层。"""

    def __init__(self, input_dim: int, hidden_dims: list[int], dropout: float, output_dim: int):
        super().__init__()
        layers: list[nn.Module] = []
        prev = input_dim
        for dim in hidden_dims:
            layers += [nn.Linear(prev, int(dim)), nn.ReLU(), nn.Dropout(dropout)]
            prev = int(dim)
        layers.append(nn.Linear(prev, output_dim))
        self.net = nn.Sequential(*layers)

    def forward(self, x):
        return self.net(x)


class MLPAlgorithm(TorchAlgorithmBase):
    """MLP 封装（task 切换回归/分类）。"""

    name = "torch_mlp"

    def _build_model(self, input_shape: tuple) -> nn.Module:
        if len(input_shape) != 1:
            raise ValueError(f"MLP 输入需为 (n_samples, input_dim)，实际形状 {input_shape}")
        p = self.params
        output_dim = int(p["num_classes"]) if self.task_type == "classification" else 1
        return MLPNet(
            input_dim=int(input_shape[0]),
            hidden_dims=list(p["hidden_dims"]),
            dropout=float(p["dropout"]),
            output_dim=output_dim,
        )

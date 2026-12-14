"""CNN 一维卷积网络（PyTorch，CPU）。

参数说明: num_filters/kernel_size/hidden_dim/dropout + 通用训练参数。
输入格式: X (n_samples, seq_len, n_channels)；也接受扁平 (n_samples, L)（视为单通道）。
          y 连续值（回归）或 int 标签（分类）。
输出格式: predict → (n_samples,)；分类 predict_proba → (n_samples, num_classes)。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
结构: Conv1d-ReLU-(MaxPool)-Conv1d-ReLU-AdaptiveAvgPool-FC-输出。
"""

from __future__ import annotations

import numpy as np
import torch
from torch import nn

from .base import TorchAlgorithmBase


class CNN1dNet(nn.Module):
    """两层一维卷积 + 全局平均池化 + 全连接输出。"""

    def __init__(self, seq_len: int, channels: int, num_filters: int, kernel_size: int,
                 hidden_dim: int, dropout: float, output_dim: int):
        super().__init__()
        padding = kernel_size // 2
        self.conv1 = nn.Conv1d(channels, num_filters, kernel_size, padding=padding)
        self.conv2 = nn.Conv1d(num_filters, num_filters * 2, kernel_size, padding=padding)
        # 序列长度 >= 2 才做池化，避免长度 1 时池化报错
        self.pool = nn.MaxPool1d(2) if seq_len >= 2 else nn.Identity()
        self.gap = nn.AdaptiveAvgPool1d(1)
        self.head = nn.Sequential(
            nn.Linear(num_filters * 2, hidden_dim),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(hidden_dim, output_dim),
        )

    def forward(self, x):
        # x: (batch, seq_len, channels) → (batch, channels, seq_len)
        x = x.permute(0, 2, 1)
        x = torch.relu(self.conv1(x))
        x = self.pool(x)
        x = torch.relu(self.conv2(x))
        x = self.gap(x).flatten(1)
        return self.head(x)


class CNNAlgorithm(TorchAlgorithmBase):
    """CNN 封装（序列输入，CPU 训练）。"""

    name = "torch_cnn"

    def _prepare_X(self, X) -> np.ndarray:
        arr = np.asarray(X, dtype=np.float32)
        if arr.ndim == 2:
            # 扁平向量视为单通道序列 (n, L, 1)
            arr = arr[:, :, None]
        if arr.ndim != 3:
            raise ValueError(f"CNN 输入需为 (n, seq_len, channels) 或 (n, L)，实际维度 {arr.ndim}")
        return arr

    def _build_model(self, input_shape: tuple) -> nn.Module:
        if len(input_shape) != 2:
            raise ValueError(f"CNN 输入形状需为 (seq_len, channels)，实际 {input_shape}")
        p = self.params
        output_dim = int(p["num_classes"]) if self.task_type == "classification" else 1
        return CNN1dNet(
            seq_len=int(input_shape[0]),
            channels=int(input_shape[1]),
            num_filters=int(p["num_filters"]),
            kernel_size=int(p["kernel_size"]),
            hidden_dim=int(p["hidden_dim"]),
            dropout=float(p["dropout"]),
            output_dim=output_dim,
        )

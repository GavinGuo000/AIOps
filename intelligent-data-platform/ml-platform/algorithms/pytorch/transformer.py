"""Transformer Encoder（PyTorch，CPU，多对一）。

参数说明: d_model/nhead/num_layers/dim_feedforward/dropout + 通用训练参数。
输入格式: X (n_samples, seq_len, input_size)（input_size 经线性投影到 d_model）；
          y 连续值或 int 标签。
输出格式: predict → (n_samples,)；分类 predict_proba → (n_samples, num_classes)。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
结构: 输入投影 + 正弦位置编码 + TransformerEncoder(norm_first) + 序列均值池化 + 输出层。
"""

from __future__ import annotations

import math

import torch
from torch import nn

from .base import TorchAlgorithmBase


class PositionalEncoding(nn.Module):
    """正弦/余弦位置编码（batch_first）。"""

    def __init__(self, d_model: int, max_len: int = 5000):
        super().__init__()
        pe = torch.zeros(max_len, d_model)
        position = torch.arange(0, max_len, dtype=torch.float32).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2, dtype=torch.float32) * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(position * div_term)
        pe[:, 1::2] = torch.cos(position * div_term[: pe[:, 1::2].shape[1]])
        self.register_buffer("pe", pe.unsqueeze(0))

    def forward(self, x):
        return x + self.pe[:, : x.size(1), :]


class TransformerNet(nn.Module):
    """Encoder + 均值池化输出网络。"""

    def __init__(self, input_size: int, d_model: int, nhead: int, num_layers: int,
                 dim_feedforward: int, dropout: float, output_dim: int):
        super().__init__()
        self.proj = nn.Linear(input_size, d_model)
        self.pos = PositionalEncoding(d_model)
        layer = nn.TransformerEncoderLayer(
            d_model=d_model,
            nhead=nhead,
            dim_feedforward=dim_feedforward,
            dropout=dropout,
            batch_first=True,
            norm_first=True,
        )
        self.encoder = nn.TransformerEncoder(layer, num_layers=num_layers)
        self.head = nn.Linear(d_model, output_dim)

    def forward(self, x):
        x = self.pos(self.proj(x))
        x = self.encoder(x)
        return self.head(x.mean(dim=1))


class TransformerAlgorithm(TorchAlgorithmBase):
    """Transformer 封装（d_model 需被 nhead 整除）。"""

    name = "torch_transformer"

    def _build_model(self, input_shape: tuple) -> nn.Module:
        if len(input_shape) != 2:
            raise ValueError(f"Transformer 输入形状需为 (seq_len, input_size)，实际 {input_shape}")
        p = self.params
        d_model, nhead = int(p["d_model"]), int(p["nhead"])
        if d_model % nhead != 0:
            raise ValueError(f"d_model({d_model}) 必须能被 nhead({nhead}) 整除")
        output_dim = int(p["num_classes"]) if self.task_type == "classification" else 1
        return TransformerNet(
            input_size=int(input_shape[1]),
            d_model=d_model,
            nhead=nhead,
            num_layers=int(p["num_layers"]),
            dim_feedforward=int(p["dim_feedforward"]),
            dropout=float(p["dropout"]),
            output_dim=output_dim,
        )

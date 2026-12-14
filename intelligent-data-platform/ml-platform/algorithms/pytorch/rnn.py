"""RNN 循环神经网络（Vanilla RNN，PyTorch，CPU，多对一）。

参数说明: hidden_dim/num_layers/bidirectional/dropout + 通用训练参数。
输入格式: X (n_samples, seq_len, input_size)；y 连续值或 int 标签。
输出格式: predict → (n_samples,)；分类 predict_proba → (n_samples, num_classes)。
训练入口: train(X, y)；评估入口: evaluate(X, y)。
"""

from __future__ import annotations

from torch import nn

from .base import TorchAlgorithmBase
from .recurrent import RecurrentNet


class RNNAlgorithm(TorchAlgorithmBase):
    """Vanilla RNN 封装。"""

    name = "torch_rnn"

    def _build_model(self, input_shape: tuple) -> nn.Module:
        if len(input_shape) != 2:
            raise ValueError(f"RNN 输入形状需为 (seq_len, input_size)，实际 {input_shape}")
        p = self.params
        output_dim = int(p["num_classes"]) if self.task_type == "classification" else 1
        return RecurrentNet(
            rnn_type="rnn",
            input_size=int(input_shape[1]),
            hidden_dim=int(p["hidden_dim"]),
            num_layers=int(p["num_layers"]),
            bidirectional=bool(p["bidirectional"]),
            dropout=float(p["dropout"]),
            output_dim=output_dim,
        )

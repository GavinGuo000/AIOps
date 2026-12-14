"""循环网络共享结构（RNN/LSTM/GRU 共用，多对一）。

输入 (batch, seq_len, input_size)，取最后时刻隐状态接全连接输出。
"""

from __future__ import annotations

from torch import nn


class RecurrentNet(nn.Module):
    """RNN/LSTM/GRU 通用网络（rnn_type 切换单元类型）。"""

    def __init__(self, rnn_type: str, input_size: int, hidden_dim: int, num_layers: int,
                 bidirectional: bool, dropout: float, output_dim: int):
        super().__init__()
        rnn_cls = {"rnn": nn.RNN, "lstm": nn.LSTM, "gru": nn.GRU}[rnn_type]
        self.rnn = rnn_cls(
            input_size=input_size,
            hidden_size=hidden_dim,
            num_layers=num_layers,
            batch_first=True,
            bidirectional=bidirectional,
            dropout=dropout if num_layers > 1 else 0.0,
        )
        self.head = nn.Linear(hidden_dim * (2 if bidirectional else 1), output_dim)

    def forward(self, x):
        out, _ = self.rnn(x)
        return self.head(out[:, -1, :])

"""PyTorch 算法封装（6 个，CPU 可跑）：MLP/CNN/RNN/LSTM/GRU/Transformer。

统一约定:
- 输入 X: numpy 数组或可转换的 array-like；
  MLP: (n_samples, input_dim)；CNN/RNN/LSTM/GRU/Transformer: (n_samples, seq_len, input_size)
  （CNN 额外支持扁平 (n_samples, L)，视为单通道序列）。
- task=regression: 输出连续值，MSELoss；task=classification: 输出类别，CrossEntropyLoss。
- 训练在 CPU 上执行（device 固定 cpu，契约：无 GPU 不得依赖 CUDA）。
- 保存格式: torch.save({"state_dict", "params", "algorithm", "taskType", "inputShape", "trainingInfo"})。
"""

# llm — LLM 统一接口

- `base.py`：`BaseLLM`（chat/stream/health_check/count_tokens）、`ChatMessage`/`ChatResult`
  （内容+token 统计+耗时）、异常体系（连接/超时/响应/认证）。
- `ollama.py`：Ollama HTTP API（/api/chat、/api/tags），可本地可远程，无 GPU 依赖。
- `openai_compatible.py`：OpenAI 兼容 /chat/completions（SSE 流式），密钥从环境变量读取。
- `factory.py`：`create_llm(provider=...)` 供应商工厂 + 注册表。

## 配置

`LLM_PROVIDER`（默认 ollama）、`OLLAMA_BASE_URL`、`OLLAMA_MODEL`、
`OPENAI_COMPATIBLE_BASE_URL`、`OPENAI_COMPATIBLE_API_KEY`、`OPENAI_COMPATIBLE_MODEL`。

## 示例

```python
from llm import create_llm, ChatMessage
llm = create_llm()
result = llm.chat([ChatMessage(role="user", content="你好")])
print(result.content, result.total_tokens, result.latency_ms)
```

测试：`tests/test_llm.py`（httpx MockTransport，无外部服务）。

"""ai-api 测试包。

本地（无第三方依赖）必跑：test_security / test_response（纯标准库）。
需完整依赖（CI/Docker）：test_app / test_sql_guard_api（guarded import，缺依赖自动跳过）。
运行：cd services/ai-api && python3 -m unittest discover -s tests -t .
"""
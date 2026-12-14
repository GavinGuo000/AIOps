# platform-ml（ML 平台代理）

## 职责

`/api/v1/ml/**` 通用反向代理（契约 §9）：datasets/features/algorithms/training/evaluation/
experiments/models/deployments → ml-api（ML_API_BASE_URL）；inference → model-serving
（MODEL_SERVING_BASE_URL）。Java 不读写 ml_* 表（表所有权归 ml-api，契约 §7）。

## 启动方式

非启动模块，由 `platform-web-api` 统一启动。

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| ML_API_BASE_URL | http://ml-api:8002 | ml-api 服务地址 |
| MODEL_SERVING_BASE_URL | http://model-serving:8003 | 推理服务地址 |

## 转发语义

- catch-all `@RequestMapping("/api/v1/ml/**")`，透传 HTTP 方法、query string、原始请求体字节；
- 透传请求头白名单：`Authorization`、`X-User-Id`、`X-Username`、`Content-Type`、`Accept`；
- **multipart 原样转发**（datasets 上传端点 `POST /ml/datasets/upload` 以
  原始字节 + 原 Content-Type（含 boundary）透传，不解析表单）；
- 上游已是统一 R 包络 → **原样透传，不二次包装**；
- 连接失败/超时/未配置 → HTTP 503 + `{"code":50300,...}`（契约 §5）。
- 读超时：普通 120s、inference 60s；连接 3s。

## 权限（与 05_seed.sql ml:* 一致）

catch-all 无法逐方法 @PreAuthorize，`MlPermissionResolver` 按「首段路径 + 方法」
校验当前用户 authorities（等价语义，40300）：

| 首段 | GET | POST | PUT | DELETE |
| --- | --- | --- | --- | --- |
| datasets | ml:dataset:list | create | edit | delete |
| features | ml:feature:list | create | edit | delete |
| algorithms | ml:algorithm:list | 同左 | 同左 | 同左 |
| training | ml:training:list | create（`*/stop` → ml:training:stop） | create | create |
| evaluation | ml:evaluation:list | create | create | create |
| experiments | ml:experiment:list | create | create | delete |
| models | ml:model:list | register | register | delete |
| deployments | ml:deployment:list | create | create | delete |
| inference | ml:inference:list | ml:inference:predict | list | list |

未知首段拒绝（40300），防止越权访问 ml-api 未授权端点。

## 说明与偏差

- training PUT/DELETE 复用 ml:training:create（05_seed 无 training:edit/delete 编码）。
- 代理不做响应缓存；X-Trace-Id 由上游 R 包络自带。

## 测试

```bash
mvn -pl platform-ml test   # 在 Docker 构建阶段或 CI 执行（开发机禁止构建）
```

覆盖：透传（状态/包络/头/URL）、inference 路由、multipart 原始字节转发、
50300 降级、权限映射（40300）、控制器 MockMvc。

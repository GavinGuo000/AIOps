# 系统监控页面（pages/monitoring）

## 职责
平台服务连通性与数据工程规模总览：健康矩阵、关键指标图表、可观测组件外链入口。

## 页面清单
| 文件 | 路由 | 说明 |
| --- | --- | --- |
| `index.tsx` | /monitoring | `GET /dashboard/overview` 真实结构（system/dataEngineering/services）+ 补充探测 `probeModelServing`（/ml/inference/cache）、`probeScheduler`（/scheduler/status），失败即"未连接"行；服务健康矩阵 Table；数据工程计数柱图 + 服务连通饼图（ECharts，随主题切换）；外链卡片（Grafana 3001 / Prometheus 9090 / Flink UI 8081 / Spark UI 8082 / MLflow 5000 / MinIO 9001 / Doris FE 8030 / Loki 3100） |

## 使用 API（src/api/monitoring.ts）
`getOverviewActual/probeModelServing/probeScheduler/externalUrl`；类型见 `types/monitoring.ts`。

## 权限码
- 路由守卫使用 `monitoring:view`（frontend menu.tsx）。
- 页面内按钮使用种子数据真实编码 `monitor:overview:view`。

## 偏差
- **menu.tsx 的 `monitoring:view` 与种子 05_seed.sql 的 `monitor:service:view` 不一致**
  （骨架既有缺陷，本次未修改，已单独报告；admin 角色不受影响）。
- Prometheus/Grafana/Loki 等无后端代理通道，仅提供外链卡片，**不伪造连通状态**。
- 监控数据为快照式手动刷新（无 WebSocket 推送通道）。

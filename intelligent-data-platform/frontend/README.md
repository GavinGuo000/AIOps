# IDAP 前端统一门户（frontend）

React 统一管理门户：数据工程 + 机器学习 + 人工智能一体化控制台。
本目录由 frontend-core 生成骨架、登录、工作台 Dashboard 与系统管理页面；
业务页面由 frontend-data / frontend-ml-ai 代理按约定路径扩展（见下文）。

## 技术栈（契约 §2 固定版本，禁止 latest）

| 依赖 | 版本 | 依赖 | 版本 |
| --- | --- | --- | --- |
| react / react-dom | 18.3.1 | antd | 5.16.0 |
| typescript | 5.4.5 | vite | 5.2.0 |
| zustand | 4.5.2 | axios | 1.6.8 |
| react-router-dom | 6.22.3 | echarts | 5.5.0 |
| echarts-for-react | 3.0.2 | reactflow | 11.11.3 |
| @monaco-editor/react | 4.6.0 | @ant-design/icons | 5.3.6 |
| vitest | 1.4.0 | @testing-library/react | 14.2.2 |
| jsdom | 24.0.0 | dayjs | 1.11.10 |

> 附加说明：`monaco-editor 0.47.0` 为 `@monaco-editor/react` 的本地运行时依赖（避免 CDN 加载，保证离线容器可用）。

## 启动方式

```bash
# 开发（仓库根 workspaces 已配置，也可在 frontend/ 内执行）
npm install            # 仅允许在可运行环境执行；本仓代码不在开发机运行
npm run dev            # http://localhost:5173，/api 代理到 http://localhost:8080

# 构建 / 预览 / 测试 / 静态检查
npm run build          # tsc 类型检查 + vite build（需全部业务页面就位）
npm run preview
npm run test           # vitest run（jsdom）
npm run typecheck
npm run lint

# 容器（契约 §12：node:20-alpine 构建 → nginx:1.25-alpine）
docker build -t idap-frontend .
# 生产由 infrastructure/compose/compose.frontend.yml 编排：宿主机 3000 → 容器 80
```

## 配置

- 开发代理：`vite.config.ts` 中 `/api → http://localhost:8080`（保留 `/api/v1` 前缀）。
- 生产反代：`nginx.conf` 中 `/api/ → http://backend:8080`；SPA fallback `try_files ... /index.html`；`/health` 健康检查。
- axios baseURL 固定 `/api/v1`（契约 §5），无需环境变量。
- 认证态持久化：localStorage `idap-auth`（token/user/permissions）；应用偏好 `idap-app`（侧栏/主题）。

## 目录结构

```
src/
├── api/            # client.ts（拦截器）+ auth/system/dashboard
├── components/     # Auth（按钮级权限）/ StatusTag / PageContainer / SearchTable
├── hooks/          # useTable（分页查询通用 hook）
├── layouts/        # MainLayout（侧栏/面包屑/用户下拉/主题）
├── router/         # menu.tsx（8.3 菜单树单一数据源）/ guard.tsx / index.tsx
├── stores/         # auth.ts / app.ts（zustand persist）
├── types/          # api/system/dashboard + datasource/ml/ai（业务核心类型）
├── utils/          # navigation / format
├── pages/
│   ├── login/      # 登录页
│   ├── dashboard/  # 工作台（真实 overview API + ECharts + 未连接态）
│   └── system/     # users / roles / permissions / menus / logs
└── test/           # vitest 用例（登录/auth store/权限组件/路由守卫/client 拦截器等）
```

## 约定：业务页面路径（后续代理必须按此创建，路由已引用）

路由入口 `src/router/index.tsx` 已用 `React.lazy` 引用以下路径（default export 页面组件）：

- 数据工程（frontend-data）：
  `pages/datasource/index.tsx`、`pages/ingestion/index.tsx`、`pages/ingestion/kafka.tsx`、
  `pages/streaming/index.tsx`、`pages/lakehouse/index.tsx`、`pages/batch/index.tsx`、
  `pages/serving/index.tsx`、`pages/governance/index.tsx`
- 机器学习（frontend-ml-ai）：
  `pages/ml/{datasets,features,algorithms,training,evaluation,experiments,registry,deployments,inference}.tsx`
- 人工智能（frontend-ml-ai）：
  `pages/ai/{models,embedding,rag,ask-data,chat,prompts,logs}.tsx`、
  `pages/knowledge/{bases,documents}.tsx`、`pages/agent/{list,workflow}.tsx`
- 调度与监控（frontend-ml-ai）：`pages/scheduler/index.tsx`、`pages/monitoring/index.tsx`

复用建议：列表页用 `SearchTable` + `useTable`；按钮权限用 `<Auth code="...">`；
状态展示用 `StatusTag`；页面骨架用 `PageContainer`；请求用 `api/client.ts` 的 `get/post/put/del`（已解包 `R<T>`）。
业务类型已在 `types/datasource.ts`、`types/ml.ts`、`types/ai.ts` 定义核心结构，可扩展。

> 注意：上述业务页面文件就位前，`npm run build`（tsc）与对应路由的懒加载会报模块缺失，属预期现象。

## 权限编码约定（与后端种子数据 05_seed.sql 对齐）

- 路由/菜单：`<域>:<资源>:list`，如 `system:user:list`、`de:datasource:list`、`ml:training:list`、`ai:rag:list`；
  调度 `scheduler:task:list`；监控 `monitoring:view`；工作台无需权限（登录即可）。
- 按钮：`system:user:create/edit/delete`、`system:role:create/edit/delete/assign`、
  `system:permission:create/edit/delete`、`system:menu:create/edit/delete`。
- `admin` 角色或权限 `*` 视为全部权限（`stores/auth.ts hasPermission`）。
- 完整菜单权限映射见 `src/router/menu.tsx`。

## API 与响应约定（契约 §5/§6/§9）

- 统一响应 `{code,message,data,timestamp,traceId}`；`client.ts` 响应拦截解包 `data`，
  `code!=200` 抛 `BizError` 并 `message.error`；401/40100 清 token 跳 `/login?redirect=...`。
- 分页请求 `page`(从1)/`size`，响应 `{records,total,page,size}`。
- 认证：`POST /auth/login`、`POST /auth/logout`、`GET /auth/me`；默认账号 admin/admin123。
- Dashboard：`GET /dashboard/overview` 真实聚合；未连接服务显式展示"未连接"，禁止假数据。

## 测试说明

`npm run test`（vitest + jsdom + testing-library），用例位于 `src/test/`：

| 文件 | 覆盖 |
| --- | --- |
| login.test.tsx | 登录表单校验、成功跳转、失败错误提示 |
| auth-store.test.ts | 登录写入/持久化、hasPermission、logout 清理 |
| auth-component.test.tsx | 按钮级权限渲染/隐藏/fallback |
| router-guard.test.tsx | 未登录重定向、权限路由 403 |
| client.test.ts | Bearer 注入、R 解包、业务错误、401、网络/503 |
| status-tag.test.tsx | 状态映射/未知状态/自定义映射 |
| use-table.test.ts | 初始加载、条件查询、错误态、重置 |

## 已知边界

- 操作日志为审计数据，契约仅提供查询接口，页面为只读（查询 + 详情），不提供增删改。
- Dashboard 趋势图仅在后端返回 `trend` 字段时渲染，不构造假数据。

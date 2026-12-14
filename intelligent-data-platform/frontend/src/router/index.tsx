/**
 * 路由入口（createBrowserRouter）
 * - 登录页 /login
 * - MainLayout 下全部菜单路由（由 menu.tsx 单一数据源派生，严格对应规范 8.3）
 * - 业务页面 React.lazy 按约定路径导入（由后续代理创建，路径不得更改）
 * - 路由守卫：未登录重定向 /login；权限路由：meta.permission
 */
import { Suspense, lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import { Navigate, createBrowserRouter, useNavigate } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import { Button, Result, Spin } from 'antd';
import MainLayout from '@/layouts/MainLayout';
import LoginPage from '@/pages/login/index';
import { RequireAuth, PermissionGuard } from './guard';
import { flattenLeaves, menuTree } from './menu';
import type { MenuNode } from './menu';

/* ---------- 业务页面懒加载（约定路径，后续代理按此创建） ---------- */

// 工作台与系统管理（本代理实现）
const DashboardPage = lazy(() => import('@/pages/dashboard/index'));
const SystemUsers = lazy(() => import('@/pages/system/users'));
const SystemRoles = lazy(() => import('@/pages/system/roles'));
const SystemPermissions = lazy(() => import('@/pages/system/permissions'));
const SystemMenus = lazy(() => import('@/pages/system/menus'));
const SystemLogs = lazy(() => import('@/pages/system/logs'));

// 数据工程平台（frontend-data 代理实现）
const DatasourcePage = lazy(() => import('@/pages/datasource/index'));
const IngestionPage = lazy(() => import('@/pages/ingestion/index'));
const KafkaPage = lazy(() => import('@/pages/ingestion/kafka'));
const StreamingPage = lazy(() => import('@/pages/streaming/index'));
const LakehousePage = lazy(() => import('@/pages/lakehouse/index'));
const BatchPage = lazy(() => import('@/pages/batch/index'));
const ServingPage = lazy(() => import('@/pages/serving/index'));
const GovernancePage = lazy(() => import('@/pages/governance/index'));

// 机器学习平台（frontend-ml-ai 代理实现）
const MlDatasets = lazy(() => import('@/pages/ml/datasets'));
const MlFeatures = lazy(() => import('@/pages/ml/features'));
const MlAlgorithms = lazy(() => import('@/pages/ml/algorithms'));
const MlTraining = lazy(() => import('@/pages/ml/training'));
const MlEvaluation = lazy(() => import('@/pages/ml/evaluation'));
const MlExperiments = lazy(() => import('@/pages/ml/experiments'));
const MlRegistry = lazy(() => import('@/pages/ml/registry'));
const MlDeployments = lazy(() => import('@/pages/ml/deployments'));
const MlInference = lazy(() => import('@/pages/ml/inference'));

// 人工智能平台（frontend-ml-ai 代理实现）
const AiModels = lazy(() => import('@/pages/ai/models'));
const AiEmbedding = lazy(() => import('@/pages/ai/embedding'));
const AiRag = lazy(() => import('@/pages/ai/rag'));
const AiAskData = lazy(() => import('@/pages/ai/ask-data'));
const AiChat = lazy(() => import('@/pages/ai/chat'));
const AiPrompts = lazy(() => import('@/pages/ai/prompts'));
const AiLogs = lazy(() => import('@/pages/ai/logs'));
const KnowledgeBases = lazy(() => import('@/pages/knowledge/bases'));
const KnowledgeDocuments = lazy(() => import('@/pages/knowledge/documents'));
const AgentList = lazy(() => import('@/pages/agent/list'));
const AgentWorkflow = lazy(() => import('@/pages/agent/workflow'));

// 调度与监控（frontend-ml-ai 代理实现）
const SchedulerPage = lazy(() => import('@/pages/scheduler/index'));
const MonitoringPage = lazy(() => import('@/pages/monitoring/index'));

/** 路径 → 懒加载组件映射（与 menu.tsx 叶子路径一一对应） */
const pageComponents: Record<string, LazyExoticComponent<ComponentType<any>>> = {
  '/dashboard': DashboardPage,
  '/datasource': DatasourcePage,
  '/ingestion': IngestionPage,
  '/ingestion/kafka': KafkaPage,
  '/streaming': StreamingPage,
  '/lakehouse': LakehousePage,
  '/batch': BatchPage,
  '/serving': ServingPage,
  '/governance': GovernancePage,
  '/ml/datasets': MlDatasets,
  '/ml/features': MlFeatures,
  '/ml/algorithms': MlAlgorithms,
  '/ml/training': MlTraining,
  '/ml/evaluation': MlEvaluation,
  '/ml/experiments': MlExperiments,
  '/ml/registry': MlRegistry,
  '/ml/deployments': MlDeployments,
  '/ml/inference': MlInference,
  '/ai/models': AiModels,
  '/ai/embedding': AiEmbedding,
  '/ai/rag': AiRag,
  '/ai/ask-data': AiAskData,
  '/ai/chat': AiChat,
  '/ai/prompts': AiPrompts,
  '/ai/logs': AiLogs,
  '/knowledge/bases': KnowledgeBases,
  '/knowledge/documents': KnowledgeDocuments,
  '/agent/list': AgentList,
  '/agent/workflow': AgentWorkflow,
  '/scheduler': SchedulerPage,
  '/monitoring': MonitoringPage,
  '/system/users': SystemUsers,
  '/system/roles': SystemRoles,
  '/system/permissions': SystemPermissions,
  '/system/menus': SystemMenus,
  '/system/logs': SystemLogs,
};

/** 懒加载兜底：居中加载指示 */
function PageLoading() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, justifyContent: 'center', alignItems: 'center', minHeight: 320 }}>
      <Spin size="large" />
      <span style={{ opacity: 0.65 }}>页面加载中...</span>
    </div>
  );
}

/** 404 页面 */
function NotFound() {
  const navigate = useNavigate();
  return (
    <Result
      status="404"
      title="404"
      subTitle="抱歉，您访问的页面不存在。"
      extra={
        <Button type="primary" onClick={() => navigate('/dashboard')}>
          返回工作台
        </Button>
      }
    />
  );
}

/** 由菜单叶子节点生成路由（Suspense + 权限守卫） */
function buildRoutes(nodes: MenuNode[]): RouteObject[] {
  return flattenLeaves(nodes).map((node) => {
    const Page = pageComponents[node.path];
    return {
      // 父路由为 '/'，子路由使用相对路径
      path: node.path.replace(/^\//, ''),
      element: (
        <Suspense fallback={<PageLoading />}>
          <PermissionGuard code={node.permission}>
            <Page />
          </PermissionGuard>
        </Suspense>
      ),
    };
  });
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <MainLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      ...buildRoutes(menuTree),
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export default router;

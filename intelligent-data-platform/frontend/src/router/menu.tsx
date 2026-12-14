/**
 * 菜单树配置（严格对应规范 8.3 菜单结构）
 * 单一数据源：路由、左侧导航、面包屑均由此树派生，保证三者一致。
 * permission 为叶子节点的访问权限编码（契约 §6 权限编码形如 system:user:list）。
 */
import type { ReactNode } from 'react';
import {
  ApiOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  BookOutlined,
  CloudServerOutlined,
  CloudUploadOutlined,
  CommentOutlined,
  ConsoleSqlOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DeploymentUnitOutlined,
  EditOutlined,
  ExperimentOutlined,
  FileDoneOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  FunctionOutlined,
  KeyOutlined,
  LineChartOutlined,
  MenuOutlined,
  MonitorOutlined,
  PartitionOutlined,
  PlayCircleOutlined,
  ProfileOutlined,
  RobotOutlined,
  RocketOutlined,
  SafetyOutlined,
  ScheduleOutlined,
  SettingOutlined,
  ShareAltOutlined,
  SwapOutlined,
  TableOutlined,
  TagsOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from '@ant-design/icons';

export interface MenuNode {
  /** 路由路径（分组节点为虚拟路径，仅用于菜单展开） */
  path: string;
  name: string;
  icon?: ReactNode;
  /** 访问权限编码；缺省表示登录即可访问 */
  permission?: string;
  children?: MenuNode[];
  /** 不在左侧菜单展示（如 Prompt 管理、AI 日志，仅保留路由） */
  hideInMenu?: boolean;
}

export const menuTree: MenuNode[] = [
  {
    path: '/dashboard',
    name: '工作台',
    icon: <DashboardOutlined />,
  },
  {
    path: '/de',
    name: '数据工程平台',
    icon: <DatabaseOutlined />,
    children: [
      { path: '/datasource', name: '数据源管理', icon: <DatabaseOutlined />, permission: 'de:datasource:list' },
      { path: '/ingestion', name: '数据采集', icon: <CloudUploadOutlined />, permission: 'de:ingestion:list' },
      { path: '/ingestion/kafka', name: 'Kafka 管理', icon: <SwapOutlined />, permission: 'de:kafka:list' },
      { path: '/streaming', name: 'Flink 实时计算', icon: <ThunderboltOutlined />, permission: 'de:flink:list' },
      { path: '/lakehouse', name: 'Iceberg 湖仓管理', icon: <TableOutlined />, permission: 'de:iceberg:list' },
      { path: '/batch', name: 'Spark 离线计算', icon: <RocketOutlined />, permission: 'de:spark:list' },
      { path: '/serving', name: 'Doris 数据服务', icon: <BarChartOutlined />, permission: 'de:doris:list' },
      { path: '/governance', name: '数据治理', icon: <SafetyOutlined />, permission: 'de:quality:list' },
    ],
  },
  {
    path: '/ml',
    name: '机器学习平台',
    icon: <ExperimentOutlined />,
    children: [
      { path: '/ml/datasets', name: '数据集管理', icon: <FolderOpenOutlined />, permission: 'ml:dataset:list' },
      { path: '/ml/features', name: '特征工程', icon: <FunctionOutlined />, permission: 'ml:feature:list' },
      { path: '/ml/algorithms', name: '算法中心', icon: <AppstoreOutlined />, permission: 'ml:algorithm:list' },
      { path: '/ml/training', name: '模型训练', icon: <PlayCircleOutlined />, permission: 'ml:training:list' },
      { path: '/ml/evaluation', name: '模型评估', icon: <LineChartOutlined />, permission: 'ml:evaluation:list' },
      { path: '/ml/experiments', name: '实验管理', icon: <ExperimentOutlined />, permission: 'ml:experiment:list' },
      { path: '/ml/registry', name: '模型注册', icon: <TagsOutlined />, permission: 'ml:model:list' },
      { path: '/ml/deployments', name: '模型部署', icon: <CloudServerOutlined />, permission: 'ml:deployment:list' },
      { path: '/ml/inference', name: '推理监控', icon: <ApiOutlined />, permission: 'ml:inference:list' },
    ],
  },
  {
    path: '/ai-platform',
    name: '人工智能平台',
    icon: <RobotOutlined />,
    children: [
      { path: '/ai/models', name: '模型管理', icon: <DeploymentUnitOutlined />, permission: 'ai:model:list' },
      { path: '/ai/embedding', name: 'Embedding', icon: <DeploymentUnitOutlined />, permission: 'ai:embedding:list' },
      { path: '/knowledge/bases', name: '知识库管理', icon: <BookOutlined />, permission: 'ai:knowledge:list' },
      { path: '/knowledge/documents', name: '文档管理', icon: <FileTextOutlined />, permission: 'ai:document:list' },
      { path: '/ai/rag', name: 'RAG 管理', icon: <FileSearchOutlined />, permission: 'ai:rag:query' },
      { path: '/agent/list', name: 'Agent 管理', icon: <ShareAltOutlined />, permission: 'ai:agent:list' },
      { path: '/agent/workflow', name: '工作流设计', icon: <PartitionOutlined />, permission: 'ai:workflow:list' },
      { path: '/ai/ask-data', name: '智能问数', icon: <ConsoleSqlOutlined />, permission: 'ai:askdata:query' },
      { path: '/ai/chat', name: '智能问答', icon: <CommentOutlined />, permission: 'ai:chat:list' },
      // 以下两项保留路由但不在 8.3 菜单中展示
      { path: '/ai/prompts', name: 'Prompt 管理', icon: <EditOutlined />, permission: 'ai:prompt:list', hideInMenu: true },
      { path: '/ai/logs', name: 'AI 日志', icon: <FileDoneOutlined />, permission: 'ai:log:list', hideInMenu: true },
    ],
  },
  {
    path: '/scheduler',
    name: '任务调度',
    icon: <ScheduleOutlined />,
    permission: 'scheduler:task:list',
  },
  {
    path: '/monitoring',
    name: '系统监控',
    icon: <MonitorOutlined />,
    permission: 'monitor:overview:view',
  },
  {
    path: '/system',
    name: '系统管理',
    icon: <SettingOutlined />,
    children: [
      { path: '/system/users', name: '用户管理', icon: <UserOutlined />, permission: 'system:user:list' },
      { path: '/system/roles', name: '角色管理', icon: <TeamOutlined />, permission: 'system:role:list' },
      { path: '/system/permissions', name: '权限管理', icon: <KeyOutlined />, permission: 'system:permission:list' },
      { path: '/system/menus', name: '菜单管理', icon: <MenuOutlined />, permission: 'system:menu:list' },
      { path: '/system/logs', name: '操作日志', icon: <ProfileOutlined />, permission: 'system:log:list' },
    ],
  },
];

/** 查找路径对应的菜单链（含分组节点），用于面包屑与菜单展开 */
export function findMenuChain(path: string, nodes: MenuNode[] = menuTree): MenuNode[] | null {
  for (const node of nodes) {
    if (node.path === path) return [node];
    if (node.children) {
      const sub = findMenuChain(path, node.children);
      if (sub) return [node, ...sub];
    }
  }
  return null;
}

/** 收集所有叶子节点（含 hideInMenu），用于生成路由 */
export function flattenLeaves(nodes: MenuNode[] = menuTree): MenuNode[] {
  return nodes.flatMap((node) => (node.children ? flattenLeaves(node.children) : [node]));
}

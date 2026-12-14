/**
 * 数据治理（契约 §9 governance：/governance/rules|results|metadata|lineage）
 * 四个页签：
 * - 质量规则：CRUD + 执行（结果即时反馈）；规则类型/severity 对齐契约 §11
 * - 执行结果：列表 + 详情抽屉（错误样本解析 detail_json）
 * - 元数据：de_metadata 字段级查询 + 详情
 * - 血缘：de_lineage 按表查询，ECharts graph 展示上下游
 * 权限编码（05_seed）：de:quality:list/create/edit/delete/execute、de:metadata:list、de:lineage:list
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import { PlayCircleOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as governanceApi from '@/api/governance';
import * as datasourceApi from '@/api/datasource';
import * as lakehouseApi from '@/api/lakehouse';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type {
  Datasource,
  IcebergCatalog,
  LineageGraph,
  LineageRecord,
  QualityResult,
  QualityRule,
  QualityRuleType,
} from '@/types/datasource';
import type {
  MetadataQuery,
  MetadataRecord,
  QualityResultQuery,
  QualityRuleForm,
  QualityRuleQuery,
} from '@/types/governance';

/** 质量规则类型选项（契约 §11 七种） */
const RULE_TYPE_OPTIONS: { label: string; value: QualityRuleType }[] = [
  { label: 'NOT_NULL 非空', value: 'NOT_NULL' },
  { label: 'UNIQUE 唯一', value: 'UNIQUE' },
  { label: 'GREATER_THAN 大于', value: 'GREATER_THAN' },
  { label: 'LESS_THAN 小于', value: 'LESS_THAN' },
  { label: 'RANGE 区间', value: 'RANGE' },
  { label: 'REGEX 正则', value: 'REGEX' },
  { label: 'TIMELINESS 时效', value: 'TIMELINESS' },
];
/** 规则类型标签色 */
const RULE_TYPE_COLOR: Record<string, string> = {
  NOT_NULL: 'blue',
  UNIQUE: 'purple',
  GREATER_THAN: 'cyan',
  LESS_THAN: 'geekblue',
  RANGE: 'gold',
  REGEX: 'magenta',
  TIMELINESS: 'green',
};
/** severity 映射（ERROR 阻断下游 / WARN 记录告警） */
const SEVERITY_MAP = { ERROR: ['错误', 'red'], WARN: ['告警', 'orange'] } as Record<string, [string, string]>;
/** 启用状态映射（de_quality_rule.enabled：1 启用 0 停用） */
const ENABLED_MAP = { 1: ['启用', 'green'], 0: ['停用', 'default'] } as Record<string, [string, string]>;
/** 执行结果状态映射（de_quality_result.status：PASS/FAIL/WARN） */
const RESULT_STATUS_MAP = { PASS: ['通过', 'green'], FAIL: ['失败', 'red'], WARN: ['告警', 'orange'] } as Record<string, [string, string]>;
/** 目标/来源类型选项与颜色 */
const TARGET_TYPES = ['DORIS', 'ICEBERG', 'KAFKA', 'MYSQL'];
const SOURCE_TYPES = ['MYSQL', 'KAFKA', 'ICEBERG', 'DORIS', 'POSTGRESQL'];
const TYPE_COLOR: Record<string, string> = {
  MYSQL: 'blue',
  POSTGRESQL: 'geekblue',
  DORIS: 'purple',
  KAFKA: 'orange',
  ICEBERG: 'cyan',
};

/** 各规则类型的参数输入提示 */
const EXPRESSION_PLACEHOLDER: Record<string, string> = {
  GREATER_THAN: '数值阈值，如 0',
  LESS_THAN: '数值阈值，如 100',
  RANGE: '闭区间 min,max，如 0,100',
  REGEX: '正则表达式，如 ^\\d{6}$',
  TIMELINESS: '时效分钟数，如 60',
};

/** 需要 ruleExpression 参数的规则类型 */
const NEED_EXPRESSION: QualityRuleType[] = ['GREATER_THAN', 'LESS_THAN', 'RANGE', 'REGEX', 'TIMELINESS'];

/** 规则参数按类型校验 */
function validateExpression(ruleType?: QualityRuleType, value?: string): string | null {
  if (!ruleType || !NEED_EXPRESSION.includes(ruleType)) return null;
  const text = (value ?? '').trim();
  if (!text) return '该规则类型必须填写规则参数';
  if (ruleType === 'GREATER_THAN' || ruleType === 'LESS_THAN') {
    if (Number.isNaN(Number(text))) return '阈值必须是数值';
  }
  if (ruleType === 'RANGE') {
    const parts = text.split(',');
    if (parts.length !== 2 || parts.some((p) => Number.isNaN(Number(p.trim())))) return '区间格式应为 min,max（均为数值）';
    if (Number(parts[0]) >= Number(parts[1])) return '区间下限必须小于上限';
  }
  if (ruleType === 'REGEX') {
    try {
      // eslint-disable-next-line no-new
      new RegExp(text);
    } catch {
      return '不是合法的正则表达式';
    }
  }
  if (ruleType === 'TIMELINESS') {
    if (!/^\d+$/.test(text) || Number(text) <= 0) return '时效分钟数必须是正整数';
  }
  return null;
}

/** 血缘图规范化：兼容后端返回记录数组或图结构 */
interface NormalizedLineage {
  nodes: { id: string; type: string; name: string }[];
  edges: { source: string; target: string; jobName?: string }[];
}
function normalizeLineage(res: LineageRecord[] | LineageGraph | null | undefined): NormalizedLineage {
  if (res && !Array.isArray(res) && Array.isArray((res as LineageGraph).nodes)) {
    const graph = res as LineageGraph;
    return { nodes: graph.nodes ?? [], edges: graph.edges ?? [] };
  }
  const records = (res as LineageRecord[]) ?? [];
  const nodeMap = new Map<string, { id: string; type: string; name: string }>();
  const edges = records.map((r) => {
    nodeMap.set(r.sourceName, { id: r.sourceName, type: r.sourceType, name: r.sourceName });
    nodeMap.set(r.targetName, { id: r.targetName, type: r.targetType, name: r.targetName });
    return { source: r.sourceName, target: r.targetName, jobName: r.jobName };
  });
  return { nodes: Array.from(nodeMap.values()), edges };
}

/** 血缘 ECharts graph 配置（力导向 + 有向箭头，聚焦查询表） */
function buildLineageOption(graph: NormalizedLineage, focus?: string) {
  const types = Array.from(new Set(graph.nodes.map((n) => n.type || 'OTHER')));
  return {
    tooltip: {
      formatter: (params: { dataType: string; data: { name?: string; type?: string; label?: { formatter?: string } } }) => {
        if (params.dataType === 'edge') return `作业：${params.data.label?.formatter || '-'}`;
        return `${params.data.name}（${params.data.type}）`;
      },
    },
    legend: [{ data: types, top: 0 }],
    series: [
      {
        type: 'graph',
        layout: 'force',
        roam: true,
        draggable: true,
        label: { show: true, position: 'right', fontSize: 12 },
        force: { repulsion: 320, edgeLength: 150, gravity: 0.06 },
        edgeSymbol: ['none', 'arrow'],
        edgeSymbolSize: 10,
        categories: types.map((t) => ({ name: t })),
        data: graph.nodes.map((n) => ({
          id: n.id,
          name: n.name,
          type: n.type,
          category: types.indexOf(n.type || 'OTHER'),
          symbolSize: focus && n.name === focus ? 58 : 36,
          itemStyle: {
            color: TYPE_COLOR[n.type] ?? '#999999',
            borderColor: focus && n.name === focus ? '#f5222d' : 'transparent',
            borderWidth: focus && n.name === focus ? 3 : 0,
          },
        })),
        links: graph.edges.map((e) => ({
          source: e.source,
          target: e.target,
          label: { show: !!e.jobName, formatter: e.jobName, fontSize: 10, color: '#888' },
          lineStyle: { width: 1.5, curveness: 0.12, color: '#aaa' },
        })),
      },
    ],
  };
}

/** 安全解析 JSON 文本（失败返回 null） */
function tryParseJson(text?: string | null): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export default function GovernancePage() {
  const rulesRef = useRef<SearchTableAction>();
  const resultsRef = useRef<SearchTableAction>();
  const [activeTab, setActiveTab] = useState('rules');

  /* ---------- 质量规则：CRUD ---------- */
  const [form] = Form.useForm<QualityRuleForm>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<QualityRule | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [executingId, setExecutingId] = useState<number | null>(null);

  const ruleType = Form.useWatch('ruleType', form);
  const targetType = Form.useWatch('targetType', form);

  // 规则表单选项：Iceberg Catalog / 数据源（一次性加载，失败不阻塞）
  const [catalogs, setCatalogs] = useState<IcebergCatalog[]>([]);
  const [datasources, setDatasources] = useState<Datasource[]>([]);
  useEffect(() => {
    lakehouseApi
      .listCatalogs({ page: 1, size: 500 })
      .then((res) => setCatalogs(res?.records ?? []))
      .catch(() => {});
    datasourceApi
      .listDatasources({ page: 1, size: 500 })
      .then((res) => setDatasources(res?.records ?? []))
      .catch(() => {});
  }, []);

  /* ---------- 规则详情 / 结果详情 / 元数据详情 ---------- */
  const [ruleDetail, setRuleDetail] = useState<QualityRule | null>(null);
  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false);

  const [resultDetail, setResultDetail] = useState<QualityResult | null>(null);
  const [resultDrawerOpen, setResultDrawerOpen] = useState(false);

  const [metaDetail, setMetaDetail] = useState<MetadataRecord | null>(null);
  const [metaDrawerOpen, setMetaDrawerOpen] = useState(false);

  /* ---------- 血缘 ---------- */
  const [lineageTable, setLineageTable] = useState('');
  const [lineageGraph, setLineageGraph] = useState<NormalizedLineage | null>(null);
  const [lineageRecords, setLineageRecords] = useState<LineageRecord[]>([]);
  const [lineageLoading, setLineageLoading] = useState(false);
  const [lineageError, setLineageError] = useState<string | null>(null);
  const [lineageSearched, setLineageSearched] = useState(false);

  /* ================= 质量规则 ================= */

  const rulesFetcher = useCallback((q: PageParams<QualityRuleQuery>) => governanceApi.listRules(q), []);

  const openRuleCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ ruleType: 'NOT_NULL', severity: 'WARN', targetType: 'DORIS', enabled: 1 });
    setModalOpen(true);
  };

  const openRuleEdit = (record: QualityRule) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      ruleType: record.ruleType,
      severity: record.severity,
      targetType: record.targetType ?? 'DORIS',
      catalogId: record.catalogId,
      datasourceId: record.datasourceId,
      databaseName: record.databaseName ?? record.database ?? undefined,
      tableName: record.tableName,
      columnName: record.columnName ?? undefined,
      ruleExpression: record.ruleExpression ?? record.expression ?? undefined,
      enabled: record.enabled ?? 1,
      description: record.description ?? undefined,
    });
    setModalOpen(true);
  };

  const openRuleDetail = (record: QualityRule) => {
    setRuleDetail(record);
    setRuleDrawerOpen(true);
    governanceApi
      .getRule(record.id)
      .then((full) => setRuleDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  const handleRuleSubmit = async () => {
    let values: QualityRuleForm;
    try {
      values = await form.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    setSubmitting(true);
    try {
      if (editing) {
        await governanceApi.updateRule(editing.id, values);
        message.success('质量规则更新成功');
      } else {
        await governanceApi.createRule(values);
        message.success('质量规则创建成功');
      }
      setModalOpen(false);
      rulesRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleRuleDelete = async (id: number) => {
    try {
      await governanceApi.deleteRule(id);
      message.success('删除成功');
      rulesRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 执行质量检查：结果即时反馈并跳转到执行结果页签 */
  const handleExecute = async (record: QualityRule) => {
    setExecutingId(record.id);
    try {
      const res = await governanceApi.executeRule(record.id);
      const passed = res.passed ?? res.status === 'PASS';
      const rate = res.passRate != null ? `，通过率 ${res.passRate}%` : '';
      if (passed) {
        message.success(`「${record.name}」检查通过${rate}`);
      } else if (res.status === 'WARN' || record.severity === 'WARN') {
        message.warning(`「${record.name}」检查告警：失败 ${res.failCount ?? res.failedCount ?? '-'} 行${rate}`);
      } else {
        message.error(`「${record.name}」检查失败：失败 ${res.failCount ?? res.failedCount ?? '-'} 行${rate}`);
      }
      setActiveTab('results');
      // 结果页签首次激活会自动加载；已挂载时按当前条件刷新
      setTimeout(() => resultsRef.current?.refresh(), 50);
    } catch {
      // 拦截器已提示（服务未连接 50300 等）
    } finally {
      setExecutingId(null);
    }
  };

  /* ================= 执行结果 ================= */

  const resultsFetcher = useCallback((q: PageParams<QualityResultQuery>) => governanceApi.listResults(q), []);

  const openResultDetail = (record: QualityResult) => {
    setResultDetail(record);
    setResultDrawerOpen(true);
  };

  /* ================= 元数据 ================= */

  const metadataFetcher = useCallback((q: PageParams<MetadataQuery>) => governanceApi.listMetadata(q), []);

  /* ================= 血缘 ================= */

  const loadLineage = useCallback(async (table?: string) => {
    setLineageLoading(true);
    setLineageError(null);
    try {
      const res = await governanceApi.getLineage(table || undefined);
      setLineageGraph(normalizeLineage(res));
      // 记录表：数组直出；图结构时由边反推展示
      if (Array.isArray(res)) setLineageRecords(res);
      else setLineageRecords((res?.edges ?? []).map((e) => ({ sourceType: '', sourceName: e.source, targetType: '', targetName: e.target, jobName: e.jobName })));
      setLineageSearched(true);
    } catch (e) {
      setLineageError(e instanceof Error ? e.message : '血缘查询失败');
      setLineageGraph(null);
      setLineageRecords([]);
    } finally {
      setLineageLoading(false);
    }
  }, []);

  /* ================= 表格列定义 ================= */

  const ruleColumns: ColumnsType<QualityRule> = [
    { title: '规则名称', dataIndex: 'name', width: 180 },
    {
      title: '类型',
      dataIndex: 'ruleType',
      width: 130,
      render: (v: string) => <Tag color={RULE_TYPE_COLOR[v] ?? 'default'}>{v}</Tag>,
    },
    { title: '级别', dataIndex: 'severity', width: 90, render: (v) => <StatusTag status={v} map={SEVERITY_MAP} /> },
    {
      title: '目标表',
      key: 'target',
      width: 220,
      render: (_, r) => {
        const db = r.databaseName ?? r.database;
        return (
          <Space size={4}>
            <Tag color={TYPE_COLOR[r.targetType ?? ''] ?? 'default'}>{r.targetType ?? '-'}</Tag>
            <span>{db ? `${db}.${r.tableName}` : r.tableName}</span>
          </Space>
        );
      },
    },
    { title: '字段', dataIndex: 'columnName', width: 120, render: (v) => v || '-' },
    { title: '规则参数', key: 'expr', width: 140, ellipsis: true, render: (_, r) => r.ruleExpression ?? r.expression ?? '-' },
    { title: '启用', dataIndex: 'enabled', width: 80, render: (v) => <StatusTag status={v} map={ENABLED_MAP} /> },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 280,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openRuleDetail(record)}>
            详情
          </Button>
          <Auth code="de:quality:execute">
            <Button
              type="link"
              size="small"
              icon={<PlayCircleOutlined />}
              loading={executingId === record.id}
              onClick={() => handleExecute(record)}
            >
              执行
            </Button>
          </Auth>
          <Auth code="de:quality:edit">
            <Button type="link" size="small" onClick={() => openRuleEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="de:quality:delete">
            <Popconfirm
              title="确认删除该质量规则？"
              description="删除后历史执行结果保留，规则不再可执行"
              onConfirm={() => handleRuleDelete(record.id)}
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
            >
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  const resultColumns: ColumnsType<QualityResult> = [
    { title: '规则名称', dataIndex: 'ruleName', width: 180, render: (v, r) => v || `#${r.ruleId}` },
    {
      title: '目标表',
      key: 'target',
      width: 220,
      render: (_, r) => r.targetTable ?? r.tableName ?? r.databaseName ?? '-',
    },
    { title: '结果', dataIndex: 'status', width: 90, render: (v, r) => <StatusTag status={v ?? (r.passed ? 'PASS' : 'FAIL')} map={RESULT_STATUS_MAP} /> },
    { title: '总行数', dataIndex: 'totalCount', width: 100, render: (v) => v ?? '-' },
    { title: '通过', dataIndex: 'passCount', width: 90, render: (v) => v ?? '-' },
    {
      title: '失败',
      key: 'fail',
      width: 90,
      render: (_, r) => r.failCount ?? r.failedCount ?? '-',
    },
    { title: '通过率', dataIndex: 'passRate', width: 100, render: (v) => (v != null ? `${v}%` : '-') },
    { title: '检查时间', key: 'check', width: 180, render: (_, r) => formatDateTime(r.checkTime ?? r.executeTime) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 100,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => openResultDetail(record)}>
          详情
        </Button>
      ),
    },
  ];

  const metaColumns: ColumnsType<MetadataRecord> = [
    { title: '来源', dataIndex: 'sourceType', width: 110, render: (v) => <Tag color={TYPE_COLOR[v] ?? 'default'}>{v}</Tag> },
    { title: '库/命名空间', dataIndex: 'databaseName', width: 140 },
    { title: '表/Topic', dataIndex: 'tableName', width: 160 },
    { title: '字段', dataIndex: 'columnName', width: 140, render: (v) => v || '-' },
    { title: '类型', dataIndex: 'columnType', width: 120, render: (v) => v || '-' },
    { title: '注释', dataIndex: 'columnComment', ellipsis: true, render: (v) => v || '-' },
    { title: '主键', dataIndex: 'isPrimaryKey', width: 70, render: (v) => (v === 1 ? <Tag color="gold">PK</Tag> : '-') },
    { title: '可空', dataIndex: 'isNullable', width: 70, render: (v) => (v === undefined || v === null ? '-' : v === 1 ? '是' : '否') },
    { title: '序号', dataIndex: 'ordinalPosition', width: 70, render: (v) => v ?? '-' },
    { title: '同步时间', dataIndex: 'syncedTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 90,
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          onClick={() => {
            setMetaDetail(record);
            setMetaDrawerOpen(true);
          }}
        >
          详情
        </Button>
      ),
    },
  ];

  const lineageEdgeColumns: ColumnsType<LineageRecord> = [
    {
      title: '源',
      key: 'source',
      render: (_, r) => (
        <Space size={4}>
          <Tag color={TYPE_COLOR[r.sourceType] ?? 'default'}>{r.sourceType || '-'}</Tag>
          {r.sourceName}
        </Space>
      ),
    },
    {
      title: '目标',
      key: 'target',
      render: (_, r) => (
        <Space size={4}>
          <Tag color={TYPE_COLOR[r.targetType] ?? 'default'}>{r.targetType || '-'}</Tag>
          {r.targetName}
        </Space>
      ),
    },
    { title: '作业名称', dataIndex: 'jobName', width: 180, render: (v) => v || '-' },
    { title: '作业类型', dataIndex: 'jobType', width: 120, render: (v) => (v ? <Tag>{v}</Tag> : '-') },
    { title: '描述', dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
  ];

  /* ================= 结果详情：错误样本渲染 ================= */

  /** 解析 detail_json 为错误样本（数组 → 动态表格；对象 → 键值；其他 → 原文） */
  const renderErrorSamples = (record: QualityResult) => {
    const parsed = tryParseJson(record.detailJson) ?? tryParseJson(record.detail);
    if (parsed === null) {
      const raw = record.detailJson || record.detail;
      if (!raw) return <Empty description="无错误样本" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
      return <pre style={{ margin: 0, maxHeight: 320, overflow: 'auto' }}>{raw}</pre>;
    }
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return <Empty description="无错误样本" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
      const first = parsed[0];
      if (first && typeof first === 'object') {
        const cols = Object.keys(first as object).map((k) => ({
          title: k,
          dataIndex: k,
          render: (v: unknown) => (v === null || v === undefined ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v)),
        }));
        return (
          <Table
            rowKey={(_, idx) => String(idx)}
            size="small"
            columns={cols}
            dataSource={parsed as Record<string, unknown>[]}
            pagination={{ pageSize: 10, size: 'small' }}
            scroll={{ x: 'max-content', y: 320 }}
          />
        );
      }
      return (
        <Table
          rowKey={(_, idx) => String(idx)}
          size="small"
          columns={[{ title: '错误样本', dataIndex: 'v', render: (v) => String(v) }]}
          dataSource={parsed.map((v) => ({ v }))}
          pagination={{ pageSize: 10, size: 'small' }}
        />
      );
    }
    if (typeof parsed === 'object') {
      return (
        <Descriptions bordered column={1} size="small">
          {Object.entries(parsed as Record<string, unknown>).map(([k, v]) => (
            <Descriptions.Item key={k} label={k}>
              {typeof v === 'object' ? JSON.stringify(v) : String(v)}
            </Descriptions.Item>
          ))}
        </Descriptions>
      );
    }
    return <pre style={{ margin: 0 }}>{String(parsed)}</pre>;
  };

  /* ================= 渲染 ================= */

  return (
    <PageContainer
      title="数据治理"
      description="数据质量规则与执行结果、库表字段元数据、跨存储血缘（MySQL→Kafka→Flink→Iceberg→Spark→Doris）"
      extra={
        activeTab === 'rules' ? (
          <Auth code="de:quality:create">
            <Button type="primary" icon={<PlusOutlined />} onClick={openRuleCreate}>
              新增质量规则
            </Button>
          </Auth>
        ) : undefined
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        destroyInactiveTabPane={false}
        items={[
          {
            key: 'rules',
            label: '质量规则',
            children: (
              <Auth code="de:quality:list" fallback={<Alert type="warning" showIcon message="无权限查看质量规则（de:quality:list）" />}>
                <SearchTable<QualityRule, QualityRuleQuery>
                  columns={ruleColumns}
                  fetcher={rulesFetcher}
                  actionRef={rulesRef}
                  searchItems={[
                    { name: 'name', label: '规则名称' },
                    { name: 'ruleType', label: '类型', type: 'select', options: RULE_TYPE_OPTIONS },
                    {
                      name: 'severity',
                      label: '级别',
                      type: 'select',
                      options: [
                        { label: '错误 ERROR', value: 'ERROR' },
                        { label: '告警 WARN', value: 'WARN' },
                      ],
                    },
                    { name: 'tableName', label: '目标表' },
                  ]}
                />
              </Auth>
            ),
          },
          {
            key: 'results',
            label: '执行结果',
            children: (
              <Auth code="de:quality:list" fallback={<Alert type="warning" showIcon message="无权限查看执行结果（de:quality:list）" />}>
                <SearchTable<QualityResult, QualityResultQuery>
                  columns={resultColumns}
                  fetcher={resultsFetcher}
                  actionRef={resultsRef}
                  searchItems={[
                    { name: 'ruleName', label: '规则名称' },
                    {
                      name: 'status',
                      label: '结果',
                      type: 'select',
                      options: [
                        { label: '通过 PASS', value: 'PASS' },
                        { label: '失败 FAIL', value: 'FAIL' },
                        { label: '告警 WARN', value: 'WARN' },
                      ],
                    },
                    { name: 'tableName', label: '目标表' },
                  ]}
                />
              </Auth>
            ),
          },
          {
            key: 'metadata',
            label: '元数据',
            children: (
              <Auth code="de:metadata:list" fallback={<Alert type="warning" showIcon message="无权限查看元数据（de:metadata:list）" />}>
                <SearchTable<MetadataRecord, MetadataQuery>
                  columns={metaColumns}
                  fetcher={metadataFetcher}
                  searchItems={[
                    { name: 'sourceType', label: '来源', type: 'select', options: SOURCE_TYPES.map((v) => ({ label: v, value: v })) },
                    { name: 'databaseName', label: '库名' },
                    { name: 'tableName', label: '表名' },
                    { name: 'columnName', label: '字段名' },
                  ]}
                />
              </Auth>
            ),
          },
          {
            key: 'lineage',
            label: '血缘',
            children: (
              <Auth code="de:lineage:list" fallback={<Alert type="warning" showIcon message="无权限查看血缘（de:lineage:list）" />}>
                <Space style={{ marginBottom: 16 }} wrap>
                  <Input
                    allowClear
                    placeholder="按表名查询（库.表 / topic，留空查全量）"
                    style={{ width: 320 }}
                    value={lineageTable}
                    onChange={(e) => setLineageTable(e.target.value)}
                    onPressEnter={() => loadLineage(lineageTable)}
                  />
                  <Button type="primary" icon={<SearchOutlined />} loading={lineageLoading} onClick={() => loadLineage(lineageTable)}>
                    查询血缘
                  </Button>
                  <Button icon={<ReloadOutlined />} onClick={() => loadLineage(lineageTable)}>
                    刷新
                  </Button>
                </Space>

                {lineageError && (
                  <Alert
                    type="error"
                    showIcon
                    message="血缘查询失败"
                    description={lineageError}
                    style={{ marginBottom: 16 }}
                    action={
                      <Button size="small" onClick={() => loadLineage(lineageTable)}>
                        重试
                      </Button>
                    }
                  />
                )}

                <Spin spinning={lineageLoading}>
                  {!lineageSearched && !lineageError && (
                    <Empty description="输入表名查询上下游血缘，或留空查看全量血缘图" />
                  )}
                  {lineageSearched && !lineageError && lineageGraph && lineageGraph.nodes.length === 0 && (
                    <Empty description="未查询到血缘记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                  {lineageSearched && !lineageError && lineageGraph && lineageGraph.nodes.length > 0 && (
                    <>
                      <ReactECharts option={buildLineageOption(lineageGraph, lineageTable || undefined)} style={{ height: 460 }} notMerge />
                      <Row style={{ margin: '12px 0 4px' }}>
                        <Col span={24}>
                          <Space>
                            <Tag color="red">红框节点</Tag>
                            <span style={{ opacity: 0.65 }}>为当前查询表；节点颜色区分存储类型，边上标注产生血缘的作业</span>
                          </Space>
                        </Col>
                      </Row>
                      <Table<LineageRecord>
                        rowKey={(r) => `${r.sourceName}->${r.targetName}-${r.jobName ?? ''}`}
                        size="small"
                        title={() => '血缘明细'}
                        columns={lineageEdgeColumns}
                        dataSource={lineageRecords}
                        pagination={{ pageSize: 10, size: 'small', showTotal: (t) => `共 ${t} 条` }}
                        scroll={{ x: 'max-content' }}
                      />
                    </>
                  )}
                </Spin>
              </Auth>
            ),
          },
        ]}
      />

      {/* 规则详情抽屉 */}
      <Drawer title={`质量规则详情${ruleDetail ? ` - ${ruleDetail.name}` : ''}`} width={560} open={ruleDrawerOpen} onClose={() => setRuleDrawerOpen(false)}>
        {ruleDetail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{ruleDetail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{ruleDetail.name}</Descriptions.Item>
            <Descriptions.Item label="规则类型">
              <Tag color={RULE_TYPE_COLOR[ruleDetail.ruleType] ?? 'default'}>{ruleDetail.ruleType}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="严重级别">
              <StatusTag status={ruleDetail.severity} map={SEVERITY_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="目标类型">{ruleDetail.targetType ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="数据源 / Catalog">{ruleDetail.datasourceId ? `数据源 #${ruleDetail.datasourceId}` : ruleDetail.catalogId ? `Catalog #${ruleDetail.catalogId}` : '-'}</Descriptions.Item>
            <Descriptions.Item label="库 / 表">{`${ruleDetail.databaseName ?? ruleDetail.database ?? '-'} / ${ruleDetail.tableName}`}</Descriptions.Item>
            <Descriptions.Item label="字段">{ruleDetail.columnName || '-'}</Descriptions.Item>
            <Descriptions.Item label="规则参数">{ruleDetail.ruleExpression ?? ruleDetail.expression ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="启用">
              <StatusTag status={ruleDetail.enabled} map={ENABLED_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="描述">{ruleDetail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(ruleDetail.createTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 执行结果详情抽屉：统计 + 错误样本 */}
      <Drawer title={`执行结果详情${resultDetail ? ` - ${resultDetail.ruleName ?? `#${resultDetail.ruleId}`}` : ''}`} width={720} open={resultDrawerOpen} onClose={() => setResultDrawerOpen(false)}>
        {resultDetail && (
          <>
            <Descriptions bordered column={2} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="结果">
                <StatusTag status={resultDetail.status ?? (resultDetail.passed ? 'PASS' : 'FAIL')} map={RESULT_STATUS_MAP} />
              </Descriptions.Item>
              <Descriptions.Item label="通过率">{resultDetail.passRate != null ? `${resultDetail.passRate}%` : '-'}</Descriptions.Item>
              <Descriptions.Item label="目标表">{resultDetail.targetTable ?? resultDetail.tableName ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="检查时间">{formatDateTime(resultDetail.checkTime ?? resultDetail.executeTime)}</Descriptions.Item>
              <Descriptions.Item label="总行数">{resultDetail.totalCount ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="通过 / 失败">{`${resultDetail.passCount ?? '-'} / ${resultDetail.failCount ?? resultDetail.failedCount ?? '-'}`}</Descriptions.Item>
            </Descriptions>
            <h4 style={{ marginTop: 0 }}>错误样本</h4>
            {renderErrorSamples(resultDetail)}
          </>
        )}
      </Drawer>

      {/* 元数据详情抽屉 */}
      <Drawer title="元数据详情" width={560} open={metaDrawerOpen} onClose={() => setMetaDrawerOpen(false)}>
        {metaDetail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{metaDetail.id}</Descriptions.Item>
            <Descriptions.Item label="来源">
              <Tag color={TYPE_COLOR[metaDetail.sourceType] ?? 'default'}>{metaDetail.sourceType}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="数据源 / Catalog ID">{metaDetail.datasourceId ?? metaDetail.catalogId ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="库 / 表 / 字段">{`${metaDetail.databaseName} / ${metaDetail.tableName} / ${metaDetail.columnName ?? '-'}`}</Descriptions.Item>
            <Descriptions.Item label="字段类型">{metaDetail.columnType || '-'}</Descriptions.Item>
            <Descriptions.Item label="注释">{metaDetail.columnComment || '-'}</Descriptions.Item>
            <Descriptions.Item label="主键 / 可空">{`${metaDetail.isPrimaryKey === 1 ? '是' : '否'} / ${metaDetail.isNullable === 1 ? '是' : metaDetail.isNullable === 0 ? '否' : '-'}`}</Descriptions.Item>
            <Descriptions.Item label="字段序号">{metaDetail.ordinalPosition ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="同步时间">{formatDateTime(metaDetail.syncedTime)}</Descriptions.Item>
            <Descriptions.Item label="扩展信息">
              <pre style={{ margin: 0, maxHeight: 240, overflow: 'auto' }}>{metaDetail.extraJson ? JSON.stringify(tryParseJson(metaDetail.extraJson) ?? metaDetail.extraJson, null, 2) : '-'}</pre>
            </Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑质量规则弹窗 */}
      <Modal
        title={editing ? '编辑质量规则' : '新增质量规则'}
        open={modalOpen}
        onOk={handleRuleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={640}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label="规则名称" rules={[{ required: true, message: '请输入规则名称' }, { max: 128, message: '名称不超过 128 个字符' }]}>
            <Input placeholder="如 orders.amount 区间校验" allowClear />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="ruleType" label="规则类型" rules={[{ required: true, message: '请选择规则类型' }]}>
                <Select options={RULE_TYPE_OPTIONS} placeholder="请选择" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="severity" label="严重级别" rules={[{ required: true, message: '请选择严重级别' }]} extra="ERROR 阻断下游，WARN 记录告警">
                <Radio.Group>
                  <Radio value="ERROR">错误 ERROR</Radio>
                  <Radio value="WARN">告警 WARN</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="targetType" label="目标类型" rules={[{ required: true, message: '请选择目标类型' }]}>
                <Select options={TARGET_TYPES.map((v) => ({ label: v, value: v }))} placeholder="请选择" />
              </Form.Item>
            </Col>
            <Col span={12}>
              {targetType === 'ICEBERG' ? (
                <Form.Item name="catalogId" label="Iceberg Catalog" rules={[{ required: true, message: '请选择 Catalog' }]}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    placeholder="选择 Catalog"
                    options={catalogs.map((c) => ({ label: `${c.name}（#${c.id}）`, value: c.id }))}
                  />
                </Form.Item>
              ) : targetType === 'MYSQL' || targetType === 'DORIS' ? (
                <Form.Item name="datasourceId" label="数据源" rules={[{ required: true, message: '请选择数据源' }]}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    placeholder="选择数据源"
                    options={datasources.map((d) => ({ label: `${d.name}（${d.type}）`, value: d.id }))}
                  />
                </Form.Item>
              ) : (
                <Form.Item label="关联对象" extra="KAFKA 目标无需绑定数据源">
                  <Input disabled placeholder="-" />
                </Form.Item>
              )}
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="databaseName"
                label="库名 / 命名空间"
                rules={targetType === 'KAFKA' ? [] : [{ required: true, message: '请输入库名' }]}
              >
                <Input placeholder={targetType === 'KAFKA' ? 'Kafka 集群标识（可选）' : '如 ads / dwd'} allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="tableName" label={targetType === 'KAFKA' ? 'Topic' : '表名'} rules={[{ required: true, message: '请输入目标表名' }]}>
                <Input placeholder={targetType === 'KAFKA' ? '如 dwd.order_detail' : '如 ads_order_detail'} allowClear />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="columnName"
                label="字段名"
                extra={ruleType === 'UNIQUE' ? 'UNIQUE 留空表示整行去重' : undefined}
                rules={ruleType && ruleType !== 'UNIQUE' ? [{ required: true, message: '该规则类型必须指定字段' }] : []}
              >
                <Input placeholder="如 amount" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="enabled" label="是否启用" rules={[{ required: true, message: '请选择' }]}>
                <Radio.Group>
                  <Radio value={1}>启用</Radio>
                  <Radio value={0}>停用</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="ruleExpression"
            label="规则参数"
            extra={ruleType ? EXPRESSION_PLACEHOLDER[ruleType] : '按规则类型填写阈值/区间/正则/时效分钟数'}
            rules={[
              {
                validator: (_, value) => {
                  const err = validateExpression(ruleType, value);
                  return err ? Promise.reject(new Error(err)) : Promise.resolve();
                },
              },
            ]}
          >
            <Input placeholder={ruleType ? EXPRESSION_PLACEHOLDER[ruleType] ?? '可选' : '请先选择规则类型'} allowClear />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

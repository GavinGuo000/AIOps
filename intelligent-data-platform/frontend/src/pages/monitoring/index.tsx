/**
 * 系统监控（GET /dashboard/overview 真实结构 + 代理端点补充探测）
 * - 总览：system（用户/角色数）、dataEngineering（de_* 表计数）、services（后端连通探测）
 * - 补充探测：model-serving（/ml/inference/cache）、DolphinScheduler（/scheduler/status）
 * - Prometheus/Grafana/Loki/Flink UI/Spark UI/MLflow/MinIO/Doris FE 无代理通道，
 *   仅提供外链卡片（按契约 §3 端口映射，不伪造状态）
 * 图表：数据工程计数柱图 + 服务连通饼图（ECharts）。
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Row,
  Space,
  Spin,
  Statistic,
  Table,
  Typography,
} from 'antd';
import {
  ApiOutlined,
  CloudServerOutlined,
  ExportOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as monitoringApi from '@/api/monitoring';
import { useAppStore } from '@/stores/app';
import { formatDateTime } from '@/utils/format';
import type { DashboardOverviewActual, ServiceHealthRow } from '@/types/monitoring';

/** overview.services 键 → 展示名 */
const SERVICE_LABELS: Record<string, string> = {
  mlApi: 'ml-api（机器学习）',
  aiApi: 'ai-api（人工智能）',
  flink: 'Flink REST',
  doris: 'Doris FE',
  kafka: 'Kafka 集群',
};

/** 外链服务卡片（契约 §3 宿主机端口映射） */
const EXTERNAL_SERVICES = [
  { key: 'grafana', label: 'Grafana', port: 3001, desc: '指标看板' },
  { key: 'prometheus', label: 'Prometheus', port: 9090, desc: '指标库 / 告警规则' },
  { key: 'flink-ui', label: 'Flink Web UI', port: 8081, desc: '作业运行详情' },
  { key: 'spark-ui', label: 'Spark History UI', port: 8082, desc: '离线作业日志' },
  { key: 'mlflow', label: 'MLflow', port: 5000, desc: '实验与模型注册' },
  { key: 'minio', label: 'MinIO Console', port: 9001, desc: '对象存储管理' },
  { key: 'doris-fe', label: 'Doris FE', port: 8030, desc: '数仓查询入口' },
  { key: 'loki', label: 'Loki', port: 3100, desc: '日志聚合查询' },
];

/** 数据工程计数 → 柱图类目 */
const DE_METRICS: { key: keyof DashboardOverviewActual['dataEngineering']; label: string }[] = [
  { key: 'datasourceCount', label: '数据源' },
  { key: 'dataTaskCount', label: '数据任务' },
  { key: 'kafkaTopicCount', label: 'Kafka Topic' },
  { key: 'flinkJobCount', label: 'Flink 作业' },
  { key: 'runningFlinkJobCount', label: '运行中作业' },
  { key: 'icebergTableCount', label: 'Iceberg 表' },
  { key: 'sparkJobCount', label: 'Spark 作业' },
  { key: 'qualityRuleCount', label: '质量规则' },
];

/** 连通状态映射（矩阵表格用） */
const HEALTH_MAP = {
  up: ['正常', 'green'],
  down: ['异常', 'red'],
  none: ['未探测', 'default'],
} as Record<string, [string, string]>;

export default function MonitoringPage() {
  const [overview, setOverview] = useState<DashboardOverviewActual | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const isDark = useAppStore((s) => s.theme) === 'dark';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await monitoringApi.getOverviewActual();
      setOverview(res);
      setUpdatedAt(new Date().toISOString());
    } catch (e) {
      setOverview(null);
      setError(e instanceof Error ? e.message : '总览加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** 服务健康矩阵：overview 探测 + 代理端点补充探测（失败即未连接行，不吞错误） */
  const [extraRows, setExtraRows] = useState<ServiceHealthRow[]>([]);
  const loadExtra = useCallback(async () => {
    const [serving, scheduler] = await Promise.allSettled([
      monitoringApi.probeModelServing(),
      monitoringApi.probeScheduler(),
    ]);
    const rows: ServiceHealthRow[] = [
      serving.status === 'fulfilled'
        ? {
            key: 'model-serving',
            label: 'model-serving（推理缓存）',
            connected: true,
            detail: `缓存统计可用（entries=${String((serving.value as Record<string, unknown>)?.total ?? '-')}）`,
            source: 'proxy',
          }
        : {
            key: 'model-serving',
            label: 'model-serving（推理缓存）',
            connected: false,
            detail: '代理端点不可达（服务未启动或未配置）',
            source: 'proxy',
          },
      scheduler.status === 'fulfilled'
        ? {
            key: 'scheduler',
            label: 'DolphinScheduler',
            connected: !!scheduler.value.connected,
            detail: scheduler.value.connected
              ? `${scheduler.value.version ?? 'DS'} · ${scheduler.value.baseUrl ?? ''}`
              : scheduler.value.message || '未配置 DOLPHINSCHEDULER_BASE_URL',
            source: 'proxy',
          }
        : {
            key: 'scheduler',
            label: 'DolphinScheduler',
            connected: false,
            detail: '状态接口不可用',
            source: 'proxy',
          },
    ];
    setExtraRows(rows);
  }, []);

  useEffect(() => {
    void loadExtra();
  }, [loadExtra]);

  /* ---------- 矩阵数据 ---------- */

  const matrixRows: ServiceHealthRow[] = [
    ...Object.entries(overview?.services ?? {}).map(([key, probe]) => ({
      key,
      label: SERVICE_LABELS[key] ?? key,
      connected: probe.connected,
      detail: probe.connected
        ? probe.clusterId
          ? `集群 ${probe.clusterId}`
          : probe.url ?? '连通'
        : probe.error ?? probe.url ?? '不可达',
      source: 'overview' as const,
    })),
    ...extraRows,
  ];

  const matrixCols: ColumnsType<ServiceHealthRow> = [
    {
      title: '服务',
      dataIndex: 'label',
      width: 240,
      render: (v: string) => (
        <Space>
          <CloudServerOutlined />
          <span>{v}</span>
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'connected',
      width: 110,
      render: (v: boolean | null) =>
        v === null ? <StatusTag status="none" map={HEALTH_MAP} /> : <StatusTag status={v ? 'up' : 'down'} map={HEALTH_MAP} />,
    },
    { title: '说明', dataIndex: 'detail', ellipsis: true, render: (v) => v || '-' },
    {
      title: '来源',
      dataIndex: 'source',
      width: 110,
      render: (v: string) => <Typography.Text type="secondary">{v === 'overview' ? '总览探测' : '代理探测'}</Typography.Text>,
    },
  ];

  /* ---------- 图表 ---------- */

  const barOption = overview
    ? {
        tooltip: { trigger: 'axis' },
        grid: { left: 48, right: 16, top: 32, bottom: 48 },
        xAxis: { type: 'category', data: DE_METRICS.map((m) => m.label), axisLabel: { interval: 0, rotate: 30, fontSize: 11 } },
        yAxis: { type: 'value', minInterval: 1 },
        series: [
          {
            type: 'bar',
            name: '数量',
            barMaxWidth: 36,
            itemStyle: { borderRadius: [4, 4, 0, 0] },
            data: DE_METRICS.map((m) => overview.dataEngineering?.[m.key] ?? 0),
          },
        ],
      }
    : null;

  const upCount = matrixRows.filter((r) => r.connected === true).length;
  const downCount = matrixRows.filter((r) => r.connected === false).length;
  const noneCount = matrixRows.filter((r) => r.connected === null).length;
  const pieOption = matrixRows.length
    ? {
        tooltip: { trigger: 'item' },
        legend: { bottom: 0 },
        series: [
          {
            type: 'pie',
            radius: ['45%', '68%'],
            center: ['50%', '45%'],
            label: { formatter: '{b}: {c}' },
            data: [
              { name: '连通', value: upCount, itemStyle: { color: '#52c41a' } },
              { name: '异常', value: downCount, itemStyle: { color: '#ff4d4f' } },
              ...(noneCount ? [{ name: '未探测', value: noneCount, itemStyle: { color: '#bfbfbf' } }] : []),
            ],
          },
        ],
      }
    : null;

  return (
    <PageContainer
      title="系统监控"
      description="平台服务连通性与数据工程规模总览；外部组件提供直达链接（状态以各自 UI 为准）"
      extra={
        <Space>
          {updatedAt && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              更新于 {formatDateTime(updatedAt)}
            </Typography.Text>
          )}
          <Auth code="monitor:overview:view">
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { void load(); void loadExtra(); }}>
              刷新
            </Button>
          </Auth>
        </Space>
      }
    >
      {loading && !overview && (
        <div style={{ textAlign: 'center', padding: 64 }}>
          <Spin size="large">
            <div style={{ minHeight: 64 }} />
          </Spin>
          <div style={{ marginTop: 12, opacity: 0.65 }}>加载监控数据...</div>
        </div>
      )}

      {!loading && error && (
        <Alert
          type="error"
          showIcon
          message="监控总览加载失败"
          description={error}
          action={
            <Button size="small" onClick={() => void load()}>
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      {!loading && !error && !overview && (
        <Empty description="暂无监控数据（platform-web-api 未连接）" style={{ padding: 48 }} />
      )}

      {overview && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {/* 系统规模 */}
          <Row gutter={[12, 12]}>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic title="平台用户" value={overview.system?.userCount ?? 0} />
              </Card>
            </Col>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic title="角色数" value={overview.system?.roleCount ?? 0} />
              </Card>
            </Col>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic title="数据任务" value={overview.dataEngineering?.dataTaskCount ?? 0} />
              </Card>
            </Col>
            <Col xs={12} md={6}>
              <Card size="small">
                <Statistic
                  title="运行中 Flink 作业"
                  value={overview.dataEngineering?.runningFlinkJobCount ?? 0}
                  valueStyle={{ color: (overview.dataEngineering?.runningFlinkJobCount ?? 0) > 0 ? '#52c41a' : undefined }}
                />
              </Card>
            </Col>
          </Row>

          {/* 图表 */}
          <Row gutter={[12, 12]}>
            <Col xs={24} lg={15}>
              <Card size="small" title="数据工程规模">
                {barOption && (
                  <ReactECharts option={barOption} theme={isDark ? 'dark' : undefined} style={{ height: 300 }} notMerge />
                )}
              </Card>
            </Col>
            <Col xs={24} lg={9}>
              <Card size="small" title="服务连通性">
                {pieOption && (
                  <ReactECharts option={pieOption} theme={isDark ? 'dark' : undefined} style={{ height: 300 }} notMerge />
                )}
              </Card>
            </Col>
          </Row>

          {/* 服务健康矩阵 */}
          <Card size="small" title={<Space><ApiOutlined />服务健康矩阵</Space>}>
            <Table<ServiceHealthRow>
              rowKey="key"
              size="small"
              columns={matrixCols}
              dataSource={matrixRows}
              pagination={false}
              locale={{ emptyText: <Empty description="无探测数据" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
          </Card>
        </Space>
      )}

      {/* 外链卡片 */}
      <Card size="small" title="可观测组件入口" style={{ marginTop: 16 }}>
        <Row gutter={[12, 12]}>
          {EXTERNAL_SERVICES.map((s) => (
            <Col xs={12} sm={8} md={6} xl={3} key={s.key}>
              <Card
                size="small"
                hoverable
                href={monitoringApi.externalUrl(s.port)}
                target="_blank"
              >
                <Space direction="vertical" size={2}>
                  <Typography.Text strong>
                    {s.label} <ExportOutlined style={{ fontSize: 12 }} />
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {s.desc}
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    :{s.port}
                  </Typography.Text>
                </Space>
              </Card>
            </Col>
          ))}
        </Row>
      </Card>
    </PageContainer>
  );
}

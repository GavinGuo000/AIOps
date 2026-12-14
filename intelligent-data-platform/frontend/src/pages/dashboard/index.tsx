/**
 * 工作台 Dashboard（规范 8.2）
 * 调 GET /api/v1/dashboard/overview 获取真实统计：
 * 数据工程 / 机器学习 / 人工智能 / 基础设施 四组指标卡片 + ECharts 图表；
 * 未连接服务显式展示"未连接"状态，禁止假数据（契约 §8/§13）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, Button, Card, Col, Empty, Progress, Row, Skeleton, Space, Statistic, Tag, Typography } from 'antd';
import {
  CloudServerOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  ReloadOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import StatusTag from '@/components/StatusTag';
import { getOverview } from '@/api/dashboard';
import { useAppStore } from '@/stores/app';
import { formatCount } from '@/utils/format';
import type { DashboardOverview } from '@/types/dashboard';

/** 单个指标卡片：未连接时显示"未连接"标签与占位值 */
function MetricCard({ label, value, connected }: { label: string; value?: number | null; connected: boolean }) {
  return (
    <Card size="small" styles={{ body: { padding: '12px 16px' } }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <Statistic
          title={label}
          value={connected && value !== undefined && value !== null ? formatCount(value) : '—'}
          valueStyle={{ fontSize: 22 }}
        />
        {!connected && <Tag color="red">未连接</Tag>}
      </div>
    </Card>
  );
}

/** 分组标题：图标 + 名称 + 整体连接状态 */
function GroupTitle({ icon, title, connected }: { icon: ReactNode; title: string; connected: boolean }) {
  return (
    <Space>
      {icon}
      <span>{title}</span>
      {connected ? <Tag color="green">已连接</Tag> : <Tag color="red">未连接</Tag>}
    </Space>
  );
}

export default function DashboardPage() {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isDark = useAppStore((s) => s.theme) === 'dark';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getOverview();
      setOverview(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : '总览数据加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const de = overview?.dataEngineering;
  const ml = overview?.ml;
  const ai = overview?.ai;
  const infra = overview?.infrastructure;

  /** 资源规模柱状图（真实统计值；未连接项计 0 并在图中说明） */
  const barOption = useMemo(() => {
    const categories = ['数据源', 'Kafka Topic', 'Flink 作业', 'Iceberg 表', 'Spark 作业', 'Doris 查询量'];
    const values = [
      de?.connected ? de.datasourceCount ?? 0 : 0,
      de?.kafka?.connected ? de.kafka.topicCount ?? 0 : 0,
      de?.flink?.connected ? de.flink.jobCount ?? 0 : 0,
      de?.iceberg?.connected ? de.iceberg.tableCount ?? 0 : 0,
      de?.spark?.connected ? de.spark.jobCount ?? 0 : 0,
      de?.doris?.connected ? de.doris.queryCount ?? 0 : 0,
    ];
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 40, right: 16, top: 32, bottom: 40 },
      xAxis: { type: 'category', data: categories, axisLabel: { interval: 0, rotate: 20 } },
      yAxis: { type: 'value', minInterval: 1 },
      series: [{ name: '数量', type: 'bar', data: values, barMaxWidth: 36, itemStyle: { color: '#1677ff', borderRadius: [4, 4, 0, 0] } }],
    };
  }, [de]);

  /** Flink 作业状态饼图 */
  const pieOption = useMemo(() => {
    const flink = de?.flink;
    return {
      tooltip: { trigger: 'item' },
      legend: { bottom: 0 },
      series: [
        {
          name: 'Flink 作业状态',
          type: 'pie',
          radius: ['40%', '65%'],
          label: { formatter: '{b}: {c}' },
          data: [
            { name: '运行中', value: flink?.runningCount ?? 0, itemStyle: { color: '#52c41a' } },
            { name: '失败', value: flink?.failedCount ?? 0, itemStyle: { color: '#ff4d4f' } },
            { name: '已完成', value: flink?.finishedCount ?? 0, itemStyle: { color: '#1677ff' } },
          ],
        },
      ],
    };
  }, [de]);

  /** 近 7 日趋势折线图（后端提供 trend 时渲染） */
  const trendOption = useMemo(() => {
    const trend = overview?.trend;
    if (!trend) return null;
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['Doris 查询量', '模型推理量', 'RAG 请求量'] },
      grid: { left: 40, right: 16, top: 40, bottom: 32 },
      xAxis: { type: 'category', data: trend.dates },
      yAxis: { type: 'value', minInterval: 1 },
      series: [
        { name: 'Doris 查询量', type: 'line', smooth: true, data: trend.dorisQueryCount },
        { name: '模型推理量', type: 'line', smooth: true, data: trend.inferenceCount },
        { name: 'RAG 请求量', type: 'line', smooth: true, data: trend.ragRequestCount },
      ],
    };
  }, [overview]);

  const chartTheme = isDark ? 'dark' : undefined;

  return (
    <PageContainer
      title="工作台"
      description="平台运行总览（数据来自后端真实统计，未接入服务显示未连接）"
      extra={
        <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>
          刷新
        </Button>
      }
    >
      {loading && !overview && <Skeleton active paragraph={{ rows: 8 }} />}

      {!loading && error && (
        <Alert
          type="error"
          showIcon
          message="总览数据加载失败"
          description={error}
          action={
            <Button size="small" onClick={load}>
              重试
            </Button>
          }
        />
      )}

      {!loading && !error && !overview && <Empty description="暂无总览数据" />}

      {overview && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {/* ---------- 数据工程 ---------- */}
          <Card size="small" title={<GroupTitle icon={<DatabaseOutlined />} title="数据工程" connected={!!de?.connected} />}>
            <Row gutter={[12, 12]}>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="数据源数量" value={de?.datasourceCount} connected={!!de?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Kafka Topic" value={de?.kafka?.topicCount} connected={!!de?.kafka?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Flink 作业" value={de?.flink?.jobCount} connected={!!de?.flink?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Flink 运行中" value={de?.flink?.runningCount} connected={!!de?.flink?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Iceberg 表" value={de?.iceberg?.tableCount} connected={!!de?.iceberg?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Spark 作业" value={de?.spark?.jobCount} connected={!!de?.spark?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Doris 查询量" value={de?.doris?.queryCount} connected={!!de?.doris?.connected} /></Col>
            </Row>
          </Card>

          {/* ---------- 机器学习 ---------- */}
          <Card size="small" title={<GroupTitle icon={<ExperimentOutlined />} title="机器学习" connected={!!ml?.connected} />}>
            <Row gutter={[12, 12]}>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="数据集数量" value={ml?.datasetCount} connected={!!ml?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="模型数量" value={ml?.modelCount} connected={!!ml?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="训练任务" value={ml?.trainingTaskCount} connected={!!ml?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="模型部署" value={ml?.deploymentCount} connected={!!ml?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="推理请求量" value={ml?.inferenceCount} connected={!!ml?.connected} /></Col>
            </Row>
          </Card>

          {/* ---------- 人工智能 ---------- */}
          <Card size="small" title={<GroupTitle icon={<RobotOutlined />} title="人工智能" connected={!!ai?.connected} />}>
            <Row gutter={[12, 12]}>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="LLM 调用次数" value={ai?.llmCallCount} connected={!!ai?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Token 消耗" value={ai?.tokenUsage} connected={!!ai?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="知识库数量" value={ai?.knowledgeBaseCount} connected={!!ai?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="Agent 数量" value={ai?.agentCount} connected={!!ai?.connected} /></Col>
              <Col xs={12} sm={8} lg={6} xl={4}><MetricCard label="RAG 请求次数" value={ai?.ragRequestCount} connected={!!ai?.connected} /></Col>
            </Row>
          </Card>

          {/* ---------- 基础设施 ---------- */}
          <Card size="small" title={<GroupTitle icon={<CloudServerOutlined />} title="基础设施" connected={!!infra?.connected} />}>
            {infra?.connected ? (
              <Row gutter={[16, 16]}>
                <Col xs={24} sm={8}>
                  <Typography.Text type="secondary">CPU 使用率</Typography.Text>
                  <Progress percent={Math.round(infra.cpuUsage ?? 0)} status={(infra.cpuUsage ?? 0) > 90 ? 'exception' : 'normal'} />
                </Col>
                <Col xs={24} sm={8}>
                  <Typography.Text type="secondary">内存使用率</Typography.Text>
                  <Progress percent={Math.round(infra.memoryUsage ?? 0)} status={(infra.memoryUsage ?? 0) > 90 ? 'exception' : 'normal'} />
                </Col>
                <Col xs={24} sm={8}>
                  <Typography.Text type="secondary">磁盘使用率</Typography.Text>
                  <Progress percent={Math.round(infra.diskUsage ?? 0)} status={(infra.diskUsage ?? 0) > 90 ? 'exception' : 'normal'} />
                </Col>
                <Col span={24}>
                  <Typography.Text type="secondary">服务运行状态</Typography.Text>
                  <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {(infra.services ?? []).map((svc) => (
                      <span key={svc.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Typography.Text>{svc.label || svc.name}</Typography.Text>
                        <StatusTag status={svc.connected ? 'CONNECTED' : 'DISCONNECTED'} />
                      </span>
                    ))}
                    {(infra.services ?? []).length === 0 && <Typography.Text type="secondary">暂无服务状态数据</Typography.Text>}
                  </div>
                </Col>
              </Row>
            ) : (
              <Empty description="基础设施监控未连接" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>

          {/* ---------- 图表区 ---------- */}
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card size="small" title="数据工程资源规模">
                <ReactECharts option={barOption} theme={chartTheme} style={{ height: 300 }} notMerge />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card size="small" title="Flink 作业状态分布">
                {de?.flink?.connected ? (
                  <ReactECharts option={pieOption} theme={chartTheme} style={{ height: 300 }} notMerge />
                ) : (
                  <Empty description="Flink 服务未连接" style={{ padding: '60px 0' }} image={Empty.PRESENTED_IMAGE_SIMPLE} />
                )}
              </Card>
            </Col>
            {trendOption && (
              <Col span={24}>
                <Card size="small" title="近 7 日请求趋势">
                  <ReactECharts option={trendOption} theme={chartTheme} style={{ height: 320 }} notMerge />
                </Card>
              </Col>
            )}
          </Row>
        </Space>
      )}
    </PageContainer>
  );
}

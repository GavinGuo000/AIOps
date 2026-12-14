/**
 * 实验管理（契约 §9：/ml/experiments**，透传 ml-api 的 MLflow 封装，响应 camelCase）
 * 实验列表（MLflow 直出非分页，前端过滤）+ 实验创建/删除 + 实验下 Run 列表（参数/指标/时间）
 * + Run 详情抽屉（参数/指标/产物/终止）。
 * 权限编码（05_seed）：ml:experiment:list / create / delete；
 * 种子无独立"终止 Run"编码，终止属破坏性操作，复用 ml:experiment:delete。
 */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Empty, Form, Input, List, Modal, Popconfirm, Space, Spin, Table, Tag, message } from 'antd';
import { DeleteOutlined, ExperimentOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { formatDateTime } from '@/utils/format';
import type { MlExperimentRow, MlRunDetail, MlRunRow } from '@/types/ml';

/** Run 状态映射（MLflow 枚举，补充 KILLED） */
const RUN_STATUS_MAP = {
  RUNNING: ['运行中', 'processing'],
  FINISHED: ['已完成', 'green'],
  SCHEDULED: ['已调度', 'default'],
  FAILED: ['失败', 'red'],
  KILLED: ['已终止', 'orange'],
} as Record<string, [string, string]>;

/** 起止时间差格式化（秒/分钟/小时） */
function formatDuration(start?: string | null, end?: string | null): string {
  if (!start || !end) return '-';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (Number.isNaN(ms) || ms < 0) return '-';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
  return `${Math.floor(s / 3600)} 时 ${Math.floor((s % 3600) / 60)} 分`;
}

/** 指标对象 → 前 N 个 Tag 展示 */
function MetricTags({ metrics, max = 3 }: { metrics?: Record<string, number>; max?: number }) {
  const entries = Object.entries(metrics ?? {});
  if (entries.length === 0) return <span style={{ opacity: 0.45 }}>-</span>;
  return (
    <Space size={4} wrap>
      {entries.slice(0, max).map(([k, v]) => (
        <Tag key={k}>{`${k}=${typeof v === 'number' ? Number(v.toFixed(4)) : v}`}</Tag>
      ))}
      {entries.length > max && <span style={{ opacity: 0.45 }}>{`+${entries.length - max}`}</span>}
    </Space>
  );
}

export default function MlExperimentsPage() {
  /* ---------- 实验列表 ---------- */
  const [experiments, setExperiments] = useState<MlExperimentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');

  /* ---------- 新建实验 ---------- */
  const [form] = Form.useForm<{ name: string; artifactLocation?: string }>();
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  /* ---------- Run 列表抽屉 ---------- */
  const [runsOpen, setRunsOpen] = useState(false);
  const [runsExp, setRunsExp] = useState<MlExperimentRow | null>(null);
  const [runs, setRuns] = useState<MlRunRow[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);

  /* ---------- Run 详情抽屉 ---------- */
  const [runOpen, setRunOpen] = useState(false);
  const [runDetail, setRunDetail] = useState<MlRunDetail | null>(null);
  const [runLoading, setRunLoading] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [terminating, setTerminating] = useState(false);

  const loadExperiments = useCallback(() => {
    setLoading(true);
    setError(null);
    mlApi
      .listExperiments()
      .then((res) => setExperiments(res ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : '实验列表加载失败'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadExperiments();
  }, [loadExperiments]);

  /** 名称前端过滤（MLflow 实验列表非分页直出） */
  const filtered = experiments.filter((e) => !keyword || e.name.toLowerCase().includes(keyword.toLowerCase()));

  const handleCreate = async () => {
    let values: { name: string; artifactLocation?: string };
    try {
      values = await form.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    setSubmitting(true);
    try {
      await mlApi.createExperiment({ name: values.name, artifactLocation: values.artifactLocation });
      message.success('实验创建成功');
      setModalOpen(false);
      loadExperiments();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (exp: MlExperimentRow) => {
    try {
      await mlApi.deleteExperiment(exp.experimentId);
      message.success(`实验「${exp.name}」已删除`);
      loadExperiments();
    } catch {
      // 拦截器已提示
    }
  };

  /* ---------- Run 列表 ---------- */

  const openRuns = (exp: MlExperimentRow) => {
    setRunsExp(exp);
    setRunsOpen(true);
    loadRuns(exp);
  };

  const loadRuns = (exp: MlExperimentRow) => {
    setRunsLoading(true);
    setRunsError(null);
    setRuns([]);
    mlApi
      .listExperimentRuns(exp.experimentId)
      .then((res) => setRuns(res ?? []))
      .catch((e) => setRunsError(e instanceof Error ? e.message : 'Run 列表加载失败'))
      .finally(() => setRunsLoading(false));
  };

  const openRunDetail = (run: MlRunRow) => {
    setRunOpen(true);
    setRunLoading(true);
    setRunError(null);
    setRunDetail(null);
    mlApi
      .getRun(run.runId)
      .then((res) => setRunDetail(res))
      .catch((e) => setRunError(e instanceof Error ? e.message : 'Run 详情加载失败'))
      .finally(() => setRunLoading(false));
  };

  /** 终止运行中的 Run（状态置 KILLED） */
  const handleTerminate = async () => {
    if (!runDetail) return;
    setTerminating(true);
    try {
      const res = await mlApi.terminateRun(runDetail.runId, 'KILLED');
      setRunDetail(res);
      message.success('Run 已终止');
      if (runsExp) loadRuns(runsExp);
    } catch {
      // 拦截器已提示
    } finally {
      setTerminating(false);
    }
  };

  /* ---------- 列定义 ---------- */

  const expColumns: ColumnsType<MlExperimentRow> = [
    {
      title: '实验名称',
      dataIndex: 'name',
      width: 220,
      render: (v) => (
        <Space size={4}>
          <ExperimentOutlined style={{ color: '#722ed1' }} />
          {v}
        </Space>
      ),
    },
    { title: '实验 ID', dataIndex: 'experimentId', width: 140 },
    { title: '产物路径', dataIndex: 'artifactLocation', ellipsis: true, render: (v) => v || '-' },
    {
      title: '生命周期',
      dataIndex: 'lifecycleStage',
      width: 110,
      render: (v) => (v ? <Tag color={v === 'active' ? 'green' : 'default'}>{v}</Tag> : '-'),
    },
    { title: '创建时间', dataIndex: 'creationTime', width: 180, render: (v) => (v ? formatDateTime(v) : '-') },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 180,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openRuns(record)}>
            查看 Run
          </Button>
          <Auth code="ml:experiment:delete">
            <Popconfirm
              title="确认删除该实验？"
              description="将删除实验及其全部 Run（MLflow 语义）"
              onConfirm={() => handleDelete(record)}
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
            >
              <Button type="link" size="small" danger icon={<DeleteOutlined />}>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  const runColumns: ColumnsType<MlRunRow> = [
    {
      title: 'Run',
      key: 'run',
      width: 220,
      render: (_, r) => (
        <div>
          <div>{r.runName || '-'}</div>
          <div style={{ fontSize: 12, opacity: 0.55 }}>{r.runId}</div>
        </div>
      ),
    },
    { title: '状态', dataIndex: 'status', width: 100, render: (v) => <StatusTag status={v} map={RUN_STATUS_MAP} /> },
    { title: '开始时间', dataIndex: 'startTime', width: 170, render: (v) => formatDateTime(v) },
    { title: '结束时间', dataIndex: 'endTime', width: 170, render: (v) => formatDateTime(v) },
    { title: '耗时', key: 'duration', width: 110, render: (_, r) => formatDuration(r.startTime, r.endTime) },
    { title: '关键指标', key: 'metrics', width: 260, render: (_, r) => <MetricTags metrics={r.metrics} /> },
    { title: '参数数', key: 'params', width: 80, render: (_, r) => Object.keys(r.params ?? {}).length },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 100,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => openRunDetail(record)}>
          详情
        </Button>
      ),
    },
  ];

  const kvColumns = (title: string): ColumnsType<{ key: string; value: string }> => [
    { title: '名称', dataIndex: 'key', width: 200 },
    { title, dataIndex: 'value', render: (v) => String(v) },
  ];

  return (
    <PageContainer
      title="实验管理"
      description="MLflow 实验追踪：实验创建/删除、Run 参数与指标对比、产物与终止操作"
      extra={
        <Auth code="ml:experiment:create">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              setModalOpen(true);
            }}
          >
            新建实验
          </Button>
        </Auth>
      }
    >
      <Auth code="ml:experiment:list" fallback={<Alert type="warning" showIcon message="无权限查看实验（ml:experiment:list）" />}>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input allowClear placeholder="搜索实验名称" style={{ width: 240 }} prefix={<SearchOutlined />} value={keyword} onChange={(e) => setKeyword(e.target.value)} />
          <Button icon={<ReloadOutlined />} onClick={loadExperiments}>
            刷新
          </Button>
          <span style={{ opacity: 0.65 }}>{`共 ${filtered.length} 个实验`}</span>
        </Space>

        {error && (
          <Alert
            type="error"
            showIcon
            message="实验列表加载失败"
            description={error}
            style={{ marginBottom: 16 }}
            action={
              <Button size="small" onClick={loadExperiments}>
                重试
              </Button>
            }
          />
        )}

        <Spin spinning={loading}>
          <Table<MlExperimentRow>
            rowKey="experimentId"
            columns={expColumns}
            dataSource={filtered}
            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 个实验` }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty description="暂无实验，可点击右上角新建" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        </Spin>
      </Auth>

      {/* 新建实验弹窗 */}
      <Modal title="新建实验" open={modalOpen} onOk={handleCreate} onCancel={() => setModalOpen(false)} confirmLoading={submitting} okText="创建" cancelText="取消" destroyOnClose width={520}>
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label="实验名称" rules={[{ required: true, message: '请输入实验名称' }, { max: 256, message: '名称不超过 256 个字符' }]}>
            <Input placeholder="如 sales-forecast-tuning" allowClear />
          </Form.Item>
          <Form.Item name="artifactLocation" label="产物存储路径" extra="可选，如 s3://warehouse/mlflow/<uuid>，缺省由 MLflow 分配">
            <Input placeholder="可选" allowClear />
          </Form.Item>
        </Form>
      </Modal>

      {/* Run 列表抽屉 */}
      <Drawer
        title={`实验 Run 列表${runsExp ? ` - ${runsExp.name}` : ''}`}
        width={1000}
        open={runsOpen}
        onClose={() => setRunsOpen(false)}
        extra={
          runsExp && (
            <Button icon={<ReloadOutlined />} size="small" onClick={() => loadRuns(runsExp)}>
              刷新
            </Button>
          )
        }
      >
        {runsError && (
          <Alert
            type="error"
            showIcon
            message="Run 列表加载失败"
            description={runsError}
            style={{ marginBottom: 16 }}
            action={
              runsExp && (
                <Button size="small" onClick={() => loadRuns(runsExp)}>
                  重试
                </Button>
              )
            }
          />
        )}
        <Spin spinning={runsLoading}>
          <Table<MlRunRow>
            rowKey="runId"
            columns={runColumns}
            dataSource={runs}
            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 个 Run` }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty description="该实验暂无 Run" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        </Spin>
      </Drawer>

      {/* Run 详情抽屉 */}
      <Drawer
        title={`Run 详情${runDetail ? ` - ${runDetail.runName || runDetail.runId}` : ''}`}
        width={760}
        open={runOpen}
        onClose={() => setRunOpen(false)}
        extra={
          runDetail?.status === 'RUNNING' && (
            <Auth code="ml:experiment:delete">
              <Popconfirm title="确认终止该 Run？" description="状态将置为 KILLED，不可恢复" onConfirm={handleTerminate} okText="终止" cancelText="取消" okButtonProps={{ danger: true }}>
                <Button danger size="small" loading={terminating}>
                  终止 Run
                </Button>
              </Popconfirm>
            </Auth>
          )
        }
      >
        {runError && (
          <Alert
            type="error"
            showIcon
            message="Run 详情加载失败"
            description={runError}
            style={{ marginBottom: 16 }}
            action={
              runDetail && (
                <Button size="small" onClick={() => openRunDetail(runDetail)}>
                  重试
                </Button>
              )
            }
          />
        )}
        <Spin spinning={runLoading}>
          {runDetail && (
            <>
              <Descriptions bordered column={2} size="small" style={{ marginBottom: 16 }}>
                <Descriptions.Item label="Run ID" span={2}>
                  {runDetail.runId}
                </Descriptions.Item>
                <Descriptions.Item label="实验 ID">{runDetail.experimentId}</Descriptions.Item>
                <Descriptions.Item label="状态">
                  <StatusTag status={runDetail.status} map={RUN_STATUS_MAP} />
                </Descriptions.Item>
                <Descriptions.Item label="开始时间">{formatDateTime(runDetail.startTime)}</Descriptions.Item>
                <Descriptions.Item label="结束时间">{formatDateTime(runDetail.endTime)}</Descriptions.Item>
                <Descriptions.Item label="耗时">{formatDuration(runDetail.startTime, runDetail.endTime)}</Descriptions.Item>
                <Descriptions.Item label="产物 URI" span={2}>
                  {runDetail.artifactUri || '-'}
                </Descriptions.Item>
              </Descriptions>

              <h4>参数</h4>
              <Table
                rowKey="key"
                size="small"
                columns={kvColumns('值')}
                dataSource={Object.entries(runDetail.params ?? {}).map(([key, value]) => ({ key, value }))}
                pagination={false}
                locale={{ emptyText: <Empty description="无参数" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              />

              <h4 style={{ marginTop: 16 }}>指标</h4>
              <Table
                rowKey="key"
                size="small"
                columns={kvColumns('数值')}
                dataSource={Object.entries(runDetail.metrics ?? {}).map(([key, value]) => ({ key, value: String(value) }))}
                pagination={false}
                locale={{ emptyText: <Empty description="无指标" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              />

              <h4 style={{ marginTop: 16 }}>产物文件</h4>
              {runDetail.artifacts?.length ? (
                <List
                  size="small"
                  bordered
                  dataSource={runDetail.artifacts}
                  renderItem={(item) => (
                    <List.Item>
                      <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{item}</span>
                    </List.Item>
                  )}
                />
              ) : (
                <Empty description="无产物文件" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </>
          )}
          {!runDetail && !runError && !runLoading && <Empty description="未选择 Run" />}
        </Spin>
      </Drawer>
    </PageContainer>
  );
}

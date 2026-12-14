/**
 * 模型训练（契约 §9：/ml/training/tasks**，透传 ml-api，响应 camelCase）
 * 查询 + 表格 + 创建（算法超参数动态表单）+ 启动/停止 + 日志/指标/产出模型 + 运行态轮询 + 按钮级权限
 * 对外业务主键为 taskId（UUID）。权限：创建/编辑/启动用 ml:training:create，停止/删除用 ml:training:stop（种子无独立 edit/delete 编码）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Empty, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Spin, Switch, Table, Tabs, Tag, message } from 'antd';
import { CaretRightOutlined, PlusOutlined, StopOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { BizError } from '@/api/client';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type {
  MlAlgorithmMeta,
  MlAlgorithmParamSpec,
  MlDatasetRow,
  MlDatasetVersionRow,
  MlFeatureRow,
  MlModelRow,
  MlModelVersionRow,
  MlTaskLogs,
  MlTaskMetrics,
  MlTrainingCreatePayload,
  MlTrainingTaskRow,
} from '@/types/ml';

/** 训练状态选项 */
const STATUS_OPTIONS = ['PENDING', 'RUNNING', 'SUCCESS', 'FAILED', 'STOPPED'].map((v) => ({ label: v, value: v }));

/** 表单值 */
interface TrainingForm {
  taskName: string;
  algorithm: string;
  datasetId: number;
  datasetVersion?: string;
  featureId?: number;
  targetColumn?: string;
  featureColumns?: string[];
  parameters?: Record<string, unknown>;
  train: number;
  val: number;
  test: number;
  seed: number;
  stratifyColumn?: string;
  registerModelName?: string;
  uploadMinio?: boolean;
  experimentName?: string;
}

export default function MlTrainingPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<TrainingForm>();

  const [algorithms, setAlgorithms] = useState<MlAlgorithmMeta[]>([]);
  const [datasets, setDatasets] = useState<MlDatasetRow[]>([]);
  const [features, setFeatures] = useState<MlFeatureRow[]>([]);
  const [versions, setVersions] = useState<MlDatasetVersionRow[]>([]);
  const [columnOptions, setColumnOptions] = useState<{ label: string; value: string }[]>([]);
  const [paramSpecs, setParamSpecs] = useState<MlAlgorithmParamSpec[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MlTrainingTaskRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 运行态轮询标记
  const [hasActive, setHasActive] = useState(false);

  // 详情抽屉
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<MlTrainingTaskRow | null>(null);
  const [activeTab, setActiveTab] = useState('info');
  const [logs, setLogs] = useState<MlTaskLogs | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<MlTaskMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [model, setModel] = useState<{ model: MlModelRow; versions: MlModelVersionRow[] } | null>(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelEmpty, setModelEmpty] = useState(false);

  /** 列表 fetcher：顺带标记是否存在运行中/等待中任务，用于轮询 */
  const fetcher = useCallback((q: PageParams<{ status?: string; algorithm?: string; name?: string }>) => {
    return mlApi.listTrainingTasks(q).then((res) => {
      setHasActive((res.records ?? []).some((r) => r.status === 'RUNNING' || r.status === 'PENDING'));
      return res;
    });
  }, []);

  // 基础选项加载
  useEffect(() => {
    mlApi.listAlgorithms().then((res) => setAlgorithms(res ?? [])).catch(() => {});
    mlApi.listDatasets({ page: 1, size: 500 }).then((res) => setDatasets(res.records ?? [])).catch(() => {});
    mlApi.listFeatures({ page: 1, size: 500 }).then((res) => setFeatures(res.records ?? [])).catch(() => {});
  }, []);

  // 运行态轮询：存在 RUNNING/PENDING 时每 3s 刷新列表，卸载或全部终态时清理
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => actionRef.current?.refresh(), 3000);
    return () => clearInterval(timer);
  }, [hasActive]);

  /** 选择算法 → 加载参数规格并填充默认值 */
  const handleAlgorithmChange = (name: string) => {
    const meta = algorithms.find((a) => a.name === name);
    const specs = meta?.params ?? [];
    setParamSpecs(specs);
    const defaults: Record<string, unknown> = {};
    specs.forEach((p) => {
      if (p.default !== undefined) defaults[p.name] = p.default;
    });
    form.setFieldsValue({ parameters: defaults });
  };

  /** 选择数据集 → 加载版本与列结构 */
  const handleDatasetChange = (datasetId: number) => {
    setVersions([]);
    setColumnOptions([]);
    form.setFieldsValue({ datasetVersion: undefined, targetColumn: undefined, featureColumns: [], stratifyColumn: undefined });
    if (!datasetId) return;
    mlApi.listDatasetVersions(datasetId).then((res) => setVersions(res ?? [])).catch(() => {});
    mlApi
      .getDataset(datasetId)
      .then((ds) => setColumnOptions((ds.schemaJson ?? []).map((c) => ({ label: `${c.name}（${c.dtype}）`, value: c.name }))))
      .catch(() => {});
  };

  const loadLogs = useCallback((taskId: string) => {
    setLogsLoading(true);
    setLogsError(null);
    mlApi
      .trainingTaskLogs(taskId)
      .then((res) => setLogs(res))
      .catch((e) => setLogsError(e instanceof Error ? e.message : '日志加载失败'))
      .finally(() => setLogsLoading(false));
  }, []);

  const loadMetrics = useCallback((taskId: string) => {
    setMetricsLoading(true);
    setMetricsError(null);
    mlApi
      .trainingTaskMetrics(taskId)
      .then((res) => setMetrics(res))
      .catch((e) => setMetricsError(e instanceof Error ? e.message : '指标加载失败'))
      .finally(() => setMetricsLoading(false));
  }, []);

  const loadModel = useCallback((taskId: string) => {
    setModelLoading(true);
    setModelError(null);
    setModelEmpty(false);
    mlApi
      .trainingTaskModel(taskId)
      .then((res) => setModel(res))
      .catch((e) => {
        if (e instanceof BizError && e.code === 40400) setModelEmpty(true);
        else setModelError(e instanceof Error ? e.message : '模型加载失败');
      })
      .finally(() => setModelLoading(false));
  }, []);

  const openDetail = (record: MlTrainingTaskRow) => {
    setDetail(record);
    setActiveTab('info');
    setLogs(null);
    setMetrics(null);
    setModel(null);
    setModelEmpty(false);
    setDrawerOpen(true);
    mlApi.getTrainingTask(record.taskId).then((full) => setDetail(full)).catch(() => {});
  };

  useEffect(() => {
    if (!drawerOpen || !detail) return;
    if (activeTab === 'logs') loadLogs(detail.taskId);
    if (activeTab === 'metrics') loadMetrics(detail.taskId);
    if (activeTab === 'model') loadModel(detail.taskId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, drawerOpen, detail?.taskId]);

  const openCreate = () => {
    setEditing(null);
    setParamSpecs([]);
    setVersions([]);
    setColumnOptions([]);
    form.resetFields();
    form.setFieldsValue({ train: 0.7, val: 0.15, test: 0.15, seed: 42, uploadMinio: false });
    setModalOpen(true);
  };

  const openEdit = (record: MlTrainingTaskRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      taskName: record.taskName,
      algorithm: record.algorithm,
      datasetId: record.datasetId,
      datasetVersion: record.datasetVersion ?? undefined,
      featureId: record.featureId ?? undefined,
      targetColumn: record.targetColumn ?? undefined,
      featureColumns: record.featureColumns ?? [],
      parameters: record.parameters ?? {},
      train: record.splitConfig?.train ?? 0.7,
      val: record.splitConfig?.val ?? 0.15,
      test: record.splitConfig?.test ?? 0.15,
      seed: record.splitConfig?.seed ?? 42,
      stratifyColumn: record.splitConfig?.stratifyColumn ?? undefined,
    });
    handleAlgorithmChange(record.algorithm);
    if (record.datasetId) handleDatasetChange(record.datasetId);
    // 保留已填参数（handleAlgorithmChange 会重置为默认，这里覆盖回原值）
    form.setFieldsValue({ parameters: record.parameters ?? {} });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: TrainingForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    const payload: MlTrainingCreatePayload = {
      taskName: values.taskName,
      algorithm: values.algorithm,
      datasetId: values.datasetId,
      datasetVersion: values.datasetVersion ?? null,
      featureId: values.featureId ?? null,
      targetColumn: values.targetColumn ?? null,
      featureColumns: values.featureColumns ?? null,
      parameters: values.parameters ?? {},
      splitConfig: { train: values.train, val: values.val, test: values.test, seed: values.seed, stratifyColumn: values.stratifyColumn ?? null },
      registerModelName: values.registerModelName ?? null,
      uploadMinio: values.uploadMinio ?? false,
      experimentName: values.experimentName,
    };
    setSubmitting(true);
    try {
      if (editing) {
        await mlApi.updateTrainingTask(editing.taskId, payload);
        message.success('训练任务更新成功');
      } else {
        await mlApi.createTrainingTask(payload);
        message.success('训练任务创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleStart = async (record: MlTrainingTaskRow) => {
    try {
      await mlApi.startTrainingTask(record.taskId);
      message.success('训练已启动');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const handleStop = async (record: MlTrainingTaskRow) => {
    try {
      await mlApi.stopTrainingTask(record.taskId);
      message.success('训练已停止');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const handleDelete = async (record: MlTrainingTaskRow) => {
    try {
      await mlApi.deleteTrainingTask(record.taskId);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const columns: ColumnsType<MlTrainingTaskRow> = [
    { title: '任务名称', dataIndex: 'taskName', width: 160 },
    { title: '算法', dataIndex: 'algorithm', width: 150, render: (v) => <Tag>{v}</Tag> },
    { title: '数据集', dataIndex: 'datasetId', width: 120, render: (v) => datasets.find((d) => d.id === v)?.name ?? v },
    { title: '状态', dataIndex: 'status', width: 100, render: (v) => <StatusTag status={v} /> },
    { title: '开始时间', dataIndex: 'startTime', width: 180, render: (v) => formatDateTime(v) },
    { title: '结束时间', dataIndex: 'endTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 300,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Auth code="ml:training:create">
            {(record.status === 'PENDING' || record.status === 'FAILED' || record.status === 'STOPPED') && (
              <Button type="link" size="small" icon={<CaretRightOutlined />} onClick={() => handleStart(record)}>
                启动
              </Button>
            )}
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ml:training:stop">
            {(record.status === 'RUNNING' || record.status === 'PENDING') && (
              <Button type="link" size="small" danger icon={<StopOutlined />} onClick={() => handleStop(record)}>
                停止
              </Button>
            )}
            <Popconfirm title="确认删除该训练任务？" onConfirm={() => handleDelete(record)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  /** 动态超参数控件 */
  const renderParamField = (spec: MlAlgorithmParamSpec) => {
    const name = ['parameters', spec.name];
    const label = spec.name;
    if (spec.choices?.length) {
      return (
        <Form.Item key={spec.name} name={name} label={label} tooltip={spec.description}>
          <Select allowClear options={spec.choices.map((c) => ({ label: String(c), value: c as string | number }))} />
        </Form.Item>
      );
    }
    if (spec.type === 'bool' || spec.type === 'boolean') {
      return (
        <Form.Item key={spec.name} name={name} label={label} valuePropName="checked" tooltip={spec.description}>
          <Switch />
        </Form.Item>
      );
    }
    if (spec.type === 'int' || spec.type === 'integer' || spec.type === 'float' || spec.type === 'number') {
      return (
        <Form.Item key={spec.name} name={name} label={label} tooltip={spec.description}>
          <InputNumber style={{ width: '100%' }} min={spec.min} max={spec.max} precision={spec.type === 'int' || spec.type === 'integer' ? 0 : undefined} />
        </Form.Item>
      );
    }
    return (
      <Form.Item key={spec.name} name={name} label={label} tooltip={spec.description}>
        <Input allowClear />
      </Form.Item>
    );
  };

  const modelVersionColumns: ColumnsType<MlModelVersionRow> = [
    { title: '版本', dataIndex: 'version', width: 90 },
    { title: '阶段', dataIndex: 'stage', width: 110, render: (v) => <StatusTag status={v} /> },
    { title: '模型路径', dataIndex: 'modelPath', ellipsis: true, render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
  ];

  return (
    <PageContainer
      title="模型训练"
      description="训练任务创建、启动/停止、日志与指标查看、产出模型登记；运行中任务自动轮询刷新"
      extra={
        <Auth code="ml:training:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建训练任务
          </Button>
        </Auth>
      }
    >
      <SearchTable<MlTrainingTaskRow, { status?: string; algorithm?: string; name?: string }>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        rowKey="taskId"
        searchItems={[
          { name: 'name', label: '任务名称' },
          { name: 'algorithm', label: '算法' },
          { name: 'status', label: '状态', type: 'select', options: STATUS_OPTIONS },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title={`训练任务详情${detail ? ` - ${detail.taskName}` : ''}`} width={820} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
              {
                key: 'info',
                label: '基本信息',
                children: (
                  <Descriptions bordered column={1} size="small">
                    <Descriptions.Item label="任务 ID">{detail.taskId}</Descriptions.Item>
                    <Descriptions.Item label="名称">{detail.taskName}</Descriptions.Item>
                    <Descriptions.Item label="算法">{detail.algorithm}</Descriptions.Item>
                    <Descriptions.Item label="数据集">{`${datasets.find((d) => d.id === detail.datasetId)?.name ?? detail.datasetId}（版本 ${detail.datasetVersion ?? '-'}）`}</Descriptions.Item>
                    <Descriptions.Item label="目标列">{detail.targetColumn || '-'}</Descriptions.Item>
                    <Descriptions.Item label="特征列">{detail.featureColumns?.join(', ') || '-'}</Descriptions.Item>
                    <Descriptions.Item label="状态">
                      <StatusTag status={detail.status} />
                    </Descriptions.Item>
                    <Descriptions.Item label="超参数">
                      <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto' }}>{detail.parameters ? JSON.stringify(detail.parameters, null, 2) : '-'}</pre>
                    </Descriptions.Item>
                    <Descriptions.Item label="划分配置">{detail.splitConfig ? JSON.stringify(detail.splitConfig) : '-'}</Descriptions.Item>
                    <Descriptions.Item label="实验 / Run">{`${detail.experimentId ?? '-'} / ${detail.runId ?? '-'}`}</Descriptions.Item>
                    <Descriptions.Item label="模型路径">{detail.modelPath || '-'}</Descriptions.Item>
                    <Descriptions.Item label="错误信息">{detail.errorMessage || '-'}</Descriptions.Item>
                    <Descriptions.Item label="开始 / 结束">{`${formatDateTime(detail.startTime)} / ${formatDateTime(detail.endTime)}`}</Descriptions.Item>
                    <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
                  </Descriptions>
                ),
              },
              {
                key: 'logs',
                label: '训练日志',
                children: (
                  <Spin spinning={logsLoading}>
                    {logsError && <Alert type="error" showIcon message="日志加载失败" description={logsError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadLogs(detail.taskId)}>重试</Button>} />}
                    {logs && (
                      <>
                        <Space style={{ marginBottom: 12 }}>
                          <StatusTag status={logs.status} />
                          <span style={{ opacity: 0.65 }}>{`第 ${logs.attempt} 次执行`}</span>
                          <Button size="small" onClick={() => loadLogs(detail.taskId)}>
                            刷新日志
                          </Button>
                        </Space>
                        <pre style={{ background: '#0d1117', color: '#c9d1d9', padding: 12, borderRadius: 6, maxHeight: 420, overflow: 'auto', margin: 0 }}>{logs.logs || '（无日志输出）'}</pre>
                      </>
                    )}
                    {!logsError && !logs && !logsLoading && <Empty description="暂无日志" />}
                  </Spin>
                ),
              },
              {
                key: 'metrics',
                label: '训练指标',
                children: (
                  <Spin spinning={metricsLoading}>
                    {metricsError && <Alert type="error" showIcon message="指标加载失败" description={metricsError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadMetrics(detail.taskId)}>重试</Button>} />}
                    {metrics && (
                      <>
                        <Descriptions bordered column={2} size="small" title="最终指标" style={{ marginBottom: 16 }}>
                          {Object.entries(metrics.metrics ?? {}).map(([k, v]) => (
                            <Descriptions.Item key={k} label={k}>
                              {v}
                            </Descriptions.Item>
                          ))}
                          {!metrics.metrics && <Descriptions.Item label="提示">暂无最终指标</Descriptions.Item>}
                        </Descriptions>
                        <Descriptions bordered column={2} size="small" title="最近一次执行指标">
                          {Object.entries(metrics.runMetrics ?? {}).map(([k, v]) => (
                            <Descriptions.Item key={k} label={k}>
                              {v}
                            </Descriptions.Item>
                          ))}
                          <Descriptions.Item label="耗时">{metrics.durationMs != null ? `${metrics.durationMs} ms` : '-'}</Descriptions.Item>
                        </Descriptions>
                      </>
                    )}
                    {!metricsError && !metrics && !metricsLoading && <Empty description="暂无指标" />}
                  </Spin>
                ),
              },
              {
                key: 'model',
                label: '产出模型',
                children: (
                  <Spin spinning={modelLoading}>
                    {modelError && <Alert type="error" showIcon message="模型加载失败" description={modelError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadModel(detail.taskId)}>重试</Button>} />}
                    {modelEmpty && <Empty description="该任务尚未产出模型" />}
                    {model && (
                      <>
                        <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
                          <Descriptions.Item label="模型名称">{model.model.name}</Descriptions.Item>
                          <Descriptions.Item label="框架 / 任务类型">{`${model.model.framework ?? '-'} / ${model.model.taskType ?? '-'}`}</Descriptions.Item>
                          <Descriptions.Item label="最新版本">{model.model.latestVersion || '-'}</Descriptions.Item>
                          <Descriptions.Item label="状态">
                            <StatusTag status={model.model.status} />
                          </Descriptions.Item>
                        </Descriptions>
                        <Table rowKey="id" size="small" title={() => '模型版本'} columns={modelVersionColumns} dataSource={model.versions} pagination={false} scroll={{ x: 'max-content' }} />
                      </>
                    )}
                  </Spin>
                ),
              },
            ]}
          />
        )}
      </Drawer>

      {/* 新建/编辑弹窗 */}
      <Modal title={editing ? '编辑训练任务' : '新建训练任务'} open={modalOpen} onOk={handleSubmit} onCancel={() => setModalOpen(false)} confirmLoading={submitting} okText="保存" cancelText="取消" destroyOnClose width={760}>
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="taskName" label="任务名称" rules={[{ required: true, message: '请输入任务名称' }, { max: 64, message: '名称不超过 64 个字符' }]}>
            <Input placeholder="训练任务名称" allowClear />
          </Form.Item>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="algorithm" label="算法" rules={[{ required: true, message: '请选择算法' }]} style={{ flex: 1 }}>
              <Select showSearch optionFilterProp="label" placeholder="选择算法" onChange={handleAlgorithmChange} options={algorithms.map((a) => ({ label: `${a.name}（${a.task_type}）`, value: a.name }))} />
            </Form.Item>
            <Form.Item name="datasetId" label="数据集" rules={[{ required: true, message: '请选择数据集' }]} style={{ flex: 1 }}>
              <Select showSearch optionFilterProp="label" placeholder="选择数据集" onChange={handleDatasetChange} options={datasets.map((d) => ({ label: `${d.name}（#${d.id}）`, value: d.id }))} />
            </Form.Item>
          </Space>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="datasetVersion" label="数据集版本" style={{ flex: 1 }}>
              <Select allowClear placeholder="缺省当前版本" options={versions.map((v) => ({ label: v.version, value: v.version }))} />
            </Form.Item>
            <Form.Item name="featureId" label="特征工程" style={{ flex: 1 }}>
              <Select allowClear showSearch optionFilterProp="label" placeholder="可选" options={features.map((f) => ({ label: `${f.name}（v${f.version}）`, value: f.id }))} />
            </Form.Item>
          </Space>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="targetColumn" label="目标列" style={{ flex: 1 }}>
              <Select allowClear showSearch optionFilterProp="label" placeholder="可选" options={columnOptions} />
            </Form.Item>
            <Form.Item name="featureColumns" label="特征列" style={{ flex: 2 }}>
              <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="缺省自动选择" options={columnOptions} />
            </Form.Item>
          </Space>

          {paramSpecs.length > 0 && (
            <div style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: 12, marginBottom: 16 }}>
              <h4 style={{ marginTop: 0 }}>超参数（{form.getFieldValue('algorithm')}）</h4>
              {paramSpecs.map((spec) => renderParamField(spec))}
            </div>
          )}

          <div style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: 12, marginBottom: 16 }}>
            <h4 style={{ marginTop: 0 }}>数据集划分</h4>
            <Space wrap>
              <Form.Item name="train" label="训练集" rules={[{ required: true, message: '必填' }]} style={{ marginBottom: 0 }}>
                <InputNumber min={0} max={1} step={0.05} style={{ width: 90 }} />
              </Form.Item>
              <Form.Item name="val" label="验证集" rules={[{ required: true, message: '必填' }]} style={{ marginBottom: 0 }}>
                <InputNumber min={0} max={1} step={0.05} style={{ width: 90 }} />
              </Form.Item>
              <Form.Item name="test" label="测试集" rules={[{ required: true, message: '必填' }]} style={{ marginBottom: 0 }}>
                <InputNumber min={0} max={1} step={0.05} style={{ width: 90 }} />
              </Form.Item>
              <Form.Item name="seed" label="随机种子" rules={[{ required: true, message: '必填' }]} style={{ marginBottom: 0 }}>
                <InputNumber min={0} precision={0} style={{ width: 90 }} />
              </Form.Item>
              <Form.Item name="stratifyColumn" label="分层列" style={{ marginBottom: 0 }}>
                <Select allowClear style={{ width: 140 }} placeholder="可选" options={columnOptions} />
              </Form.Item>
            </Space>
          </div>

          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="registerModelName" label="注册模型名" style={{ flex: 1 }}>
              <Input placeholder="可选，训练成功后注册到模型仓库" allowClear />
            </Form.Item>
            <Form.Item name="experimentName" label="实验名称" style={{ flex: 1 }}>
              <Input placeholder="可选，MLflow 实验名" allowClear />
            </Form.Item>
            <Form.Item name="uploadMinio" label="上传 MinIO" valuePropName="checked">
              <Switch />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
    </PageContainer>
  );
}
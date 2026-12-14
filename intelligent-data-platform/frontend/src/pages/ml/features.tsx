/**
 * 特征工程（契约 §9：/ml/features**，透传 ml-api，响应 camelCase）
 * 查询 + 表格 + Pipeline 配置编辑 + 拟合 + 统计（相关性热力图）+ 产物版本 + 删除 + 按钮级权限
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Empty, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Spin, Table, Tabs, Tag, message } from 'antd';
import { MinusCircleOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { MlColumnStats, MlDatasetRow, MlFeatureCreatePayload, MlFeatureRow, MlFeatureStats, MlFeatureVersion, MlPipelineStep } from '@/types/ml';

/** 特征状态标签映射 */
const STATUS_MAP = { DRAFT: ['草稿', 'default'], FITTED: ['已拟合', 'green'], ERROR: ['错误', 'red'] } as Record<string, [string, string]>;
/** Pipeline 步骤类型选项 */
const STEP_TYPES: { label: string; value: MlPipelineStep['type'] }[] = [
  { label: '缺失值填充 imputer', value: 'imputer' },
  { label: '异常值处理 outlier', value: 'outlier' },
  { label: '标准化 scaler', value: 'scaler' },
  { label: '归一化 normalizer', value: 'normalizer' },
  { label: '类别编码 encoder', value: 'encoder' },
  { label: '特征选择 selector', value: 'selector' },
];

/** 表单值：steps 为可编辑步骤数组 */
interface FeatureForm {
  name: string;
  description?: string;
  datasetId?: number;
  targetColumn?: string;
  featureColumns?: string[];
  steps: MlPipelineStep[];
}

/** 由相关性矩阵构造 ECharts 热力图 option */
function buildCorrelationOption(correlation: Record<string, Record<string, number | null>>) {
  const names = Object.keys(correlation);
  const data: [number, number, number][] = [];
  names.forEach((row, i) => {
    names.forEach((col, j) => {
      const v = correlation[row]?.[col];
      if (v !== null && v !== undefined) data.push([j, i, Number(v.toFixed(3))]);
    });
  });
  return {
    tooltip: { position: 'top' },
    grid: { height: '70%', top: '10%' },
    xAxis: { type: 'category', data: names, splitArea: { show: true }, axisLabel: { rotate: 45 } },
    yAxis: { type: 'category', data: names, splitArea: { show: true } },
    visualMap: { min: -1, max: 1, calculable: true, orient: 'horizontal', left: 'center', bottom: '0%', inRange: { color: ['#2166ac', '#f7f7f7', '#b2182b'] } },
    series: [{ name: '相关性', type: 'heatmap', data, label: { show: true }, emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0,0,0,0.5)' } } }],
  };
}

export default function MlFeaturesPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<FeatureForm>();

  const [datasets, setDatasets] = useState<MlDatasetRow[]>([]);
  const [columnOptions, setColumnOptions] = useState<{ label: string; value: string }[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MlFeatureRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<MlFeatureRow | null>(null);
  const [activeTab, setActiveTab] = useState('info');
  const [stats, setStats] = useState<MlFeatureStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [versions, setVersions] = useState<MlFeatureVersion[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);

  const fetcher = useCallback(
    (q: PageParams<{ name?: string; datasetId?: number }>) => mlApi.listFeatures(q),
    [],
  );

  // 数据集选项（用于绑定数据集与列选择）
  useEffect(() => {
    mlApi
      .listDatasets({ page: 1, size: 500 })
      .then((res) => setDatasets(res.records ?? []))
      .catch(() => {
        // 拦截器已提示
      });
  }, []);

  /** 选择数据集后加载其列结构 */
  const handleDatasetChange = (datasetId?: number) => {
    setColumnOptions([]);
    form.setFieldsValue({ targetColumn: undefined, featureColumns: [] });
    if (!datasetId) return;
    mlApi
      .getDataset(datasetId)
      .then((ds) => setColumnOptions((ds.schemaJson ?? []).map((c) => ({ label: `${c.name}（${c.dtype}）`, value: c.name }))))
      .catch(() => {
        // 拦截器已提示
      });
  };

  const loadStats = useCallback((id: number) => {
    setStatsLoading(true);
    setStatsError(null);
    mlApi
      .featureStats(id)
      .then((res) => setStats(res))
      .catch((e) => setStatsError(e instanceof Error ? e.message : '统计加载失败'))
      .finally(() => setStatsLoading(false));
  }, []);

  const loadVersions = useCallback((id: number) => {
    setVersionsLoading(true);
    setVersionsError(null);
    mlApi
      .listFeatureVersions(id)
      .then((res) => setVersions(res ?? []))
      .catch((e) => setVersionsError(e instanceof Error ? e.message : '版本加载失败'))
      .finally(() => setVersionsLoading(false));
  }, []);

  const openDetail = (record: MlFeatureRow) => {
    setDetail(record);
    setActiveTab('info');
    setStats(null);
    setVersions([]);
    setDrawerOpen(true);
    mlApi
      .getFeature(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 保留列表行
      });
  };

  useEffect(() => {
    if (!drawerOpen || !detail) return;
    if (activeTab === 'stats') loadStats(detail.id);
    if (activeTab === 'versions') loadVersions(detail.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, drawerOpen, detail?.id]);

  const openCreate = () => {
    setEditing(null);
    setColumnOptions([]);
    form.resetFields();
    form.setFieldsValue({ steps: [{ type: 'imputer', strategy: 'mean' }] });
    setModalOpen(true);
  };

  const openEdit = (record: MlFeatureRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      description: record.description ?? undefined,
      datasetId: record.datasetId ?? undefined,
      targetColumn: record.targetColumn ?? undefined,
      featureColumns: record.featureColumns ?? [],
      steps: record.pipelineConfig?.steps?.length ? record.pipelineConfig.steps : [{ type: 'imputer', strategy: 'mean' }],
    });
    if (record.datasetId) handleDatasetChange(record.datasetId);
    setModalOpen(true);
  };

  /** 新增/编辑提交 */
  const handleSubmit = async () => {
    let values: FeatureForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    const payload: MlFeatureCreatePayload = {
      name: values.name,
      description: values.description,
      datasetId: values.datasetId ?? null,
      targetColumn: values.targetColumn ?? null,
      featureColumns: values.featureColumns ?? null,
      pipelineConfig: { steps: values.steps },
    };
    setSubmitting(true);
    try {
      if (editing) {
        await mlApi.updateFeature(editing.id, payload);
        message.success('特征工程更新成功');
      } else {
        await mlApi.createFeature(payload);
        message.success('特征工程创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setSubmitting(false);
    }
  };

  /** 拟合 Pipeline */
  const handleFit = async (record: MlFeatureRow) => {
    try {
      await mlApi.fitFeature(record.id);
      message.success('拟合成功，版本号已递增');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await mlApi.deleteFeature(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const columns: ColumnsType<MlFeatureRow> = [
    { title: '名称', dataIndex: 'name', width: 160 },
    { title: '数据集', dataIndex: 'datasetId', width: 120, render: (v) => datasets.find((d) => d.id === v)?.name ?? (v ?? '-') },
    { title: '目标列', dataIndex: 'targetColumn', width: 120, render: (v) => v || '-' },
    { title: '版本', dataIndex: 'version', width: 80 },
    { title: '状态', dataIndex: 'status', width: 100, render: (v) => <StatusTag status={v} map={STATUS_MAP} /> },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 280,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Auth code="ml:feature:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
            <Button type="link" size="small" icon={<ThunderboltOutlined />} onClick={() => handleFit(record)}>
              拟合
            </Button>
          </Auth>
          <Auth code="ml:feature:delete">
            <Popconfirm title="确认删除该特征工程？" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  const statsColumns: ColumnsType<MlColumnStats> = [
    { title: '列名', dataIndex: 'name', width: 140 },
    { title: '类型', dataIndex: 'dtype', width: 100 },
    { title: '缺失率', dataIndex: 'missingRate', width: 100, render: (v) => `${(v * 100).toFixed(2)}%` },
    { title: '唯一值', dataIndex: 'unique', width: 90 },
    { title: '均值', dataIndex: 'mean', width: 110, render: (v) => v ?? '-' },
    { title: '标准差', dataIndex: 'std', width: 110, render: (v) => v ?? '-' },
  ];

  const versionColumns: ColumnsType<MlFeatureVersion> = [
    { title: '版本', dataIndex: 'version', width: 80 },
    { title: '产物路径', dataIndex: 'path', ellipsis: true },
    { title: '创建时间', dataIndex: 'createdAt', width: 180, render: (v) => formatDateTime(v) },
  ];

  /** 单个步骤的条件字段（按类型渲染） */
  const renderStepFields = (fieldName: number) => (
    <Form.Item noStyle shouldUpdate={(prev, cur) => prev.steps?.[fieldName]?.type !== cur.steps?.[fieldName]?.type || prev.steps?.[fieldName]?.strategy !== cur.steps?.[fieldName]?.strategy || prev.steps?.[fieldName]?.method !== cur.steps?.[fieldName]?.method}>
      {({ getFieldValue }) => {
        const step: MlPipelineStep = getFieldValue(['steps', fieldName]) ?? {};
        return (
          <Space wrap>
            {step.type === 'imputer' && (
              <>
                <Form.Item name={[fieldName, 'strategy']} label="策略" style={{ marginBottom: 0 }}>
                  <Select style={{ width: 150 }} options={['mean', 'median', 'most_frequent', 'constant'].map((v) => ({ label: v, value: v }))} />
                </Form.Item>
                {step.strategy === 'constant' && (
                  <Form.Item name={[fieldName, 'fillValue']} label="填充值" style={{ marginBottom: 0 }}>
                    <Input style={{ width: 120 }} placeholder="常量" />
                  </Form.Item>
                )}
              </>
            )}
            {step.type === 'outlier' && (
              <>
                <Form.Item name={[fieldName, 'method']} label="方法" style={{ marginBottom: 0 }}>
                  <Select style={{ width: 120 }} options={['iqr', 'zscore'].map((v) => ({ label: v, value: v }))} />
                </Form.Item>
                <Form.Item name={[fieldName, 'factor']} label="系数" style={{ marginBottom: 0 }}>
                  <InputNumber style={{ width: 100 }} placeholder="1.5" />
                </Form.Item>
              </>
            )}
            {step.type === 'encoder' && (
              <Form.Item name={[fieldName, 'method']} label="方法" style={{ marginBottom: 0 }}>
                <Select style={{ width: 120 }} options={['onehot', 'ordinal'].map((v) => ({ label: v, value: v }))} />
              </Form.Item>
            )}
            {step.type === 'selector' && (
              <>
                <Form.Item name={[fieldName, 'method']} label="方法" style={{ marginBottom: 0 }}>
                  <Select style={{ width: 120 }} options={['variance', 'kbest'].map((v) => ({ label: v, value: v }))} />
                </Form.Item>
                {step.method === 'variance' && (
                  <Form.Item name={[fieldName, 'threshold']} label="阈值" style={{ marginBottom: 0 }}>
                    <InputNumber style={{ width: 100 }} />
                  </Form.Item>
                )}
                {step.method === 'kbest' && (
                  <>
                    <Form.Item name={[fieldName, 'k']} label="K" style={{ marginBottom: 0 }}>
                      <InputNumber min={1} precision={0} style={{ width: 90 }} />
                    </Form.Item>
                    <Form.Item name={[fieldName, 'scoreFunc']} label="评分函数" style={{ marginBottom: 0 }}>
                      <Select style={{ width: 140 }} options={['f_classif', 'f_regression'].map((v) => ({ label: v, value: v }))} />
                    </Form.Item>
                  </>
                )}
              </>
            )}
          </Space>
        );
      }}
    </Form.Item>
  );

  return (
    <PageContainer
      title="特征工程"
      description="sklearn Pipeline 编排：缺失值/异常值/标准化/归一化/编码/特征选择，拟合产物版本化管理"
      extra={
        <Auth code="ml:feature:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增特征工程
          </Button>
        </Auth>
      }
    >
      <SearchTable<MlFeatureRow, { name?: string; datasetId?: number }>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '名称' },
          { name: 'datasetId', label: '数据集 ID' },
        ]}
        transformValues={(values) => ({ name: values.name, datasetId: values.datasetId ? Number(values.datasetId) : undefined })}
      />

      {/* 详情抽屉 */}
      <Drawer title={`特征工程详情${detail ? ` - ${detail.name}` : ''}`} width={820} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
              {
                key: 'info',
                label: '基本信息',
                children: (
                  <>
                    <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
                      <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
                      <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
                      <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
                      <Descriptions.Item label="数据集">{datasets.find((d) => d.id === detail.datasetId)?.name ?? (detail.datasetId ?? '-')}</Descriptions.Item>
                      <Descriptions.Item label="目标列">{detail.targetColumn || '-'}</Descriptions.Item>
                      <Descriptions.Item label="特征列">{detail.featureColumns?.join(', ') || '-'}</Descriptions.Item>
                      <Descriptions.Item label="版本">{detail.version}</Descriptions.Item>
                      <Descriptions.Item label="状态">
                        <StatusTag status={detail.status} map={STATUS_MAP} />
                      </Descriptions.Item>
                      <Descriptions.Item label="产物路径">{detail.artifactPath || '-'}</Descriptions.Item>
                      <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
                    </Descriptions>
                    <Table
                      rowKey={(_, i) => String(i)}
                      size="small"
                      title={() => 'Pipeline 步骤'}
                      pagination={false}
                      dataSource={detail.pipelineConfig?.steps ?? []}
                      columns={[
                        { title: '序号', render: (_, __, i) => i + 1, width: 70 },
                        { title: '类型', dataIndex: 'type', width: 120, render: (v) => <Tag>{v}</Tag> },
                        { title: '参数', render: (_, r) => JSON.stringify(r) },
                      ]}
                    />
                  </>
                ),
              },
              {
                key: 'stats',
                label: '特征统计',
                children: (
                  <Spin spinning={statsLoading}>
                    {statsError && <Alert type="error" showIcon message="统计加载失败" description={statsError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadStats(detail.id)}>重试</Button>} />}
                    {stats && (
                      <>
                        <Table rowKey="name" size="small" columns={statsColumns} dataSource={stats.columns} pagination={false} scroll={{ x: 'max-content' }} style={{ marginBottom: 16 }} />
                        {Object.keys(stats.correlation ?? {}).length > 0 && (
                          <div>
                            <h4>特征相关性热力图</h4>
                            <ReactECharts option={buildCorrelationOption(stats.correlation)} style={{ height: 420 }} notMerge />
                          </div>
                        )}
                      </>
                    )}
                    {!statsError && !stats && !statsLoading && <Empty description="暂无统计数据" />}
                  </Spin>
                ),
              },
              {
                key: 'versions',
                label: '产物版本',
                children: (
                  <Spin spinning={versionsLoading}>
                    {versionsError && <Alert type="error" showIcon message="版本加载失败" description={versionsError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadVersions(detail.id)}>重试</Button>} />}
                    <Table rowKey="version" size="small" columns={versionColumns} dataSource={versions} pagination={false} locale={{ emptyText: <Empty description="暂无产物版本" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }} />
                  </Spin>
                ),
              },
            ]}
          />
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal title={editing ? '编辑特征工程' : '新增特征工程'} open={modalOpen} onOk={handleSubmit} onCancel={() => setModalOpen(false)} confirmLoading={submitting} okText="保存" cancelText="取消" destroyOnClose width={760}>
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入名称' }, { max: 64, message: '名称不超过 64 个字符' }]}>
            <Input placeholder="特征工程名称" allowClear />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
          <Form.Item name="datasetId" label="绑定数据集">
            <Select allowClear showSearch optionFilterProp="label" placeholder="选择数据集" onChange={handleDatasetChange} options={datasets.map((d) => ({ label: `${d.name}（#${d.id}）`, value: d.id }))} />
          </Form.Item>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="targetColumn" label="目标列" style={{ flex: 1 }}>
              <Select allowClear showSearch optionFilterProp="label" placeholder="可选" options={columnOptions} />
            </Form.Item>
            <Form.Item name="featureColumns" label="特征列" style={{ flex: 2 }}>
              <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="缺省使用全部数值列" options={columnOptions} />
            </Form.Item>
          </Space>
          <Form.Item label="Pipeline 步骤" required style={{ marginBottom: 0 }}>
            <Form.List
              name="steps"
              rules={[
                {
                  validator: async (_, steps) => {
                    if (!steps || steps.length === 0) return Promise.reject(new Error('至少配置一个步骤'));
                  },
                },
              ]}
            >
              {(fields, { add, remove }, { errors }) => (
                <>
                  {fields.map((field) => (
                    <div key={field.key} style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: 12, marginBottom: 12 }}>
                      <Space align="baseline" wrap>
                        <Form.Item name={[field.name, 'type']} label="类型" rules={[{ required: true, message: '请选择类型' }]} style={{ marginBottom: 8 }}>
                          <Select style={{ width: 200 }} options={STEP_TYPES} />
                        </Form.Item>
                        {renderStepFields(field.name)}
                        <MinusCircleOutlined onClick={() => remove(field.name)} style={{ color: '#ff4d4f' }} />
                      </Space>
                    </div>
                  ))}
                  <Button type="dashed" onClick={() => add({ type: 'imputer', strategy: 'mean' })} block icon={<PlusOutlined />}>
                    添加步骤
                  </Button>
                  <Form.ErrorList errors={errors} />
                </>
              )}
            </Form.List>
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
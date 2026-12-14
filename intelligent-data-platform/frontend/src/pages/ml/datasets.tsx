/**
 * 数据集管理（契约 §9：/ml/datasets**，透传 ml-api，响应 camelCase）
 * 查询 + 表格 + 详情（预览/统计/版本/划分）+ 新增/编辑 + 文件上传 + 刷新 + 删除 + 按钮级权限
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Upload,
  message,
} from 'antd';
import { InboxOutlined, PlusOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { UploadFile } from 'antd/es/upload/interface';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type {
  MlDatasetCreatePayload,
  MlDatasetPreview,
  MlDatasetRow,
  MlDatasetStats,
  MlDatasetVersionRow,
  MlSplitResult,
} from '@/types/ml';

/** 数据集状态标签映射 */
const STATUS_MAP = { INIT: ['初始化', 'default'], READY: ['就绪', 'green'], ERROR: ['错误', 'red'] } as Record<string, [string, string]>;
/** 数据源类型选项 */
const SOURCE_TYPES = ['CSV', 'PARQUET', 'ICEBERG', 'DORIS'].map((v) => ({ label: v, value: v }));

/** 表单值（sourceConfig 以 JSON 文本编辑，提交前解析） */
interface DatasetForm {
  name: string;
  description?: string;
  sourceType: 'CSV' | 'PARQUET' | 'ICEBERG' | 'DORIS';
  storagePath?: string;
  fileFormat?: string;
  sourceConfigText?: string;
}

/** 校验 JSON 文本（空串视为 undefined） */
function parseJsonText(text?: string): Record<string, unknown> | undefined {
  if (!text || !text.trim()) return undefined;
  return JSON.parse(text) as Record<string, unknown>;
}

export default function MlDatasetsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<DatasetForm>();
  const [splitForm] = Form.useForm<{ train: number; val: number; test: number; seed: number; stratifyColumn?: string }>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MlDatasetRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 文件上传创建数据集
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm] = Form.useForm<{ name: string; description?: string }>();
  const [uploadFile, setUploadFile] = useState<UploadFile | null>(null);
  const [uploading, setUploading] = useState(false);

  // 详情抽屉
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<MlDatasetRow | null>(null);
  const [activeTab, setActiveTab] = useState('info');

  // 预览
  const [preview, setPreview] = useState<MlDatasetPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewOffset, setPreviewOffset] = useState(0);
  const previewLimit = 20;

  // 统计
  const [stats, setStats] = useState<MlDatasetStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  // 版本
  const [versions, setVersions] = useState<MlDatasetVersionRow[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [versionFile, setVersionFile] = useState<UploadFile | null>(null);

  // 划分
  const [splitResult, setSplitResult] = useState<MlSplitResult | null>(null);
  const [splitLoading, setSplitLoading] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);

  const fetcher = useCallback((q: PageParams<{ name?: string; sourceType?: string }>) => mlApi.listDatasets(q), []);

  /** 打开详情并重置子页签状态 */
  const openDetail = (record: MlDatasetRow) => {
    setDetail(record);
    setActiveTab('info');
    setPreview(null);
    setStats(null);
    setVersions([]);
    setSplitResult(null);
    setPreviewOffset(0);
    setDrawerOpen(true);
    mlApi
      .getDataset(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  /** 加载预览（按偏移） */
  const loadPreview = useCallback(
    (id: number, offset: number) => {
      setPreviewLoading(true);
      setPreviewError(null);
      mlApi
        .previewDataset(id, { limit: previewLimit, offset })
        .then((res) => setPreview(res))
        .catch((e) => setPreviewError(e instanceof Error ? e.message : '预览加载失败'))
        .finally(() => setPreviewLoading(false));
    },
    [],
  );

  /** 加载统计 */
  const loadStats = useCallback((id: number) => {
    setStatsLoading(true);
    setStatsError(null);
    mlApi
      .datasetStats(id)
      .then((res) => setStats(res))
      .catch((e) => setStatsError(e instanceof Error ? e.message : '统计加载失败'))
      .finally(() => setStatsLoading(false));
  }, []);

  /** 加载版本列表 */
  const loadVersions = useCallback((id: number) => {
    setVersionsLoading(true);
    setVersionsError(null);
    mlApi
      .listDatasetVersions(id)
      .then((res) => setVersions(res ?? []))
      .catch((e) => setVersionsError(e instanceof Error ? e.message : '版本加载失败'))
      .finally(() => setVersionsLoading(false));
  }, []);

  // 页签切换时按需加载
  useEffect(() => {
    if (!drawerOpen || !detail) return;
    if (activeTab === 'preview') loadPreview(detail.id, previewOffset);
    if (activeTab === 'stats') loadStats(detail.id);
    if (activeTab === 'versions') loadVersions(detail.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, drawerOpen, detail?.id, previewOffset]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ sourceType: 'CSV' });
    setModalOpen(true);
  };

  const openEdit = (record: MlDatasetRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      description: record.description ?? undefined,
      sourceType: record.sourceType as DatasetForm['sourceType'],
      storagePath: record.storagePath ?? undefined,
      fileFormat: record.fileFormat ?? undefined,
      sourceConfigText: record.sourceConfig ? JSON.stringify(record.sourceConfig, null, 2) : undefined,
    });
    setModalOpen(true);
  };

  /** 新增/编辑提交 */
  const handleSubmit = async () => {
    let values: DatasetForm;
    try {
      values = await form.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    let sourceConfig: Record<string, unknown> | undefined;
    try {
      sourceConfig = parseJsonText(values.sourceConfigText);
    } catch {
      message.error('数据源配置不是合法 JSON');
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await mlApi.updateDataset(editing.id, {
          name: values.name,
          description: values.description,
          storagePath: values.storagePath,
          fileFormat: values.fileFormat,
          sourceConfig,
        });
        message.success('数据集更新成功');
      } else {
        const payload: MlDatasetCreatePayload = {
          name: values.name,
          description: values.description,
          sourceType: values.sourceType,
          storagePath: values.storagePath,
          fileFormat: values.fileFormat,
          sourceConfig,
        };
        await mlApi.createDataset(payload);
        message.success('数据集创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  /** 文件上传创建数据集 */
  const handleUploadCreate = async () => {
    let values: { name: string; description?: string };
    try {
      values = await uploadForm.validateFields();
    } catch {
      return;
    }
    if (!uploadFile?.originFileObj) {
      message.error('请选择要上传的文件');
      return;
    }
    setUploading(true);
    try {
      await mlApi.uploadDataset(uploadFile.originFileObj as File, values.name, values.description);
      message.success('数据集上传创建成功');
      setUploadOpen(false);
      setUploadFile(null);
      uploadForm.resetFields();
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setUploading(false);
    }
  };

  /** 向已有数据集上传新版本 */
  const handleUploadVersion = async () => {
    if (!detail || !versionFile?.originFileObj) {
      message.error('请选择要上传的文件');
      return;
    }
    try {
      await mlApi.uploadToDataset(detail.id, versionFile.originFileObj as File);
      message.success('新版本上传成功');
      setVersionFile(null);
      loadVersions(detail.id);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 刷新数据集（重新读取源） */
  const handleRefresh = async (record: MlDatasetRow) => {
    try {
      await mlApi.refreshDataset(record.id);
      message.success('数据集刷新成功');
      actionRef.current?.refresh();
      if (detail?.id === record.id) loadVersions(record.id);
    } catch {
      // 拦截器已提示
    }
  };

  /** 删除 */
  const handleDelete = async (id: number) => {
    try {
      await mlApi.deleteDataset(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 数据集划分提交 */
  const handleSplit = async () => {
    if (!detail) return;
    let values: { train: number; val: number; test: number; seed: number; stratifyColumn?: string };
    try {
      values = await splitForm.validateFields();
    } catch {
      return;
    }
    setSplitLoading(true);
    setSplitError(null);
    try {
      const res = await mlApi.splitDataset(detail.id, {
        train: values.train,
        val: values.val,
        test: values.test,
        seed: values.seed,
        stratifyColumn: values.stratifyColumn ?? null,
      });
      setSplitResult(res);
      message.success('划分完成');
    } catch (e) {
      setSplitError(e instanceof Error ? e.message : '划分失败');
    } finally {
      setSplitLoading(false);
    }
  };

  const columns: ColumnsType<MlDatasetRow> = [
    { title: '名称', dataIndex: 'name', width: 160 },
    { title: '数据源', dataIndex: 'sourceType', width: 110, render: (v) => <Tag>{v}</Tag> },
    { title: '行数', dataIndex: 'rowCount', width: 100, render: (v) => v ?? '-' },
    { title: '列数', dataIndex: 'columnCount', width: 90, render: (v) => v ?? '-' },
    { title: '当前版本', dataIndex: 'currentVersion', width: 110, render: (v) => v || '-' },
    { title: '状态', dataIndex: 'status', width: 100, render: (v) => <StatusTag status={v} map={STATUS_MAP} /> },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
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
          <Auth code="ml:dataset:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
            <Button type="link" size="small" onClick={() => handleRefresh(record)}>
              刷新
            </Button>
          </Auth>
          <Auth code="ml:dataset:delete">
            <Popconfirm title="确认删除该数据集？" description="逻辑删除，关联版本一并隐藏" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  /** 预览表格列（由后端 columns 动态生成） */
  const previewColumns: ColumnsType<Record<string, unknown>> = (preview?.columns ?? []).map((c, idx) => ({
    title: `${c.name}（${c.dtype}）`,
    dataIndex: String(idx),
    key: c.name,
    render: (v) => (v === null || v === undefined ? '-' : String(v)),
  }));
  const previewRows = (preview?.rows ?? []).map((row, i) => {
    const obj: Record<string, unknown> = { __key: i };
    row.forEach((cell, idx) => {
      obj[String(idx)] = cell;
    });
    return obj;
  });

  /** 统计列明细表 */
  const statsColumns: ColumnsType<MlDatasetStats['columns'][number]> = [
    { title: '列名', dataIndex: 'name', width: 140 },
    { title: '类型', dataIndex: 'dtype', width: 100 },
    { title: '缺失数', dataIndex: 'missing', width: 90 },
    { title: '缺失率', dataIndex: 'missingRate', width: 100, render: (v) => `${(v * 100).toFixed(2)}%` },
    { title: '唯一值', dataIndex: 'unique', width: 90 },
    { title: '均值', dataIndex: 'mean', width: 110, render: (v) => v ?? '-' },
    { title: '标准差', dataIndex: 'std', width: 110, render: (v) => v ?? '-' },
    { title: '最小值', dataIndex: 'min', width: 110, render: (v) => v ?? '-' },
    { title: '最大值', dataIndex: 'max', width: 110, render: (v) => v ?? '-' },
  ];

  const versionColumns: ColumnsType<MlDatasetVersionRow> = [
    { title: '版本', dataIndex: 'version', width: 100 },
    { title: '行数', dataIndex: 'rowCount', width: 90, render: (v) => v ?? '-' },
    { title: '列数', dataIndex: 'columnCount', width: 90, render: (v) => v ?? '-' },
    { title: '存储路径', dataIndex: 'storagePath', ellipsis: true, render: (v) => v || '-' },
    { title: '变更说明', dataIndex: 'changeLog', ellipsis: true, render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
  ];

  return (
    <PageContainer
      title="数据集管理"
      description="机器学习数据集的登记、上传、预览、统计、版本与划分"
      extra={
        <Space>
          <Auth code="ml:dataset:create">
            <Button icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
              上传创建
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新增数据集
            </Button>
          </Auth>
        </Space>
      }
    >
      <SearchTable<MlDatasetRow, { name?: string; sourceType?: string }>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '名称' },
          { name: 'sourceType', label: '数据源', type: 'select', options: SOURCE_TYPES },
        ]}
      />

      {/* 详情抽屉：基本信息 / 预览 / 统计 / 版本 / 划分 */}
      <Drawer title={`数据集详情${detail ? ` - ${detail.name}` : ''}`} width={860} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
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
                    <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
                    <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
                    <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
                    <Descriptions.Item label="数据源类型">{detail.sourceType}</Descriptions.Item>
                    <Descriptions.Item label="存储路径">{detail.storagePath || '-'}</Descriptions.Item>
                    <Descriptions.Item label="文件格式">{detail.fileFormat || '-'}</Descriptions.Item>
                    <Descriptions.Item label="行数 / 列数">{`${detail.rowCount ?? '-'} / ${detail.columnCount ?? '-'}`}</Descriptions.Item>
                    <Descriptions.Item label="当前版本">{detail.currentVersion || '-'}</Descriptions.Item>
                    <Descriptions.Item label="状态">
                      <StatusTag status={detail.status} map={STATUS_MAP} />
                    </Descriptions.Item>
                    <Descriptions.Item label="数据源配置">
                      <pre style={{ margin: 0, maxHeight: 200, overflow: 'auto' }}>{detail.sourceConfig ? JSON.stringify(detail.sourceConfig, null, 2) : '-'}</pre>
                    </Descriptions.Item>
                    <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
                    <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
                  </Descriptions>
                ),
              },
              {
                key: 'preview',
                label: '数据预览',
                children: (
                  <Spin spinning={previewLoading}>
                    {previewError && <Alert type="error" showIcon message="预览加载失败" description={previewError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadPreview(detail.id, previewOffset)}>重试</Button>} />}
                    {!previewError && preview && (
                      <>
                        <Space style={{ marginBottom: 12 }}>
                          <Button size="small" disabled={previewOffset <= 0} onClick={() => setPreviewOffset(Math.max(0, previewOffset - previewLimit))}>
                            上一页
                          </Button>
                          <Button size="small" disabled={previewOffset + previewLimit >= preview.total} onClick={() => setPreviewOffset(previewOffset + previewLimit)}>
                            下一页
                          </Button>
                          <span style={{ opacity: 0.65 }}>{`第 ${previewOffset + 1}-${Math.min(previewOffset + previewLimit, preview.total)} 行，共 ${preview.total} 行`}</span>
                        </Space>
                        <Table
                          rowKey="__key"
                          size="small"
                          columns={previewColumns}
                          dataSource={previewRows}
                          pagination={false}
                          scroll={{ x: 'max-content', y: 360 }}
                          locale={{ emptyText: <Empty description="暂无数据" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                        />
                      </>
                    )}
                    {!previewError && !preview && !previewLoading && <Empty description="暂无预览数据" />}
                  </Spin>
                ),
              },
              {
                key: 'stats',
                label: '数据统计',
                children: (
                  <Spin spinning={statsLoading}>
                    {statsError && <Alert type="error" showIcon message="统计加载失败" description={statsError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadStats(detail.id)}>重试</Button>} />}
                    {stats && (
                      <>
                        <Descriptions bordered column={2} size="small" style={{ marginBottom: 16 }}>
                          <Descriptions.Item label="总行数">{stats.rowCount}</Descriptions.Item>
                          <Descriptions.Item label="总列数">{stats.columnCount}</Descriptions.Item>
                          <Descriptions.Item label="重复行数">{stats.duplicateRows}</Descriptions.Item>
                          <Descriptions.Item label="内存占用">{`${(stats.memoryBytes / 1024 / 1024).toFixed(2)} MB`}</Descriptions.Item>
                        </Descriptions>
                        <Table rowKey="name" size="small" columns={statsColumns} dataSource={stats.columns} pagination={false} scroll={{ x: 'max-content', y: 360 }} />
                      </>
                    )}
                    {!statsError && !stats && !statsLoading && <Empty description="暂无统计数据" />}
                  </Spin>
                ),
              },
              {
                key: 'versions',
                label: '版本历史',
                children: (
                  <Spin spinning={versionsLoading}>
                    {versionsError && <Alert type="error" showIcon message="版本加载失败" description={versionsError} style={{ marginBottom: 12 }} action={<Button size="small" onClick={() => loadVersions(detail.id)}>重试</Button>} />}
                    <Auth code="ml:dataset:edit">
                      <Space style={{ marginBottom: 12 }}>
                        <Upload maxCount={1} beforeUpload={() => false} fileList={versionFile ? [versionFile] : []} onChange={({ fileList }) => setVersionFile(fileList[0] ?? null)} onRemove={() => setVersionFile(null)}>
                          <Button icon={<UploadOutlined />}>选择新版本文件</Button>
                        </Upload>
                        <Button type="primary" disabled={!versionFile} onClick={handleUploadVersion}>
                          上传新版本
                        </Button>
                        <Button icon={<ReloadOutlined />} onClick={() => handleRefresh(detail)}>
                          刷新源
                        </Button>
                      </Space>
                    </Auth>
                    <Table rowKey="id" size="small" columns={versionColumns} dataSource={versions} pagination={false} scroll={{ x: 'max-content', y: 360 }} locale={{ emptyText: <Empty description="暂无版本" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }} />
                  </Spin>
                ),
              },
              {
                key: 'split',
                label: '数据集划分',
                children: (
                  <Spin spinning={splitLoading}>
                    <Form form={splitForm} layout="inline" initialValues={{ train: 0.7, val: 0.15, test: 0.15, seed: 42 }} style={{ marginBottom: 16, rowGap: 8 }}>
                      <Form.Item name="train" label="训练集" rules={[{ required: true, message: '必填' }]}>
                        <InputNumber min={0} max={1} step={0.05} style={{ width: 90 }} />
                      </Form.Item>
                      <Form.Item name="val" label="验证集" rules={[{ required: true, message: '必填' }]}>
                        <InputNumber min={0} max={1} step={0.05} style={{ width: 90 }} />
                      </Form.Item>
                      <Form.Item name="test" label="测试集" rules={[{ required: true, message: '必填' }]}>
                        <InputNumber min={0} max={1} step={0.05} style={{ width: 90 }} />
                      </Form.Item>
                      <Form.Item name="seed" label="随机种子" rules={[{ required: true, message: '必填' }]}>
                        <InputNumber min={0} precision={0} style={{ width: 90 }} />
                      </Form.Item>
                      <Form.Item name="stratifyColumn" label="分层列">
                        <Select allowClear style={{ width: 140 }} placeholder="可选" options={(detail.schemaJson ?? []).map((c) => ({ label: c.name, value: c.name }))} />
                      </Form.Item>
                      <Form.Item>
                        <Auth code="ml:dataset:edit">
                          <Button type="primary" onClick={handleSplit}>
                            执行划分
                          </Button>
                        </Auth>
                      </Form.Item>
                    </Form>
                    {splitError && <Alert type="error" showIcon message="划分失败" description={splitError} style={{ marginBottom: 12 }} />}
                    {splitResult &&
                      Object.entries(splitResult).map(([seg, info]) => (
                        <Descriptions key={seg} bordered column={1} size="small" title={seg} style={{ marginBottom: 12 }}>
                          <Descriptions.Item label="行数">{info.rowCount}</Descriptions.Item>
                          <Descriptions.Item label="列">{info.columns.join(', ')}</Descriptions.Item>
                          <Descriptions.Item label="样例">
                            <pre style={{ margin: 0, maxHeight: 120, overflow: 'auto' }}>{JSON.stringify(info.sample, null, 2)}</pre>
                          </Descriptions.Item>
                        </Descriptions>
                      ))}
                    {!splitResult && !splitError && !splitLoading && <Empty description="尚未执行划分" />}
                  </Spin>
                ),
              },
            ]}
          />
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal title={editing ? '编辑数据集' : '新增数据集'} open={modalOpen} onOk={handleSubmit} onCancel={() => setModalOpen(false)} confirmLoading={submitting} okText="保存" cancelText="取消" destroyOnClose width={600}>
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入数据集名称' }, { max: 64, message: '名称不超过 64 个字符' }]}>
            <Input placeholder="数据集名称" allowClear />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 200, message: '描述不超过 200 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
          <Form.Item name="sourceType" label="数据源类型" rules={[{ required: true, message: '请选择数据源类型' }]}>
            <Select options={SOURCE_TYPES} disabled={!!editing} placeholder="请选择" />
          </Form.Item>
          <Form.Item name="storagePath" label="存储路径">
            <Input placeholder="如 /data/ml/iris.csv 或 iceberg 表路径" allowClear />
          </Form.Item>
          <Form.Item name="fileFormat" label="文件格式">
            <Input placeholder="如 csv / parquet" allowClear />
          </Form.Item>
          <Form.Item
            name="sourceConfigText"
            label="数据源配置（JSON）"
            rules={[
              {
                validator: (_, value) => {
                  if (!value || !value.trim()) return Promise.resolve();
                  try {
                    JSON.parse(value);
                    return Promise.resolve();
                  } catch {
                    return Promise.reject(new Error('请输入合法 JSON'));
                  }
                },
              },
            ]}
          >
            <Input.TextArea rows={4} placeholder='如 {"path": "/data/iris.csv", "delimiter": ","}' />
          </Form.Item>
        </Form>
      </Modal>

      {/* 文件上传创建弹窗 */}
      <Modal title="上传文件创建数据集" open={uploadOpen} onOk={handleUploadCreate} onCancel={() => setUploadOpen(false)} confirmLoading={uploading} okText="上传创建" cancelText="取消" destroyOnClose width={560}>
        <Form form={uploadForm} layout="vertical" preserve={false}>
          <Form.Item name="name" label="数据集名称" rules={[{ required: true, message: '请输入数据集名称' }, { max: 64, message: '名称不超过 64 个字符' }]}>
            <Input placeholder="数据集名称" allowClear />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
          <Form.Item label="数据文件" required>
            <Upload.Dragger maxCount={1} beforeUpload={() => false} fileList={uploadFile ? [uploadFile] : []} onChange={({ fileList }) => setUploadFile(fileList[0] ?? null)} onRemove={() => setUploadFile(null)}>
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">点击或拖拽文件到此区域上传</p>
              <p className="ant-upload-hint">支持 CSV / Parquet 等格式，上传后自动登记版本与统计</p>
            </Upload.Dragger>
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
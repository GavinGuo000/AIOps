/**
 * 模型注册（契约 §9：/ml/models**，透传 ml-api；平台模型 ml_model + MLflow Model Registry 双视图）
 * - 平台模型：列表/注册/编辑/删除 + 版本列表 + 阶段变更（NONE/STAGING/PRODUCTION/ARCHIVED）+ 版本加载信息
 * - MLflow Registry：注册模型列表 + 版本列表 + 阶段切换（None/Staging/Production/Archived）
 * 权限编码（05_seed）：ml:model:list / register / delete；
 * 种子无独立 edit/stage 编码，注册类写操作（编辑、登记版本、阶段变更）统一用 ml:model:register。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Empty, Form, Input, Modal, Popconfirm, Select, Space, Spin, Table, Tabs, Tag, message } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { MlModelCreatePayload, MlModelRow, MlModelVersionCreatePayload, MlModelVersionRow, MlRegistryModel, MlRegistryVersion } from '@/types/ml';

/** 框架/任务类型选项 */
const FRAMEWORKS = ['sklearn', 'xgboost', 'pytorch', 'spark-ml'];
const TASK_TYPES = ['classification', 'regression', 'clustering', 'anomaly', 'decomposition', 'recommendation'];
const FRAMEWORK_COLOR: Record<string, string> = { sklearn: 'blue', xgboost: 'orange', pytorch: 'red', 'spark-ml': 'purple' };

/** 平台版本阶段映射（ml_model_version.stage 大写枚举，兼容 MLflow 首字母大写） */
const STAGE_MAP = {
  NONE: ['未分级', 'default'],
  STAGING: ['预发', 'blue'],
  PRODUCTION: ['生产', 'green'],
  ARCHIVED: ['归档', 'default'],
} as Record<string, [string, string]>;
/** 平台模型状态映射（ml_model.status） */
const MODEL_STATUS_MAP = { ACTIVE: ['启用', 'green'], ARCHIVED: ['已归档', 'default'] } as Record<string, [string, string]>;

/** 阶段统一大写展示 */
const stageKey = (v?: string) => (v ? String(v).toUpperCase() : v);

/** JSON 文本校验规则（对象） */
const jsonObjectRule = (label: string) => ({
  validator: (_: unknown, value: string) => {
    if (!value || !value.trim()) return Promise.resolve();
    try {
      const v = JSON.parse(value);
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error();
      return Promise.resolve();
    } catch {
      return Promise.reject(new Error(`${label}必须是合法 JSON 对象`));
    }
  },
});

/** 表单值（tags/metrics/params 以 JSON 文本编辑） */
interface ModelForm {
  name: string;
  description?: string;
  algorithm?: string;
  framework?: string;
  taskType?: string;
  status?: 'ACTIVE' | 'ARCHIVED';
  tagsText?: string;
}

interface VersionForm {
  version?: string;
  modelPath?: string;
  description?: string;
  metricsText?: string;
  paramsText?: string;
  mlflowRunId?: string;
  mlflowModelName?: string;
  mlflowModelVersion?: string;
}

export default function MlRegistryPage() {
  const [activeTab, setActiveTab] = useState('platform');
  const modelsRef = useRef<SearchTableAction>();
  const [modelForm] = Form.useForm<ModelForm>();
  const [versionForm] = Form.useForm<VersionForm>();

  /* ---------- 平台模型 CRUD ---------- */
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<MlModelRow | null>(null);
  const [submitting, setSubmitting] = useState(false);

  /* ---------- 版本抽屉 ---------- */
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsModel, setVersionsModel] = useState<MlModelRow | null>(null);
  const [versions, setVersions] = useState<MlModelVersionRow[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [stageSavingId, setStageSavingId] = useState<number | null>(null);

  /* ---------- 登记版本弹窗 ---------- */
  const [versionModalOpen, setVersionModalOpen] = useState(false);

  /* ---------- 版本详情（加载信息） ---------- */
  const [versionDetail, setVersionDetail] = useState<MlModelVersionRow | null>(null);
  const [versionDetailOpen, setVersionDetailOpen] = useState(false);
  const [versionDetailLoading, setVersionDetailLoading] = useState(false);

  /* ---------- MLflow Registry ---------- */
  const [registry, setRegistry] = useState<MlRegistryModel[]>([]);
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [registryVersionsOpen, setRegistryVersionsOpen] = useState(false);
  const [registryTarget, setRegistryTarget] = useState<MlRegistryModel | null>(null);
  const [registryVersions, setRegistryVersions] = useState<MlRegistryVersion[]>([]);
  const [registryVersionsLoading, setRegistryVersionsLoading] = useState(false);
  const [registryVersionsError, setRegistryVersionsError] = useState<string | null>(null);

  const modelsFetcher = useCallback((q: PageParams<{ name?: string; framework?: string; taskType?: string }>) => mlApi.listModels(q), []);

  const loadRegistry = useCallback(() => {
    setRegistryLoading(true);
    setRegistryError(null);
    mlApi
      .registryList()
      .then((res) => setRegistry(res ?? []))
      .catch((e) => setRegistryError(e instanceof Error ? e.message : 'MLflow Registry 加载失败（MLflow 未连接时返回 50300）'))
      .finally(() => setRegistryLoading(false));
  }, []);

  useEffect(() => {
    if (activeTab === 'registry') loadRegistry();
  }, [activeTab, loadRegistry]);

  /* ---------- 模型 CRUD ---------- */

  const openModelCreate = () => {
    setEditingModel(null);
    modelForm.resetFields();
    modelForm.setFieldsValue({ status: 'ACTIVE' });
    setModelModalOpen(true);
  };

  const openModelEdit = (record: MlModelRow) => {
    setEditingModel(record);
    modelForm.resetFields();
    modelForm.setFieldsValue({
      name: record.name,
      description: record.description ?? undefined,
      algorithm: record.algorithm ?? undefined,
      framework: record.framework ?? undefined,
      taskType: record.taskType ?? undefined,
      status: record.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
      tagsText: record.tags ? JSON.stringify(record.tags, null, 2) : undefined,
    });
    setModelModalOpen(true);
  };

  const handleModelSubmit = async () => {
    let values: ModelForm;
    try {
      values = await modelForm.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    let tags: Record<string, unknown> | undefined;
    try {
      tags = values.tagsText?.trim() ? (JSON.parse(values.tagsText) as Record<string, unknown>) : undefined;
    } catch {
      message.error('标签不是合法 JSON 对象');
      return;
    }
    setSubmitting(true);
    try {
      if (editingModel) {
        await mlApi.updateModel(editingModel.id, {
          name: values.name,
          description: values.description,
          status: values.status,
          tags,
        });
        message.success('模型更新成功');
      } else {
        const payload: MlModelCreatePayload = {
          name: values.name,
          description: values.description,
          algorithm: values.algorithm,
          framework: values.framework,
          taskType: values.taskType,
          tags,
        };
        await mlApi.createModel(payload);
        message.success('模型注册成功');
      }
      setModelModalOpen(false);
      modelsRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleModelDelete = async (record: MlModelRow) => {
    try {
      await mlApi.deleteModel(record.id);
      message.success('删除成功');
      modelsRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /* ---------- 版本 ---------- */

  const loadVersions = useCallback((model: MlModelRow) => {
    setVersionsLoading(true);
    setVersionsError(null);
    mlApi
      .listModelVersions(model.id)
      .then((res) => setVersions(res ?? []))
      .catch((e) => setVersionsError(e instanceof Error ? e.message : '版本列表加载失败'))
      .finally(() => setVersionsLoading(false));
  }, []);

  const openVersions = (model: MlModelRow) => {
    setVersionsModel(model);
    setVersionsOpen(true);
    loadVersions(model);
  };

  /** 平台版本阶段变更 */
  const handleSetStage = async (record: MlModelVersionRow, stage: string) => {
    setStageSavingId(record.id);
    try {
      await mlApi.setModelVersionStage(record.id, stage);
      message.success(`版本 ${record.version} 阶段已切换为 ${stage}`);
      if (versionsModel) loadVersions(versionsModel);
    } catch {
      // 拦截器已提示
    } finally {
      setStageSavingId(null);
    }
  };

  const openVersionDetail = (record: MlModelVersionRow) => {
    setVersionDetail(record);
    setVersionDetailOpen(true);
    setVersionDetailLoading(true);
    mlApi
      .getModelVersion(record.id)
      .then((full) => setVersionDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      })
      .finally(() => setVersionDetailLoading(false));
  };

  const handleVersionSubmit = async () => {
    if (!versionsModel) return;
    let values: VersionForm;
    try {
      values = await versionForm.validateFields();
    } catch {
      return;
    }
    let metrics: Record<string, number> | undefined;
    let params: Record<string, unknown> | undefined;
    try {
      metrics = values.metricsText?.trim() ? (JSON.parse(values.metricsText) as Record<string, number>) : undefined;
      params = values.paramsText?.trim() ? (JSON.parse(values.paramsText) as Record<string, unknown>) : undefined;
    } catch {
      message.error('指标/参数必须是合法 JSON 对象');
      return;
    }
    setSubmitting(true);
    try {
      const payload: MlModelVersionCreatePayload = {
        version: values.version,
        modelPath: values.modelPath,
        description: values.description,
        metrics,
        params,
        mlflowRunId: values.mlflowRunId,
        mlflowModelName: values.mlflowModelName,
        mlflowModelVersion: values.mlflowModelVersion,
      };
      await mlApi.createModelVersion(versionsModel.id, payload);
      message.success('模型版本登记成功');
      setVersionModalOpen(false);
      loadVersions(versionsModel);
      modelsRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------- MLflow Registry ---------- */

  const openRegistryVersions = (model: MlRegistryModel) => {
    setRegistryTarget(model);
    setRegistryVersionsOpen(true);
    loadRegistryVersions(model.name);
  };

  const loadRegistryVersions = (name: string) => {
    setRegistryVersionsLoading(true);
    setRegistryVersionsError(null);
    setRegistryVersions([]);
    mlApi
      .registryVersions(name)
      .then((res) => setRegistryVersions(res ?? []))
      .catch((e) => setRegistryVersionsError(e instanceof Error ? e.message : 'Registry 版本加载失败'))
      .finally(() => setRegistryVersionsLoading(false));
  };

  /** MLflow Registry 阶段切换（None/Staging/Production/Archived） */
  const handleRegistrySetStage = async (record: MlRegistryVersion, stage: string) => {
    setStageSavingId(Number(record.version));
    try {
      await mlApi.registrySetStage(record.name, record.version, stage);
      message.success(`${record.name} v${record.version} 阶段已切换为 ${stage}`);
      if (registryTarget) loadRegistryVersions(registryTarget.name);
    } catch {
      // 拦截器已提示
    } finally {
      setStageSavingId(null);
    }
  };

  /* ---------- 列定义 ---------- */

  const modelColumns: ColumnsType<MlModelRow> = [
    { title: '模型名称', dataIndex: 'name', width: 180 },
    { title: '算法', dataIndex: 'algorithm', width: 150, render: (v) => v || '-' },
    { title: '框架', dataIndex: 'framework', width: 110, render: (v) => (v ? <Tag color={FRAMEWORK_COLOR[v] ?? 'default'}>{v}</Tag> : '-') },
    { title: '任务类型', dataIndex: 'taskType', width: 120, render: (v) => v || '-' },
    { title: '最新版本', dataIndex: 'latestVersion', width: 100, render: (v) => v || '-' },
    { title: '状态', dataIndex: 'status', width: 90, render: (v) => <StatusTag status={v} map={MODEL_STATUS_MAP} /> },
    { title: '描述', dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 260,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openVersions(record)}>
            版本管理
          </Button>
          <Auth code="ml:model:register">
            <Button type="link" size="small" onClick={() => openModelEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ml:model:delete">
            <Popconfirm title="确认删除该模型？" description="逻辑删除，版本一并隐藏" onConfirm={() => handleModelDelete(record)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  const versionColumns: ColumnsType<MlModelVersionRow> = [
    { title: '版本', dataIndex: 'version', width: 90 },
    {
      title: '阶段',
      dataIndex: 'stage',
      width: 110,
      render: (v) => <StatusTag status={stageKey(v)} map={STAGE_MAP} />,
    },
    { title: '模型路径', dataIndex: 'modelPath', ellipsis: true, render: (v) => v || '-' },
    {
      title: '指标',
      key: 'metrics',
      width: 220,
      render: (_, r) => {
        const entries = Object.entries(r.metrics ?? {});
        if (!entries.length) return <span style={{ opacity: 0.45 }}>-</span>;
        return (
          <Space size={4} wrap>
            {entries.slice(0, 3).map(([k, v]) => (
              <Tag key={k}>{`${k}=${typeof v === 'number' ? Number(v.toFixed(4)) : v}`}</Tag>
            ))}
          </Space>
        );
      },
    },
    { title: 'MLflow 版本', dataIndex: 'mlflowModelVersion', width: 110, render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '阶段变更',
      key: 'stageAction',
      width: 150,
      render: (_, record) => (
        <Auth code="ml:model:register">
          <Select
            size="small"
            style={{ width: 130 }}
            value={stageKey(record.stage)}
            loading={stageSavingId === record.id}
            options={['NONE', 'STAGING', 'PRODUCTION', 'ARCHIVED'].map((v) => ({ label: STAGE_MAP[v][0], value: v }))}
            onChange={(stage) => handleSetStage(record, stage)}
          />
        </Auth>
      ),
    },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 110,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => openVersionDetail(record)}>
          加载信息
        </Button>
      ),
    },
  ];

  const registryColumns: ColumnsType<MlRegistryModel> = [
    { title: '注册模型名称', dataIndex: 'name', width: 240 },
    {
      title: '最新版本',
      key: 'latest',
      width: 260,
      render: (_, r) => {
        const latest = r.latestVersions ?? [];
        if (!latest.length) return <span style={{ opacity: 0.45 }}>-</span>;
        return (
          <Space size={4} wrap>
            {latest.slice(0, 3).map((v) => (
              <Tag key={v.version}>{`v${v.version} · ${v.stage}`}</Tag>
            ))}
          </Space>
        );
      },
    },
    { title: '创建时间', dataIndex: 'creationTimestamp', width: 180, render: (v) => (v ? formatDateTime(v) : '-') },
    { title: '更新时间', dataIndex: 'lastUpdatedTimestamp', width: 180, render: (v) => (v ? formatDateTime(v) : '-') },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 120,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => openRegistryVersions(record)}>
          版本列表
        </Button>
      ),
    },
  ];

  const registryVersionColumns: ColumnsType<MlRegistryVersion> = [
    { title: '版本', dataIndex: 'version', width: 80, render: (v) => `v${v}` },
    { title: '阶段', dataIndex: 'stage', width: 100, render: (v) => <StatusTag status={v} /> },
    { title: '状态', dataIndex: 'status', width: 110, render: (v) => v || '-' },
    { title: '来源（产物 URI）', dataIndex: 'source', ellipsis: true, render: (v) => v || '-' },
    { title: 'Run ID', dataIndex: 'runId', width: 130, render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'creationTimestamp', width: 180, render: (v) => (v ? formatDateTime(v) : '-') },
    {
      title: '阶段切换',
      key: 'stageAction',
      width: 150,
      render: (_, record) => (
        <Auth code="ml:model:register">
          <Select
            size="small"
            style={{ width: 130 }}
            value={record.stage}
            loading={stageSavingId === Number(record.version)}
            options={['None', 'Staging', 'Production', 'Archived'].map((v) => ({ label: v, value: v }))}
            onChange={(stage) => handleRegistrySetStage(record, stage)}
          />
        </Auth>
      ),
    },
  ];

  return (
    <PageContainer
      title="模型注册"
      description="平台模型仓库（ml_model / ml_model_version）与 MLflow Model Registry 双视图，支持阶段流转与加载信息查看"
      extra={
        activeTab === 'platform' ? (
          <Auth code="ml:model:register">
            <Button type="primary" icon={<PlusOutlined />} onClick={openModelCreate}>
              注册模型
            </Button>
          </Auth>
        ) : (
          <Button icon={<ReloadOutlined />} onClick={loadRegistry}>
            刷新 Registry
          </Button>
        )
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'platform',
            label: '平台模型',
            children: (
              <Auth code="ml:model:list" fallback={<Alert type="warning" showIcon message="无权限查看模型（ml:model:list）" />}>
                <SearchTable<MlModelRow, { name?: string; framework?: string; taskType?: string }>
                  columns={modelColumns}
                  fetcher={modelsFetcher}
                  actionRef={modelsRef}
                  searchItems={[
                    { name: 'name', label: '名称' },
                    { name: 'framework', label: '框架', type: 'select', options: FRAMEWORKS.map((v) => ({ label: v, value: v })) },
                    { name: 'taskType', label: '任务类型', type: 'select', options: TASK_TYPES.map((v) => ({ label: v, value: v })) },
                  ]}
                />
              </Auth>
            ),
          },
          {
            key: 'registry',
            label: 'MLflow Registry',
            children: (
              <Auth code="ml:model:list" fallback={<Alert type="warning" showIcon message="无权限查看 Registry（ml:model:list）" />}>
                {registryError && (
                  <Alert
                    type="error"
                    showIcon
                    message="MLflow Registry 加载失败"
                    description={registryError}
                    style={{ marginBottom: 16 }}
                    action={
                      <Button size="small" onClick={loadRegistry}>
                        重试
                      </Button>
                    }
                  />
                )}
                <Spin spinning={registryLoading}>
                  <Table<MlRegistryModel>
                    rowKey="name"
                    columns={registryColumns}
                    dataSource={registry}
                    pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 个注册模型` }}
                    scroll={{ x: 'max-content' }}
                    locale={{ emptyText: <Empty description="暂无注册模型（MLflow 未连接时列表为空）" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                  />
                </Spin>
              </Auth>
            ),
          },
        ]}
      />

      {/* 注册/编辑模型弹窗 */}
      <Modal title={editingModel ? '编辑模型' : '注册模型'} open={modelModalOpen} onOk={handleModelSubmit} onCancel={() => setModelModalOpen(false)} confirmLoading={submitting} okText="保存" cancelText="取消" destroyOnClose width={600}>
        <Form form={modelForm} layout="vertical" preserve={false}>
          <Form.Item name="name" label="模型名称" rules={[{ required: true, message: '请输入模型名称' }, { max: 128, message: '名称不超过 128 个字符' }]} extra="与 MLflow Registered Model 对应，未删除记录内唯一">
            <Input placeholder="如 sales-forecast-xgb" allowClear />
          </Form.Item>
          {!editingModel && (
            <Space size="large" style={{ display: 'flex' }}>
              <Form.Item name="algorithm" label="算法" style={{ flex: 1 }}>
                <Input placeholder="如 xgboost_regression" allowClear />
              </Form.Item>
              <Form.Item name="framework" label="框架" style={{ flex: 1 }}>
                <Select allowClear options={FRAMEWORKS.map((v) => ({ label: v, value: v }))} placeholder="请选择" />
              </Form.Item>
              <Form.Item name="taskType" label="任务类型" style={{ flex: 1 }}>
                <Select allowClear options={TASK_TYPES.map((v) => ({ label: v, value: v }))} placeholder="请选择" />
              </Form.Item>
            </Space>
          )}
          {editingModel && (
            <Form.Item name="status" label="状态">
              <Select options={[{ label: '启用 ACTIVE', value: 'ACTIVE' }, { label: '已归档 ARCHIVED', value: 'ARCHIVED' }]} />
            </Form.Item>
          )}
          <Form.Item name="description" label="描述" rules={[{ max: 512, message: '描述不超过 512 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
          <Form.Item name="tagsText" label="标签（JSON）" rules={[jsonObjectRule('标签')]}>
            <Input.TextArea rows={3} placeholder='如 {"case":"sales_forecast"}' />
          </Form.Item>
        </Form>
      </Modal>

      {/* 版本管理抽屉 */}
      <Drawer
        title={`模型版本${versionsModel ? ` - ${versionsModel.name}` : ''}`}
        width={980}
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        extra={
          <Space>
            {versionsModel && (
              <Button icon={<ReloadOutlined />} size="small" onClick={() => loadVersions(versionsModel)}>
                刷新
              </Button>
            )}
            <Auth code="ml:model:register">
              <Button
                type="primary"
                size="small"
                icon={<PlusOutlined />}
                onClick={() => {
                  versionForm.resetFields();
                  setVersionModalOpen(true);
                }}
              >
                登记版本
              </Button>
            </Auth>
          </Space>
        }
      >
        {versionsError && (
          <Alert
            type="error"
            showIcon
            message="版本列表加载失败"
            description={versionsError}
            style={{ marginBottom: 16 }}
            action={
              versionsModel && (
                <Button size="small" onClick={() => loadVersions(versionsModel)}>
                  重试
                </Button>
              )
            }
          />
        )}
        <Spin spinning={versionsLoading}>
          <Table<MlModelVersionRow>
            rowKey="id"
            columns={versionColumns}
            dataSource={versions}
            pagination={false}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty description="暂无版本，训练成功后自动登记或手工登记" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        </Spin>
      </Drawer>

      {/* 登记版本弹窗 */}
      <Modal title={`登记模型版本${versionsModel ? ` - ${versionsModel.name}` : ''}`} open={versionModalOpen} onOk={handleVersionSubmit} onCancel={() => setVersionModalOpen(false)} confirmLoading={submitting} okText="登记" cancelText="取消" destroyOnClose width={620}>
        <Form form={versionForm} layout="vertical" preserve={false}>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="version" label="版本号" style={{ flex: 1 }} extra="留空自动递增（v1/v2...）">
              <Input placeholder="如 v2" allowClear />
            </Form.Item>
            <Form.Item name="modelPath" label="模型路径" style={{ flex: 2 }} rules={[{ max: 512, message: '路径不超过 512 个字符' }]}>
              <Input placeholder="本地目录 / s3:// / models: / runs:" allowClear />
            </Form.Item>
          </Space>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="mlflowRunId" label="MLflow Run ID" style={{ flex: 1 }}>
              <Input placeholder="可选" allowClear />
            </Form.Item>
            <Form.Item name="mlflowModelName" label="MLflow 模型名" style={{ flex: 1 }}>
              <Input placeholder="可选" allowClear />
            </Form.Item>
            <Form.Item name="mlflowModelVersion" label="MLflow 版本" style={{ flex: 1 }}>
              <Input placeholder="可选" allowClear />
            </Form.Item>
          </Space>
          <Form.Item name="metricsText" label="评估指标（JSON）" rules={[jsonObjectRule('指标')]}>
            <Input.TextArea rows={2} placeholder='如 {"rmse":0.82,"r2":0.95}' />
          </Form.Item>
          <Form.Item name="paramsText" label="训练参数（JSON）" rules={[jsonObjectRule('参数')]}>
            <Input.TextArea rows={2} placeholder='如 {"n_estimators":100}' />
          </Form.Item>
          <Form.Item name="description" label="版本说明" rules={[{ max: 512, message: '说明不超过 512 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 版本加载信息抽屉 */}
      <Drawer title={`版本加载信息${versionDetail ? ` - v${versionDetail.version}` : ''}`} width={620} open={versionDetailOpen} onClose={() => setVersionDetailOpen(false)}>
        <Spin spinning={versionDetailLoading}>
          {versionDetail && (
            <Descriptions bordered column={1} size="small">
              <Descriptions.Item label="模型 / 版本">{`${versionsModel?.name ?? versionDetail.modelId} / ${versionDetail.version}`}</Descriptions.Item>
              <Descriptions.Item label="阶段">
                <StatusTag status={stageKey(versionDetail.stage)} map={STAGE_MAP} />
              </Descriptions.Item>
              <Descriptions.Item label="模型路径">{versionDetail.modelPath || '-'}</Descriptions.Item>
              <Descriptions.Item label="MLflow 模型名 / 版本">{`${versionDetail.mlflowModelName ?? '-'} / ${versionDetail.mlflowModelVersion ?? '-'}`}</Descriptions.Item>
              <Descriptions.Item label="MLflow Run ID">{versionDetail.mlflowRunId || '-'}</Descriptions.Item>
              <Descriptions.Item label="评估指标">
                <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto' }}>{versionDetail.metrics ? JSON.stringify(versionDetail.metrics, null, 2) : '-'}</pre>
              </Descriptions.Item>
              <Descriptions.Item label="训练参数">
                <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto' }}>{versionDetail.params ? JSON.stringify(versionDetail.params, null, 2) : '-'}</pre>
              </Descriptions.Item>
              <Descriptions.Item label="版本说明">{versionDetail.description || '-'}</Descriptions.Item>
              <Descriptions.Item label="创建时间">{formatDateTime(versionDetail.createTime)}</Descriptions.Item>
            </Descriptions>
          )}
        </Spin>
      </Drawer>

      {/* MLflow Registry 版本抽屉 */}
      <Drawer
        title={`Registry 版本${registryTarget ? ` - ${registryTarget.name}` : ''}`}
        width={960}
        open={registryVersionsOpen}
        onClose={() => setRegistryVersionsOpen(false)}
        extra={
          registryTarget && (
            <Button icon={<ReloadOutlined />} size="small" onClick={() => loadRegistryVersions(registryTarget.name)}>
              刷新
            </Button>
          )
        }
      >
        {registryVersionsError && (
          <Alert
            type="error"
            showIcon
            message="版本加载失败"
            description={registryVersionsError}
            style={{ marginBottom: 16 }}
            action={
              registryTarget && (
                <Button size="small" onClick={() => loadRegistryVersions(registryTarget.name)}>
                  重试
                </Button>
              )
            }
          />
        )}
        <Spin spinning={registryVersionsLoading}>
          <Table<MlRegistryVersion>
            rowKey="version"
            columns={registryVersionColumns}
            dataSource={registryVersions}
            pagination={false}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty description="暂无版本" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        </Spin>
      </Drawer>
    </PageContainer>
  );
}

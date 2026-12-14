/**
 * 模型部署（契约 §9：/ml/deployments**，透传 ml-api；部署为元数据记录 + model-serving 健康探测）
 * 查询 + 表格 + 创建/编辑/删除 + 启动/停止 + 运行中部署健康轮询（每 10s 探测 RUNNING 部署后刷新）。
 * 权限编码（05_seed）：ml:deployment:list / create / delete；
 * 种子无独立 edit/start/stop 编码，写操作统一用 ml:deployment:create。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Tag, message } from 'antd';
import { CaretRightOutlined, MedicineBoxOutlined, PlusOutlined, StopOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { MlDeploymentCreatePayload, MlDeploymentHealth, MlDeploymentRow, MlModelRow, MlModelVersionRow } from '@/types/ml';

/** 部署状态选项（ml_model_deployment.status） */
const STATUS_OPTIONS = ['PENDING', 'RUNNING', 'STOPPED', 'FAILED'].map((v) => ({ label: v, value: v }));
/** 健康状态映射（HEALTHY/UNHEALTHY/UNKNOWN） */
const HEALTH_MAP = { HEALTHY: ['健康', 'green'], UNHEALTHY: ['异常', 'red'], UNKNOWN: ['未知', 'default'] } as Record<string, [string, string]>;
/** 服务类型映射 */
const SERVING_COLOR: Record<string, string> = { ONLINE: 'blue', BATCH: 'purple' };

/** 表单值（resourceConfig 以 JSON 文本编辑） */
interface DeploymentForm {
  name: string;
  modelId: number;
  modelVersionId: number;
  servingType: 'ONLINE' | 'BATCH';
  replicas: number;
  resourceConfigText?: string;
}

export default function MlDeploymentsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<DeploymentForm>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MlDeploymentRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [operatingId, setOperatingId] = useState<number | null>(null);

  // 模型/版本选项
  const [models, setModels] = useState<MlModelRow[]>([]);
  const [versions, setVersions] = useState<MlModelVersionRow[]>([]);

  // 运行中部署 ID（用于健康轮询）
  const [runningIds, setRunningIds] = useState<number[]>([]);

  // 详情抽屉 + 立即探测
  const [detail, setDetail] = useState<MlDeploymentRow | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<MlDeploymentHealth | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  /** 列表 fetcher：顺带记录 RUNNING 部署用于健康轮询 */
  const fetcher = useCallback((q: PageParams<{ status?: string; modelId?: number }>) => {
    return mlApi.listDeployments(q).then((res) => {
      setRunningIds((res.records ?? []).filter((r) => r.status === 'RUNNING').map((r) => r.id));
      return res;
    });
  }, []);

  useEffect(() => {
    mlApi
      .listModels({ page: 1, size: 500 })
      .then((res) => setModels(res?.records ?? []))
      .catch(() => {});
  }, []);

  /** 健康轮询：存在 RUNNING 部署时每 10s 逐个探测 model-serving 后刷新列表 */
  useEffect(() => {
    if (runningIds.length === 0) return;
    const timer = setInterval(async () => {
      await Promise.allSettled(runningIds.map((id) => mlApi.deploymentHealth(id)));
      actionRef.current?.refresh();
    }, 10000);
    return () => clearInterval(timer);
  }, [runningIds]);

  const modelName = (id: number) => models.find((m) => m.id === id)?.name ?? `#${id}`;

  /* ---------- CRUD ---------- */

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ servingType: 'ONLINE', replicas: 1 });
    setVersions([]);
    setModalOpen(true);
  };

  const openEdit = (record: MlDeploymentRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      modelId: record.modelId,
      modelVersionId: record.modelVersionId,
      servingType: record.servingType as DeploymentForm['servingType'],
      replicas: record.replicas,
      resourceConfigText: record.resourceConfig ? JSON.stringify(record.resourceConfig, null, 2) : undefined,
    });
    // 编辑态仅加载版本选项，不清空已回填的 modelVersionId
    setVersions([]);
    mlApi
      .listModelVersions(record.modelId)
      .then((res) => setVersions(res ?? []))
      .catch(() => {});
    setModalOpen(true);
  };

  /** 新建态切换模型：重载版本选项并清空已选版本 */
  const loadVersions = (modelId: number) => {
    setVersions([]);
    form.setFieldsValue({ modelVersionId: undefined });
    if (!modelId) return;
    mlApi
      .listModelVersions(modelId)
      .then((res) => setVersions(res ?? []))
      .catch(() => {});
  };

  const handleSubmit = async () => {
    let values: DeploymentForm;
    try {
      values = await form.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    let resourceConfig: Record<string, unknown> | undefined;
    try {
      resourceConfig = values.resourceConfigText?.trim() ? (JSON.parse(values.resourceConfigText) as Record<string, unknown>) : undefined;
    } catch {
      message.error('资源配置不是合法 JSON 对象');
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await mlApi.updateDeployment(editing.id, { name: values.name, replicas: values.replicas, resourceConfig });
        message.success('部署更新成功');
      } else {
        const payload: MlDeploymentCreatePayload = {
          name: values.name,
          modelId: values.modelId,
          modelVersionId: values.modelVersionId,
          servingType: values.servingType,
          replicas: values.replicas,
          resourceConfig,
        };
        await mlApi.createDeployment(payload);
        message.success('部署创建成功（PENDING，启动后接入 model-serving）');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await mlApi.deleteDeployment(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 启动部署：model-serving 不可达时后端返回 FAILED + 50300，拦截器提示 */
  const handleStart = async (record: MlDeploymentRow) => {
    setOperatingId(record.id);
    try {
      await mlApi.startDeployment(record.id);
      message.success(`部署「${record.name}」已启动`);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setOperatingId(null);
    }
  };

  const handleStop = async (record: MlDeploymentRow) => {
    setOperatingId(record.id);
    try {
      await mlApi.stopDeployment(record.id);
      message.success(`部署「${record.name}」已停止`);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setOperatingId(null);
    }
  };

  /* ---------- 详情与探测 ---------- */

  const openDetail = (record: MlDeploymentRow) => {
    setDetail(record);
    setProbeResult(null);
    setProbeError(null);
    setDrawerOpen(true);
    mlApi
      .getDeployment(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  /** 立即健康探测（真实调用 model-serving /health 并落库） */
  const handleProbe = async () => {
    if (!detail) return;
    setProbing(true);
    setProbeError(null);
    try {
      const res = await mlApi.deploymentHealth(detail.id);
      setProbeResult(res);
      actionRef.current?.refresh();
    } catch (e) {
      setProbeError(e instanceof Error ? e.message : '健康探测失败');
      setProbeResult(null);
    } finally {
      setProbing(false);
    }
  };

  /* ---------- 列定义 ---------- */

  const columns: ColumnsType<MlDeploymentRow> = [
    { title: '部署名称', dataIndex: 'name', width: 160 },
    { title: '模型', key: 'model', width: 160, render: (_, r) => modelName(r.modelId) },
    { title: '版本 ID', dataIndex: 'modelVersionId', width: 90 },
    { title: '服务类型', dataIndex: 'servingType', width: 100, render: (v) => <Tag color={SERVING_COLOR[v] ?? 'default'}>{v}</Tag> },
    { title: '状态', dataIndex: 'status', width: 100, render: (v) => <StatusTag status={v} /> },
    { title: '健康', dataIndex: 'healthStatus', width: 90, render: (v) => <StatusTag status={v} map={HEALTH_MAP} /> },
    { title: '副本数', dataIndex: 'replicas', width: 80 },
    { title: '推理端点', dataIndex: 'endpointUrl', ellipsis: true, width: 260, render: (v) => v || '-' },
    { title: '最近健康检查', dataIndex: 'lastHealthTime', width: 180, render: (v) => formatDateTime(v) },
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
          <Auth code="ml:deployment:create">
            {(record.status === 'PENDING' || record.status === 'STOPPED' || record.status === 'FAILED') && (
              <Button type="link" size="small" icon={<CaretRightOutlined />} loading={operatingId === record.id} onClick={() => handleStart(record)}>
                启动
              </Button>
            )}
            {record.status === 'RUNNING' && (
              <Button type="link" size="small" danger icon={<StopOutlined />} loading={operatingId === record.id} onClick={() => handleStop(record)}>
                停止
              </Button>
            )}
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ml:deployment:delete">
            <Popconfirm
              title="确认删除该部署？"
              description="仅删除部署元数据，不影响模型版本"
              onConfirm={() => handleDelete(record.id)}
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

  return (
    <PageContainer
      title="模型部署"
      description="部署指向 model-serving 推理服务；运行中部署每 10 秒自动健康探测并刷新状态"
      extra={
        <Auth code="ml:deployment:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建部署
          </Button>
        </Auth>
      }
    >
      <SearchTable<MlDeploymentRow, { status?: string; modelId?: number }>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'status', label: '状态', type: 'select', options: STATUS_OPTIONS },
          { name: 'modelId', label: '模型', type: 'select', options: models.map((m) => ({ label: m.name, value: m.id })) },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title={`部署详情${detail ? ` - ${detail.name}` : ''}`} width={560} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <>
            <Space style={{ marginBottom: 16 }}>
              <Auth code="ml:deployment:create">
                <Button icon={<MedicineBoxOutlined />} loading={probing} onClick={handleProbe}>
                  立即探测
                </Button>
              </Auth>
            </Space>
            {probeError && <Alert type="error" showIcon message="健康探测失败" description={probeError} style={{ marginBottom: 16 }} />}
            {probeResult && (
              <Alert
                type={probeResult.connected ? 'success' : 'warning'}
                showIcon
                message={probeResult.connected ? 'model-serving 连接正常' : 'model-serving 未连接或端点不可达'}
                description={`健康状态：${probeResult.healthStatus} · 部署状态：${probeResult.status}${probeResult.endpointUrl ? ` · 端点：${probeResult.endpointUrl}` : ''}`}
                style={{ marginBottom: 16 }}
              />
            )}
            <Descriptions bordered column={1} size="small">
              <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
              <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
              <Descriptions.Item label="模型 / 版本 ID">{`${modelName(detail.modelId)} / #${detail.modelVersionId}`}</Descriptions.Item>
              <Descriptions.Item label="服务类型">
                <Tag color={SERVING_COLOR[detail.servingType] ?? 'default'}>{detail.servingType}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="状态">
                <StatusTag status={detail.status} />
              </Descriptions.Item>
              <Descriptions.Item label="健康状态">
                <StatusTag status={detail.healthStatus} map={HEALTH_MAP} />
              </Descriptions.Item>
              <Descriptions.Item label="副本数">{detail.replicas}</Descriptions.Item>
              <Descriptions.Item label="推理端点">{detail.endpointUrl || '-'}</Descriptions.Item>
              <Descriptions.Item label="资源配置">
                <pre style={{ margin: 0, maxHeight: 140, overflow: 'auto' }}>{detail.resourceConfig ? JSON.stringify(detail.resourceConfig, null, 2) : '-'}</pre>
              </Descriptions.Item>
              <Descriptions.Item label="启动 / 停止时间">{`${formatDateTime(detail.startedAt)} / ${formatDateTime(detail.stoppedAt)}`}</Descriptions.Item>
              <Descriptions.Item label="最近健康检查">{formatDateTime(detail.lastHealthTime)}</Descriptions.Item>
              <Descriptions.Item label="错误信息">{detail.errorMessage || '-'}</Descriptions.Item>
              <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
              <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
            </Descriptions>
          </>
        )}
      </Drawer>

      {/* 新建/编辑弹窗 */}
      <Modal title={editing ? '编辑部署' : '新建部署'} open={modalOpen} onOk={handleSubmit} onCancel={() => setModalOpen(false)} confirmLoading={submitting} okText="保存" cancelText="取消" destroyOnClose width={600}>
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label="部署名称" rules={[{ required: true, message: '请输入部署名称' }, { max: 128, message: '名称不超过 128 个字符' }]}>
            <Input placeholder="如 sales-forecast-online" allowClear />
          </Form.Item>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="modelId" label="模型" rules={[{ required: true, message: '请选择模型' }]} style={{ flex: 1 }}>
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择已注册模型"
                disabled={!!editing}
                onChange={loadVersions}
                options={models.map((m) => ({ label: `${m.name}（#${m.id}）`, value: m.id }))}
              />
            </Form.Item>
            <Form.Item name="modelVersionId" label="模型版本" rules={[{ required: true, message: '请选择模型版本' }]} style={{ flex: 1 }}>
              <Select
                placeholder="先选择模型"
                disabled={!!editing}
                options={versions.map((v) => ({ label: `${v.version}（${v.stage}）`, value: v.id }))}
              />
            </Form.Item>
          </Space>
          <Space size="large" style={{ display: 'flex' }}>
            <Form.Item name="servingType" label="服务类型" rules={[{ required: true, message: '请选择服务类型' }]} style={{ flex: 1 }}>
              <Select disabled={!!editing} options={[{ label: '在线 ONLINE', value: 'ONLINE' }, { label: '批量 BATCH', value: 'BATCH' }]} />
            </Form.Item>
            <Form.Item name="replicas" label="副本数" rules={[{ required: true, message: '请输入副本数' }, { type: 'number', min: 1, max: 10, message: '副本数范围 1-10' }]} style={{ flex: 1 }}>
              <InputNumber min={1} max={10} precision={0} style={{ width: '100%' }} />
            </Form.Item>
          </Space>
          <Form.Item
            name="resourceConfigText"
            label="资源配置（JSON）"
            extra="元数据记录，如 {&quot;cpu&quot;:&quot;500m&quot;,&quot;memory&quot;:&quot;1Gi&quot;}"
            rules={[
              {
                validator: (_, value) => {
                  if (!value || !value.trim()) return Promise.resolve();
                  try {
                    const v = JSON.parse(value);
                    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error();
                    return Promise.resolve();
                  } catch {
                    return Promise.reject(new Error('资源配置必须是合法 JSON 对象'));
                  }
                },
              },
            ]}
          >
            <Input.TextArea rows={3} placeholder='如 {"cpu":"500m","memory":"1Gi"}' />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

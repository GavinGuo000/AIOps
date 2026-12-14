/**
 * 任务调度（契约 §9 /scheduler/tasks CRUD、POST /{id}/trigger、GET /scheduler/status）
 * Java platform-scheduler 代理 DolphinScheduler REST，响应 camelCase。
 * 顶部横幅展示 DS 连接状态（未配置/不可达 connected:false 给出明确提示）；
 * Cron 为 Quartz 表达式（5-7 段），前端做段数与字符集基础校验。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as schedulerApi from '@/api/scheduler';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { SchedulerStatus, SchedulerTask, SchedulerTaskPayload, SchedulerTaskQuery } from '@/types/scheduler';

/** 任务类型选项（与平台作业域对应） */
const TASK_TYPE_OPTIONS = [
  { label: 'FLINK（实时作业）', value: 'FLINK' },
  { label: 'SPARK（离线作业）', value: 'SPARK' },
  { label: 'INGESTION（采集任务）', value: 'INGESTION' },
  { label: 'SHELL（脚本）', value: 'SHELL' },
];

/** 启用状态映射（status：1 启用 0 停用） */
const STATUS_MAP = { '1': ['启用', 'green'], '0': ['停用', 'red'] } as Record<string, [string, string]>;

/** Quartz Cron 基础校验：5-7 段，每段仅允许表达式字符 */
function validateCron(_rule: unknown, value?: string): Promise<void> {
  if (!value || !value.trim()) return Promise.resolve();
  const fields = value.trim().split(/\s+/);
  if (fields.length < 5 || fields.length > 7) {
    return Promise.reject(new Error('Cron 须为 5-7 段（Quartz 表达式）'));
  }
  if (!fields.every((f) => /^[A-Za-z0-9*?,/()#\-LW]+$/.test(f))) {
    return Promise.reject(new Error('Cron 含非法字符'));
  }
  return Promise.resolve();
}

export default function SchedulerPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<SchedulerTaskPayload>();

  const [status, setStatus] = useState<SchedulerStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SchedulerTask | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<SchedulerTask | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [triggeringId, setTriggeringId] = useState<number | null>(null);

  const fetcher = useCallback((q: PageParams<SchedulerTaskQuery>) => schedulerApi.listSchedulerTasks(q), []);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await schedulerApi.getSchedulerStatus();
      setStatus(res);
    } catch {
      // 状态接口异常视为未连接（拦截器已提示）
      setStatus({ connected: false, message: '状态接口不可用' });
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  /* ---------- CRUD ---------- */

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ status: 1, taskType: 'FLINK' });
    setModalOpen(true);
  };

  const openEdit = (record: SchedulerTask) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      taskType: record.taskType,
      targetId: record.targetId ?? undefined,
      cron: record.cron ?? undefined,
      status: record.status,
      description: record.description ?? undefined,
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: SchedulerTaskPayload;
    try {
      values = await form.validateFields();
    } catch {
      return; // 校验失败由 antd 展示字段错误
    }
    setSubmitting(true);
    try {
      if (editing) {
        await schedulerApi.updateSchedulerTask(editing.id, values);
        message.success('调度任务更新成功');
      } else {
        await schedulerApi.createSchedulerTask(values);
        message.success('调度任务创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示（DS 未连接时 50300）
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await schedulerApi.deleteSchedulerTask(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 立即触发：返回 DS 侧实例信息（字段以联调为准，原样展示） */
  const handleTrigger = async (record: SchedulerTask) => {
    setTriggeringId(record.id);
    try {
      const res = await schedulerApi.triggerSchedulerTask(record.id);
      const instanceId = res?.instanceId ?? res?.instance_id;
      message.success(`已触发「${record.name}」${instanceId ? `，实例 #${String(instanceId)}` : ''}`);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setTriggeringId(null);
    }
  };

  const openDetail = async (record: SchedulerTask) => {
    setDetail(record);
    setDetailOpen(true);
    try {
      const full = await schedulerApi.getSchedulerTask(record.id);
      setDetail(full);
    } catch {
      // 详情接口失败时保留列表行数据
    }
  };

  /* ---------- 表格列 ---------- */

  const columns: ColumnsType<SchedulerTask> = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    { title: '任务名称', dataIndex: 'name', width: 200, ellipsis: true },
    {
      title: '类型',
      dataIndex: 'taskType',
      width: 120,
      render: (v: string) => <Tag>{v || '-'}</Tag>,
    },
    { title: '关联作业 ID', dataIndex: 'targetId', width: 110, render: (v) => v ?? '-' },
    {
      title: 'Cron',
      dataIndex: 'cron',
      width: 180,
      render: (v: string | null) => (v ? <TypographyCode text={v} /> : '-'),
    },
    { title: 'DS 流程编码', dataIndex: 'processDefinitionCode', width: 160, render: (v) => v || '-' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v: number) => <StatusTag status={v} map={STATUS_MAP} />,
    },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 260,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => void openDetail(record)}>
            详情
          </Button>
          <Auth code="scheduler:task:trigger">
            <Popconfirm
              title="立即触发一次执行？"
              description="将在 DolphinScheduler 启动一次实例"
              onConfirm={() => void handleTrigger(record)}
              okText="触发"
              cancelText="取消"
            >
              <Button type="link" size="small" icon={<ThunderboltOutlined />} loading={triggeringId === record.id}>
                触发
              </Button>
            </Popconfirm>
          </Auth>
          <Auth code="scheduler:task:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="scheduler:task:delete">
            <Popconfirm
              title="确认删除该调度任务？"
              description="仅解除平台映射，DS 侧历史实例不受影响"
              onConfirm={() => void handleDelete(record.id)}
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
      title="任务调度"
      description="DolphinScheduler 工作流映射：定时 Cron、立即触发、启停管理"
      extra={
        <Auth code="scheduler:task:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建调度任务
          </Button>
        </Auth>
      }
    >
      {/* DS 连接状态横幅 */}
      {status && !status.connected && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="DolphinScheduler 未连接"
          description={status.message || '后端未配置 DOLPHINSCHEDULER_BASE_URL 或调度服务不可达，任务仅保存在平台侧，定时与触发功能不可用。'}
          action={
            <Button size="small" loading={statusLoading} onClick={() => void loadStatus()}>
              重新检测
            </Button>
          }
        />
      )}
      {status && status.connected && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 16 }}
          message={
            <Space>
              <span>DolphinScheduler 已连接</span>
              {status.version && <Tag color="blue">{status.version}</Tag>}
              {status.baseUrl && <TypographyCode text={status.baseUrl} />}
            </Space>
          }
          action={
            <Button size="small" loading={statusLoading} onClick={() => void loadStatus()}>
              刷新
            </Button>
          }
        />
      )}

      <SearchTable<SchedulerTask, SchedulerTaskQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '任务名称', placeholder: '模糊搜索' },
          { name: 'taskType', label: '类型', type: 'select', options: TASK_TYPE_OPTIONS },
          {
            name: 'status',
            label: '状态',
            type: 'select',
            options: [
              { label: '启用', value: 1 },
              { label: '停用', value: 0 },
            ],
          },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="调度任务详情" width={520} open={detailOpen} onClose={() => setDetailOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="类型">{detail.taskType || '-'}</Descriptions.Item>
            <Descriptions.Item label="关联作业 ID">{detail.targetId ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Cron">{detail.cron || '-'}</Descriptions.Item>
            <Descriptions.Item label="DS 流程编码">{detail.processDefinitionCode || '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑调度任务' : '新建调度任务'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={640}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="name"
            label="任务名称"
            rules={[
              { required: true, message: '请输入任务名称' },
              { max: 128, message: '名称不超过 128 个字符' },
            ]}
          >
            <Input placeholder="如 订单宽表小时级同步" allowClear />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="taskType" label="任务类型" rules={[{ required: true, message: '请选择类型' }]}>
                <Select options={TASK_TYPE_OPTIONS} placeholder="请选择" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="targetId" label="关联作业 ID" extra="平台内 Flink/Spark/采集作业的主键，可留空">
                <InputNumber style={{ width: '100%' }} min={1} placeholder="可选" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="cron"
            label="Cron 表达式（Quartz）"
            rules={[{ validator: validateCron }]}
            extra="示例：0 0/30 * * * ?（每 30 分钟）；留空表示仅手动触发"
          >
            <Input placeholder="0 0/30 * * * ?" allowClear />
          </Form.Item>
          <Form.Item name="status" label="启用状态" rules={[{ required: true, message: '请选择状态' }]}>
            <Radio.Group>
              <Radio value={1}>启用</Radio>
              <Radio value={0}>停用</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 512, message: '描述不超过 512 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

/** 等宽小文本（Cron / URL） */
function TypographyCode({ text }: { text: string }) {
  return (
    <Typography.Text code style={{ fontSize: 12 }}>
      {text}
    </Typography.Text>
  );
}

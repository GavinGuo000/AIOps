/**
 * 数据采集（契约 §9 ingestion：Flink CDC MySQL→Kafka）
 * 任务 CRUD（源数据源/库表/目标 Topic/CDC 参数）+ 启动/停止 + 状态标签 + 日志抽屉
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AutoComplete,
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
  Tag,
  Typography,
  message,
} from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as ingestionApi from '@/api/ingestion';
import * as datasourceApi from '@/api/datasource';
import * as kafkaApi from '@/api/kafka';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { Datasource, IngestionTask, JobLog } from '@/types/datasource';
import type { IngestionTaskForm, IngestionTaskQuery } from '@/types/ingestion';

/** 任务状态映射（de_data_task.status：DRAFT/RUNNING/STOPPED/FAILED） */
const STATUS_MAP = { DRAFT: ['草稿', 'default'] } as Record<string, [string, string]>;

/** 任务类型选项（对齐 de_data_task.task_type） */
const TASK_TYPE_OPTIONS = [
  { label: '全量（FULL）', value: 'FULL' },
  { label: '增量（INCREMENT）', value: 'INCREMENT' },
  { label: '全量+增量（FULL_INCREMENT）', value: 'FULL_INCREMENT' },
];

/** CDC 启动模式选项 */
const STARTUP_MODE_OPTIONS = [
  { label: 'initial（全量+增量）', value: 'initial' },
  { label: 'latest-offset（最新位点）', value: 'latest-offset' },
  { label: 'earliest-offset（最早位点）', value: 'earliest-offset' },
  { label: 'specific-offset（指定位点）', value: 'specific-offset' },
];

/** 日志条目规范化为文本行 */
function logToText(log: JobLog): string {
  if (typeof log === 'string') return log;
  const ts = log.timestamp ? `[${formatDateTime(log.timestamp)}] ` : '';
  const level = log.level ? `[${log.level}] ` : '';
  return `${ts}${level}${log.message ?? log.content ?? ''}`;
}

/** JSON 校验规则（扩展配置） */
const jsonValidator = {
  validator(_: unknown, value: string) {
    if (!value) return Promise.resolve();
    try {
      JSON.parse(value);
      return Promise.resolve();
    } catch {
      return Promise.reject(new Error('请输入合法的 JSON'));
    }
  },
};

export default function IngestionPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<IngestionTaskForm>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<IngestionTask | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [detail, setDetail] = useState<IngestionTask | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  /* ---------- 表单联动选项 ---------- */
  const [datasources, setDatasources] = useState<Datasource[]>([]);
  const [dbOptions, setDbOptions] = useState<string[]>([]);
  const [dbLoading, setDbLoading] = useState(false);
  const [tableOptions, setTableOptions] = useState<string[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [topicOptions, setTopicOptions] = useState<string[]>([]);

  /* ---------- 日志抽屉 ---------- */
  const [logTask, setLogTask] = useState<IngestionTask | null>(null);
  const [logs, setLogs] = useState<JobLog[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  // 数据源下拉选项（表单选择源数据源用）
  useEffect(() => {
    datasourceApi
      .listDatasources({ page: 1, size: 500 })
      .then((res) => setDatasources(res.records ?? []))
      .catch(() => {
        // 错误已由拦截器统一提示
      });
    // 目标 Topic 建议项（Kafka 真实 Topic 列表）
    kafkaApi
      .listTopics()
      .then((res) => setTopicOptions((res ?? []).map((t) => t.name ?? t.topicName ?? '').filter(Boolean)))
      .catch(() => {
        // Kafka 未连接时不阻塞表单，允许手动输入 Topic
      });
  }, []);

  const fetcher = useCallback((q: PageParams<IngestionTaskQuery>) => ingestionApi.listTasks(q), []);

  /** 选择数据源后加载其数据库列表（AutoComplete 建议） */
  const loadDbOptions = async (datasourceId: number) => {
    setDbLoading(true);
    try {
      const res = await datasourceApi.listDatabases(datasourceId);
      setDbOptions((res ?? []).map((d) => (typeof d === 'string' ? d : d.name)));
    } catch {
      setDbOptions([]);
    } finally {
      setDbLoading(false);
    }
  };

  /** 选择数据库后加载其表列表 */
  const loadTableOptions = async (datasourceId: number, database: string) => {
    setTableLoading(true);
    try {
      const res = await datasourceApi.listTables(datasourceId, database);
      setTableOptions((res ?? []).map((t) => (typeof t === 'string' ? t : t.name)));
    } catch {
      setTableOptions([]);
    } finally {
      setTableLoading(false);
    }
  };

  /** 表单值联动：数据源 → 库 → 表 */
  const handleValuesChange = (changed: Partial<IngestionTaskForm>) => {
    if (changed.datasourceId !== undefined) {
      form.setFieldsValue({ sourceDatabase: undefined, sourceTable: undefined });
      setTableOptions([]);
      if (changed.datasourceId) void loadDbOptions(changed.datasourceId);
      else setDbOptions([]);
    }
    if (changed.sourceDatabase !== undefined) {
      form.setFieldsValue({ sourceTable: undefined });
      const dsId = form.getFieldValue('datasourceId') as number | undefined;
      if (dsId && changed.sourceDatabase) void loadTableOptions(dsId, changed.sourceDatabase);
      else setTableOptions([]);
    }
  };

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setDbOptions([]);
    setTableOptions([]);
    form.setFieldsValue({ taskType: 'FULL_INCREMENT', parallelism: 1, checkpointIntervalMs: 60000, startupMode: 'initial' });
    setModalOpen(true);
  };

  const openEdit = (record: IngestionTask) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      datasourceId: record.datasourceId,
      sourceDatabase: record.sourceDatabase,
      sourceTable: record.sourceTable,
      targetTopic: record.targetTopic,
      taskType: (record.taskType as IngestionTaskForm['taskType']) ?? 'FULL_INCREMENT',
      parallelism: record.parallelism ?? 1,
      checkpointIntervalMs: record.checkpointIntervalMs ?? 60000,
      startupMode: record.startupMode ?? 'initial',
      configJson: record.configJson,
      description: record.description,
    });
    setDbOptions([]);
    setTableOptions([]);
    if (record.datasourceId) void loadDbOptions(record.datasourceId);
    if (record.datasourceId && record.sourceDatabase) void loadTableOptions(record.datasourceId, record.sourceDatabase);
    setModalOpen(true);
  };

  const openDetail = (record: IngestionTask) => {
    setDetail(record);
    setDrawerOpen(true);
    // 拉取运行时状态（失败保留列表行数据）
    ingestionApi
      .getTaskStatus(record.id)
      .then((st) => setDetail((prev) => (prev && prev.id === record.id ? { ...prev, status: st.status ?? prev.status, lastError: st.lastError ?? prev.lastError } : prev)))
      .catch(() => {});
  };

  const handleSubmit = async () => {
    let values: IngestionTaskForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await ingestionApi.updateTask(editing.id, values);
        message.success('任务更新成功');
      } else {
        await ingestionApi.createTask(values);
        message.success('任务创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await ingestionApi.deleteTask(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 启动/停止任务 */
  const handleAction = async (record: IngestionTask, action: 'start' | 'stop') => {
    setBusyId(record.id);
    try {
      if (action === 'start') {
        await ingestionApi.startTask(record.id);
        message.success(`任务「${record.name}」已启动`);
      } else {
        await ingestionApi.stopTask(record.id);
        message.success(`任务「${record.name}」已停止`);
      }
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setBusyId(null);
    }
  };

  /** 日志抽屉 */
  const loadLogs = async (task: IngestionTask) => {
    setLogLoading(true);
    setLogError(null);
    try {
      const res = await ingestionApi.getTaskLogs(task.id);
      setLogs(res ?? []);
    } catch (e) {
      setLogError(e instanceof Error ? e.message : '日志加载失败');
      setLogs([]);
    } finally {
      setLogLoading(false);
    }
  };

  const openLogs = (record: IngestionTask) => {
    setLogTask(record);
    setLogs([]);
    void loadLogs(record);
  };

  const columns: ColumnsType<IngestionTask> = [
    { title: '任务名称', dataIndex: 'name', width: 160 },
    {
      title: '源数据源',
      key: 'datasource',
      width: 140,
      render: (_, r) => r.datasourceName ?? datasources.find((d) => d.id === r.datasourceId)?.name ?? String(r.datasourceId),
    },
    {
      title: '源库表',
      key: 'source',
      width: 160,
      render: (_, r) => `${r.sourceDatabase ?? '-'}.${r.sourceTable}`,
    },
    { title: '目标 Topic', dataIndex: 'targetTopic', width: 160, render: (v) => <Tag>{v}</Tag> },
    {
      title: '类型',
      key: 'taskType',
      width: 130,
      render: (_, r) => r.taskType ?? r.mode ?? '-',
    },
    { title: '并行度', dataIndex: 'parallelism', width: 80, render: (v) => v ?? '-' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v) => <StatusTag status={v} map={STATUS_MAP} />,
    },
    { title: '最近启动', dataIndex: 'startedTime', width: 180, render: (v) => formatDateTime(v) },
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
          <Auth code="de:ingestion:start">
            <Button
              type="link"
              size="small"
              disabled={record.status === 'RUNNING' || busyId === record.id}
              loading={busyId === record.id}
              onClick={() => handleAction(record, 'start')}
            >
              启动
            </Button>
          </Auth>
          <Auth code="de:ingestion:stop">
            <Button
              type="link"
              size="small"
              danger
              disabled={record.status !== 'RUNNING' || busyId === record.id}
              onClick={() => handleAction(record, 'stop')}
            >
              停止
            </Button>
          </Auth>
          <Button type="link" size="small" onClick={() => openLogs(record)}>
            日志
          </Button>
          <Auth code="de:ingestion:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="de:ingestion:delete">
            <Popconfirm title="确认删除该采集任务？" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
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
      title="数据采集"
      description="Flink CDC 采集任务（MySQL → Kafka），支持全量/增量/全量+增量"
      extra={
        <Auth code="de:ingestion:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建任务
          </Button>
        </Auth>
      }
    >
      <SearchTable<IngestionTask, IngestionTaskQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '任务名称' },
          { name: 'targetTopic', label: '目标 Topic' },
          {
            name: 'status',
            label: '状态',
            type: 'select',
            options: [
              { label: '草稿', value: 'DRAFT' },
              { label: '运行中', value: 'RUNNING' },
              { label: '已停止', value: 'STOPPED' },
              { label: '失败', value: 'FAILED' },
            ],
          },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="任务详情" width={520} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="源数据源">
              {detail.datasourceName ?? datasources.find((d) => d.id === detail.datasourceId)?.name ?? detail.datasourceId}
            </Descriptions.Item>
            <Descriptions.Item label="源库表">{`${detail.sourceDatabase ?? '-'}.${detail.sourceTable}`}</Descriptions.Item>
            <Descriptions.Item label="目标 Topic">{detail.targetTopic}</Descriptions.Item>
            <Descriptions.Item label="任务类型">{detail.taskType ?? detail.mode ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="并行度">{detail.parallelism ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Checkpoint 间隔">{detail.checkpointIntervalMs != null ? `${detail.checkpointIntervalMs} ms` : '-'}</Descriptions.Item>
            <Descriptions.Item label="启动模式">{detail.startupMode ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Flink 作业 ID">{detail.flinkJobId ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="扩展配置">
              {detail.configJson ? <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto', fontSize: 12 }}>{detail.configJson}</pre> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="最近异常">
              {detail.lastError ? <Typography.Text type="danger">{detail.lastError}</Typography.Text> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="最近启动">{formatDateTime(detail.startedTime)}</Descriptions.Item>
            <Descriptions.Item label="最近停止">{formatDateTime(detail.stoppedTime)}</Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 日志抽屉 */}
      <Drawer
        title={`任务日志${logTask ? ` - ${logTask.name}` : ''}`}
        width={720}
        open={!!logTask}
        onClose={() => setLogTask(null)}
        extra={
          <Button size="small" icon={<ReloadOutlined />} loading={logLoading} onClick={() => logTask && loadLogs(logTask)}>
            刷新
          </Button>
        }
      >
        {logLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!logLoading && logError && (
          <Alert type="error" showIcon message="日志加载失败" description={logError} action={<Button size="small" onClick={() => logTask && loadLogs(logTask)}>重试</Button>} />
        )}
        {!logLoading && !logError && logs.length === 0 && <Empty description="暂无日志" />}
        {!logLoading && !logError && logs.length > 0 && (
          <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'rgba(0,0,0,0.04)', padding: 12, borderRadius: 6, maxHeight: 'calc(100vh - 160px)', overflow: 'auto' }}>
            {logs.map(logToText).join('\n')}
          </pre>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑采集任务' : '新建采集任务'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={640}
      >
        <Form form={form} layout="vertical" preserve={false} onValuesChange={handleValuesChange}>
          <Form.Item name="name" label="任务名称" rules={[{ required: true, message: '请输入任务名称' }, { max: 128, message: '名称不超过 128 个字符' }]}>
            <Input placeholder="如 orders-cdc" allowClear />
          </Form.Item>
          <Form.Item name="datasourceId" label="源数据源" rules={[{ required: true, message: '请选择源数据源' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择 MySQL 数据源"
              options={datasources.map((d) => ({ label: `${d.name}（${d.type} ${d.host}:${d.port}）`, value: d.id }))}
            />
          </Form.Item>
          <Form.Item name="sourceDatabase" label="源数据库" rules={[{ required: true, message: '请输入源数据库' }]}>
            <AutoComplete
              options={dbOptions.map((d) => ({ value: d }))}
              placeholder="如 shop（选择数据源后自动加载建议）"
              filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
              notFoundContent={dbLoading ? <Spin size="small" /> : null}
            />
          </Form.Item>
          <Form.Item name="sourceTable" label="源数据表" rules={[{ required: true, message: '请输入源数据表' }]}>
            <AutoComplete
              options={tableOptions.map((t) => ({ value: t }))}
              placeholder="如 orders（选择数据库后自动加载建议）"
              filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
              notFoundContent={tableLoading ? <Spin size="small" /> : null}
            />
          </Form.Item>
          <Form.Item
            name="targetTopic"
            label="目标 Kafka Topic"
            rules={[
              { required: true, message: '请输入目标 Topic' },
              { pattern: /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, message: '仅允许字母/数字/._-，且以字母数字开头' },
            ]}
          >
            <AutoComplete
              options={topicOptions.map((t) => ({ value: t }))}
              placeholder="如 ods.orders"
              filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
            />
          </Form.Item>
          <Form.Item name="taskType" label="采集类型" rules={[{ required: true, message: '请选择采集类型' }]}>
            <Select options={TASK_TYPE_OPTIONS} />
          </Form.Item>
          <Space size={12} wrap>
            <Form.Item name="parallelism" label="并行度" rules={[{ type: 'number', min: 1, max: 64, message: '并行度 1-64' }]}>
              <InputNumber min={1} max={64} style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="checkpointIntervalMs" label="Checkpoint 间隔（ms）" rules={[{ type: 'number', min: 1000, message: '间隔不小于 1000ms' }]}>
              <InputNumber min={1000} step={10000} style={{ width: 180 }} />
            </Form.Item>
            <Form.Item name="startupMode" label="CDC 启动模式">
              <Select options={STARTUP_MODE_OPTIONS} style={{ width: 220 }} />
            </Form.Item>
          </Space>
          <Form.Item name="configJson" label="扩展配置（JSON）" rules={[jsonValidator]} extra="如 {&quot;server-id&quot;:&quot;5400-5404&quot;,&quot;chunk-size&quot;:8096}">
            <Input.TextArea rows={3} placeholder='可选，JSON 对象，如 {"server-id":"5400-5404"}' />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
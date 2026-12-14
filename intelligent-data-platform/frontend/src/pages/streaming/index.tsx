/**
 * Flink 实时计算（契约 §9 streaming：REST http://flink-jobmanager:8081 代理）
 * 作业 CRUD（jar/主类/参数）+ 提交/停止 + 状态 + 异常日志 + Flink 集群概览卡片
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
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
import * as streamingApi from '@/api/streaming';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { FlinkClusterOverview, JobLog, StreamingJob } from '@/types/datasource';
import type { StreamingJobForm, StreamingJobQuery } from '@/types/streaming';

/** 作业状态补充映射（CREATED 不在 StatusTag 默认表中） */
const STATUS_MAP = { CREATED: ['已创建', 'default'] } as Record<string, [string, string]>;

/** 作业类型选项 */
const JOB_TYPE_OPTIONS = [
  { label: 'JAR', value: 'JAR' },
  { label: 'SQL', value: 'SQL' },
  { label: 'CDC', value: 'CDC' },
];

/** 日志条目规范化 */
function logToText(log: JobLog): string {
  if (typeof log === 'string') return log;
  const ts = log.timestamp ? `[${formatDateTime(log.timestamp)}] ` : '';
  const level = log.level ? `[${log.level}] ` : '';
  return `${ts}${level}${log.message ?? log.content ?? ''}`;
}

/** JSON 校验规则（作业参数） */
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

export default function StreamingPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<StreamingJobForm>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StreamingJob | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [detail, setDetail] = useState<StreamingJob | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  /* ---------- 集群概览 ---------- */
  const [overview, setOverview] = useState<FlinkClusterOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  /* ---------- 日志抽屉 ---------- */
  const [logJob, setLogJob] = useState<StreamingJob | null>(null);
  const [logs, setLogs] = useState<JobLog[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const res = await streamingApi.getFlinkOverview();
      setOverview(res ?? null);
    } catch (e) {
      setOverviewError(e instanceof Error ? e.message : '集群概览加载失败');
      setOverview(null);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const fetcher = useCallback((q: PageParams<StreamingJobQuery>) => streamingApi.listJobs(q), []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ jobType: 'JAR', parallelism: 1, checkpointIntervalMs: 60000 });
    setModalOpen(true);
  };

  const openEdit = (record: StreamingJob) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      jobType: (record.jobType as StreamingJobForm['jobType']) ?? 'JAR',
      jarPath: record.jarPath,
      entryClass: record.entryClass,
      sql: record.sql,
      parallelism: record.parallelism ?? 1,
      checkpointIntervalMs: record.checkpointIntervalMs ?? 60000,
      savepointPath: record.savepointPath,
      jobConfig: record.jobConfig,
      description: record.description,
    });
    setModalOpen(true);
  };

  const openDetail = (record: StreamingJob) => {
    setDetail(record);
    setDrawerOpen(true);
    streamingApi
      .getJobStatus(record.id)
      .then((st) =>
        setDetail((prev) =>
          prev && prev.id === record.id
            ? { ...prev, status: st.status ?? prev.status, flinkJobId: st.flinkJobId ?? prev.flinkJobId, lastError: st.lastError ?? prev.lastError }
            : prev,
        ),
      )
      .catch(() => {});
  };

  const handleSubmit = async () => {
    let values: StreamingJobForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await streamingApi.updateJob(editing.id, values);
        message.success('作业更新成功');
      } else {
        await streamingApi.createJob(values);
        message.success('作业创建成功');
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
      await streamingApi.deleteJob(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 提交/停止作业 */
  const handleAction = async (record: StreamingJob, action: 'submit' | 'stop') => {
    setBusyId(record.id);
    try {
      if (action === 'submit') {
        const res = await streamingApi.submitJob(record.id);
        message.success(`作业「${record.name}」已提交${res?.flinkJobId ? `（JobID: ${res.flinkJobId}）` : ''}`);
      } else {
        await streamingApi.stopJob(record.id);
        message.success(`作业「${record.name}」已停止`);
      }
      actionRef.current?.refresh();
      void loadOverview();
    } catch {
      // 拦截器已提示
    } finally {
      setBusyId(null);
    }
  };

  const loadLogs = async (job: StreamingJob) => {
    setLogLoading(true);
    setLogError(null);
    try {
      const res = await streamingApi.getJobLogs(job.id);
      setLogs(res ?? []);
    } catch (e) {
      setLogError(e instanceof Error ? e.message : '日志加载失败');
      setLogs([]);
    } finally {
      setLogLoading(false);
    }
  };

  const openLogs = (record: StreamingJob) => {
    setLogJob(record);
    setLogs([]);
    void loadLogs(record);
  };

  const columns: ColumnsType<StreamingJob> = [
    { title: '作业名称', dataIndex: 'name', width: 180 },
    { title: '类型', dataIndex: 'jobType', width: 80, render: (v) => <Tag>{v ?? 'JAR'}</Tag> },
    { title: 'Jar 路径', dataIndex: 'jarPath', width: 240, ellipsis: true, render: (v) => v || '-' },
    { title: '入口类', dataIndex: 'entryClass', width: 220, ellipsis: true, render: (v) => v || '-' },
    { title: '并行度', dataIndex: 'parallelism', width: 80, render: (v) => v ?? '-' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v) => <StatusTag status={v} map={STATUS_MAP} />,
    },
    { title: 'Flink JobID', dataIndex: 'flinkJobId', width: 200, ellipsis: true, render: (v) => v || '-' },
    { title: '最近提交', dataIndex: 'submitTime', width: 180, render: (v) => formatDateTime(v) },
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
          <Auth code="de:flink:submit">
            <Button
              type="link"
              size="small"
              disabled={record.status === 'RUNNING' || busyId === record.id}
              loading={busyId === record.id}
              onClick={() => handleAction(record, 'submit')}
            >
              提交
            </Button>
          </Auth>
          <Auth code="de:flink:stop">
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
          <Auth code="de:flink:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="de:flink:delete">
            <Popconfirm title="确认删除该作业？" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  /** 概览指标卡片 */
  const overviewCards = (
    <Card
      size="small"
      title={
        <Space>
          <span>Flink 集群概览</span>
          {overview && <StatusTag status={overview.connected ? 'CONNECTED' : 'DISCONNECTED'} />}
          {overview?.flinkVersion && <Tag>Flink {overview.flinkVersion}</Tag>}
        </Space>
      }
      extra={
        <Button size="small" icon={<ReloadOutlined />} loading={overviewLoading} onClick={loadOverview}>
          刷新
        </Button>
      }
      style={{ marginBottom: 16 }}
    >
      {overviewError && <Alert type="error" showIcon message="概览加载失败" description={overviewError} style={{ marginBottom: 12 }} />}
      {overviewLoading && !overview && <Spin style={{ display: 'block', margin: '12px auto' }} />}
      {overview && !overview.connected && <Alert type="warning" showIcon message="Flink 集群未连接，以下指标不可用" style={{ marginBottom: 12 }} />}
      {overview && (
        <Row gutter={[12, 12]}>
          <Col xs={12} sm={8} lg={4}>
            <Statistic title="TaskManager 数" value={overview.connected ? overview.taskManagers ?? 0 : '—'} valueStyle={{ fontSize: 20 }} />
          </Col>
          <Col xs={12} sm={8} lg={4}>
            <Statistic title="Slot 总数" value={overview.connected ? overview.slotsTotal ?? 0 : '—'} valueStyle={{ fontSize: 20 }} />
          </Col>
          <Col xs={12} sm={8} lg={4}>
            <Statistic title="可用 Slot" value={overview.connected ? overview.slotsAvailable ?? 0 : '—'} valueStyle={{ fontSize: 20 }} />
          </Col>
          <Col xs={12} sm={8} lg={4}>
            <Statistic title="运行中作业" value={overview.connected ? overview.jobsRunning ?? 0 : '—'} valueStyle={{ fontSize: 20, color: '#1677ff' }} />
          </Col>
          <Col xs={12} sm={8} lg={4}>
            <Statistic title="已完成作业" value={overview.connected ? overview.jobsFinished ?? 0 : '—'} valueStyle={{ fontSize: 20 }} />
          </Col>
          <Col xs={12} sm={8} lg={4}>
            <Statistic title="失败作业" value={overview.connected ? overview.jobsFailed ?? 0 : '—'} valueStyle={{ fontSize: 20, color: (overview.jobsFailed ?? 0) > 0 ? '#ff4d4f' : undefined }} />
          </Col>
        </Row>
      )}
      {!overviewLoading && !overview && !overviewError && <Empty description="暂无集群概览数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
    </Card>
  );

  return (
    <PageContainer
      title="Flink 实时计算"
      description="Flink 作业管理（ODS→DWD→DWS 实时链路），经后端 REST 代理提交/停止"
      extra={
        <Auth code="de:flink:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建作业
          </Button>
        </Auth>
      }
    >
      {overviewCards}

      <SearchTable<StreamingJob, StreamingJobQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '作业名称' },
          { name: 'jobType', label: '类型', type: 'select', options: JOB_TYPE_OPTIONS },
          {
            name: 'status',
            label: '状态',
            type: 'select',
            options: [
              { label: '已创建', value: 'CREATED' },
              { label: '已提交', value: 'SUBMITTED' },
              { label: '运行中', value: 'RUNNING' },
              { label: '已停止', value: 'STOPPED' },
              { label: '失败', value: 'FAILED' },
              { label: '已完成', value: 'FINISHED' },
            ],
          },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="作业详情" width={520} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="类型">{detail.jobType ?? 'JAR'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="Jar 路径">{detail.jarPath || '-'}</Descriptions.Item>
            <Descriptions.Item label="入口类">{detail.entryClass || '-'}</Descriptions.Item>
            <Descriptions.Item label="SQL">{detail.sql ? <pre style={{ margin: 0, maxHeight: 200, overflow: 'auto', fontSize: 12 }}>{detail.sql}</pre> : '-'}</Descriptions.Item>
            <Descriptions.Item label="并行度">{detail.parallelism ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Checkpoint 间隔">{detail.checkpointIntervalMs != null ? `${detail.checkpointIntervalMs} ms` : '-'}</Descriptions.Item>
            <Descriptions.Item label="Savepoint 路径">{detail.savepointPath || '-'}</Descriptions.Item>
            <Descriptions.Item label="作业参数">
              {detail.jobConfig ? <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto', fontSize: 12 }}>{detail.jobConfig}</pre> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Flink JobID">{detail.flinkJobId || '-'}</Descriptions.Item>
            <Descriptions.Item label="最近异常">
              {detail.lastError ? <Typography.Text type="danger">{detail.lastError}</Typography.Text> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="最近提交">{formatDateTime(detail.submitTime)}</Descriptions.Item>
            <Descriptions.Item label="最近结束">{formatDateTime(detail.endTime)}</Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 异常日志抽屉 */}
      <Drawer
        title={`作业日志${logJob ? ` - ${logJob.name}` : ''}`}
        width={720}
        open={!!logJob}
        onClose={() => setLogJob(null)}
        extra={
          <Button size="small" icon={<ReloadOutlined />} loading={logLoading} onClick={() => logJob && loadLogs(logJob)}>
            刷新
          </Button>
        }
      >
        {logJob?.lastError && <Alert type="error" showIcon message="最近异常" description={logJob.lastError} style={{ marginBottom: 12 }} />}
        {logLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!logLoading && logError && (
          <Alert type="error" showIcon message="日志加载失败" description={logError} action={<Button size="small" onClick={() => logJob && loadLogs(logJob)}>重试</Button>} />
        )}
        {!logLoading && !logError && logs.length === 0 && <Empty description="暂无日志" />}
        {!logLoading && !logError && logs.length > 0 && (
          <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'rgba(0,0,0,0.04)', padding: 12, borderRadius: 6, maxHeight: 'calc(100vh - 200px)', overflow: 'auto' }}>
            {logs.map(logToText).join('\n')}
          </pre>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑 Flink 作业' : '新建 Flink 作业'}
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
          <Form.Item name="name" label="作业名称" rules={[{ required: true, message: '请输入作业名称' }, { max: 128, message: '名称不超过 128 个字符' }]}>
            <Input placeholder="如 ods2dwd-order" allowClear />
          </Form.Item>
          <Form.Item name="jobType" label="作业类型" rules={[{ required: true, message: '请选择作业类型' }]}>
            <Select options={JOB_TYPE_OPTIONS} />
          </Form.Item>

          {/* JAR/CDC 作业：jar 路径 + 入口类 */}
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.jobType !== cur.jobType}>
            {({ getFieldValue }) =>
              getFieldValue('jobType') !== 'SQL' ? (
                <>
                  <Form.Item
                    name="jarPath"
                    label="Jar 路径"
                    rules={[{ required: true, message: '请输入 jar 路径' }, { max: 512, message: '路径不超过 512 个字符' }]}
                    extra="共享卷 flink-jobs 内的路径"
                  >
                    <Input placeholder="/opt/flink-jobs/idap-flink-jobs-1.0.0.jar" allowClear />
                  </Form.Item>
                  <Form.Item name="entryClass" label="入口类（主类）" rules={[{ required: true, message: '请输入入口类全限定名' }, { max: 255, message: '类名不超过 255 个字符' }]}>
                    <Input placeholder="com.idap.streaming.OdsToDwdJob" allowClear />
                  </Form.Item>
                </>
              ) : (
                <Form.Item name="sql" label="Flink SQL" rules={[{ required: true, message: '请输入 Flink SQL' }]}>
                  <Input.TextArea rows={6} placeholder="INSERT INTO ... SELECT ...（sql-client 等价 SQL）" style={{ fontFamily: 'monospace' }} />
                </Form.Item>
              )
            }
          </Form.Item>

          <Space size={12} wrap>
            <Form.Item name="parallelism" label="并行度" rules={[{ type: 'number', min: 1, max: 64, message: '并行度 1-64' }]}>
              <InputNumber min={1} max={64} style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="checkpointIntervalMs" label="Checkpoint 间隔（ms）" rules={[{ type: 'number', min: 1000, message: '间隔不小于 1000ms' }]}>
              <InputNumber min={1000} step={10000} style={{ width: 180 }} />
            </Form.Item>
          </Space>
          <Form.Item name="savepointPath" label="Savepoint 恢复路径" rules={[{ max: 512, message: '路径不超过 512 个字符' }]}>
            <Input placeholder="可选，如 s3://warehouse/savepoints/xxx" allowClear />
          </Form.Item>
          <Form.Item name="jobConfig" label="作业参数（JSON）" rules={[jsonValidator]} extra="Kafka/Iceberg/Doris 连接与业务参数">
            <Input.TextArea rows={4} placeholder='可选，如 {"kafka.bootstrap":"kafka:9092","parallelism":2}' style={{ fontFamily: 'monospace' }} />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
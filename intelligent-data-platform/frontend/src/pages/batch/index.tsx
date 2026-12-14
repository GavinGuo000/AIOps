/**
 * Spark 离线计算（契约 §9 batch：Standalone REST http://spark-master:6066 代理）
 * 作业 CRUD + 提交/停止 + 状态 + 日志
 */
import { useCallback, useRef, useState } from 'react';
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
import * as batchApi from '@/api/batch';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { BatchJob, JobLog } from '@/types/datasource';
import type { BatchJobForm, BatchJobQuery } from '@/types/batch';

/** 作业状态补充映射 */
const STATUS_MAP = { CREATED: ['已创建', 'default'] } as Record<string, [string, string]>;

/** 日志条目规范化 */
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

export default function BatchPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<BatchJobForm>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BatchJob | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [detail, setDetail] = useState<BatchJob | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  /* ---------- 日志抽屉 ---------- */
  const [logJob, setLogJob] = useState<BatchJob | null>(null);
  const [logs, setLogs] = useState<JobLog[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const fetcher = useCallback((q: PageParams<BatchJobQuery>) => batchApi.listJobs(q), []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ jobType: 'JAR', driverMemory: '1g', executorMemory: '1g', executorCores: 1, numExecutors: 2 });
    setModalOpen(true);
  };

  const openEdit = (record: BatchJob) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      jobType: (record.jobType as BatchJobForm['jobType']) ?? 'JAR',
      jarPath: record.jarPath,
      mainClass: record.mainClass,
      sparkSql: record.sparkSql,
      appArgs: record.args,
      driverMemory: record.driverMemory ?? '1g',
      executorMemory: record.executorMemory ?? '1g',
      executorCores: record.executorCores ?? 1,
      numExecutors: record.numExecutors ?? 2,
      configJson: record.configJson,
      description: record.description,
    });
    setModalOpen(true);
  };

  const openDetail = (record: BatchJob) => {
    setDetail(record);
    setDrawerOpen(true);
    batchApi
      .getJobStatus(record.id)
      .then((st) =>
        setDetail((prev) =>
          prev && prev.id === record.id
            ? { ...prev, status: st.status ?? prev.status, sparkSubmissionId: st.sparkSubmissionId ?? prev.sparkSubmissionId, lastError: st.lastError ?? prev.lastError }
            : prev,
        ),
      )
      .catch(() => {});
  };

  const handleSubmit = async () => {
    let values: BatchJobForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await batchApi.updateJob(editing.id, values);
        message.success('作业更新成功');
      } else {
        await batchApi.createJob(values);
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
      await batchApi.deleteJob(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 提交/停止作业 */
  const handleAction = async (record: BatchJob, action: 'submit' | 'stop') => {
    setBusyId(record.id);
    try {
      if (action === 'submit') {
        const res = await batchApi.submitJob(record.id);
        message.success(`作业「${record.name}」已提交${res?.sparkSubmissionId ? `（SubmissionID: ${res.sparkSubmissionId}）` : ''}`);
      } else {
        await batchApi.stopJob(record.id);
        message.success(`作业「${record.name}」已停止`);
      }
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setBusyId(null);
    }
  };

  const loadLogs = async (job: BatchJob) => {
    setLogLoading(true);
    setLogError(null);
    try {
      const res = await batchApi.getJobLogs(job.id);
      setLogs(res ?? []);
    } catch (e) {
      setLogError(e instanceof Error ? e.message : '日志加载失败');
      setLogs([]);
    } finally {
      setLogLoading(false);
    }
  };

  const openLogs = (record: BatchJob) => {
    setLogJob(record);
    setLogs([]);
    void loadLogs(record);
  };

  const columns: ColumnsType<BatchJob> = [
    { title: '作业名称', dataIndex: 'name', width: 180 },
    { title: '类型', dataIndex: 'jobType', width: 80, render: (v) => <Tag>{v ?? 'JAR'}</Tag> },
    { title: 'Jar 路径', dataIndex: 'jarPath', width: 240, ellipsis: true, render: (v) => v || '-' },
    { title: '主类', dataIndex: 'mainClass', width: 220, ellipsis: true, render: (v) => v || '-' },
    {
      title: '资源',
      key: 'resource',
      width: 180,
      render: (_, r) =>
        r.driverMemory ? `${r.driverMemory} / ${r.executorMemory ?? '-'} × ${r.numExecutors ?? '-'}` : '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v) => <StatusTag status={v} map={STATUS_MAP} />,
    },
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
          <Auth code="de:spark:submit">
            <Button
              type="link"
              size="small"
              disabled={record.status === 'RUNNING' || record.status === 'SUBMITTED' || busyId === record.id}
              loading={busyId === record.id}
              onClick={() => handleAction(record, 'submit')}
            >
              提交
            </Button>
          </Auth>
          <Auth code="de:spark:stop">
            <Button
              type="link"
              size="small"
              danger
              disabled={record.status !== 'RUNNING' && record.status !== 'SUBMITTED'}
              onClick={() => handleAction(record, 'stop')}
            >
              停止
            </Button>
          </Auth>
          <Button type="link" size="small" onClick={() => openLogs(record)}>
            日志
          </Button>
          <Auth code="de:spark:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="de:spark:delete">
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

  return (
    <PageContainer
      title="Spark 离线计算"
      description="Spark 批作业管理（Iceberg 汇总/特征/补数 → Doris Stream Load），经 Standalone REST 提交"
      extra={
        <Auth code="de:spark:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建作业
          </Button>
        </Auth>
      }
    >
      <SearchTable<BatchJob, BatchJobQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '作业名称' },
          {
            name: 'jobType',
            label: '类型',
            type: 'select',
            options: [
              { label: 'JAR', value: 'JAR' },
              { label: 'SQL', value: 'SQL' },
            ],
          },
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
            <Descriptions.Item label="主类">{detail.mainClass || '-'}</Descriptions.Item>
            <Descriptions.Item label="Spark SQL">
              {detail.sparkSql ? <pre style={{ margin: 0, maxHeight: 200, overflow: 'auto', fontSize: 12 }}>{detail.sparkSql}</pre> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="应用参数">{detail.args || '-'}</Descriptions.Item>
            <Descriptions.Item label="Driver 内存">{detail.driverMemory ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Executor 内存">{detail.executorMemory ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Executor 核数">{detail.executorCores ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Executor 数量">{detail.numExecutors ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Submission ID">{detail.sparkSubmissionId || '-'}</Descriptions.Item>
            <Descriptions.Item label="Spark App ID">{detail.sparkAppId || '-'}</Descriptions.Item>
            <Descriptions.Item label="扩展配置">
              {detail.configJson ? <pre style={{ margin: 0, maxHeight: 160, overflow: 'auto', fontSize: 12 }}>{detail.configJson}</pre> : '-'}
            </Descriptions.Item>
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

      {/* 日志抽屉 */}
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
        title={editing ? '编辑 Spark 作业' : '新建 Spark 作业'}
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
            <Input placeholder="如 order-daily-summary" allowClear />
          </Form.Item>
          <Form.Item name="jobType" label="作业类型" rules={[{ required: true, message: '请选择作业类型' }]}>
            <Select
              options={[
                { label: 'JAR', value: 'JAR' },
                { label: 'SQL', value: 'SQL' },
              ]}
            />
          </Form.Item>

          {/* JAR 作业：jar 路径 + 主类；SQL 作业：SQL 文本 */}
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.jobType !== cur.jobType}>
            {({ getFieldValue }) =>
              getFieldValue('jobType') === 'SQL' ? (
                <Form.Item name="sparkSql" label="Spark SQL" rules={[{ required: true, message: '请输入 Spark SQL' }]}>
                  <Input.TextArea rows={6} placeholder="INSERT OVERWRITE ... SELECT ...（Iceberg 维护/汇总 SQL）" style={{ fontFamily: 'monospace' }} />
                </Form.Item>
              ) : (
                <>
                  <Form.Item
                    name="jarPath"
                    label="Jar 路径"
                    rules={[{ required: true, message: '请输入 jar 路径' }, { max: 512, message: '路径不超过 512 个字符' }]}
                    extra="共享卷 spark-jobs 内的路径"
                  >
                    <Input placeholder="/opt/spark-jobs/idap-spark-jobs-1.0.0.jar" allowClear />
                  </Form.Item>
                  <Form.Item name="mainClass" label="主类" rules={[{ required: true, message: '请输入主类全限定名' }, { max: 255, message: '类名不超过 255 个字符' }]}>
                    <Input placeholder="com.idap.batch.OrderDailySummaryJob" allowClear />
                  </Form.Item>
                </>
              )
            }
          </Form.Item>

          <Form.Item name="appArgs" label="应用参数" extra="JSON 数组或空格分隔，如 --date 2026-12-14">
            <Input.TextArea rows={2} placeholder='可选，如 ["--date","2026-12-14"]' style={{ fontFamily: 'monospace' }} />
          </Form.Item>
          <Space size={12} wrap>
            <Form.Item name="driverMemory" label="Driver 内存" rules={[{ pattern: /^\d+[gm]$/, message: '格式如 1g / 512m' }]}>
              <Input style={{ width: 120 }} placeholder="1g" />
            </Form.Item>
            <Form.Item name="executorMemory" label="Executor 内存" rules={[{ pattern: /^\d+[gm]$/, message: '格式如 1g / 512m' }]}>
              <Input style={{ width: 130 }} placeholder="1g" />
            </Form.Item>
            <Form.Item name="executorCores" label="Executor 核数" rules={[{ type: 'number', min: 1, max: 16, message: '核数 1-16' }]}>
              <InputNumber min={1} max={16} style={{ width: 130 }} />
            </Form.Item>
            <Form.Item name="numExecutors" label="Executor 数量" rules={[{ type: 'number', min: 1, max: 32, message: '数量 1-32' }]}>
              <InputNumber min={1} max={32} style={{ width: 130 }} />
            </Form.Item>
          </Space>
          <Form.Item name="configJson" label="扩展配置（JSON）" rules={[jsonValidator]} extra="Iceberg catalog、Doris Stream Load 等连接配置">
            <Input.TextArea rows={3} placeholder='可选，如 {"iceberg.catalog":"jdbc","doris.fe":"http://doris-fe:8030"}' style={{ fontFamily: 'monospace' }} />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
/**
 * 文档管理（契约 §9 /ai/documents**，Java 代理透传 ai-api，响应 snake_case）
 * 上传 PDF/DOCX/TXT/MD（≤50MB）→ 后台索引状态机 UPLOADED→PARSING→CHUNKING→EMBEDDING→INDEXED/FAILED，
 * 前端对非终态文档每 3s 轮询 /ai/documents/{id}/status，终态后自动刷新列表。
 * 支持切片查看（分页抽屉）、重建索引、删除；可从知识库页携带 ?kb_id= 进入。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  InputNumber,
  Modal,
  Popconfirm,
  Progress,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import type { UploadFile } from 'antd/es/upload/interface';
import { InboxOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as knowledgeApi from '@/api/knowledge';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { AiDocumentChunkRow, AiDocumentRow, AiKnowledgeBaseRow } from '@/types/ai';

/** 文档状态映射（ai_document.status 状态机） */
const DOC_STATUS_MAP = {
  UPLOADED: ['已上传', 'blue'],
  PARSING: ['解析中', 'processing'],
  CHUNKING: ['切片中', 'processing'],
  EMBEDDING: ['向量化中', 'processing'],
  INDEXED: ['已索引', 'green'],
  FAILED: ['失败', 'red'],
} as Record<string, [string, string]>;

/** 终态：不再轮询 */
const TERMINAL_STATUSES = new Set(['INDEXED', 'FAILED']);

/** 允许的文件扩展名（ai-api 解析器支持范围） */
const ALLOWED_EXT = ['pdf', 'docx', 'txt', 'md'];

/** 单文件大小上限 50MB */
const MAX_FILE_SIZE = 50 * 1024 * 1024;

/** 字节数友好展示 */
function formatBytes(size?: number | null): string {
  if (size === undefined || size === null || Number.isNaN(size)) return '-';
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(2)} MB`;
  if (size >= 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${size} B`;
}

/** 文档查询条件 */
interface DocQuery {
  kb_id?: number;
  status?: string;
}

export default function KnowledgeDocumentsPage() {
  const [searchParams] = useSearchParams();
  const initialKbId = Number(searchParams.get('kb_id')) || undefined;

  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<{ kb_id: number; chunk_size?: number; chunk_overlap?: number }>();

  const [kbs, setKbs] = useState<AiKnowledgeBaseRow[]>([]);
  const [kbFilter, setKbFilter] = useState<number | undefined>(initialKbId);

  /* ---------- 上传弹窗 ---------- */
  const [uploadOpen, setUploadOpen] = useState(false);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [uploading, setUploading] = useState(false);

  /* ---------- 轮询跟踪的文档 id 集合 ---------- */
  const [tracking, setTracking] = useState<number[]>([]);
  const trackingRef = useRef<number[]>([]);
  trackingRef.current = tracking;

  /* ---------- 切片抽屉 ---------- */
  const [chunkDoc, setChunkDoc] = useState<AiDocumentRow | null>(null);
  const [chunks, setChunks] = useState<AiDocumentChunkRow[]>([]);
  const [chunkPage, setChunkPage] = useState(1);
  const [chunkSize, setChunkSize] = useState(10);
  const [chunkTotal, setChunkTotal] = useState(0);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [chunkError, setChunkError] = useState<string | null>(null);

  // 知识库下拉（上传选择 + 列表过滤）
  useEffect(() => {
    knowledgeApi
      .listKnowledgeBases({ page: 1, size: 100 })
      .then((res) => setKbs(res?.records ?? []))
      .catch(() => setKbs([]));
  }, []);

  const kbName = (id: number) => kbs.find((k) => k.id === id)?.name ?? `#${id}`;

  /** fetcher 捕获非终态行自动加入轮询（页面加载即恢复未完成文档的跟踪） */
  const fetcher = useCallback(async (q: PageParams<DocQuery>) => {
    const res = await knowledgeApi.listDocuments(q);
    const active = (res?.records ?? []).filter((d) => !TERMINAL_STATUSES.has(d.status)).map((d) => d.id);
    if (active.length > 0) {
      setTracking((prev) => Array.from(new Set([...prev, ...active])));
    }
    return res;
  }, []);

  // 每 3s 轮询跟踪中的文档状态，出现终态即刷新列表
  const polling = tracking.length > 0;
  useEffect(() => {
    if (!polling) return;
    let cancelled = false;
    const tick = async () => {
      const ids = trackingRef.current;
      if (ids.length === 0) return;
      const finished: number[] = [];
      await Promise.all(
        ids.map(async (id) => {
          try {
            const st = await knowledgeApi.documentStatus(id);
            if (TERMINAL_STATUSES.has(st.status)) finished.push(id);
          } catch {
            // 单次探测失败忽略，下一轮重试
          }
        }),
      );
      if (cancelled || finished.length === 0) return;
      setTracking((prev) => prev.filter((x) => !finished.includes(x)));
      actionRef.current?.refresh();
    };
    const timer = setInterval(() => void tick(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [polling]);

  /* ---------- 上传 ---------- */

  const openUpload = () => {
    form.resetFields();
    if (kbFilter) form.setFieldsValue({ kb_id: kbFilter });
    setFileList([]);
    setUploadOpen(true);
  };

  /** 本地收集文件（beforeUpload 返回 false 阻止自动上传），校验扩展名与大小 */
  const beforeUpload = (file: File) => {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      message.error(`「${file.name}」类型不支持，仅允许 ${ALLOWED_EXT.join('/')}`);
      return Upload.LIST_IGNORE;
    }
    if (file.size > MAX_FILE_SIZE) {
      message.error(`「${file.name}」超过 50MB 上限`);
      return Upload.LIST_IGNORE;
    }
    return false;
  };

  const handleUpload = async () => {
    let values: { kb_id: number; chunk_size?: number; chunk_overlap?: number };
    try {
      values = await form.validateFields();
    } catch {
      return; // 校验失败由 antd 展示字段错误
    }
    const files = fileList.map((f) => f.originFileObj ?? (f as unknown as File)).filter(Boolean) as File[];
    if (files.length === 0) {
      message.warning('请选择要上传的文件');
      return;
    }
    setUploading(true);
    let ok = 0;
    for (const file of files) {
      try {
        const doc = await knowledgeApi.uploadDocument(file, values.kb_id, values.chunk_size, values.chunk_overlap);
        // 上传成功即加入轮询跟踪
        setTracking((prev) => (prev.includes(doc.id) ? prev : [...prev, doc.id]));
        ok += 1;
      } catch {
        // 单文件失败由拦截器提示，继续其余文件
      }
    }
    setUploading(false);
    if (ok > 0) {
      message.success(`已提交 ${ok} 个文件，后台解析索引中（状态自动刷新）`);
      setUploadOpen(false);
      actionRef.current?.refresh();
    }
  };

  const handleReindex = async (record: AiDocumentRow) => {
    try {
      await knowledgeApi.reindexDocument(record.id);
      message.success('已触发重建索引');
      setTracking((prev) => (prev.includes(record.id) ? prev : [...prev, record.id]));
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await knowledgeApi.deleteDocument(id);
      message.success('删除成功（级联清理切片与向量）');
      setTracking((prev) => prev.filter((x) => x !== id));
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /* ---------- 切片抽屉 ---------- */

  const loadChunks = useCallback(async (docId: number, page: number, size: number) => {
    setChunkLoading(true);
    setChunkError(null);
    try {
      const res = await knowledgeApi.listDocumentChunks(docId, { page, size });
      setChunks(res?.records ?? []);
      setChunkTotal(res?.total ?? 0);
    } catch (e) {
      setChunks([]);
      setChunkTotal(0);
      setChunkError(e instanceof Error ? e.message : '切片加载失败');
    } finally {
      setChunkLoading(false);
    }
  }, []);

  const openChunks = (record: AiDocumentRow) => {
    setChunkDoc(record);
    setChunkPage(1);
    void loadChunks(record.id, 1, chunkSize);
  };

  const chunkCols: ColumnsType<AiDocumentChunkRow> = [
    { title: '切片号', dataIndex: 'chunk_index', width: 90 },
    { title: 'Tokens', dataIndex: 'token_count', width: 90 },
    {
      title: '内容',
      dataIndex: 'content',
      ellipsis: true,
      render: (v: string) => (
        <Typography.Paragraph ellipsis={{ rows: 2, expandable: true, symbol: '展开' }} style={{ marginBottom: 0, fontSize: 12 }}>
          {v}
        </Typography.Paragraph>
      ),
    },
    { title: '创建时间', dataIndex: 'create_time', width: 170, render: (v) => formatDateTime(v) },
  ];

  /* ---------- 表格列 ---------- */

  const columns: ColumnsType<AiDocumentRow> = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    { title: '文件名', dataIndex: 'name', width: 220, ellipsis: true },
    {
      title: '类型',
      dataIndex: 'file_type',
      width: 90,
      render: (v: string) => <Tag>{(v || '').toUpperCase() || '-'}</Tag>,
    },
    { title: '大小', dataIndex: 'file_size', width: 100, render: (v: number) => formatBytes(v) },
    {
      title: '知识库',
      dataIndex: 'kb_id',
      width: 160,
      ellipsis: true,
      render: (v: number) => kbName(v),
    },
    { title: '切片数', dataIndex: 'chunk_count', width: 90 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: string, record) => (
        <Space size={4}>
          <StatusTag status={v} map={DOC_STATUS_MAP} />
          {!TERMINAL_STATUSES.has(v) && <Progress type="circle" size={14} percent={99} status="active" showInfo={false} />}
        </Space>
      ),
    },
    {
      title: '失败原因',
      dataIndex: 'error_msg',
      width: 180,
      ellipsis: true,
      render: (v: string) => (v ? <Typography.Text type="danger">{v}</Typography.Text> : '-'),
    },
    { title: '上传时间', dataIndex: 'create_time', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 220,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" disabled={record.status !== 'INDEXED'} onClick={() => openChunks(record)}>
            切片
          </Button>
          <Auth code="ai:document:upload">
            <Popconfirm
              title="确认重建该文档索引？"
              description="将重新解析、切片并向量化"
              onConfirm={() => void handleReindex(record)}
              okText="重建"
              cancelText="取消"
            >
              <Button type="link" size="small" icon={<ReloadOutlined />}>
                重建索引
              </Button>
            </Popconfirm>
          </Auth>
          <Auth code="ai:document:delete">
            <Popconfirm
              title="确认删除该文档？"
              description="级联删除切片与向量数据"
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
      title="文档管理"
      description="知识库文档上传与索引状态跟踪（PDF / DOCX / TXT / MD，单文件 ≤ 50MB）"
      extra={
        <Auth code="ai:document:upload">
          <Button type="primary" icon={<PlusOutlined />} onClick={openUpload}>
            上传文档
          </Button>
        </Auth>
      }
    >
      {kbFilter && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={`当前按知识库过滤：${kbName(kbFilter)}`}
          action={
            <Button size="small" onClick={() => setKbFilter(undefined)}>
              查看全部
            </Button>
          }
        />
      )}

      {/* key 变化强制重挂载，回到第一页并应用 kb 过滤 */}
      <SearchTable<AiDocumentRow, DocQuery>
        key={kbFilter ?? 'all'}
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        defaultQuery={{ kb_id: kbFilter }}
        searchItems={[
          {
            name: 'status',
            label: '状态',
            type: 'select',
            options: Object.entries(DOC_STATUS_MAP).map(([value, [label]]) => ({ label, value })),
          },
        ]}
      />

      {/* 上传弹窗 */}
      <Modal
        title="上传文档"
        open={uploadOpen}
        onOk={() => void handleUpload()}
        onCancel={() => setUploadOpen(false)}
        confirmLoading={uploading}
        okText="开始上传"
        cancelText="取消"
        width={640}
        destroyOnClose
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="kb_id" label="目标知识库" rules={[{ required: true, message: '请选择知识库' }]}>
            <Select
              placeholder="请选择"
              showSearch
              optionFilterProp="label"
              options={kbs.map((k) => ({ label: `${k.name}（${k.code}）`, value: k.id }))}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="chunk_size"
                label="切片大小（可选，覆盖知识库默认）"
                rules={[{ type: 'number', min: 50, max: 4000, message: '范围 50-4000' }]}
              >
                <InputNumber style={{ width: '100%' }} min={50} max={4000} step={50} placeholder="默认" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="chunk_overlap"
                label="切片重叠（可选）"
                rules={[{ type: 'number', min: 0, max: 1000, message: '范围 0-1000' }]}
              >
                <InputNumber style={{ width: '100%' }} min={0} max={1000} step={10} placeholder="默认" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="文件" required>
            <Upload.Dragger
              multiple
              accept=".pdf,.docx,.txt,.md"
              fileList={fileList}
              beforeUpload={beforeUpload}
              onChange={({ fileList: fl }) => setFileList(fl)}
              onRemove={(file) => setFileList((prev) => prev.filter((f) => f.uid !== file.uid))}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">点击或拖拽文件到此区域</p>
              <p className="ant-upload-hint">支持 PDF / DOCX / TXT / MD，单文件不超过 50MB；上传后自动后台索引</p>
            </Upload.Dragger>
          </Form.Item>
        </Form>
      </Modal>

      {/* 切片抽屉 */}
      <Drawer
        title={`文档切片 - ${chunkDoc?.name ?? ''}`}
        width={760}
        open={!!chunkDoc}
        onClose={() => setChunkDoc(null)}
      >
        {chunkDoc && (
          <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
            <Descriptions.Item label="知识库">{kbName(chunkDoc.kb_id)}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={chunkDoc.status} map={DOC_STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="切片数">{chunkDoc.chunk_count}</Descriptions.Item>
            <Descriptions.Item label="大小">{formatBytes(chunkDoc.file_size)}</Descriptions.Item>
          </Descriptions>
        )}
        {chunkError && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="切片加载失败"
            description={chunkError}
            action={
              chunkDoc && (
                <Button size="small" onClick={() => void loadChunks(chunkDoc.id, chunkPage, chunkSize)}>
                  重试
                </Button>
              )
            }
          />
        )}
        {!chunkError && chunks.length === 0 && !chunkLoading && <Empty description="暂无切片" />}
        {(chunks.length > 0 || chunkLoading) && (
          <Table<AiDocumentChunkRow>
            rowKey="id"
            size="small"
            columns={chunkCols}
            dataSource={chunks}
            loading={chunkLoading}
            pagination={{
              current: chunkPage,
              pageSize: chunkSize,
              total: chunkTotal,
              showSizeChanger: true,
              showTotal: (t) => `共 ${t} 个切片`,
              onChange: (p, s) => {
                setChunkPage(p);
                setChunkSize(s);
                if (chunkDoc) void loadChunks(chunkDoc.id, p, s);
              },
            }}
          />
        )}
      </Drawer>
    </PageContainer>
  );
}

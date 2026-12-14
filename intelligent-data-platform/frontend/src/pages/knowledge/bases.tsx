/**
 * 知识库管理（契约 §9 /ai/knowledge-bases**，Java 代理透传 ai-api，响应 snake_case）
 * CRUD：编码唯一（^[a-z0-9_]+$，2-64，创建后不可改）；切片默认参数 chunk_size 50-4000、
 * chunk_overlap 0-1000；embedding_config_id 关联 Embedding 配置（决定向量维度）。
 * 状态 active/disabled；文档数由后端聚合。支持跳转文档管理。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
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
  Typography,
  message,
} from 'antd';
import { FileTextOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as knowledgeApi from '@/api/knowledge';
import * as aiApi from '@/api/ai';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { AiEmbeddingConfigRow, AiKnowledgeBaseCreatePayload, AiKnowledgeBaseRow } from '@/types/ai';

/** 知识库状态映射（active / disabled） */
const KB_STATUS_MAP = {
  active: ['启用', 'green'],
  disabled: ['停用', 'red'],
} as Record<string, [string, string]>;

/** 编码规则（与 ai-api KnowledgeBaseCreate 校验一致） */
const CODE_PATTERN = /^[a-z0-9_]+$/;

export default function KnowledgeBasesPage() {
  const navigate = useNavigate();
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<AiKnowledgeBaseCreatePayload & { status?: 'active' | 'disabled' }>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AiKnowledgeBaseRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<AiKnowledgeBaseRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [embeddingConfigs, setEmbeddingConfigs] = useState<AiEmbeddingConfigRow[]>([]);

  const fetcher = useCallback((q: PageParams<{ keyword?: string }>) => knowledgeApi.listKnowledgeBases(q), []);

  // Embedding 配置下拉（启用项；决定向量维度，创建后不建议更换）
  useEffect(() => {
    aiApi
      .listEmbeddingConfigs({ page: 1, size: 100 })
      .then((res) => setEmbeddingConfigs((res?.records ?? []).filter((c) => c.enabled === 1)))
      .catch(() => setEmbeddingConfigs([]));
  }, []);

  /* ---------- CRUD ---------- */

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ chunk_size: 500, chunk_overlap: 50 });
    setModalOpen(true);
  };

  const openEdit = (record: AiKnowledgeBaseRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      code: record.code,
      description: record.description,
      embedding_config_id: record.embedding_config_id ?? undefined,
      chunk_size: record.chunk_size,
      chunk_overlap: record.chunk_overlap,
      status: (record.status === 'disabled' ? 'disabled' : 'active') as 'active' | 'disabled',
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: AiKnowledgeBaseCreatePayload & { status?: 'active' | 'disabled' };
    try {
      values = await form.validateFields();
    } catch {
      return; // 校验失败由 antd 展示字段错误
    }
    setSubmitting(true);
    try {
      if (editing) {
        // 更新不允许修改 code（后端 KnowledgeBaseUpdate 无该字段）
        const { code: _code, ...rest } = values;
        await knowledgeApi.updateKnowledgeBase(editing.id, rest);
        message.success('知识库更新成功');
      } else {
        const { status: _status, ...createPayload } = values;
        await knowledgeApi.createKnowledgeBase(createPayload);
        message.success('知识库创建成功');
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
      await knowledgeApi.deleteKnowledgeBase(id);
      message.success('删除成功（级联逻辑删除文档/切片）');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const openDetail = async (record: AiKnowledgeBaseRow) => {
    setDetail(record);
    setDetailOpen(true);
    try {
      const full = await knowledgeApi.getKnowledgeBase(record.id);
      setDetail(full);
    } catch {
      // 详情接口失败时保留列表行数据
    }
  };

  /* ---------- 表格列 ---------- */

  const embeddingName = (id?: number | null) => {
    if (!id) return '默认配置';
    const hit = embeddingConfigs.find((c) => c.id === id);
    return hit ? `${hit.name}（${hit.model_name} / ${hit.dim} 维）` : `#${id}`;
  };

  const columns: ColumnsType<AiKnowledgeBaseRow> = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    { title: '名称', dataIndex: 'name', width: 180, render: (v) => v || '-' },
    {
      title: '编码',
      dataIndex: 'code',
      width: 160,
      render: (v: string) => <TypographyCode text={v} />,
    },
    { title: '描述', dataIndex: 'description', width: 220, ellipsis: true, render: (v) => v || '-' },
    {
      title: 'Embedding 配置',
      dataIndex: 'embedding_config_id',
      width: 220,
      ellipsis: true,
      render: (v: number | null) => embeddingName(v),
    },
    { title: '切片大小', dataIndex: 'chunk_size', width: 100 },
    { title: '切片重叠', dataIndex: 'chunk_overlap', width: 100 },
    { title: '文档数', dataIndex: 'doc_count', width: 90 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v: string) => <StatusTag status={v} map={KB_STATUS_MAP} />,
    },
    { title: '创建时间', dataIndex: 'create_time', width: 180, render: (v) => formatDateTime(v) },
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
          <Button
            type="link"
            size="small"
            icon={<FileTextOutlined />}
            onClick={() => navigate(`/knowledge/documents?kb_id=${record.id}`)}
          >
            文档
          </Button>
          <Auth code="ai:knowledge:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ai:knowledge:delete">
            <Popconfirm
              title="确认删除该知识库？"
              description="将级联逻辑删除其全部文档与切片，向量数据同步清理"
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
      title="知识库管理"
      description="向量知识库（pgvector collection），配置 Embedding 模型与默认切片参数"
      extra={
        <Auth code="ai:knowledge:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增知识库
          </Button>
        </Auth>
      }
    >
      <SearchTable<AiKnowledgeBaseRow, { keyword?: string }>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[{ name: 'keyword', label: '关键字', placeholder: '名称 / 编码模糊搜索' }]}
      />

      {/* 详情抽屉 */}
      <Drawer title="知识库详情" width={520} open={detailOpen} onClose={() => setDetailOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="编码">{detail.code}</Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="Embedding 配置">{embeddingName(detail.embedding_config_id)}</Descriptions.Item>
            <Descriptions.Item label="切片大小 / 重叠">
              {detail.chunk_size} / {detail.chunk_overlap}
            </Descriptions.Item>
            <Descriptions.Item label="文档数">{detail.doc_count}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={KB_STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.create_time)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.update_time)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑知识库' : '新增知识库'}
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
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="name"
                label="名称"
                rules={[
                  { required: true, message: '请输入知识库名称' },
                  { max: 128, message: '名称不超过 128 个字符' },
                ]}
              >
                <Input placeholder="如 运维手册库" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="code"
                label="编码"
                rules={[
                  { required: true, message: '请输入编码' },
                  { pattern: CODE_PATTERN, message: '仅小写字母/数字/下划线' },
                  { min: 2, max: 64, message: '编码长度 2-64 个字符' },
                ]}
                extra={editing ? '编码创建后不可修改' : '全局唯一，作为向量 collection 标识'}
              >
                <Input placeholder="如 ops_manual" allowClear disabled={!!editing} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="description" label="描述" rules={[{ max: 512, message: '描述不超过 512 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
          <Form.Item
            name="embedding_config_id"
            label="Embedding 配置"
            extra="决定向量维度，须与向量列一致；留空使用默认配置"
          >
            <Select
              allowClear
              placeholder="默认 Embedding 配置"
              options={embeddingConfigs.map((c) => ({
                label: `${c.name}（${c.model_name} / ${c.dim} 维）`,
                value: c.id,
              }))}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="chunk_size"
                label="切片大小（字符）"
                rules={[
                  { required: true, message: '请输入切片大小' },
                  { type: 'number', min: 50, max: 4000, message: '范围 50-4000' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} min={50} max={4000} step={50} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="chunk_overlap"
                label="切片重叠（字符）"
                rules={[
                  { required: true, message: '请输入重叠大小' },
                  { type: 'number', min: 0, max: 1000, message: '范围 0-1000' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} min={0} max={1000} step={10} />
              </Form.Item>
            </Col>
          </Row>
          {editing && (
            <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
              <Radio.Group>
                <Radio value="active">启用</Radio>
                <Radio value="disabled">停用</Radio>
              </Radio.Group>
            </Form.Item>
          )}
        </Form>
      </Modal>
    </PageContainer>
  );
}

/** 编码等宽展示（局部小组件） */
function TypographyCode({ text }: { text: string }) {
  return text ? <Typography.Text code>{text}</Typography.Text> : '-';
}

/**
 * Embedding 配置管理（契约 §9 /ai/embedding**，Java 代理透传 ai-api，响应 snake_case）
 * 配置 CRUD + 单条/批量向量化测试（展示向量前 N 维）+ 维度校验结果
 * 注意：dim 必须与 ai_document_chunk.embedding 向量列维度一致（默认 768，04_ai.sql）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { ExperimentOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as aiApi from '@/api/ai';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type {
  AiEmbedResult,
  AiEmbeddingConfigCreatePayload,
  AiEmbeddingConfigRow,
  AiValidateResult,
} from '@/types/ai';

/** 启用状态映射（enabled：1 启用 0 停用） */
const ENABLED_MAP = { '1': ['启用', 'green'], '0': ['停用', 'red'] } as Record<string, [string, string]>;

/** 供应商选项（契约 §10 + README 偏差 4：local 为开发降级实现） */
const PROVIDER_OPTIONS = [
  { label: 'Ollama', value: 'ollama' },
  { label: 'OpenAI 兼容 API', value: 'openai_compatible' },
  { label: '本地哈希（降级）', value: 'local' },
];

/** 单条向量化预览结果行 */
interface PreviewRow {
  index: number;
  text: string;
  vector: number[];
}

export default function AiEmbeddingPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<AiEmbeddingConfigCreatePayload>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AiEmbeddingConfigRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<AiEmbeddingConfigRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  /* ---------- 向量化测试抽屉状态 ---------- */
  const [testOpen, setTestOpen] = useState(false);
  const [configs, setConfigs] = useState<AiEmbeddingConfigRow[]>([]);
  const [testConfigId, setTestConfigId] = useState<number | null>(null);
  const [testTexts, setTestTexts] = useState('');
  const [previewN, setPreviewN] = useState(8);
  const [embedding, setEmbedding] = useState(false);
  const [embedResult, setEmbedResult] = useState<AiEmbedResult | null>(null);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [validating, setValidating] = useState(false);
  const [validateResult, setValidateResult] = useState<AiValidateResult | null>(null);
  const [embedError, setEmbedError] = useState<string | null>(null);

  const fetcher = useCallback((q: PageParams<{ keyword?: string }>) => aiApi.listEmbeddingConfigs(q), []);

  /* ---------- CRUD ---------- */

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ provider: 'ollama', dim: 768, version: 'v1', batch_size: 16, enabled: 1, is_default: 0 });
    setModalOpen(true);
  };

  const openEdit = (record: AiEmbeddingConfigRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      provider: record.provider,
      model_name: record.model_name,
      dim: record.dim,
      version: record.version,
      base_url: record.base_url,
      api_key_env: record.api_key_env,
      batch_size: record.batch_size,
      enabled: record.enabled,
      is_default: record.is_default,
      remark: record.remark,
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: AiEmbeddingConfigCreatePayload;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await aiApi.updateEmbeddingConfig(editing.id, values);
        message.success('Embedding 配置更新成功（更换模型/维度需重建向量库）');
      } else {
        await aiApi.createEmbeddingConfig(values);
        message.success('Embedding 配置创建成功');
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
      await aiApi.deleteEmbeddingConfig(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const openDetail = (record: AiEmbeddingConfigRow) => {
    setDetail(record);
    setDetailOpen(true);
    aiApi
      .getEmbeddingConfig(record.id)
      .then(setDetail)
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  /* ---------- 向量化测试 ---------- */

  /** 打开测试抽屉时加载配置列表供选择 */
  useEffect(() => {
    if (!testOpen) return;
    aiApi
      .listEmbeddingConfigs({ page: 1, size: 100 })
      .then((res) => {
        const records = res?.records ?? [];
        setConfigs(records);
        if (testConfigId === null) {
          const def = records.find((c) => c.is_default === 1) ?? records[0];
          if (def) setTestConfigId(def.id);
        }
      })
      .catch(() => setConfigs([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testOpen]);

  const openTest = () => {
    setEmbedResult(null);
    setPreviewRows([]);
    setValidateResult(null);
    setEmbedError(null);
    setTestOpen(true);
  };

  /** 执行向量化：每行一条文本（批量），单行即单条测试 */
  const handleEmbed = async () => {
    const texts = testTexts
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean);
    if (texts.length === 0) {
      message.warning('请输入待向量化文本（每行一条，最多 256 条）');
      return;
    }
    if (texts.length > 256) {
      message.warning('单次最多 256 条文本（ai-api EmbedRequest 上限）');
      return;
    }
    setEmbedding(true);
    setEmbedError(null);
    setEmbedResult(null);
    setValidateResult(null);
    try {
      const res = await aiApi.embedTexts({ texts, config_id: testConfigId });
      setEmbedResult(res);
      setPreviewRows(
        (res?.vectors ?? []).map((v, i) => ({ index: i, text: texts[i] ?? '', vector: v })),
      );
      // 自动对首条向量执行维度校验
      if (res?.vectors?.[0]) {
        setValidating(true);
        try {
          const vr = await aiApi.validateVector({ vector: res.vectors[0], config_id: testConfigId });
          setValidateResult(vr);
        } catch {
          // 校验失败不阻断向量化结果展示
        } finally {
          setValidating(false);
        }
      }
    } catch (e) {
      setEmbedError(e instanceof Error ? e.message : '向量化失败');
      setPreviewRows([]);
    } finally {
      setEmbedding(false);
    }
  };

  const previewCols: ColumnsType<PreviewRow> = [
    { title: '#', dataIndex: 'index', width: 50, render: (v: number) => v + 1 },
    { title: '文本', dataIndex: 'text', width: 200, ellipsis: true },
    {
      title: `向量前 ${previewN} 维`,
      dataIndex: 'vector',
      render: (v: number[], r) => (
        <Typography.Text code style={{ fontSize: 12 }}>
          [{v.slice(0, previewN).map((x) => x.toFixed(4)).join(', ')}
          {v.length > previewN ? `, ... 共 ${v.length} 维` : ']'}
        </Typography.Text>
      ),
    },
    {
      title: '维度',
      key: 'dim',
      width: 80,
      render: (_, r) => (
        <Tag color={embedResult && r.vector.length === embedResult.dim ? 'green' : 'red'}>{r.vector.length}</Tag>
      ),
    },
  ];

  /* ---------- 表格列 ---------- */

  const columnsDef: ColumnsType<AiEmbeddingConfigRow> = [
    { title: '名称', dataIndex: 'name', width: 160 },
    {
      title: '供应商',
      dataIndex: 'provider',
      width: 150,
      render: (v: string) => <Tag color={v === 'local' ? 'orange' : 'blue'}>{v}</Tag>,
    },
    { title: '模型', dataIndex: 'model_name', width: 180, render: (v) => v || '-' },
    {
      title: '维度',
      dataIndex: 'dim',
      width: 90,
      render: (v: number) => <Tag color={v === 768 ? 'green' : 'gold'}>{v}</Tag>,
    },
    { title: '版本', dataIndex: 'version', width: 90 },
    { title: '批大小', dataIndex: 'batch_size', width: 90 },
    {
      title: '默认',
      dataIndex: 'is_default',
      width: 80,
      render: (v: number) => (v === 1 ? <Tag color="gold">默认</Tag> : '-'),
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 90,
      render: (v: number) => <StatusTag status={v} map={ENABLED_MAP} />,
    },
    { title: '创建时间', dataIndex: 'create_time', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 220,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Auth code="ai:embedding:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ai:embedding:delete">
            <Popconfirm
              title="确认删除该 Embedding 配置？"
              description="引用该配置的知识库需重建向量"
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
      title="Embedding"
      description="向量模型配置与版本管理；维度须与向量列（默认 768）一致，更换模型需重建索引"
      extra={
        <Space>
          <Auth code="ai:embedding:list">
            <Button icon={<ExperimentOutlined />} onClick={openTest}>
              向量化测试
            </Button>
          </Auth>
          <Auth code="ai:embedding:create">
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新增配置
            </Button>
          </Auth>
        </Space>
      }
    >
      <SearchTable<AiEmbeddingConfigRow, { keyword?: string }>
        columns={columnsDef}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[{ name: 'keyword', label: '关键字', placeholder: '名称 / 模型名模糊搜索' }]}
      />

      {/* 详情抽屉 */}
      <Drawer title="Embedding 配置详情" width={520} open={detailOpen} onClose={() => setDetailOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="供应商">{detail.provider}</Descriptions.Item>
            <Descriptions.Item label="模型">{detail.model_name}</Descriptions.Item>
            <Descriptions.Item label="维度">{detail.dim}</Descriptions.Item>
            <Descriptions.Item label="版本">{detail.version}</Descriptions.Item>
            <Descriptions.Item label="服务地址">{detail.base_url || '-'}</Descriptions.Item>
            <Descriptions.Item label="API Key 环境变量">{detail.api_key_env || '-'}</Descriptions.Item>
            <Descriptions.Item label="批大小">{detail.batch_size}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.enabled} map={ENABLED_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="默认配置">{detail.is_default === 1 ? '是' : '否'}</Descriptions.Item>
            <Descriptions.Item label="备注">{detail.remark || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.create_time)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.update_time)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 向量化测试抽屉 */}
      <Drawer title="向量化测试" width={860} open={testOpen} onClose={() => setTestOpen(false)}>
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Row gutter={12} align="middle">
            <Col span={10}>
              <Typography.Text>Embedding 配置</Typography.Text>
              <Select
                style={{ width: '100%', marginTop: 4 }}
                placeholder="默认使用 is_default 配置"
                value={testConfigId ?? undefined}
                onChange={setTestConfigId}
                allowClear
                options={configs.map((c) => ({
                  label: `${c.name}（${c.model_name} / ${c.dim}维 / ${c.provider}）`,
                  value: c.id,
                }))}
              />
            </Col>
            <Col span={6}>
              <Typography.Text>预览维度数 N</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 4 }}
                min={1}
                max={64}
                value={previewN}
                onChange={(v) => setPreviewN(v ?? 8)}
              />
            </Col>
            <Col span={8} style={{ paddingTop: 22 }}>
              <Button type="primary" loading={embedding} onClick={() => void handleEmbed()}>
                执行向量化
              </Button>
            </Col>
          </Row>
          <Input.TextArea
            rows={5}
            value={testTexts}
            onChange={(e) => setTestTexts(e.target.value)}
            placeholder={'每行一条文本（单行即单条测试），例如：\n电商订单业务口径说明\n退货流程与时效要求'}
          />

          {embedError && (
            <Alert
              type="error"
              showIcon
              message="向量化失败"
              description={embedError}
              action={
                <Button size="small" onClick={() => void handleEmbed()}>
                  重试
                </Button>
              }
            />
          )}

          {embedResult && (
            <Alert
              type="success"
              showIcon
              message={`模型 ${embedResult.model}（${embedResult.provider} / ${embedResult.version}）向量化 ${embedResult.count} 条，输出维度 ${embedResult.dim}，耗时 ${embedResult.latency_ms}ms`}
            />
          )}

          {validating && <Typography.Text type="secondary">维度校验中...</Typography.Text>}
          {validateResult && (
            <Alert
              type={validateResult.valid ? 'success' : 'error'}
              showIcon
              message={
                validateResult.valid
                  ? `维度校验通过：实际 ${validateResult.actual_dim} = 期望 ${validateResult.expected_dim}（${validateResult.model}）`
                  : `维度校验失败：实际 ${validateResult.actual_dim} ≠ 期望 ${validateResult.expected_dim}，该向量不可入库`
              }
            />
          )}

          {previewRows.length === 0 && !embedding && !embedError && (
            <Empty description="输入文本后执行向量化，此处展示各条向量前 N 维" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          )}
          {previewRows.length > 0 && (
            <Table<PreviewRow>
              rowKey="index"
              size="small"
              columns={previewCols}
              dataSource={previewRows}
              loading={embedding}
              pagination={false}
              scroll={{ y: 360 }}
            />
          )}
        </Space>
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑 Embedding 配置' : '新增 Embedding 配置'}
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
                label="配置名称"
                rules={[
                  { required: true, message: '请输入配置名称' },
                  { max: 128, message: '名称不超过 128 个字符' },
                ]}
              >
                <Input placeholder="如 ollama-embedding" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="provider" label="供应商" rules={[{ required: true, message: '请选择供应商' }]}>
                <Select options={PROVIDER_OPTIONS} placeholder="请选择" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="model_name"
                label="模型名称"
                rules={[
                  { required: true, message: '请输入模型名称' },
                  { max: 128, message: '模型名不超过 128 个字符' },
                ]}
              >
                <Input placeholder="如 nomic-embed-text" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="dim"
                label="向量维度"
                rules={[
                  { required: true, message: '请输入维度' },
                  { type: 'number', min: 1, max: 8192, message: '范围 1-8192' },
                ]}
                extra="须与向量列维度一致（默认 768），不一致将导致入库失败"
              >
                <InputNumber style={{ width: '100%' }} min={1} max={8192} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="version" label="版本号" rules={[{ max: 32, message: '版本号不超过 32 个字符' }]}>
                <Input placeholder="v1" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="batch_size"
                label="批大小"
                rules={[
                  { required: true, message: '请输入批大小' },
                  { type: 'number', min: 1, max: 256, message: '范围 1-256' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} min={1} max={256} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="base_url" label="服务地址" rules={[{ max: 512, message: '地址不超过 512 个字符' }]}>
            <Input placeholder="http://ollama:11434" allowClear />
          </Form.Item>
          <Form.Item
            name="api_key_env"
            label="API Key 环境变量名"
            rules={[{ max: 128, message: '变量名不超过 128 个字符' }]}
            extra="仅存环境变量名，禁止录入真实密钥"
          >
            <Input allowClear />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="enabled" label="启用状态" rules={[{ required: true, message: '请选择状态' }]}>
                <Radio.Group>
                  <Radio value={1}>启用</Radio>
                  <Radio value={0}>停用</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="is_default" label="设为默认" rules={[{ required: true, message: '请选择' }]}>
                <Radio.Group>
                  <Radio value={1}>是</Radio>
                  <Radio value={0}>否</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="remark" label="备注" rules={[{ max: 512, message: '备注不超过 512 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

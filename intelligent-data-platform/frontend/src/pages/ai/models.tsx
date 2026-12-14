/**
 * LLM 模型配置管理（契约 §9 /ai/models**，Java 代理透传 ai-api，响应 snake_case）
 * CRUD + 连通测试（延迟反馈）+ 直连对话调试抽屉（多轮）+ 按钮级权限
 * 密钥安全：只提交环境变量名 api_key_env，禁止录入真实密钥（契约 §4 / 04_ai.sql 注释）
 */
import { useCallback, useRef, useState } from 'react';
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
  Tag,
  Typography,
  message,
} from 'antd';
import { MessageOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons';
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
  AiChatMessageIn,
  AiModelConfigCreatePayload,
  AiModelConfigRow,
} from '@/types/ai';
import Markdown from './markdown';

/** 启用状态映射（ai_model_config.enabled：1 启用 0 停用） */
const ENABLED_MAP = { '1': ['启用', 'green'], '0': ['停用', 'red'] } as Record<string, [string, string]>;

/** 供应商选项（契约 §10：ollama | openai_compatible） */
const PROVIDER_OPTIONS = [
  { label: 'Ollama', value: 'ollama' },
  { label: 'OpenAI 兼容 API', value: 'openai_compatible' },
];

/** 供应商展示色 */
const PROVIDER_COLOR: Record<string, string> = {
  ollama: 'blue',
  openai_compatible: 'purple',
};

export default function AiModelsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<AiModelConfigCreatePayload>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AiModelConfigRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<AiModelConfigRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);

  /* ---------- 对话调试抽屉状态 ---------- */
  const [chatTarget, setChatTarget] = useState<AiModelConfigRow | null>(null);
  const [chatMessages, setChatMessages] = useState<AiChatMessageIn[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatMeta, setChatMeta] = useState<{ tokens: number; latencyMs: number } | null>(null);

  const fetcher = useCallback((q: PageParams<{ keyword?: string }>) => aiApi.listAiModels(q), []);

  /* ---------- CRUD ---------- */

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({
      provider: 'ollama',
      temperature: 0.7,
      max_tokens: 2048,
      timeout_seconds: 120,
      enabled: 1,
      is_default: 0,
    });
    setModalOpen(true);
  };

  const openEdit = (record: AiModelConfigRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      provider: record.provider,
      model_name: record.model_name,
      base_url: record.base_url,
      api_key_env: record.api_key_env,
      temperature: record.temperature,
      max_tokens: record.max_tokens,
      timeout_seconds: record.timeout_seconds,
      enabled: record.enabled,
      is_default: record.is_default,
      remark: record.remark,
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: AiModelConfigCreatePayload;
    try {
      values = await form.validateFields();
    } catch {
      return; // 校验失败由 antd 展示字段错误
    }
    setSubmitting(true);
    try {
      if (editing) {
        await aiApi.updateAiModel(editing.id, values);
        message.success('模型配置更新成功');
      } else {
        await aiApi.createAiModel(values);
        message.success('模型配置创建成功');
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
      await aiApi.deleteAiModel(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 连通性测试：不可达时后端返回 50300，拦截器提示；成功展示延迟 */
  const handleTest = async (record: AiModelConfigRow) => {
    setTestingId(record.id);
    try {
      const res = await aiApi.testAiModel(record.id);
      if (res?.healthy) {
        message.success(`「${record.name}」连通正常（${res.provider} / ${res.model}，延迟 ${res.latency_ms}ms）`);
      } else {
        message.error(`「${record.name}」不可达`);
      }
    } catch {
      // 拦截器已提示（50300 服务未连接）
    } finally {
      setTestingId(null);
    }
  };

  const openDetail = async (record: AiModelConfigRow) => {
    setDetail(record);
    setDetailOpen(true);
    try {
      const full = await aiApi.getAiModel(record.id);
      setDetail(full);
    } catch {
      // 详情接口失败时保留列表行数据
    }
  };

  /* ---------- 对话调试 ---------- */

  const openChat = (record: AiModelConfigRow) => {
    setChatTarget(record);
    setChatMessages([]);
    setChatInput('');
    setChatMeta(null);
  };

  const handleChatSend = async () => {
    if (!chatTarget) return;
    const content = chatInput.trim();
    if (!content) {
      message.warning('请输入对话内容');
      return;
    }
    const next: AiChatMessageIn[] = [...chatMessages, { role: 'user', content }];
    setChatMessages(next);
    setChatInput('');
    setChatSending(true);
    try {
      const res = await aiApi.chatAiModel(chatTarget.id, { messages: next.slice(-20) });
      setChatMessages([...next, { role: 'assistant', content: res.content }]);
      setChatMeta({ tokens: res.total_tokens, latencyMs: res.latency_ms });
    } catch {
      // 拦截器已提示；移除本轮用户消息便于重试
      setChatMessages(chatMessages);
    } finally {
      setChatSending(false);
    }
  };

  /* ---------- 表格列 ---------- */

  const columnsDef: ColumnsType<AiModelConfigRow> = [
    { title: '名称', dataIndex: 'name', width: 160 },
    {
      title: '供应商',
      dataIndex: 'provider',
      width: 140,
      render: (v: string) => <Tag color={PROVIDER_COLOR[v] ?? 'default'}>{v}</Tag>,
    },
    { title: '模型', dataIndex: 'model_name', width: 180, render: (v) => v || '-' },
    { title: '服务地址', dataIndex: 'base_url', width: 220, ellipsis: true, render: (v) => v || '-' },
    { title: '温度', dataIndex: 'temperature', width: 80 },
    { title: 'Max Tokens', dataIndex: 'max_tokens', width: 110 },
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
      width: 300,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => void openDetail(record)}>
            详情
          </Button>
          <Auth code="ai:model:test">
            <Button type="link" size="small" loading={testingId === record.id} onClick={() => void handleTest(record)}>
              连通测试
            </Button>
          </Auth>
          <Button type="link" size="small" icon={<MessageOutlined />} onClick={() => openChat(record)}>
            对话
          </Button>
          <Auth code="ai:model:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ai:model:delete">
            <Popconfirm
              title="确认删除该模型配置？"
              description="删除后关联 Agent/会话将回退默认模型"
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
      title="模型管理"
      description="LLM 供应商配置（ollama / openai_compatible），密钥仅存环境变量名"
      extra={
        <Auth code="ai:model:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增模型配置
          </Button>
        </Auth>
      }
    >
      <SearchTable<AiModelConfigRow, { keyword?: string }>
        columns={columnsDef}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[{ name: 'keyword', label: '关键字', placeholder: '名称 / 模型名模糊搜索' }]}
      />

      {/* 详情抽屉 */}
      <Drawer title="模型配置详情" width={520} open={detailOpen} onClose={() => setDetailOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="供应商">
              <Tag color={PROVIDER_COLOR[detail.provider] ?? 'default'}>{detail.provider}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="模型">{detail.model_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="服务地址">{detail.base_url || '-'}</Descriptions.Item>
            <Descriptions.Item label="API Key 环境变量">{detail.api_key_env || '-'}</Descriptions.Item>
            <Descriptions.Item label="温度">{detail.temperature}</Descriptions.Item>
            <Descriptions.Item label="Max Tokens">{detail.max_tokens}</Descriptions.Item>
            <Descriptions.Item label="超时（秒）">{detail.timeout_seconds}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.enabled} map={ENABLED_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="默认模型">{detail.is_default === 1 ? '是' : '否'}</Descriptions.Item>
            <Descriptions.Item label="备注">{detail.remark || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.create_time)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.update_time)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 对话调试抽屉 */}
      <Drawer
        title={
          <Space>
            <MessageOutlined />
            <span>对话调试{chatTarget ? ` - ${chatTarget.name}（${chatTarget.model_name}）` : ''}</span>
          </Space>
        }
        width={640}
        open={!!chatTarget}
        onClose={() => setChatTarget(null)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <div style={{ flex: 1, overflow: 'auto', paddingBottom: 12 }}>
            {chatMessages.length === 0 && !chatSending && (
              <Empty description="发送消息开始调试该模型（多轮上下文自动携带最近 20 条）" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
            {chatMessages.map((m, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start',
                  marginBottom: 10,
                }}
              >
                <div
                  style={{
                    maxWidth: '85%',
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: m.role === 'user' ? 'rgba(22,119,255,0.12)' : 'rgba(150,150,150,0.12)',
                  }}
                >
                  {m.role === 'user' ? (
                    <Typography.Text>{m.content}</Typography.Text>
                  ) : (
                    <Markdown content={m.content} />
                  )}
                </div>
              </div>
            ))}
            {chatSending && (
              <Typography.Text type="secondary">
                <SendOutlined spin /> 模型生成中...
              </Typography.Text>
            )}
          </div>
          {chatMeta && (
            <Alert
              type="success"
              showIcon
              style={{ marginBottom: 8 }}
              message={`本轮消耗 ${chatMeta.tokens} tokens，耗时 ${chatMeta.latencyMs}ms`}
            />
          )}
          <Space.Compact style={{ width: '100%' }}>
            <Input.TextArea
              rows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="输入调试消息，Enter 换行"
              maxLength={32000}
            />
            <Button type="primary" icon={<SendOutlined />} loading={chatSending} onClick={() => void handleChatSend()}>
              发送
            </Button>
          </Space.Compact>
        </div>
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑模型配置' : '新增模型配置'}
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
                <Input placeholder="如 ollama-default" allowClear />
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
                <Input placeholder="如 qwen2.5:7b" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="base_url"
                label="服务地址"
                rules={[{ max: 512, message: '地址不超过 512 个字符' }]}
                extra="ollama 默认 http://ollama:11434；留空使用环境兜底配置"
              >
                <Input placeholder="http://ollama:11434" allowClear />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="api_key_env"
            label="API Key 环境变量名"
            rules={[{ max: 128, message: '变量名不超过 128 个字符' }]}
            extra="仅存环境变量名（如 OPENAI_COMPATIBLE_API_KEY），禁止录入真实密钥"
          >
            <Input placeholder="openai_compatible 供应商必填" allowClear />
          </Form.Item>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item
                name="temperature"
                label="采样温度"
                rules={[
                  { required: true, message: '请输入温度' },
                  { type: 'number', min: 0, max: 2, message: '温度范围 0-2' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} min={0} max={2} step={0.05} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="max_tokens"
                label="最大生成 Tokens"
                rules={[
                  { required: true, message: '请输入上限' },
                  { type: 'number', min: 1, max: 128000, message: '范围 1-128000' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} min={1} max={128000} step={256} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="timeout_seconds"
                label="超时（秒）"
                rules={[
                  { required: true, message: '请输入超时' },
                  { type: 'number', min: 1, max: 600, message: '范围 1-600' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} min={1} max={600} />
              </Form.Item>
            </Col>
          </Row>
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
              <Form.Item name="is_default" label="设为默认模型" rules={[{ required: true, message: '请选择' }]}>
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

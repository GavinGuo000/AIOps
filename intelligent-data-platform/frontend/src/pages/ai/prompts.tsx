/**
 * Prompt 模板管理（契约 §9 /ai/prompts**，Java 代理透传 ai-api，响应 snake_case）
 * 数据库模板 CRUD + 版本管理（content 变更自动升版）+ 内置模板对照视图。
 * 场景枚举（04_ai.sql）：rag | sql | report | ask_data | rewrite | rerank。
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
  List,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as aiApi from '@/api/ai';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { AiPromptCreatePayload, AiPromptRow, AiPromptTemplate } from '@/types/ai';

/** 启用状态映射 */
const ENABLED_MAP = { '1': ['启用', 'green'], '0': ['停用', 'red'] } as Record<string, [string, string]>;

/** 场景选项（与 ai_prompt.scene 注释对齐） */
const SCENE_OPTIONS = [
  { label: 'RAG 回答', value: 'rag' },
  { label: 'SQL 生成', value: 'sql' },
  { label: '报告生成', value: 'report' },
  { label: '问数分析', value: 'ask_data' },
  { label: 'Query 改写', value: 'rewrite' },
  { label: 'Rerank 打分', value: 'rerank' },
];

export default function AiPromptsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<AiPromptCreatePayload>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AiPromptRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState<AiPromptRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  /* ---------- 内置模板 Tab ---------- */
  const [templates, setTemplates] = useState<AiPromptTemplate[]>([]);
  const [tplLoading, setTplLoading] = useState(true);
  const [tplError, setTplError] = useState<string | null>(null);

  const loadTemplates = useCallback(() => {
    setTplLoading(true);
    setTplError(null);
    aiApi
      .listPromptTemplates()
      .then(setTemplates)
      .catch((e) => setTplError(e instanceof Error ? e.message : '内置模板加载失败'))
      .finally(() => setTplLoading(false));
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const fetcher = useCallback((q: PageParams<{ scene?: string }>) => aiApi.listPrompts(q), []);

  /* ---------- CRUD ---------- */

  const openCreate = (prefill?: Partial<AiPromptCreatePayload>) => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({
      scene: 'rag',
      version: 1,
      enabled: 1,
      variables: [],
      ...prefill,
    });
    setModalOpen(true);
  };

  const openEdit = (record: AiPromptRow) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      scene: record.scene,
      content: record.content,
      variables: record.variables ?? [],
      version: record.version,
      enabled: record.enabled,
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: AiPromptCreatePayload;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        const res = await aiApi.updatePrompt(editing.id, values);
        message.success(
          res.version > editing.version
            ? `更新成功，内容变更已自动升版至 v${res.version}`
            : '更新成功',
        );
      } else {
        await aiApi.createPrompt(values);
        message.success('模板创建成功');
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
      await aiApi.deletePrompt(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const openDetail = (record: AiPromptRow) => {
    setDetail(record);
    setDetailOpen(true);
    aiApi
      .getPrompt(record.id)
      .then(setDetail)
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  /* ---------- 数据库模板表格列 ---------- */

  const columnsDef: ColumnsType<AiPromptRow> = [
    { title: '名称', dataIndex: 'name', width: 180 },
    {
      title: '编码',
      dataIndex: 'code',
      width: 160,
      render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
    },
    {
      title: '场景',
      dataIndex: 'scene',
      width: 110,
      render: (v: string) => (
        <Tag color="blue">{SCENE_OPTIONS.find((s) => s.value === v)?.label ?? v}</Tag>
      ),
    },
    { title: '内容摘要', dataIndex: 'content', ellipsis: true, width: 260 },
    {
      title: '变量',
      dataIndex: 'variables',
      width: 200,
      render: (v: string[]) => (v ?? []).map((x) => <Tag key={x}>{x}</Tag>),
    },
    {
      title: '版本',
      dataIndex: 'version',
      width: 80,
      render: (v: number) => <Tag color="gold">v{v}</Tag>,
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 90,
      render: (v: number) => <StatusTag status={v} map={ENABLED_MAP} />,
    },
    { title: '更新时间', dataIndex: 'update_time', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 200,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Auth code="ai:prompt:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="ai:prompt:delete">
            <Popconfirm
              title="确认删除该模板？"
              description="删除后对应场景回退内置模板"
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

  /* ---------- 内置模板 Tab ---------- */

  const builtinTab = (
    <div>
      {tplLoading && <Spin style={{ display: 'block', margin: '32px auto' }} />}
      {!tplLoading && tplError && (
        <Alert
          type="error"
          showIcon
          message="内置模板加载失败"
          description={tplError}
          action={
            <Button size="small" onClick={loadTemplates}>
              重试
            </Button>
          }
        />
      )}
      {!tplLoading && !tplError && templates.length === 0 && (
        <Empty description="暂无内置模板" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      )}
      {!tplLoading && !tplError && (
        <List
          dataSource={templates}
          renderItem={(t) => (
            <List.Item
              key={t.code}
              actions={
                t.source === 'builtin'
                  ? [
                      <Auth key="fork" code="ai:prompt:create">
                        <Button
                          type="link"
                          size="small"
                          icon={<PlusOutlined />}
                          onClick={() =>
                            openCreate({
                              name: `${t.code} 自定义`,
                              code: t.code,
                              content: t.content,
                              variables: t.variables,
                            })
                          }
                        >
                          另存为模板
                        </Button>
                      </Auth>,
                    ]
                  : [<Tag key="ov" color="green">已被数据库模板覆盖</Tag>]
              }
            >
              <List.Item.Meta
                title={
                  <Space>
                    <Typography.Text code>{t.code}</Typography.Text>
                    <Tag color={t.source === 'builtin' ? 'default' : 'green'}>
                      {t.source === 'builtin' ? '内置' : '自定义'}
                    </Tag>
                    {(t.variables ?? []).map((v) => (
                      <Tag key={v}>{v}</Tag>
                    ))}
                  </Space>
                }
                description={
                  <Typography.Paragraph ellipsis={{ rows: 2 }} style={{ marginBottom: 0, fontSize: 12 }}>
                    {t.content}
                  </Typography.Paragraph>
                }
              />
            </List.Item>
          )}
        />
      )}
    </div>
  );

  return (
    <PageContainer
      title="Prompt 管理"
      description="提示词模板与版本管理；占位符形如 {question}，content 变更自动升版"
    >
      <Tabs
        items={[
          {
            key: 'db',
            label: '数据库模板',
            children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
                  <Auth code="ai:prompt:create">
                    <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate()}>
                      新增模板
                    </Button>
                  </Auth>
                </div>
                <SearchTable<AiPromptRow, { scene?: string }>
                  columns={columnsDef}
                  fetcher={fetcher}
                  actionRef={actionRef}
                  searchItems={[{ name: 'scene', label: '场景', type: 'select', options: SCENE_OPTIONS }]}
                />
              </>
            ),
          },
          { key: 'builtin', label: '内置模板', children: builtinTab },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="模板详情" width={640} open={detailOpen} onClose={() => setDetailOpen(false)}>
        {detail && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Descriptions bordered column={1} size="small">
              <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
              <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
              <Descriptions.Item label="编码">
                <Typography.Text code>{detail.code}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="场景">{detail.scene}</Descriptions.Item>
              <Descriptions.Item label="版本">
                <Tag color="gold">v{detail.version}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="变量">
                {(detail.variables ?? []).map((v) => (
                  <Tag key={v}>{v}</Tag>
                ))}
              </Descriptions.Item>
              <Descriptions.Item label="状态">
                <StatusTag status={detail.enabled} map={ENABLED_MAP} />
              </Descriptions.Item>
              <Descriptions.Item label="创建时间">{formatDateTime(detail.create_time)}</Descriptions.Item>
              <Descriptions.Item label="更新时间">{formatDateTime(detail.update_time)}</Descriptions.Item>
            </Descriptions>
            <Typography.Text strong>模板内容</Typography.Text>
            <pre
              style={{
                background: 'rgba(150,150,150,0.12)',
                padding: 12,
                borderRadius: 6,
                whiteSpace: 'pre-wrap',
                fontSize: 13,
              }}
            >
              {detail.content}
            </pre>
          </Space>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? `编辑模板（当前 v${editing.version}）` : '新增模板'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={720}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="name"
                label="模板名称"
                rules={[
                  { required: true, message: '请输入模板名称' },
                  { max: 128, message: '名称不超过 128 个字符' },
                ]}
              >
                <Input placeholder="如 RAG 回答模板" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="code"
                label="模板编码"
                rules={
                  editing
                    ? []
                    : [
                        { required: true, message: '请输入模板编码' },
                        { pattern: /^[a-z0-9_]+$/, message: '仅允许小写字母、数字、下划线' },
                        { max: 64, message: '编码不超过 64 个字符' },
                      ]
                }
                extra={editing ? '编码唯一且创建后不可修改' : '唯一，如 rag_answer'}
              >
                <Input placeholder="rag_answer" disabled={!!editing} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="scene" label="场景" rules={[{ required: true, message: '请选择场景' }]}>
                <Select options={SCENE_OPTIONS} placeholder="请选择" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="version"
                label="版本号"
                rules={[{ type: 'number', min: 1, message: '版本号为正整数' }]}
                extra="content 变更时自动 +1"
              >
                <InputNumber style={{ width: '100%' }} min={1} disabled={!!editing} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="enabled" label="启用状态" rules={[{ required: true, message: '请选择' }]}>
                <Radio.Group>
                  <Radio value={1}>启用</Radio>
                  <Radio value={0}>停用</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="variables"
            label="模板变量"
            extra="留空时后端自动从 content 占位符解析"
          >
            <Select mode="tags" placeholder="如 question、context，回车添加" open={false} tokenSeparators={[',', ' ']} />
          </Form.Item>
          <Form.Item
            name="content"
            label="模板内容"
            rules={[{ required: true, message: '请输入模板内容' }]}
            extra="占位符形如 {question}"
          >
            <Input.TextArea rows={10} placeholder="你是企业知识库问答助手……上下文：{context}　问题：{question}" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

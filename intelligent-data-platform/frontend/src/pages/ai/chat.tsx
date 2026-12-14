/**
 * 智能问答（契约 §9 /ai/chat**，Java 代理透传 ai-api，响应 snake_case）
 * 左侧会话列表（仅本人，分页）+ 右侧消息流（多轮，服务端按会话维护上下文）
 * + 发送消息（Agent→RAG→直连三分支由服务端路由）+ assistant 消息反馈（赞/踩）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Empty,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DeleteOutlined,
  DislikeOutlined,
  DislikeTwoTone,
  EditOutlined,
  LikeOutlined,
  LikeTwoTone,
  PlusOutlined,
  SendOutlined,
} from '@ant-design/icons';
import PageContainer from '@/components/PageContainer';
import Auth from '@/components/Auth';
import * as aiApi from '@/api/ai';
import { formatDateTime } from '@/utils/format';
import type {
  AiAgentRow,
  AiChatMessageRow,
  AiChatSessionCreatePayload,
  AiChatSessionRow,
  AiKnowledgeBaseRow,
  AiModelConfigRow,
} from '@/types/ai';
import Markdown from './markdown';

/** 消息分页大小（首屏加载最近 N 条） */
const MESSAGE_PAGE_SIZE = 100;

/** 反馈状态（前端本地记录，服务端落执行日志） */
type FeedbackScore = 1 | -1;

export default function AiChatPage() {
  /* ---------- 会话列表 ---------- */
  const [sessions, setSessions] = useState<AiChatSessionRow[]>([]);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<AiChatSessionRow | null>(null);

  /* ---------- 消息流 ---------- */
  const [messages, setMessages] = useState<AiChatMessageRow[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  // 本地反馈状态：messageId → score
  const [feedbacks, setFeedbacks] = useState<Record<number, FeedbackScore>>({});
  const listEndRef = useRef<HTMLDivElement>(null);

  /* ---------- 会话创建/重命名 ---------- */
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm] = Form.useForm<AiChatSessionCreatePayload>();
  const [renameTarget, setRenameTarget] = useState<AiChatSessionRow | null>(null);
  const [renameValue, setRenameValue] = useState('');

  /* ---------- 绑定选项（Agent/知识库/模型） ---------- */
  const [agents, setAgents] = useState<AiAgentRow[]>([]);
  const [kbs, setKbs] = useState<AiKnowledgeBaseRow[]>([]);
  const [models, setModels] = useState<AiModelConfigRow[]>([]);

  const loadSessions = useCallback(async (page: number, keepActive = true) => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await aiApi.listChatSessions({ page, size: 20 });
      const records = res?.records ?? [];
      setSessions(records);
      setSessionTotal(res?.total ?? 0);
      setSessionPage(page);
      // 首次加载或当前选中失效时自动选中第一条
      setActiveSession((cur) => {
        if (keepActive && cur && records.some((s) => s.id === cur.id)) return cur;
        return records[0] ?? null;
      });
    } catch (e) {
      setSessionsError(e instanceof Error ? e.message : '会话列表加载失败');
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions(1, false);
  }, [loadSessions]);

  // 会话创建表单的候选项（Agent 列表来自 /ai/agents）
  useEffect(() => {
    aiApi
      .listAiModels({ page: 1, size: 100 })
      .then((res) => setModels((res?.records ?? []).filter((m) => m.enabled === 1)))
      .catch(() => setModels([]));
    import('@/api/knowledge')
      .then((m) => m.listKnowledgeBases({ page: 1, size: 100 }))
      .then((res) => setKbs(res?.records ?? []))
      .catch(() => setKbs([]));
    import('@/api/agent')
      .then((m) => m.listAgents())
      .then((list) => setAgents(list ?? []))
      .catch(() => setAgents([]));
  }, []);

  const loadMessages = useCallback(async (sessionId: number) => {
    setMsgLoading(true);
    setMsgError(null);
    try {
      const res = await aiApi.listChatMessages(sessionId, { page: 1, size: MESSAGE_PAGE_SIZE });
      setMessages(res?.records ?? []);
      // 滚动到底部
      setTimeout(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    } catch (e) {
      setMsgError(e instanceof Error ? e.message : '消息加载失败');
      setMessages([]);
    } finally {
      setMsgLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSession) {
      void loadMessages(activeSession.id);
    } else {
      setMessages([]);
    }
  }, [activeSession, loadMessages]);

  /* ---------- 会话操作 ---------- */

  const handleCreate = async () => {
    let values: AiChatSessionCreatePayload;
    try {
      values = await createForm.validateFields();
    } catch {
      return;
    }
    try {
      const created = await aiApi.createChatSession(values);
      message.success('会话已创建');
      setCreateOpen(false);
      createForm.resetFields();
      await loadSessions(1, true);
      setActiveSession(created);
    } catch {
      // 拦截器已提示
    }
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const title = renameValue.trim();
    if (!title) {
      message.warning('请输入会话标题');
      return;
    }
    try {
      await aiApi.updateChatSession(renameTarget.id, { title });
      message.success('标题已更新');
      setRenameTarget(null);
      void loadSessions(sessionPage);
      setActiveSession((cur) => (cur?.id === renameTarget.id ? { ...cur, title } : cur));
    } catch {
      // 拦截器已提示
    }
  };

  const handleDelete = async (session: AiChatSessionRow) => {
    try {
      await aiApi.deleteChatSession(session.id);
      message.success('会话已删除');
      if (activeSession?.id === session.id) setActiveSession(null);
      void loadSessions(1, false);
    } catch {
      // 拦截器已提示
    }
  };

  /* ---------- 消息操作 ---------- */

  const handleSend = async () => {
    const content = input.trim();
    if (!activeSession) {
      message.warning('请先创建/选择会话');
      return;
    }
    if (!content) {
      message.warning('请输入消息内容');
      return;
    }
    setSending(true);
    setInput('');
    try {
      const res = await aiApi.sendChatMessage(activeSession.id, { content });
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      setTimeout(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      void loadSessions(sessionPage);
    } catch {
      // 拦截器已提示，恢复输入便于重试
      setInput(content);
    } finally {
      setSending(false);
    }
  };

  const handleFeedback = async (msg: AiChatMessageRow, score: FeedbackScore) => {
    try {
      await aiApi.feedbackMessage(msg.id, { score });
      setFeedbacks((f) => ({ ...f, [msg.id]: score }));
      message.success(score === 1 ? '已点赞' : '已标记待改进');
    } catch {
      // 拦截器已提示
    }
  };

  const renderCitations = (msg: AiChatMessageRow) => {
    if (!msg.citations?.length) return null;
    return (
      <Collapse
        size="small"
        style={{ marginTop: 8 }}
        items={[
          {
            key: 'c',
            label: `引用来源（${msg.citations.length}）`,
            children: (
              <List
                size="small"
                dataSource={msg.citations}
                renderItem={(c) => (
                  <List.Item>
                    <Space direction="vertical" size={0} style={{ width: '100%' }}>
                      <Space size={6}>
                        <Tag color="blue">[{c.index}]</Tag>
                        <Typography.Text>{c.documentName || `文档 #${c.documentId ?? '-'}`}</Typography.Text>
                        <Tag color="green">{c.score.toFixed(4)}</Tag>
                      </Space>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {c.snippet}
                      </Typography.Text>
                    </Space>
                  </List.Item>
                )}
              />
            ),
          },
        ]}
      />
    );
  };

  return (
    <PageContainer
      title="智能问答"
      description="多轮会话（服务端按 Agent → RAG → 直连三分支路由），支持引用来源与答案反馈"
      extra={
        <Auth code="ai:chat:list">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            新建会话
          </Button>
        </Auth>
      }
    >
      <Row gutter={16}>
        {/* 会话列表 */}
        <Col xs={24} lg={6}>
          <Card size="small" title="会话列表">
            {sessionsError && (
              <Alert
                type="error"
                showIcon
                message={sessionsError}
                action={
                  <Button size="small" onClick={() => void loadSessions(sessionPage, false)}>
                    重试
                  </Button>
                }
              />
            )}
            {sessionsLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
            {!sessionsLoading && !sessionsError && sessions.length === 0 && (
              <Empty description="暂无会话，请先新建" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
            {!sessionsLoading && sessions.length > 0 && (
              <>
                <List
                  size="small"
                  dataSource={sessions}
                  renderItem={(s) => (
                    <List.Item
                      onClick={() => setActiveSession(s)}
                      style={{
                        cursor: 'pointer',
                        background: activeSession?.id === s.id ? 'rgba(22,119,255,0.08)' : undefined,
                        padding: '8px 8px',
                        borderRadius: 6,
                      }}
                      actions={[
                        <Button
                          key="rename"
                          type="text"
                          size="small"
                          icon={<EditOutlined />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenameTarget(s);
                            setRenameValue(s.title);
                          }}
                        />,
                        <Auth key="del" code="ai:chat:delete">
                          <Popconfirm
                            title="确认删除该会话？"
                            description="消息将级联删除"
                            onConfirm={(e) => {
                              e?.stopPropagation();
                              void handleDelete(s);
                            }}
                            onCancel={(e) => e?.stopPropagation()}
                            okText="删除"
                            cancelText="取消"
                            okButtonProps={{ danger: true }}
                          >
                            <Button
                              type="text"
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </Popconfirm>
                        </Auth>,
                      ]}
                    >
                      <List.Item.Meta
                        title={
                          <Typography.Text ellipsis style={{ maxWidth: 150 }}>
                            {s.title}
                          </Typography.Text>
                        }
                        description={
                          <Space size={4} wrap>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {s.message_count} 条 · {formatDateTime(s.update_time)}
                            </Typography.Text>
                            {s.agent_code && <Tag color="purple">{s.agent_code}</Tag>}
                            {s.kb_id && <Tag color="cyan">KB#{s.kb_id}</Tag>}
                          </Space>
                        }
                      />
                    </List.Item>
                  )}
                />
                {sessionTotal > sessions.length && (
                  <div style={{ textAlign: 'center', marginTop: 8 }}>
                    <Button
                      size="small"
                      disabled={sessionPage * 20 >= sessionTotal}
                      onClick={() => void loadSessions(sessionPage + 1)}
                    >
                      加载更多（{sessions.length}/{sessionTotal}）
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        </Col>

        {/* 消息流 */}
        <Col xs={24} lg={18}>
          <Card
            size="small"
            title={activeSession ? activeSession.title : '请选择会话'}
            styles={{ body: { display: 'flex', flexDirection: 'column', height: 520 } }}
          >
            {!activeSession ? (
              <Empty description="选择或新建会话后开始问答" style={{ marginTop: 120 }} />
            ) : (
              <>
                <div style={{ flex: 1, overflow: 'auto', paddingRight: 8 }}>
                  {msgLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
                  {!msgLoading && msgError && (
                    <Alert
                      type="error"
                      showIcon
                      message={msgError}
                      action={
                        <Button size="small" onClick={() => void loadMessages(activeSession.id)}>
                          重试
                        </Button>
                      }
                    />
                  )}
                  {!msgLoading && !msgError && messages.length === 0 && (
                    <Empty description="暂无消息，发送第一条消息开始对话" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                  {!msgLoading &&
                    messages.map((m) => (
                      <div
                        key={m.id}
                        style={{
                          display: 'flex',
                          justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start',
                          marginBottom: 12,
                        }}
                      >
                        <div style={{ maxWidth: '85%' }}>
                          <div
                            style={{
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
                          {m.role === 'assistant' && (
                            <Space size={4} style={{ marginTop: 4 }}>
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {m.tokens} tokens · {m.latency_ms}ms
                              </Typography.Text>
                              <Auth code="ai:chat:query">
                                <Button
                                  type="text"
                                  size="small"
                                  icon={feedbacks[m.id] === 1 ? <LikeTwoTone /> : <LikeOutlined />}
                                  onClick={() => void handleFeedback(m, 1)}
                                />
                              </Auth>
                              <Auth code="ai:chat:query">
                                <Button
                                  type="text"
                                  size="small"
                                  icon={feedbacks[m.id] === -1 ? <DislikeTwoTone twoToneColor="#eb2f96" /> : <DislikeOutlined />}
                                  onClick={() => void handleFeedback(m, -1)}
                                />
                              </Auth>
                            </Space>
                          )}
                          {m.role === 'assistant' && renderCitations(m)}
                        </div>
                      </div>
                    ))}
                  <div ref={listEndRef} />
                </div>
                <Space.Compact style={{ width: '100%', marginTop: 8 }}>
                  <Input.TextArea
                    rows={2}
                    maxLength={8000}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onPressEnter={(e) => {
                      if (!e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder="输入消息，Enter 发送 / Shift+Enter 换行"
                    disabled={sending}
                  />
                  <Auth code="ai:chat:query">
                    <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={() => void handleSend()}>
                      发送
                    </Button>
                  </Auth>
                </Space.Compact>
              </>
            )}
          </Card>
        </Col>
      </Row>

      {/* 新建会话弹窗 */}
      <Modal
        title="新建会话"
        open={createOpen}
        onOk={handleCreate}
        onCancel={() => setCreateOpen(false)}
        okText="创建"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={createForm} layout="vertical" preserve={false}>
          <Form.Item name="title" label="会话标题" rules={[{ max: 256, message: '标题不超过 256 个字符' }]}>
            <Input placeholder="留空默认「新会话」" allowClear />
          </Form.Item>
          <Form.Item name="agent_code" label="绑定 Agent" extra="绑定后消息走 Agent 编排分支">
            <Select
              allowClear
              placeholder="不绑定（RAG/直连）"
              options={agents.map((a) => ({ label: `${a.name}（${a.code}）`, value: a.code }))}
            />
          </Form.Item>
          <Form.Item name="kb_id" label="绑定知识库" extra="未绑定 Agent 时走 RAG 检索分支">
            <Select
              allowClear
              placeholder="不绑定（模型直连）"
              options={kbs.map((k) => ({ label: `${k.name}（${k.code}）`, value: k.id }))}
            />
          </Form.Item>
          <Form.Item name="model_config_id" label="指定模型" extra="缺省使用默认模型">
            <Select
              allowClear
              placeholder="默认模型"
              options={models.map((m) => ({ label: `${m.name}（${m.model_name}）`, value: m.id }))}
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* 重命名弹窗 */}
      <Modal
        title="重命名会话"
        open={!!renameTarget}
        onOk={handleRename}
        onCancel={() => setRenameTarget(null)}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          maxLength={256}
          placeholder="会话标题"
        />
      </Modal>
    </PageContainer>
  );
}

/**
 * Agent 管理（契约 §9 /ai/agents**，Java 代理透传 ai-api，响应 snake_case）
 * 四类 LangGraph Agent（data/sql/knowledge/report），列表来自 ai_agent（非分页）。
 * 运行面板：runAgent 同步返回状态载荷（非流式）→ 执行轨迹（tool_calls）/答案（Markdown）/
 * 报告/引用（citations）/数据表格（columns+rows）/ECharts 图表/timings。
 * 高风险工具中断为 waiting_confirm，人工批准/拒绝后 confirmAgent 续跑；
 * getAgentRunState 按 thread_id 刷新检查点状态；listAgentTools 展示工具白名单。
 * 说明：ai-api 未提供 Agent CRUD 写接口，本页面为只读 + 运行。
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Input,
  List,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  BugOutlined,
  ClearOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as agentApi from '@/api/agent';
import * as knowledgeApi from '@/api/knowledge';
import { formatDateTime } from '@/utils/format';
import { useAppStore } from '@/stores/app';
import type {
  AiAgentRow,
  AiAgentStatePayload,
  AiAgentToolSpec,
  AiKnowledgeBaseRow,
} from '@/types/ai';
import Markdown from '../ai/markdown';

/** Agent 运行状态映射（_state_payload.status） */
const RUN_STATUS_MAP = {
  running: ['执行中', 'processing'],
  waiting_confirm: ['等待确认', 'orange'],
  success: ['成功', 'green'],
  failed: ['失败', 'red'],
  cancelled: ['已取消', 'default'],
} as Record<string, [string, string]>;

/** 工具风险级别色 */
const RISK_COLOR: Record<string, string> = { low: 'green', medium: 'orange', high: 'red' };

export default function AgentListPage() {
  /* ---------- Agent 列表 ---------- */
  const [agents, setAgents] = useState<AiAgentRow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AiAgentRow | null>(null);

  /* ---------- 运行面板 ---------- */
  const [question, setQuestion] = useState('');
  const [database, setDatabase] = useState('ads');
  const [kbId, setKbId] = useState<number | null>(null);
  const [kbs, setKbs] = useState<AiKnowledgeBaseRow[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [payload, setPayload] = useState<AiAgentStatePayload | null>(null);
  const [feedback, setFeedback] = useState('');

  /* ---------- 工具白名单抽屉 ---------- */
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [tools, setTools] = useState<AiAgentToolSpec[]>([]);
  const [toolsWhitelist, setToolsWhitelist] = useState<string[]>([]);
  const [toolsError, setToolsError] = useState<string | null>(null);

  const isDark = useAppStore((s) => s.theme) === 'dark';

  const loadAgents = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const res = await agentApi.listAgents();
      setAgents(res ?? []);
    } catch (e) {
      setAgents([]);
      setListError(e instanceof Error ? e.message : 'Agent 列表加载失败');
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAgents();
    knowledgeApi
      .listKnowledgeBases({ page: 1, size: 100 })
      .then((res) => setKbs(res?.records ?? []))
      .catch(() => setKbs([]));
  }, [loadAgents]);

  /* ---------- 运行 / 确认 / 刷新 ---------- */

  const handleRun = async () => {
    if (!selected) return;
    const q = question.trim();
    if (!q) {
      message.warning('请输入任务问题');
      return;
    }
    setRunning(true);
    try {
      const res = await agentApi.runAgent(selected.code, {
        question: q,
        thread_id: threadId,
        kb_id: selected.code === 'knowledge' ? kbId : null,
        database: database.trim() || 'ads',
      });
      setPayload(res);
      if (res.thread_id) setThreadId(res.thread_id);
      if (res.status === 'success') message.success('Agent 执行完成');
      if (res.status === 'waiting_confirm') message.warning('存在高风险操作，等待人工确认');
    } catch {
      // 拦截器已提示（40300 无权限 / 50300 ai-api 未连接）
    } finally {
      setRunning(false);
    }
  };

  const handleConfirm = async (approved: boolean) => {
    if (!selected || !threadId) return;
    setConfirming(true);
    try {
      const res = await agentApi.confirmAgent(selected.code, {
        thread_id: threadId,
        approved,
        feedback: feedback.trim() || undefined,
      });
      setPayload(res);
      setFeedback('');
      message.success(approved ? '已批准，继续执行' : '已拒绝该操作');
    } catch {
      // 拦截器已提示
    } finally {
      setConfirming(false);
    }
  };

  const handleRefreshState = async () => {
    if (!threadId) return;
    setRefreshing(true);
    try {
      const res = await agentApi.getAgentRunState(threadId, selected?.code);
      setPayload(res.values);
      message.success(`检查点状态：${res.next?.length ? `待执行 ${res.next.join(', ')}` : '已完成'}`);
    } catch {
      // 拦截器已提示
    } finally {
      setRefreshing(false);
    }
  };

  const resetSession = () => {
    setThreadId(null);
    setPayload(null);
    setQuestion('');
    setFeedback('');
  };

  const openTools = async (record: AiAgentRow) => {
    setSelected(record);
    setToolsOpen(true);
    setToolsLoading(true);
    setToolsError(null);
    try {
      const res = await agentApi.listAgentTools(record.code);
      setTools(res?.tools ?? []);
      setToolsWhitelist(res?.whitelist ?? []);
    } catch (e) {
      setTools([]);
      setToolsWhitelist([]);
      setToolsError(e instanceof Error ? e.message : '工具列表加载失败');
    } finally {
      setToolsLoading(false);
    }
  };

  /* ---------- 结果渲染 ---------- */

  const resultCols: ColumnsType<Record<string, unknown>> = (payload?.columns ?? []).map((c, i) => ({
    title: c,
    dataIndex: `c${i}`,
    key: `c${i}`,
    ellipsis: true,
    render: (v: unknown) => (v === null || v === undefined || v === '' ? '-' : String(v)),
  }));
  const resultRows = (payload?.rows ?? []).map((r, i) => {
    const row: Record<string, unknown> = { key: i };
    (payload?.columns ?? []).forEach((_, idx) => {
      row[`c${idx}`] = r[idx];
    });
    return row;
  });
  const hasChart = !!payload?.echarts && Object.keys(payload.echarts).length > 0;

  const agentCols: ColumnsType<AiAgentRow> = [
    { title: '名称', dataIndex: 'name', width: 140 },
    {
      title: '编码',
      dataIndex: 'code',
      width: 110,
      render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
    },
    {
      title: '确认',
      dataIndex: 'require_confirmation',
      width: 80,
      render: (v: number) => (v === 1 ? <Tag color="orange">需确认</Tag> : '-'),
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 80,
      render: (v: number) => <StatusTag status={v} map={{ '1': ['启用', 'green'], '0': ['停用', 'red'] }} />,
    },
    {
      title: '操作',
      key: 'action',
      width: 90,
      render: (_, record) => (
        <Button type="link" size="small" icon={<BugOutlined />} onClick={() => void openTools(record)}>
          工具
        </Button>
      ),
    },
  ];

  return (
    <PageContainer
      title="Agent 管理"
      description="LangGraph 智能体（data / sql / knowledge / report）：运行、人工确认与工具白名单（ai-api 只读，无 CRUD）"
    >
      <Row gutter={16}>
        {/* 左：Agent 列表 */}
        <Col xs={24} lg={8}>
          <Card
            size="small"
            title="Agent 列表"
            extra={
              <Button size="small" icon={<ReloadOutlined />} loading={listLoading} onClick={() => void loadAgents()}>
                刷新
              </Button>
            }
          >
            {listError && (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 12 }}
                message="加载失败"
                description={listError}
                action={
                  <Button size="small" onClick={() => void loadAgents()}>
                    重试
                  </Button>
                }
              />
            )}
            {!listError && (
              <Table<AiAgentRow>
                rowKey="code"
                size="small"
                columns={agentCols}
                dataSource={agents}
                loading={listLoading}
                pagination={false}
                locale={{ emptyText: <Empty description="暂无 Agent（检查 ai-api 与种子数据）" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                onRow={(record) => ({
                  onClick: () => {
                    setSelected(record);
                    resetSession();
                  },
                })}
                rowClassName={(record) => (record.code === selected?.code ? 'ant-table-row-selected' : '')}
              />
            )}
            {selected && (
              <Descriptions size="small" column={1} style={{ marginTop: 12 }} bordered>
                <Descriptions.Item label="当前选中">
                  <Space>
                    <Typography.Text strong>{selected.name}</Typography.Text>
                    <Tag>{selected.code}</Tag>
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label="描述">{selected.description || '-'}</Descriptions.Item>
                <Descriptions.Item label="最大步数">{selected.max_steps}</Descriptions.Item>
                <Descriptions.Item label="工具白名单">{selected.tool_whitelist?.join(', ') || '-'}</Descriptions.Item>
              </Descriptions>
            )}
          </Card>
        </Col>

        {/* 右：运行面板 */}
        <Col xs={24} lg={16}>
          <Card
            size="small"
            title={selected ? `运行面板 - ${selected.name}` : '运行面板'}
            extra={
              threadId && (
                <Space>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    thread: {threadId.slice(0, 12)}…
                  </Typography.Text>
                  <Button size="small" icon={<ClearOutlined />} onClick={resetSession}>
                    新会话
                  </Button>
                </Space>
              )
            }
          >
            {!selected ? (
              <Empty description="从左侧选择一个 Agent 开始运行" />
            ) : (
              <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Input.TextArea
                  rows={2}
                  maxLength={4000}
                  showCount
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="描述要交给 Agent 的任务，如：分析近 7 天订单趋势并生成报告"
                />
                <Row gutter={12} align="bottom">
                  {selected.code === 'knowledge' && (
                    <Col xs={24} md={10}>
                      <Typography.Text type="secondary">知识库（knowledge Agent）</Typography.Text>
                      <Select
                        allowClear
                        style={{ width: '100%', marginTop: 4 }}
                        placeholder="选择知识库"
                        value={kbId ?? undefined}
                        onChange={(v) => setKbId(v ?? null)}
                        showSearch
                        optionFilterProp="label"
                        options={kbs.map((k) => ({ label: `${k.name}（${k.code}）`, value: k.id }))}
                      />
                    </Col>
                  )}
                  {(selected.code === 'data' || selected.code === 'sql' || selected.code === 'report') && (
                    <Col xs={24} md={10}>
                      <Typography.Text type="secondary">数据库</Typography.Text>
                      <Input
                        style={{ marginTop: 4 }}
                        value={database}
                        onChange={(e) => setDatabase(e.target.value)}
                        placeholder="ads"
                        maxLength={64}
                      />
                    </Col>
                  )}
                  <Col xs={24} md={14}>
                    <Space>
                      <Auth code="ai:agent:execute">
                        <Button
                          type="primary"
                          icon={<PlayCircleOutlined />}
                          loading={running}
                          disabled={selected.enabled !== 1}
                          onClick={() => void handleRun()}
                        >
                          运行
                        </Button>
                      </Auth>
                      <Button icon={<ReloadOutlined />} disabled={!threadId} loading={refreshing} onClick={() => void handleRefreshState()}>
                        刷新状态
                      </Button>
                    </Space>
                  </Col>
                </Row>

                {selected.enabled !== 1 && (
                  <Alert type="warning" showIcon message="该 Agent 已停用，无法运行" />
                )}

                {running && (
                  <Card size="small" style={{ textAlign: 'center', padding: 16 }}>
                    <Spin>
                      <div style={{ minHeight: 48 }} />
                    </Spin>
                    <div style={{ marginTop: 8, opacity: 0.65 }}>Agent 规划与工具执行中（同步返回，长任务请稍候）...</div>
                  </Card>
                )}

                {/* 人工确认 */}
                {payload?.status === 'waiting_confirm' && !running && (
                  <Alert
                    type="warning"
                    showIcon
                    icon={<SafetyCertificateOutlined />}
                    message="高风险操作等待确认"
                    description={
                      <Space direction="vertical" style={{ width: '100%' }}>
                        {payload.answer && <Markdown content={payload.answer} />}
                        <Input.TextArea
                          rows={2}
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                          placeholder="确认反馈（可选，将写回会话状态）"
                          maxLength={2000}
                        />
                        <Space>
                          <Button type="primary" loading={confirming} onClick={() => void handleConfirm(true)}>
                            批准执行
                          </Button>
                          <Button danger loading={confirming} onClick={() => void handleConfirm(false)}>
                            拒绝
                          </Button>
                        </Space>
                      </Space>
                    }
                  />
                )}

                {/* 执行结果 */}
                {payload && !running && payload.status !== 'waiting_confirm' && (
                  <Space direction="vertical" size={12} style={{ width: '100%' }}>
                    <Descriptions size="small" column={4} bordered>
                      <Descriptions.Item label="状态">
                        <StatusTag status={payload.status} map={RUN_STATUS_MAP} />
                      </Descriptions.Item>
                      <Descriptions.Item label="总耗时">{payload.timings?.total_ms ?? '-'} ms</Descriptions.Item>
                      <Descriptions.Item label="步数">{payload.tool_calls?.length ?? 0}</Descriptions.Item>
                      <Descriptions.Item label="Thread">
                        {payload.thread_id ? <Typography.Text copyable={{ text: payload.thread_id }}>{payload.thread_id.slice(0, 8)}…</Typography.Text> : '-'}
                      </Descriptions.Item>
                    </Descriptions>

                    {(payload.error || payload.validation_error) && (
                      <Alert
                        type="error"
                        showIcon
                        message="执行异常"
                        description={[payload.error, payload.validation_error].filter(Boolean).join('；')}
                      />
                    )}

                    {/* 执行轨迹（tool_calls 即 Agent 执行日志） */}
                    {payload.tool_calls && payload.tool_calls.length > 0 && (
                      <Card size="small" title="执行轨迹（工具调用）">
                        <Table
                          size="small"
                          rowKey={(r, i) => `${r.tool}-${i}`}
                          pagination={false}
                          dataSource={payload.tool_calls}
                          columns={[
                            { title: '工具', dataIndex: 'tool', width: 160, render: (v: string) => <Typography.Text code>{v}</Typography.Text> },
                            {
                              title: '参数',
                              dataIndex: 'args',
                              ellipsis: true,
                              render: (v: Record<string, unknown>) => JSON.stringify(v ?? {}),
                            },
                            {
                              title: '结果',
                              dataIndex: 'ok',
                              width: 90,
                              render: (v: boolean, r) => (v ? <Tag color="green">成功</Tag> : <Tag color="red">{r.error || '失败'}</Tag>),
                            },
                            { title: '耗时(ms)', dataIndex: 'latency_ms', width: 100 },
                          ]}
                        />
                      </Card>
                    )}

                    {payload.sql && (
                      <Card size="small" title="生成 SQL">
                        <Input.TextArea readOnly autoSize={{ maxRows: 10 }} value={payload.sql} style={{ fontFamily: 'monospace', fontSize: 12 }} />
                      </Card>
                    )}

                    {resultRows.length > 0 && (
                      <Card size="small" title={`查询结果（${resultRows.length} 行）`}>
                        <Table
                          size="small"
                          rowKey="key"
                          columns={resultCols}
                          dataSource={resultRows}
                          pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 条` }}
                          scroll={{ x: 'max-content' }}
                        />
                      </Card>
                    )}

                    {hasChart && (
                      <Card size="small" title="图表">
                        <ReactECharts option={payload.echarts as object} theme={isDark ? 'dark' : undefined} style={{ height: 320 }} notMerge />
                      </Card>
                    )}

                    {payload.answer && (
                      <Card size="small" title="回答">
                        <Markdown content={payload.answer} />
                      </Card>
                    )}

                    {payload.report && (
                      <Card size="small" title="报告">
                        <Markdown content={payload.report} />
                      </Card>
                    )}

                    {payload.citations && payload.citations.length > 0 && (
                      <Card size="small" title="引用来源">
                        <List
                          size="small"
                          dataSource={payload.citations}
                          renderItem={(c) => (
                            <List.Item>
                              <Space direction="vertical" size={0} style={{ width: '100%' }}>
                                <Typography.Text>
                                  [{c.index}] {c.documentName ?? `文档#${c.documentId ?? '-'}`}
                                  {c.chunkIndex !== undefined && c.chunkIndex !== null ? ` / 切片 ${c.chunkIndex}` : ''}
                                  <Tag style={{ marginLeft: 8 }}>{c.score.toFixed(3)}</Tag>
                                </Typography.Text>
                                <Typography.Text type="secondary" style={{ fontSize: 12 }} ellipsis>
                                  {c.snippet}
                                </Typography.Text>
                              </Space>
                            </List.Item>
                          )}
                        />
                      </Card>
                    )}

                    {payload.timings && Object.keys(payload.timings).length > 0 && (
                      <Descriptions size="small" column={3} bordered title="阶段耗时">
                        {Object.entries(payload.timings).map(([k, v]) => (
                          <Descriptions.Item key={k} label={k}>
                            {v} ms
                          </Descriptions.Item>
                        ))}
                      </Descriptions>
                    )}
                  </Space>
                )}
              </Space>
            )}
          </Card>
        </Col>
      </Row>

      {/* 工具白名单抽屉 */}
      <Drawer title={`工具白名单 - ${selected?.name ?? ''}`} width={680} open={toolsOpen} onClose={() => setToolsOpen(false)}>
        {toolsLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!toolsLoading && toolsError && (
          <Alert
            type="error"
            showIcon
            message="工具加载失败"
            description={toolsError}
            action={
              selected && (
                <Button size="small" onClick={() => void openTools(selected)}>
                  重试
                </Button>
              )
            }
          />
        )}
        {!toolsLoading && !toolsError && (
          <>
            <Space style={{ marginBottom: 12 }} wrap>
              <Typography.Text type="secondary">白名单：</Typography.Text>
              {toolsWhitelist.length === 0 ? (
                <Typography.Text type="secondary">-</Typography.Text>
              ) : (
                toolsWhitelist.map((t) => <Tag key={t}>{t}</Tag>)
              )}
            </Space>
            <Table<AiAgentToolSpec>
              rowKey="name"
              size="small"
              dataSource={tools}
              pagination={false}
              locale={{ emptyText: <Empty description="无可用工具" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              columns={[
                { title: '工具', dataIndex: 'name', width: 160, render: (v: string) => <Typography.Text code>{v}</Typography.Text> },
                { title: '说明', dataIndex: 'description', ellipsis: true },
                { title: '权限编码', dataIndex: 'permission_code', width: 170, render: (v) => v || '-' },
                {
                  title: '风险',
                  dataIndex: 'risk_level',
                  width: 90,
                  render: (v: string) => <Tag color={RISK_COLOR[v] ?? 'default'}>{v || '-'}</Tag>,
                },
                {
                  title: '需确认',
                  dataIndex: 'requires_confirmation',
                  width: 90,
                  render: (v: boolean | number) => (v === true || v === 1 ? <Tag color="orange">是</Tag> : '-'),
                },
              ]}
            />
            {selected && (
              <Typography.Paragraph type="secondary" style={{ marginTop: 12, fontSize: 12 }}>
                Agent 配置：模型 #{selected.model_config_id ?? '默认'} · 最大步数 {selected.max_steps} · 更新于{' '}
                {formatDateTime(selected.update_time)}
              </Typography.Paragraph>
            )}
          </>
        )}
      </Drawer>
    </PageContainer>
  );
}

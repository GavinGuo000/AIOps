/**
 * AI 执行日志（契约 §9 /ai/logs，Java 代理透传 ai-api，响应 snake_case）
 * 列表按 scene/status/trace_id/agent_code 过滤（非 admin 仅本人）；详情抽屉展示
 * 输入/输出/SQL/tokens/耗时/extra 上下文。只读页面，无增删改。
 */
import { useCallback, useRef, useState } from 'react';
import { Button, Descriptions, Drawer, Input, Space, Spin, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as aiApi from '@/api/ai';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { AiExecutionLogRow } from '@/types/ai';

/** 日志查询条件 */
interface LogQuery {
  scene?: string;
  status?: string;
  trace_id?: string;
  agent_code?: string;
}

/** 场景映射（ai_execution_log.scene，与 ai-api 写入值一致） */
const SCENE_MAP: Record<string, [string, string]> = {
  chat: ['智能问答', 'blue'],
  rag: ['RAG 检索', 'purple'],
  agent: ['Agent 运行', 'geekblue'],
  ask_data: ['智能问数', 'cyan'],
  embedding: ['向量化', 'gold'],
  model_test: ['连通测试', 'default'],
};

/** Agent 编码选项（ai_agent.code） */
const AGENT_OPTIONS = [
  { label: 'data（数据分析）', value: 'data' },
  { label: 'sql（问数）', value: 'sql' },
  { label: 'knowledge（知识库）', value: 'knowledge' },
  { label: 'report（报告）', value: 'report' },
];

/** 状态选项（SUCCESS / FAILED） */
const STATUS_OPTIONS = [
  { label: '成功', value: 'SUCCESS' },
  { label: '失败', value: 'FAILED' },
];

/** 多行文本预览块（输入/输出/SQL） */
function TextBlock({ value }: { value?: string }) {
  if (!value) return <Typography.Text type="secondary">-</Typography.Text>;
  return (
    <Input.TextArea
      readOnly
      autoSize={{ minRows: 1, maxRows: 10 }}
      value={value}
      style={{ fontFamily: 'monospace', fontSize: 12 }}
    />
  );
}

export default function AiLogsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [detail, setDetail] = useState<AiExecutionLogRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetcher = useCallback((q: PageParams<LogQuery>) => aiApi.listAiLogs(q), []);

  /** 打开详情：先展示列表行，再拉取完整记录（归属校验失败时保留行数据） */
  const openDetail = async (record: AiExecutionLogRow) => {
    setDetail(record);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const full = await aiApi.getAiLog(record.id);
      setDetail(full);
    } catch {
      // 拦截器已提示（40300 非本人日志）
    } finally {
      setDetailLoading(false);
    }
  };

  const columns: ColumnsType<AiExecutionLogRow> = [
    { title: 'ID', dataIndex: 'id', width: 80 },
    {
      title: 'Trace ID',
      dataIndex: 'trace_id',
      width: 220,
      ellipsis: true,
      render: (v: string) => (v ? <Typography.Text copyable={{ text: v }}>{v}</Typography.Text> : '-'),
    },
    {
      title: '场景',
      dataIndex: 'scene',
      width: 110,
      render: (v: string) => {
        const hit = SCENE_MAP[v];
        return hit ? <Tag color={hit[1]}>{hit[0]}</Tag> : <Tag>{v || '-'}</Tag>;
      },
    },
    { title: 'Agent', dataIndex: 'agent_code', width: 110, render: (v) => v || '-' },
    { title: '用户', dataIndex: 'user_id', width: 110, ellipsis: true, render: (v) => v || '-' },
    { title: '模型', dataIndex: 'model_name', width: 160, ellipsis: true, render: (v) => v || '-' },
    { title: '输入摘要', dataIndex: 'input_text', width: 240, ellipsis: true, render: (v) => v || '-' },
    {
      title: 'Tokens',
      dataIndex: 'total_tokens',
      width: 110,
      render: (_, r) => `${r.prompt_tokens ?? 0}/${r.completion_tokens ?? 0}/${r.total_tokens ?? 0}`,
    },
    { title: '耗时(ms)', dataIndex: 'latency_ms', width: 100 },
    { title: '状态', dataIndex: 'status', width: 90, render: (v: string) => <StatusTag status={v} /> },
    { title: '时间', dataIndex: 'create_time', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 90,
      render: (_, record) => (
        <Auth code="ai:log:list">
          <Button type="link" size="small" onClick={() => void openDetail(record)}>
            详情
          </Button>
        </Auth>
      ),
    },
  ];

  return (
    <PageContainer
      title="AI 执行日志"
      description="RAG / Agent / 问数 / 问答 / Embedding 调用留痕（tokens、耗时、状态）；非管理员仅可见本人记录"
    >
      <SearchTable<AiExecutionLogRow, LogQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          {
            name: 'scene',
            label: '场景',
            type: 'select',
            options: Object.entries(SCENE_MAP).map(([value, [label]]) => ({ label, value })),
          },
          { name: 'status', label: '状态', type: 'select', options: STATUS_OPTIONS },
          { name: 'trace_id', label: 'Trace ID', placeholder: '精确匹配' },
          { name: 'agent_code', label: 'Agent', type: 'select', options: AGENT_OPTIONS },
        ]}
      />

      <Drawer
        title="执行日志详情"
        width={640}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
      >
        {detail && detailLoading && (
          <div style={{ textAlign: 'center', padding: 32 }}>
            <Spin />
          </div>
        )}
        {detail && !detailLoading && (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Descriptions bordered column={2} size="small">
              <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
              <Descriptions.Item label="状态">
                <StatusTag status={detail.status} />
              </Descriptions.Item>
              <Descriptions.Item label="场景">
                {SCENE_MAP[detail.scene] ? SCENE_MAP[detail.scene][0] : detail.scene || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Agent">{detail.agent_code || '-'}</Descriptions.Item>
              <Descriptions.Item label="用户">{detail.user_id || '-'}</Descriptions.Item>
              <Descriptions.Item label="模型">{detail.model_name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Trace ID" span={2}>
                {detail.trace_id ? <Typography.Text copyable>{detail.trace_id}</Typography.Text> : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Prompt Tokens">{detail.prompt_tokens ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="Completion Tokens">{detail.completion_tokens ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="总 Tokens">{detail.total_tokens ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="耗时">{detail.latency_ms ?? '-'} ms</Descriptions.Item>
              <Descriptions.Item label="创建时间" span={2}>
                {formatDateTime(detail.create_time)}
              </Descriptions.Item>
            </Descriptions>

            {detail.error_msg && (
              <Descriptions title="错误信息" bordered column={1} size="small">
                <Descriptions.Item label="error_msg">
                  <Typography.Text type="danger">{detail.error_msg}</Typography.Text>
                </Descriptions.Item>
              </Descriptions>
            )}

            <Descriptions title="输入" bordered column={1} size="small">
              <Descriptions.Item label="input_text">
                <TextBlock value={detail.input_text} />
              </Descriptions.Item>
            </Descriptions>

            {detail.sql_text && (
              <Descriptions title="SQL" bordered column={1} size="small">
                <Descriptions.Item label="sql_text">
                  <TextBlock value={detail.sql_text} />
                </Descriptions.Item>
              </Descriptions>
            )}

            <Descriptions title="输出" bordered column={1} size="small">
              <Descriptions.Item label="output_text">
                <TextBlock value={detail.output_text} />
              </Descriptions.Item>
            </Descriptions>

            {detail.extra && Object.keys(detail.extra).length > 0 && (
              <Descriptions title="附加上下文（extra）" bordered column={1} size="small">
                <Descriptions.Item label="extra">
                  <TextBlock value={JSON.stringify(detail.extra, null, 2)} />
                </Descriptions.Item>
              </Descriptions>
            )}
          </Space>
        )}
      </Drawer>
    </PageContainer>
  );
}

/**
 * 智能问数（契约 §9 /ai/ask-data，Java 代理透传 ai-api，响应 snake_case）
 * 问题输入 → NL2SQL（Monaco 只读展示）→ 只读执行结果表格 → ECharts 自动图表
 * → LLM 分析（Markdown）→ 问数历史（ai_execution_log scene=ask_data）。
 * 附 Doris 表结构元数据抽屉（/ai/ask-data/metadata）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Descriptions,
  Drawer,
  Empty,
  Input,
  InputNumber,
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
import { HistoryOutlined, TableOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import Editor from '@monaco-editor/react';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import Auth from '@/components/Auth';
import * as aiApi from '@/api/ai';
import { formatDateTime } from '@/utils/format';
import { useAppStore } from '@/stores/app';
import type { PageParams } from '@/types/api';
import type {
  AiAskDataMetadata,
  AiAskDataResult,
  AiExecutionLogRow,
  AiModelConfigRow,
} from '@/types/ai';
import Markdown from './markdown';

/** timings 阶段中文名 */
const TIMING_LABELS: Record<string, string> = {
  metadata_ms: '元数据加载',
  llm_ms: 'SQL 生成',
  validate_ms: 'SQL 校验',
  execute_ms: '查询执行',
  analysis_ms: '结果分析',
  total_ms: '总耗时',
};

/** 判断后端返回的 ECharts option 是否可用（空对象不渲染） */
function hasChartOption(option?: Record<string, unknown> | null): boolean {
  return !!option && Object.keys(option).length > 0;
}

export default function AiAskDataPage() {
  /* ---------- 问数表单 ---------- */
  const [question, setQuestion] = useState('');
  const [database, setDatabase] = useState('ads');
  const [maxRows, setMaxRows] = useState(1000);
  const [timeoutSeconds, setTimeoutSeconds] = useState(30);
  const [modelConfigId, setModelConfigId] = useState<number | null>(null);
  const [models, setModels] = useState<AiModelConfigRow[]>([]);

  /* ---------- 结果状态 ---------- */
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [result, setResult] = useState<AiAskDataResult | null>(null);

  /* ---------- 元数据抽屉 ---------- */
  const [metaOpen, setMetaOpen] = useState(false);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<AiAskDataMetadata | null>(null);

  const isDark = useAppStore((s) => s.theme) === 'dark';
  const historyRef = useRef<{ refresh: () => void }>();

  const historyFetcher = useCallback(
    (q: PageParams<Record<string, never>>) => aiApi.askDataHistory(q),
    [],
  );

  const loadModels = useCallback(() => {
    aiApi
      .listAiModels({ page: 1, size: 100 })
      .then((res) => setModels((res?.records ?? []).filter((m) => m.enabled === 1)))
      .catch(() => setModels([]));
  }, []);

  // 首次挂载加载模型列表
  useEffect(() => {
    loadModels();
  }, [loadModels]);

  const handleAsk = async () => {
    const q = question.trim();
    if (!q) {
      message.warning('请输入问题');
      return;
    }
    setAsking(true);
    setAskError(null);
    setResult(null);
    try {
      const res = await aiApi.askData({
        question: q,
        database: database.trim() || 'ads',
        max_rows: maxRows,
        timeout_seconds: timeoutSeconds,
        model_config_id: modelConfigId,
      });
      setResult(res);
      if (res.status !== 'SUCCESS') {
        message.error(res.error_msg || '问数执行失败');
      }
      historyRef.current?.refresh();
    } catch (e) {
      setAskError(e instanceof Error ? e.message : '问数请求失败');
    } finally {
      setAsking(false);
    }
  };

  const openMetadata = async () => {
    setMetaOpen(true);
    setMetaLoading(true);
    setMetaError(null);
    try {
      const res = await aiApi.askDataMetadata({ database: database.trim() || 'ads' });
      setMetadata(res);
    } catch (e) {
      setMetaError(e instanceof Error ? e.message : '元数据加载失败（Doris 未连接时返回 50300）');
      setMetadata(null);
    } finally {
      setMetaLoading(false);
    }
  };

  /** 历史行点击：回填问题重新提问 */
  const reAsk = (record: AiExecutionLogRow) => {
    setQuestion(record.input_text);
    message.info('已回填历史问题，点击「开始问数」重新执行');
  };

  /* ---------- 结果表格列（columns/rows 动态映射） ---------- */
  const resultCols: ColumnsType<Record<string, unknown>> = (result?.columns ?? []).map((c, i) => ({
    title: c,
    dataIndex: `c${i}`,
    key: `c${i}`,
    ellipsis: true,
    render: (v: unknown) => (v === null || v === undefined || v === '' ? '-' : String(v)),
  }));
  const resultRows = (result?.rows ?? []).map((r, i) => {
    const row: Record<string, unknown> = { key: i };
    (result?.columns ?? []).forEach((_, idx) => {
      row[`c${idx}`] = r[idx];
    });
    return row;
  });

  const historyCols: ColumnsType<AiExecutionLogRow> = [
    { title: 'ID', dataIndex: 'id', width: 80 },
    { title: '问题', dataIndex: 'input_text', ellipsis: true },
    { title: '模型', dataIndex: 'model_name', width: 160, render: (v) => v || '-' },
    { title: 'Tokens', dataIndex: 'total_tokens', width: 90 },
    { title: '耗时(ms)', dataIndex: 'latency_ms', width: 100 },
    { title: '状态', dataIndex: 'status', width: 90 },
    { title: '时间', dataIndex: 'create_time', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      width: 100,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => reAsk(record)}>
          重新提问
        </Button>
      ),
    },
  ];

  return (
    <PageContainer
      title="智能问数"
      description="自然语言 → Doris 只读 SQL（AST 校验 + 表/字段白名单 + LIMIT + 超时 + 脱敏）→ 结果与图表"
    >
      <Card size="small" style={{ marginBottom: 16 }}>
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Input.TextArea
            rows={2}
            maxLength={4000}
            showCount
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="用自然语言描述你的数据问题，如：近 7 天各商品销售额趋势如何？"
          />
          <Row gutter={12} align="bottom">
            <Col xs={12} md={5}>
              <Typography.Text type="secondary">数据库</Typography.Text>
              <Input
                style={{ marginTop: 4 }}
                value={database}
                onChange={(e) => setDatabase(e.target.value)}
                placeholder="ads"
                maxLength={64}
              />
            </Col>
            <Col xs={12} md={4}>
              <Typography.Text type="secondary">最大行数</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 4 }}
                min={1}
                max={10000}
                value={maxRows}
                onChange={(v) => setMaxRows(v ?? 1000)}
              />
            </Col>
            <Col xs={12} md={4}>
              <Typography.Text type="secondary">超时（秒）</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 4 }}
                min={1}
                max={300}
                value={timeoutSeconds}
                onChange={(v) => setTimeoutSeconds(v ?? 30)}
              />
            </Col>
            <Col xs={12} md={6}>
              <Typography.Text type="secondary">模型（缺省默认）</Typography.Text>
              <Select
                allowClear
                style={{ width: '100%', marginTop: 4 }}
                placeholder="默认模型"
                value={modelConfigId ?? undefined}
                onChange={(v) => setModelConfigId(v ?? null)}
                options={models.map((m) => ({ label: `${m.name}（${m.model_name}）`, value: m.id }))}
              />
            </Col>
            <Col xs={24} md={5}>
              <Space>
                <Auth code="ai:askdata:query">
                  <Button type="primary" icon={<ThunderboltOutlined />} loading={asking} onClick={() => void handleAsk()}>
                    开始问数
                  </Button>
                </Auth>
                <Button icon={<TableOutlined />} onClick={() => void openMetadata()}>
                  表结构
                </Button>
              </Space>
            </Col>
          </Row>
        </Space>
      </Card>

      {asking && (
        <Card size="small" style={{ marginBottom: 16, textAlign: 'center', padding: 24 }}>
          <Spin tip="生成 SQL → 校验 → 执行 → 分析中，请稍候..." />
        </Card>
      )}

      {askError && !asking && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message="问数失败"
          description={askError}
          action={
            <Button size="small" onClick={() => void handleAsk()}>
              重试
            </Button>
          }
        />
      )}

      {result && !asking && (
        <Space direction="vertical" size={16} style={{ width: '100%', marginBottom: 16 }}>
          <Card
            size="small"
            title={
              <Space>
                <span>生成的 SQL</span>
                <Tag color={result.status === 'SUCCESS' ? 'green' : 'red'}>{result.status}</Tag>
                {result.masked_columns?.length > 0 && (
                  <Tag color="orange">脱敏列：{result.masked_columns.join(', ')}</Tag>
                )}
              </Space>
            }
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {result.row_count} 行 · {result.total_tokens} tokens
              </Typography.Text>
            }
          >
            {result.error_msg && (
              <Alert type="error" showIcon style={{ marginBottom: 8 }} message={result.error_msg} />
            )}
            {result.sql ? (
              <Editor
                height="180px"
                language="sql"
                theme={isDark ? 'vs-dark' : 'light'}
                value={result.sql}
                options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13, lineNumbers: 'on', scrollBeyondLastLine: false, automaticLayout: true }}
              />
            ) : (
              <Empty description="未生成 SQL" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
            {result.timings && Object.keys(result.timings).length > 0 && (
              <Descriptions size="small" column={3} style={{ marginTop: 8 }} bordered>
                {Object.entries(result.timings).map(([k, v]) => (
                  <Descriptions.Item key={k} label={TIMING_LABELS[k] ?? k}>
                    {v} ms
                  </Descriptions.Item>
                ))}
              </Descriptions>
            )}
          </Card>

          <Card size="small" title={`查询结果（${resultRows.length} 行）`}>
            {resultRows.length === 0 ? (
              <Empty description="无数据行" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Table
                size="small"
                rowKey="key"
                columns={resultCols}
                dataSource={resultRows}
                pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 条` }}
                scroll={{ x: 'max-content' }}
              />
            )}
          </Card>

          {hasChartOption(result.echarts_option) && (
            <Card size="small" title="自动图表">
              <ReactECharts
                option={result.echarts_option as object}
                theme={isDark ? 'dark' : undefined}
                style={{ height: 340 }}
                notMerge
              />
            </Card>
          )}

          {result.analysis && (
            <Card size="small" title="LLM 分析结论">
              <Markdown content={result.analysis} />
            </Card>
          )}
        </Space>
      )}

      <Card size="small" title={<Space><HistoryOutlined />问数历史</Space>}>
        <SearchTable<AiExecutionLogRow, Record<string, never>>
          columns={historyCols}
          fetcher={historyFetcher}
          actionRef={historyRef}
          searchItems={[]}
          defaultPageSize={10}
        />
      </Card>

      {/* Doris 元数据抽屉 */}
      <Drawer title={`Doris 表结构（${database || 'ads'}）`} width={720} open={metaOpen} onClose={() => setMetaOpen(false)}>
        {metaLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!metaLoading && metaError && (
          <Alert
            type="error"
            showIcon
            message="元数据加载失败"
            description={metaError}
            action={
              <Button size="small" onClick={() => void openMetadata()}>
                重试
              </Button>
            }
          />
        )}
        {!metaLoading && !metaError && !metadata?.tables?.length && (
          <Empty description="暂无表结构（Doris 未连接或库为空）" />
        )}
        {!metaLoading && !metaError && metadata && (
          <Collapse
            items={metadata.tables.map((t) => ({
              key: t.table,
              label: (
                <Space>
                  <Typography.Text strong>{t.table}</Typography.Text>
                  <Tag>{t.columns.length} 列</Tag>
                </Space>
              ),
              children: (
                <List
                  size="small"
                  dataSource={t.columns}
                  renderItem={(col) => (
                    <List.Item>
                      <Space>
                        <Typography.Text code>{col.column}</Typography.Text>
                        <Tag color="blue">{col.type}</Tag>
                        <Typography.Text type="secondary">{col.comment || '-'}</Typography.Text>
                      </Space>
                    </List.Item>
                  )}
                />
              ),
            }))}
          />
        )}
      </Drawer>
    </PageContainer>
  );
}

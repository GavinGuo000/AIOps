/**
 * RAG 问答（契约 §9 /ai/rag/query → ai-api RagQueryRequest，snake_case）
 * 知识库多选（后端单请求仅支持一个 kb_id，多选时并行查询并按库分卡展示）、
 * Top-K / 相似度阈值 / Rerank / 查询改写开关、答案 Markdown 渲染、
 * 引用来源卡片、各阶段耗时（timings）、多轮上下文（history 最近 20 条）。
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Descriptions,
  Empty,
  Input,
  InputNumber,
  List,
  Row,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
  message,
} from 'antd';
import { ClearOutlined, SearchOutlined } from '@ant-design/icons';
import PageContainer from '@/components/PageContainer';
import Auth from '@/components/Auth';
import * as aiApi from '@/api/ai';
import type {
  AiChatMessageIn,
  AiKnowledgeBaseRow,
  AiModelConfigRow,
  AiRagCitation,
  AiRagQueryResult,
} from '@/types/ai';
import Markdown from './markdown';

/** 单知识库查询状态 */
interface KbResult {
  kbId: number;
  kbName: string;
  loading: boolean;
  error: string | null;
  result: AiRagQueryResult | null;
}

/** timings 阶段中文名映射（ai-platform rag pipeline） */
const TIMING_LABELS: Record<string, string> = {
  rewrite_ms: '查询改写',
  embedding_ms: '向量化',
  vector_search_ms: '向量检索',
  keyword_search_ms: '关键词检索',
  fusion_ms: '混合融合',
  rerank_ms: '重排序',
  context_ms: '上下文组装',
  prompt_ms: 'Prompt 构建',
  llm_ms: 'LLM 生成',
  total_ms: '总耗时',
};

export default function AiRagPage() {
  /* ---------- 检索配置 ---------- */
  const [kbs, setKbs] = useState<AiKnowledgeBaseRow[]>([]);
  const [kbLoading, setKbLoading] = useState(true);
  const [kbError, setKbError] = useState<string | null>(null);
  const [models, setModels] = useState<AiModelConfigRow[]>([]);
  const [selectedKbIds, setSelectedKbIds] = useState<number[]>([]);
  const [topK, setTopK] = useState(5);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [rerank, setRerank] = useState(true);
  const [rewrite, setRewrite] = useState(true);
  const [maxContextChars, setMaxContextChars] = useState(6000);
  const [modelConfigId, setModelConfigId] = useState<number | null>(null);

  /* ---------- 问答状态 ---------- */
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [results, setResults] = useState<KbResult[]>([]);
  // 多轮上下文：仅保留成功轮次，服务端上限 20 条
  const [history, setHistory] = useState<AiChatMessageIn[]>([]);

  useEffect(() => {
    aiApi
      .listKnowledgeBases({ page: 1, size: 100 })
      .then((res) => setKbs((res?.records ?? []).filter((k) => k.status === 'active')))
      .catch((e) => setKbError(e instanceof Error ? e.message : '知识库列表加载失败'))
      .finally(() => setKbLoading(false));
    aiApi
      .listAiModels({ page: 1, size: 100 })
      .then((res) => setModels((res?.records ?? []).filter((m) => m.enabled === 1)))
      .catch(() => setModels([]));
  }, []);

  const kbNameMap = useMemo(() => new Map(kbs.map((k) => [k.id, k.name])), [kbs]);

  const handleAsk = async () => {
    const q = question.trim();
    if (!q) {
      message.warning('请输入问题');
      return;
    }
    if (selectedKbIds.length === 0) {
      message.warning('请至少选择一个知识库');
      return;
    }
    setAsking(true);
    // 初始化各知识库的加载态
    setResults(
      selectedKbIds.map((id) => ({
        kbId: id,
        kbName: kbNameMap.get(id) ?? `知识库 #${id}`,
        loading: true,
        error: null,
        result: null,
      })),
    );
    const historyPayload = history.slice(-20);
    const settled = await Promise.allSettled(
      selectedKbIds.map((kbId) =>
        aiApi.ragQuery({
          kb_id: kbId,
          question: q,
          top_k: topK,
          score_threshold: threshold,
          history: historyPayload,
          rewrite,
          rerank,
          max_context_chars: maxContextChars,
          model_config_id: modelConfigId,
        }),
      ),
    );
    const nextResults: KbResult[] = settled.map((s, idx) => ({
      kbId: selectedKbIds[idx],
      kbName: kbNameMap.get(selectedKbIds[idx]) ?? `知识库 #${selectedKbIds[idx]}`,
      loading: false,
      error: s.status === 'rejected' ? (s.reason instanceof Error ? s.reason.message : '查询失败') : null,
      result: s.status === 'fulfilled' ? s.value : null,
    }));
    setResults(nextResults);
    // 至少一个知识库成功时写入多轮上下文（取首个成功答案）
    const firstOk = nextResults.find((r) => r.result);
    if (firstOk?.result) {
      setHistory((h) => [...h, { role: 'user', content: q }, { role: 'assistant', content: firstOk.result!.answer }].slice(-20));
    }
    setAsking(false);
  };

  const renderCitations = (citations: AiRagCitation[]) => {
    if (!citations?.length) return <Empty description="无引用来源" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
    return (
      <List
        size="small"
        dataSource={citations}
        renderItem={(c) => (
          <List.Item key={`${c.index}`} style={{ alignItems: 'flex-start' }}>
            <Space direction="vertical" size={2} style={{ width: '100%' }}>
              <Space size={6} wrap>
                <Tag color="blue">[{c.index}]</Tag>
                <Typography.Text strong>{c.documentName || `文档 #${c.documentId ?? '-'}`}</Typography.Text>
                {c.chunkIndex != null && <Typography.Text type="secondary">切片 #{c.chunkIndex}</Typography.Text>}
                <Tag color={c.score >= 0.5 ? 'green' : 'orange'}>score {c.score.toFixed(4)}</Tag>
              </Space>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {c.snippet}
              </Typography.Text>
            </Space>
          </List.Item>
        )}
      />
    );
  };

  const renderTimings = (timings?: Record<string, number>) => {
    if (!timings) return null;
    const entries = Object.entries(timings);
    if (entries.length === 0) return null;
    return (
      <Descriptions size="small" column={3} bordered styles={{ label: { width: 96 } }}>
        {entries.map(([k, v]) => (
          <Descriptions.Item key={k} label={TIMING_LABELS[k] ?? k}>
            {v} ms
          </Descriptions.Item>
        ))}
      </Descriptions>
    );
  };

  return (
    <PageContainer
      title="RAG 管理"
      description="知识库检索问答：Query 改写 → 混合检索 → Rerank → LLM 生成（含引用与阶段耗时）"
    >
      <Row gutter={16}>
        {/* 左侧：检索配置 */}
        <Col xs={24} lg={7}>
          <Card size="small" title="检索配置">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <div>
                <Typography.Text>知识库（可多选，并行检索）</Typography.Text>
                {kbLoading && <Spin size="small" style={{ marginLeft: 8 }} />}
                {kbError && (
                  <Alert type="error" showIcon style={{ marginTop: 4 }} message={kbError} />
                )}
                <Select
                  mode="multiple"
                  style={{ width: '100%', marginTop: 4 }}
                  placeholder="选择知识库"
                  value={selectedKbIds}
                  onChange={setSelectedKbIds}
                  options={kbs.map((k) => ({ label: `${k.name}（${k.code}）`, value: k.id }))}
                  maxTagCount="responsive"
                />
              </div>
              <Row gutter={8}>
                <Col span={12}>
                  <Typography.Text>Top-K</Typography.Text>
                  <InputNumber min={1} max={50} value={topK} onChange={(v) => setTopK(v ?? 5)} style={{ width: '100%', marginTop: 4 }} />
                </Col>
                <Col span={12}>
                  <Typography.Text>相似度阈值</Typography.Text>
                  <InputNumber
                    min={-1}
                    max={1}
                    step={0.05}
                    value={threshold}
                    onChange={(v) => setThreshold(v)}
                    placeholder="不限"
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </Col>
              </Row>
              <Row gutter={8}>
                <Col span={12}>
                  <Space>
                    <Typography.Text>查询改写</Typography.Text>
                    <Switch checked={rewrite} onChange={setRewrite} size="small" />
                  </Space>
                </Col>
                <Col span={12}>
                  <Space>
                    <Typography.Text>Rerank</Typography.Text>
                    <Switch checked={rerank} onChange={setRerank} size="small" />
                  </Space>
                </Col>
              </Row>
              <Row gutter={8}>
                <Col span={12}>
                  <Typography.Text>上下文字符上限</Typography.Text>
                  <InputNumber
                    min={500}
                    max={32000}
                    step={500}
                    value={maxContextChars}
                    onChange={(v) => setMaxContextChars(v ?? 6000)}
                    style={{ width: '100%', marginTop: 4 }}
                  />
                </Col>
                <Col span={12}>
                  <Typography.Text>模型（缺省默认）</Typography.Text>
                  <Select
                    allowClear
                    style={{ width: '100%', marginTop: 4 }}
                    placeholder="默认模型"
                    value={modelConfigId ?? undefined}
                    onChange={(v) => setModelConfigId(v ?? null)}
                    options={models.map((m) => ({ label: `${m.name}（${m.model_name}）`, value: m.id }))}
                  />
                </Col>
              </Row>
              <Alert
                type="info"
                showIcon
                message={`当前多轮上下文 ${history.length / 2} 轮`}
                action={
                  <Button size="small" icon={<ClearOutlined />} onClick={() => setHistory([])}>
                    清空
                  </Button>
                }
              />
            </Space>
          </Card>
        </Col>

        {/* 右侧：问答区 */}
        <Col xs={24} lg={17}>
          <Card size="small" title="问答">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Space.Compact style={{ width: '100%' }}>
                <Input.TextArea
                  rows={2}
                  maxLength={4000}
                  showCount
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="输入问题，基于所选知识库检索回答（多轮自动携带上下文）"
                />
                <Auth code="ai:rag:query">
                  <Button type="primary" icon={<SearchOutlined />} loading={asking} onClick={() => void handleAsk()}>
                    提问
                  </Button>
                </Auth>
              </Space.Compact>

              {results.length === 0 && !asking && (
                <Empty description="配置知识库后提问，答案将按知识库分卡展示" />
              )}

              {results.map((r) => (
                <Card
                  key={r.kbId}
                  size="small"
                  type="inner"
                  title={
                    <Space>
                      <span>{r.kbName}</span>
                      {r.result && <Tag color="blue">{r.result.model}</Tag>}
                      {r.result && <Tag>{r.result.total_tokens} tokens</Tag>}
                    </Space>
                  }
                >
                  {r.loading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
                  {!r.loading && r.error && (
                    <Alert
                      type="error"
                      showIcon
                      message="查询失败"
                      description={r.error}
                      action={
                        <Button size="small" onClick={() => void handleAsk()}>
                          重试
                        </Button>
                      }
                    />
                  )}
                  {!r.loading && r.result && (
                    <Space direction="vertical" size={10} style={{ width: '100%' }}>
                      {r.result.rewritten_query && (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          改写后查询：{r.result.rewritten_query}
                        </Typography.Text>
                      )}
                      <Markdown content={r.result.answer} />
                      <Collapse
                        size="small"
                        items={[
                          {
                            key: 'citations',
                            label: `引用来源（${r.result.citations?.length ?? 0}）`,
                            children: renderCitations(r.result.citations ?? []),
                          },
                          {
                            key: 'timings',
                            label: '各阶段耗时',
                            children: renderTimings(r.result.timings),
                          },
                        ]}
                      />
                    </Space>
                  )}
                </Card>
              ))}
            </Space>
          </Card>
        </Col>
      </Row>
    </PageContainer>
  );
}

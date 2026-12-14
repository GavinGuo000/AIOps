/**
 * 推理监控（契约 §9：/ml/inference**，透传 model-serving:8003）
 * - 在线预测：选模型 + 版本 → 特征输入（动态表单 / JSON 单条记录）→ 预测结果
 * - 批量预测：粘贴 JSON 记录数组 → batch 接口（受 ML_MAX_BATCH_SIZE 限制）
 * - 推理日志：ml_inference_log 分页查询 + 详情（输入/输出/错误）
 * - LRU 模型缓存统计
 * 权限编码（05_seed）：ml:inference:list（日志查看）/ ml:inference:predict（预测）。
 * 缺陷说明：model-serving 未暴露日志查询端点（api/ml.ts 已注释），日志页签在后端补齐前展示错误态，不造假数据。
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
  Form,
  Input,
  Radio,
  Row,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import { MinusCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { MlCacheInfo, MlInferenceLogRow, MlModelRow, MlModelVersionRow, MlPredictResult } from '@/types/ml';

/** 特征值解析：优先按 JSON 字面量（数值/布尔/null），否则保留字符串 */
function parseFeatureValue(text: string): unknown {
  const t = text.trim();
  if (t === '') return null;
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

/** 预测结果展示（模型信息 + 预测值表） */
function PredictResult({ result }: { result: MlPredictResult }) {
  const rows = (result.predictions ?? []).map((v, i) => ({ idx: i, value: typeof v === 'object' ? JSON.stringify(v) : String(v) }));
  return (
    <>
      <Descriptions bordered column={3} size="small" style={{ marginBottom: 16 }}>
        <Descriptions.Item label="模型">{result.modelName}</Descriptions.Item>
        <Descriptions.Item label="版本">{result.modelVersion || '-'}</Descriptions.Item>
        <Descriptions.Item label="任务类型">{result.taskType || '-'}</Descriptions.Item>
        <Descriptions.Item label="样本数">{result.count}</Descriptions.Item>
        <Descriptions.Item label="耗时">{result.latencyMs} ms</Descriptions.Item>
        <Descriptions.Item label="Doris 回写">{result.dorisWritten ? <Tag color="green">已写入</Tag> : <Tag>未写入</Tag>}</Descriptions.Item>
      </Descriptions>
      {result.dorisError && <Alert type="warning" showIcon message="Doris 回写失败（不影响预测结果）" description={result.dorisError} style={{ marginBottom: 16 }} />}
      <Table
        rowKey="idx"
        size="small"
        columns={[
          { title: '#', dataIndex: 'idx', width: 70 },
          { title: '预测值', dataIndex: 'value' },
        ]}
        dataSource={rows}
        pagination={rows.length > 20 ? { pageSize: 20, showTotal: (t) => `共 ${t} 条` } : false}
        locale={{ emptyText: <Empty description="无预测输出" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
      />
    </>
  );
}

export default function MlInferencePage() {
  const [activeTab, setActiveTab] = useState('online');

  /* ---------- 共享：模型 / 版本选择 ---------- */
  const [models, setModels] = useState<MlModelRow[]>([]);
  const [modelId, setModelId] = useState<number | undefined>();
  const [versions, setVersions] = useState<MlModelVersionRow[]>([]);
  const [modelVersion, setModelVersion] = useState<string | undefined>();

  /* ---------- 缓存统计 ---------- */
  const [cache, setCache] = useState<MlCacheInfo | null>(null);
  const [cacheError, setCacheError] = useState<string | null>(null);
  const [cacheLoading, setCacheLoading] = useState(false);

  /* ---------- 在线预测 ---------- */
  const [inputMode, setInputMode] = useState<'form' | 'json'>('form');
  const [onlineForm] = Form.useForm<{ features: { name: string; value: string }[]; jsonText: string }>();
  const [writeToDoris, setWriteToDoris] = useState(false);
  const [predicting, setPredicting] = useState(false);
  const [predictResult, setPredictResult] = useState<MlPredictResult | null>(null);
  const [predictError, setPredictError] = useState<string | null>(null);

  /* ---------- 批量预测 ---------- */
  const [batchForm] = Form.useForm<{ batchText: string }>();
  const [batchPredicting, setBatchPredicting] = useState(false);
  const [batchResult, setBatchResult] = useState<MlPredictResult | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  /* ---------- 推理日志详情 ---------- */
  const [logDetail, setLogDetail] = useState<MlInferenceLogRow | null>(null);
  const [logDrawerOpen, setLogDrawerOpen] = useState(false);

  useEffect(() => {
    mlApi
      .listModels({ page: 1, size: 500 })
      .then((res) => setModels(res?.records ?? []))
      .catch(() => {});
  }, []);

  const loadCache = useCallback(() => {
    setCacheLoading(true);
    setCacheError(null);
    mlApi
      .inferenceCache()
      .then((res) => setCache(res))
      .catch((e) => setCacheError(e instanceof Error ? e.message : '缓存统计加载失败（model-serving 未连接）'))
      .finally(() => setCacheLoading(false));
  }, []);

  useEffect(() => {
    loadCache();
  }, [loadCache]);

  /** 选择模型 → 加载版本列表 */
  const handleModelChange = (id?: number) => {
    setModelId(id);
    setModelVersion(undefined);
    setVersions([]);
    if (!id) return;
    mlApi
      .listModelVersions(id)
      .then((res) => setVersions(res ?? []))
      .catch(() => {});
  };

  /** 当前选中模型名（payload 同时带 modelId，modelName 便于后端日志展示） */
  const selectedModel = models.find((m) => m.id === modelId);

  /* ---------- 在线预测提交 ---------- */

  const handlePredict = async () => {
    if (!modelId) {
      message.warning('请先选择模型');
      return;
    }
    let features: unknown[];
    if (inputMode === 'form') {
      let values: { features: { name: string; value: string }[] };
      try {
        values = await onlineForm.validateFields();
      } catch {
        return; // 表单校验失败，antd 已展示字段错误
      }
      const record: Record<string, unknown> = {};
      (values.features ?? []).forEach((f) => {
        if (f?.name) record[f.name.trim()] = parseFeatureValue(f.value ?? '');
      });
      if (Object.keys(record).length === 0) {
        message.error('请至少填写一个特征');
        return;
      }
      features = [record];
    } else {
      let values: { jsonText: string };
      try {
        values = await onlineForm.validateFields();
      } catch {
        return;
      }
      features = [JSON.parse(values.jsonText)];
    }
    setPredicting(true);
    setPredictError(null);
    setPredictResult(null);
    try {
      const res = await mlApi.predict({
        modelId,
        modelName: selectedModel?.name,
        modelVersion,
        features,
        writeToDoris,
      });
      setPredictResult(res);
      message.success(`预测完成，共 ${res.count} 条（耗时 ${res.latencyMs}ms）`);
    } catch (e) {
      setPredictError(e instanceof Error ? e.message : '预测失败');
    } finally {
      setPredicting(false);
    }
  };

  /* ---------- 批量预测提交 ---------- */

  const handleBatchPredict = async () => {
    if (!modelId) {
      message.warning('请先选择模型');
      return;
    }
    let values: { batchText: string };
    try {
      values = await batchForm.validateFields();
    } catch {
      return;
    }
    const records = JSON.parse(values.batchText) as unknown[];
    setBatchPredicting(true);
    setBatchError(null);
    setBatchResult(null);
    try {
      const res = await mlApi.batchPredict({
        modelId,
        modelName: selectedModel?.name,
        modelVersion,
        features: records,
        writeToDoris,
      });
      setBatchResult(res);
      message.success(`批量预测完成，共 ${res.count} 条（耗时 ${res.latencyMs}ms）`);
    } catch (e) {
      setBatchError(e instanceof Error ? e.message : '批量预测失败');
    } finally {
      setBatchPredicting(false);
    }
  };

  /* ---------- 日志 ---------- */

  const logsFetcher = useCallback(
    (q: PageParams<{ modelName?: string; status?: string; requestType?: string }>) => mlApi.listInferenceLogs(q),
    [],
  );

  const logColumns: ColumnsType<MlInferenceLogRow> = [
    { title: '时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '模型',
      key: 'model',
      width: 200,
      render: (_, r) => `${r.modelName ?? `#${r.modelId ?? '-'}`} ${r.modelVersion ? `(${r.modelVersion})` : ''}`,
    },
    { title: '类型', dataIndex: 'requestType', width: 100, render: (v) => <Tag color={v === 'BATCH' ? 'purple' : 'blue'}>{v}</Tag> },
    { title: '样本数', dataIndex: 'batchSize', width: 90 },
    { title: '状态', dataIndex: 'status', width: 100, render: (v) => <StatusTag status={v} /> },
    { title: '耗时(ms)', dataIndex: 'latencyMs', width: 100, render: (v) => v ?? '-' },
    { title: '用户', dataIndex: 'userId', width: 110, render: (v) => v || '-' },
    { title: '客户端 IP', dataIndex: 'clientIp', width: 130, render: (v) => v || '-' },
    { title: 'Doris 写入', dataIndex: 'dorisWritten', width: 100, render: (v) => (v === 1 ? <Tag color="green">是</Tag> : '否') },
    { title: 'Trace ID', dataIndex: 'traceId', width: 160, ellipsis: true, render: (v) => v || '-' },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 90,
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          onClick={() => {
            setLogDetail(record);
            setLogDrawerOpen(true);
          }}
        >
          详情
        </Button>
      ),
    },
  ];

  /* ---------- 模型/版本选择器（在线与批量共用） ---------- */

  const modelSelector = (
    <Space wrap style={{ marginBottom: 16 }}>
      <Select
        showSearch
        optionFilterProp="label"
        placeholder="选择模型"
        style={{ width: 260 }}
        value={modelId}
        onChange={handleModelChange}
        options={models.map((m) => ({ label: `${m.name}（${m.framework ?? '-'} · #${m.id}）`, value: m.id }))}
      />
      <Select
        allowClear
        placeholder="版本（缺省生产/最新）"
        style={{ width: 220 }}
        value={modelVersion}
        onChange={setModelVersion}
        options={versions.map((v) => ({ label: `${v.version}（${v.stage}）`, value: v.version }))}
      />
      <Space size={4}>
        <Switch size="small" checked={writeToDoris} onChange={setWriteToDoris} />
        <span style={{ opacity: 0.65 }}>结果写入 Doris</span>
      </Space>
    </Space>
  );

  /** JSON 记录数组校验（批量） */
  const batchRule = {
    validator: (_: unknown, value: string) => {
      if (!value || !value.trim()) return Promise.reject(new Error('请粘贴 JSON 记录数组'));
      try {
        const v = JSON.parse(value);
        if (!Array.isArray(v) || v.length === 0) return Promise.reject(new Error('必须是非空 JSON 数组'));
        if (!v.every((r) => r && typeof r === 'object' && !Array.isArray(r))) return Promise.reject(new Error('数组元素必须是 JSON 对象（特征记录）'));
        return Promise.resolve();
      } catch (e) {
        if (e instanceof Error && e.message.includes('JSON 数组')) throw e;
        return Promise.reject(new Error('JSON 解析失败，请检查格式'));
      }
    },
  };

  /** JSON 单条记录校验（在线 JSON 模式） */
  const singleRule = {
    validator: (_: unknown, value: string) => {
      if (!value || !value.trim()) return Promise.reject(new Error('请输入特征 JSON 对象'));
      try {
        const v = JSON.parse(value);
        if (typeof v !== 'object' || v === null || Array.isArray(v)) return Promise.reject(new Error('必须是 JSON 对象，如 {"amount": 99.9}'));
        return Promise.resolve();
      } catch {
        return Promise.reject(new Error('JSON 解析失败，请检查格式'));
      }
    },
  };

  return (
    <PageContainer title="推理监控" description="model-serving 在线/批量预测、LRU 模型缓存与推理日志审计">
      {/* 缓存统计条 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small">
            <Statistic title="缓存命中" value={cache?.hits ?? '-'} loading={cacheLoading} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic title="缓存未命中" value={cache?.misses ?? '-'} loading={cacheLoading} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic title="已加载模型" value={cache ? `${cache.currsize} / ${cache.maxsize}` : '-'} loading={cacheLoading} />
          </Card>
        </Col>
        <Col span={6} style={{ display: 'flex', alignItems: 'center' }}>
          <Button icon={<ReloadOutlined />} onClick={loadCache} loading={cacheLoading}>
            刷新缓存统计
          </Button>
        </Col>
      </Row>
      {cacheError && <Alert type="warning" showIcon message="模型缓存统计不可用" description={cacheError} style={{ marginBottom: 16 }} />}

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'online',
            label: '在线预测',
            children: (
              <Auth code="ml:inference:predict" fallback={<Alert type="warning" showIcon message="无权限执行预测（ml:inference:predict）" />}>
                {modelSelector}
                <Radio.Group
                  value={inputMode}
                  onChange={(e) => setInputMode(e.target.value)}
                  style={{ marginBottom: 16 }}
                  options={[
                    { label: '特征表单', value: 'form' },
                    { label: 'JSON 模式', value: 'json' },
                  ]}
                  optionType="button"
                />
                <Form form={onlineForm} layout="vertical" preserve={false}>
                  {inputMode === 'form' ? (
                    <Form.List
                      name="features"
                      initialValue={[
                        { name: '', value: '' },
                      ]}
                    >
                      {(fields, { add, remove }, { errors }) => (
                        <>
                          {fields.map((field) => (
                            <Space key={field.key} align="baseline" style={{ display: 'flex', marginBottom: 4 }}>
                              <Form.Item
                                name={[field.name, 'name']}
                                rules={[{ required: true, message: '特征名必填' }]}
                                style={{ marginBottom: 8 }}
                              >
                                <Input placeholder="特征名，如 amount" style={{ width: 220 }} allowClear />
                              </Form.Item>
                              <Form.Item name={[field.name, 'value']} style={{ marginBottom: 8 }}>
                                <Input placeholder="值（数值/布尔按 JSON 字面量解析），如 99.9" style={{ width: 280 }} allowClear />
                              </Form.Item>
                              <Button type="text" danger icon={<MinusCircleOutlined />} onClick={() => remove(field.name)} />
                            </Space>
                          ))}
                          <Space style={{ marginBottom: 16 }}>
                            <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ name: '', value: '' })}>
                              添加特征
                            </Button>
                            <Form.ErrorList errors={errors} />
                          </Space>
                        </>
                      )}
                    </Form.List>
                  ) : (
                    <Form.Item
                      name="jsonText"
                      label="特征记录（单条 JSON 对象）"
                      rules={[singleRule]}
                      extra='如 {"product_id": 1001, "stat_date": "2026-12-01", "amount": 299.5}'
                    >
                      <Input.TextArea rows={6} placeholder='{"amount": 99.9, "status": 1}' />
                    </Form.Item>
                  )}
                  <Space>
                    <Auth code="ml:inference:predict">
                      <Button type="primary" loading={predicting} disabled={!modelId} onClick={handlePredict}>
                        执行预测
                      </Button>
                    </Auth>
                    {predictResult && (
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => {
                          setPredictResult(null);
                          onlineForm.resetFields(inputMode === 'form' ? ['features'] : ['jsonText']);
                        }}
                      >
                        清空结果
                      </Button>
                    )}
                  </Space>
                </Form>
                <div style={{ marginTop: 16 }}>
                  {predictError && (
                    <Alert type="error" showIcon message="预测失败" description={predictError} style={{ marginBottom: 16 }} />
                  )}
                  {predictResult ? (
                    <PredictResult result={predictResult} />
                  ) : (
                    !predictError && !predicting && <Empty description="选择模型并输入特征后执行预测" />
                  )}
                </div>
              </Auth>
            ),
          },
          {
            key: 'batch',
            label: '批量预测',
            children: (
              <Auth code="ml:inference:predict" fallback={<Alert type="warning" showIcon message="无权限执行预测（ml:inference:predict）" />}>
                {modelSelector}
                <Form form={batchForm} layout="vertical" preserve={false}>
                  <Form.Item
                    name="batchText"
                    label="特征记录数组（JSON）"
                    rules={[batchRule]}
                    extra='粘贴记录数组，如 [{"amount": 10}, {"amount": 20}]；单次上限受服务端 ML_MAX_BATCH_SIZE 限制'
                  >
                    <Input.TextArea rows={8} placeholder={'[\n  {"product_id": 1001, "amount": 199.0},\n  {"product_id": 1002, "amount": 88.5}\n]'} />
                  </Form.Item>
                  <Button type="primary" loading={batchPredicting} disabled={!modelId} onClick={handleBatchPredict}>
                    执行批量预测
                  </Button>
                </Form>
                <div style={{ marginTop: 16 }}>
                  {batchError && <Alert type="error" showIcon message="批量预测失败" description={batchError} style={{ marginBottom: 16 }} />}
                  {batchResult ? (
                    <PredictResult result={batchResult} />
                  ) : (
                    !batchError && !batchPredicting && <Empty description="粘贴 JSON 数组后执行批量预测" />
                  )}
                </div>
              </Auth>
            ),
          },
          {
            key: 'logs',
            label: '推理日志',
            children: (
              <Auth code="ml:inference:list" fallback={<Alert type="warning" showIcon message="无权限查看推理日志（ml:inference:list）" />}>
                <Alert
                  type="info"
                  showIcon
                  message="后端缺口提示"
                  description="model-serving 当前仅将推理日志落库 ml_inference_log，尚未暴露 /ml/inference/logs 查询端点；后端补齐前本列表将展示加载失败状态（不造假数据）。"
                  style={{ marginBottom: 16 }}
                />
                <SearchTable<MlInferenceLogRow, { modelName?: string; status?: string; requestType?: string }>
                  columns={logColumns}
                  fetcher={logsFetcher}
                  searchItems={[
                    { name: 'modelName', label: '模型名称' },
                    {
                      name: 'status',
                      label: '状态',
                      type: 'select',
                      options: [
                        { label: '成功 SUCCESS', value: 'SUCCESS' },
                        { label: '失败 FAILED', value: 'FAILED' },
                      ],
                    },
                    {
                      name: 'requestType',
                      label: '类型',
                      type: 'select',
                      options: [
                        { label: '单条 PREDICT', value: 'PREDICT' },
                        { label: '批量 BATCH', value: 'BATCH' },
                      ],
                    },
                  ]}
                />
              </Auth>
            ),
          },
        ]}
      />

      {/* 推理日志详情抽屉 */}
      <Drawer title={`推理日志详情${logDetail ? ` - #${logDetail.id}` : ''}`} width={640} open={logDrawerOpen} onClose={() => setLogDrawerOpen(false)}>
        {logDetail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="时间">{formatDateTime(logDetail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="模型">{`${logDetail.modelName ?? '-'}（${logDetail.modelVersion ?? '-'}）`}</Descriptions.Item>
            <Descriptions.Item label="请求类型 / 样本数">{`${logDetail.requestType} / ${logDetail.batchSize}`}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={logDetail.status} />
            </Descriptions.Item>
            <Descriptions.Item label="耗时">{logDetail.latencyMs != null ? `${logDetail.latencyMs} ms` : '-'}</Descriptions.Item>
            <Descriptions.Item label="用户 / IP">{`${logDetail.userId ?? '-'} / ${logDetail.clientIp ?? '-'}`}</Descriptions.Item>
            <Descriptions.Item label="Trace ID">{logDetail.traceId || '-'}</Descriptions.Item>
            <Descriptions.Item label="部署 ID">{logDetail.deploymentId ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="Doris 写入">{logDetail.dorisWritten === 1 ? '是' : '否'}</Descriptions.Item>
            {logDetail.errorMessage && <Descriptions.Item label="错误信息">{logDetail.errorMessage}</Descriptions.Item>}
            <Descriptions.Item label="输入特征">
              <pre style={{ margin: 0, maxHeight: 200, overflow: 'auto' }}>{logDetail.inputJson ? JSON.stringify(logDetail.inputJson, null, 2) : '-'}</pre>
            </Descriptions.Item>
            <Descriptions.Item label="预测输出">
              <pre style={{ margin: 0, maxHeight: 200, overflow: 'auto' }}>{logDetail.outputJson ? JSON.stringify(logDetail.outputJson, null, 2) : '-'}</pre>
            </Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>
    </PageContainer>
  );
}

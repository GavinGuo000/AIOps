/**
 * 模型评估（契约 §9：/ml/evaluation/**，透传 ml-api，响应 camelCase）
 * 四个工作台：模型真实评估 / 分类指标 / 回归指标 / 聚类指标。
 * 分类结果含混淆矩阵（ECharts 热力图）与逐类指标；所有提交按钮受 ml:evaluation:create 权限控制。
 */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Empty, Form, Input, InputNumber, Select, Space, Spin, Table, Tabs, Tag, message } from 'antd';
import { ExperimentOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import ReactECharts from 'echarts-for-react';
import PageContainer from '@/components/PageContainer';
import Auth from '@/components/Auth';
import * as mlApi from '@/api/ml';
import type {
  MlClassificationMetrics,
  MlClusteringMetrics,
  MlDatasetRow,
  MlModelEvalResult,
  MlModelRow,
  MlRegressionMetrics,
} from '@/types/ml';

/** 解析 JSON 数组文本 */
function parseArray(text: string): unknown[] {
  const v = JSON.parse(text);
  if (!Array.isArray(v)) throw new Error('必须是 JSON 数组');
  return v;
}

/** 混淆矩阵热力图 */
function ConfusionMatrix({ matrix, labels }: { matrix: number[][]; labels: unknown[] }) {
  const data: [number, number, number][] = [];
  matrix.forEach((row, i) => row.forEach((v, j) => data.push([j, i, v])));
  const max = Math.max(1, ...data.map((d) => d[2]));
  const option = {
    tooltip: { position: 'top' },
    grid: { height: '70%', top: '10%' },
    xAxis: { type: 'category', data: labels.map(String), name: '预测', splitArea: { show: true } },
    yAxis: { type: 'category', data: labels.map(String), name: '真实', splitArea: { show: true } },
    visualMap: { min: 0, max, calculable: true, orient: 'horizontal', left: 'center', bottom: '0%', inRange: { color: ['#f7fbff', '#6baed6', '#08306b'] } },
    series: [{ name: '混淆矩阵', type: 'heatmap', data, label: { show: true }, emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0,0,0,0.5)' } } }],
  };
  return <ReactECharts option={option} style={{ height: 380 }} notMerge />;
}

/** 分类指标展示 */
function ClassificationView({ m }: { m: MlClassificationMetrics }) {
  const perClassRows = Object.entries(m.perClass ?? {}).map(([label, v]) => ({ label, ...v }));
  const perClassColumns: ColumnsType<{ label: string; precision: number; recall: number; f1: number; support: number }> = [
    { title: '类别', dataIndex: 'label', width: 120 },
    { title: '精确率', dataIndex: 'precision', width: 110, render: (v) => v.toFixed(4) },
    { title: '召回率', dataIndex: 'recall', width: 110, render: (v) => v.toFixed(4) },
    { title: 'F1', dataIndex: 'f1', width: 110, render: (v) => v.toFixed(4) },
    { title: '支持数', dataIndex: 'support', width: 100 },
  ];
  return (
    <>
      <Descriptions bordered column={3} size="small" style={{ marginBottom: 16 }}>
        <Descriptions.Item label="准确率">{m.accuracy.toFixed(4)}</Descriptions.Item>
        <Descriptions.Item label="宏精确率">{m.precisionMacro.toFixed(4)}</Descriptions.Item>
        <Descriptions.Item label="宏召回率">{m.recallMacro.toFixed(4)}</Descriptions.Item>
        <Descriptions.Item label="宏 F1">{m.f1Macro.toFixed(4)}</Descriptions.Item>
        <Descriptions.Item label="加权 F1">{m.f1Weighted.toFixed(4)}</Descriptions.Item>
        <Descriptions.Item label="ROC AUC">{m.rocAuc != null ? m.rocAuc.toFixed(4) : '-'}</Descriptions.Item>
      </Descriptions>
      <h4>混淆矩阵</h4>
      <ConfusionMatrix matrix={m.confusionMatrix} labels={m.labels} />
      <h4>逐类指标</h4>
      <Table rowKey="label" size="small" columns={perClassColumns} dataSource={perClassRows} pagination={false} />
    </>
  );
}

/** 回归指标展示 */
function RegressionView({ m }: { m: MlRegressionMetrics }) {
  return (
    <Descriptions bordered column={2} size="small">
      <Descriptions.Item label="MSE">{m.mse.toFixed(6)}</Descriptions.Item>
      <Descriptions.Item label="RMSE">{m.rmse.toFixed(6)}</Descriptions.Item>
      <Descriptions.Item label="MAE">{m.mae.toFixed(6)}</Descriptions.Item>
      <Descriptions.Item label="R²">{m.r2 != null ? m.r2.toFixed(6) : '-'}</Descriptions.Item>
    </Descriptions>
  );
}

/** 聚类指标展示 */
function ClusteringView({ m }: { m: MlClusteringMetrics }) {
  return (
    <Descriptions bordered column={2} size="small">
      <Descriptions.Item label="轮廓系数">{m.silhouette != null ? m.silhouette.toFixed(4) : '-'}</Descriptions.Item>
      <Descriptions.Item label="Davies-Bouldin">{m.daviesBouldin != null ? m.daviesBouldin.toFixed(4) : '-'}</Descriptions.Item>
      <Descriptions.Item label="簇数">{m.nClusters}</Descriptions.Item>
      <Descriptions.Item label="有效">{m.valid ? '是' : '否'}</Descriptions.Item>
      {m.reason && <Descriptions.Item label="说明">{m.reason}</Descriptions.Item>}
    </Descriptions>
  );
}

/** 按指标形状自动选择展示组件 */
function MetricsAuto({ metrics }: { metrics: MlClassificationMetrics | MlRegressionMetrics | MlClusteringMetrics }) {
  if ('accuracy' in metrics) return <ClassificationView m={metrics} />;
  if ('mse' in metrics) return <RegressionView m={metrics} />;
  return <ClusteringView m={metrics as MlClusteringMetrics} />;
}

/** JSON 数组校验规则 */
const arrayRule = {
  validator: (_: unknown, value: string) => {
    if (!value || !value.trim()) return Promise.reject(new Error('请输入 JSON 数组'));
    try {
      parseArray(value);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(new Error(e instanceof Error ? e.message : 'JSON 解析失败'));
    }
  },
};

export default function MlEvaluationPage() {
  const [models, setModels] = useState<MlModelRow[]>([]);
  const [datasets, setDatasets] = useState<MlDatasetRow[]>([]);

  useEffect(() => {
    mlApi.listModels({ page: 1, size: 500 }).then((res) => setModels(res.records ?? [])).catch(() => {});
    mlApi.listDatasets({ page: 1, size: 500 }).then((res) => setDatasets(res.records ?? [])).catch(() => {});
  }, []);

  return (
    <PageContainer title="模型评估" description="在真实数据集上评估模型，或直接提交真值/预测值计算分类、回归、聚类指标">
      <Tabs
        items={[
          { key: 'model', label: '模型评估', children: <ModelEvalTab models={models} datasets={datasets} /> },
          { key: 'classification', label: '分类指标', children: <ClassificationTab /> },
          { key: 'regression', label: '回归指标', children: <RegressionTab /> },
          { key: 'clustering', label: '聚类指标', children: <ClusteringTab /> },
        ]}
      />
    </PageContainer>
  );
}

/** 模型真实评估页签 */
function ModelEvalTab({ models, datasets }: { models: MlModelRow[]; datasets: MlDatasetRow[] }) {
  const [form] = Form.useForm<{ modelId: number; modelVersion?: string; datasetId: number; targetColumn?: string; featureColumns?: string[]; limit?: number }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MlModelEvalResult | null>(null);

  const handleSubmit = async () => {
    let values: { modelId: number; modelVersion?: string; datasetId: number; targetColumn?: string; featureColumns?: string[]; limit?: number };
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await mlApi.evalModel({
        modelId: values.modelId,
        modelVersion: values.modelVersion,
        datasetId: values.datasetId,
        targetColumn: values.targetColumn,
        featureColumns: values.featureColumns,
        limit: values.limit,
      });
      setResult(res);
      message.success('评估完成');
    } catch (e) {
      setError(e instanceof Error ? e.message : '评估失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Spin spinning={loading}>
      <Form form={form} layout="vertical" style={{ maxWidth: 720 }}>
        <Space size="large" style={{ display: 'flex' }}>
          <Form.Item name="modelId" label="模型" rules={[{ required: true, message: '请选择模型' }]} style={{ flex: 1 }}>
            <Select showSearch optionFilterProp="label" placeholder="选择平台模型" options={models.map((m) => ({ label: `${m.name}（#${m.id}）`, value: m.id }))} />
          </Form.Item>
          <Form.Item name="modelVersion" label="模型版本" style={{ flex: 1 }}>
            <Input placeholder="可选，缺省最新版本" allowClear />
          </Form.Item>
        </Space>
        <Space size="large" style={{ display: 'flex' }}>
          <Form.Item name="datasetId" label="评估数据集" rules={[{ required: true, message: '请选择数据集' }]} style={{ flex: 1 }}>
            <Select showSearch optionFilterProp="label" placeholder="选择数据集" options={datasets.map((d) => ({ label: `${d.name}（#${d.id}）`, value: d.id }))} />
          </Form.Item>
          <Form.Item name="limit" label="评估行数上限" style={{ flex: 1 }}>
            <InputNumber min={1} precision={0} style={{ width: '100%' }} placeholder="可选" />
          </Form.Item>
        </Space>
        <Space size="large" style={{ display: 'flex' }}>
          <Form.Item name="targetColumn" label="目标列" style={{ flex: 1 }}>
            <Input placeholder="可选" allowClear />
          </Form.Item>
          <Form.Item name="featureColumns" label="特征列" style={{ flex: 2 }}>
            <Select mode="tags" placeholder="可选，回车分隔" />
          </Form.Item>
        </Space>
        <Auth code="ml:evaluation:create">
          <Button type="primary" icon={<ExperimentOutlined />} onClick={handleSubmit}>
            开始评估
          </Button>
        </Auth>
      </Form>

      {error && <Alert type="error" showIcon message="评估失败" description={error} style={{ marginTop: 16 }} />}
      {result && (
        <div style={{ marginTop: 24 }}>
          <Descriptions bordered column={3} size="small" style={{ marginBottom: 16 }}>
            <Descriptions.Item label="模型">{result.modelName}</Descriptions.Item>
            <Descriptions.Item label="版本">{result.modelVersion}</Descriptions.Item>
            <Descriptions.Item label="任务类型">
              <Tag>{result.taskType}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="评估行数">{result.rowCount}</Descriptions.Item>
          </Descriptions>
          {result.metrics && <MetricsAuto metrics={result.metrics} />}
          <h4 style={{ marginTop: 16 }}>预测样例（前 20 条）</h4>
          <pre style={{ background: '#f6f8fa', padding: 12, borderRadius: 6, maxHeight: 200, overflow: 'auto' }}>{JSON.stringify(result.predictions.slice(0, 20), null, 2)}</pre>
        </div>
      )}
      {!result && !error && !loading && <Empty description="尚未执行评估" style={{ marginTop: 48 }} />}
    </Spin>
  );
}

/** 分类指标页签 */
function ClassificationTab() {
  const [form] = Form.useForm<{ yTrue: string; yPred: string; yScore?: string; labels?: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MlClassificationMetrics | null>(null);

  const handleSubmit = async () => {
    let values: { yTrue: string; yPred: string; yScore?: string; labels?: string };
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await mlApi.evalClassification({
        yTrue: parseArray(values.yTrue),
        yPred: parseArray(values.yPred),
        yScore: values.yScore ? (parseArray(values.yScore) as number[] | number[][]) : undefined,
        labels: values.labels ? parseArray(values.labels) : undefined,
      });
      setResult(res);
      message.success('计算完成');
    } catch (e) {
      setError(e instanceof Error ? e.message : '计算失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Spin spinning={loading}>
      <Form form={form} layout="vertical" style={{ maxWidth: 720 }}>
        <Form.Item name="yTrue" label="真实标签 yTrue（JSON 数组）" rules={[arrayRule]}>
          <Input.TextArea rows={2} placeholder='如 [0, 1, 1, 0]' />
        </Form.Item>
        <Form.Item name="yPred" label="预测标签 yPred（JSON 数组）" rules={[arrayRule]}>
          <Input.TextArea rows={2} placeholder='如 [0, 1, 0, 0]' />
        </Form.Item>
        <Form.Item name="yScore" label="预测概率 yScore（可选，JSON 数组）">
          <Input.TextArea rows={2} placeholder='如 [0.1, 0.9, 0.4, 0.2] 或二维数组' />
        </Form.Item>
        <Form.Item name="labels" label="类别标签 labels（可选，JSON 数组）">
          <Input placeholder='如 [0, 1]' />
        </Form.Item>
        <Auth code="ml:evaluation:create">
          <Button type="primary" onClick={handleSubmit}>
            计算分类指标
          </Button>
        </Auth>
      </Form>
      {error && <Alert type="error" showIcon message="计算失败" description={error} style={{ marginTop: 16 }} />}
      {result && <div style={{ marginTop: 24 }}><ClassificationView m={result} /></div>}
      {!result && !error && !loading && <Empty description="尚未计算" style={{ marginTop: 48 }} />}
    </Spin>
  );
}

/** 回归指标页签 */
function RegressionTab() {
  const [form] = Form.useForm<{ yTrue: string; yPred: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MlRegressionMetrics | null>(null);

  const handleSubmit = async () => {
    let values: { yTrue: string; yPred: string };
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await mlApi.evalRegression({ yTrue: parseArray(values.yTrue) as number[], yPred: parseArray(values.yPred) as number[] });
      setResult(res);
      message.success('计算完成');
    } catch (e) {
      setError(e instanceof Error ? e.message : '计算失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Spin spinning={loading}>
      <Form form={form} layout="vertical" style={{ maxWidth: 720 }}>
        <Form.Item name="yTrue" label="真实值 yTrue（JSON 数组）" rules={[arrayRule]}>
          <Input.TextArea rows={2} placeholder='如 [1.0, 2.0, 3.0]' />
        </Form.Item>
        <Form.Item name="yPred" label="预测值 yPred（JSON 数组）" rules={[arrayRule]}>
          <Input.TextArea rows={2} placeholder='如 [1.1, 1.9, 3.2]' />
        </Form.Item>
        <Auth code="ml:evaluation:create">
          <Button type="primary" onClick={handleSubmit}>
            计算回归指标
          </Button>
        </Auth>
      </Form>
      {error && <Alert type="error" showIcon message="计算失败" description={error} style={{ marginTop: 16 }} />}
      {result && <div style={{ marginTop: 24 }}><RegressionView m={result} /></div>}
      {!result && !error && !loading && <Empty description="尚未计算" style={{ marginTop: 48 }} />}
    </Spin>
  );
}

/** 聚类指标页签 */
function ClusteringTab() {
  const [form] = Form.useForm<{ x: string; labels: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MlClusteringMetrics | null>(null);

  const handleSubmit = async () => {
    let values: { x: string; labels: string };
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await mlApi.evalClustering({ x: parseArray(values.x) as number[][], labels: parseArray(values.labels) as number[] });
      setResult(res);
      message.success('计算完成');
    } catch (e) {
      setError(e instanceof Error ? e.message : '计算失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Spin spinning={loading}>
      <Form form={form} layout="vertical" style={{ maxWidth: 720 }}>
        <Form.Item name="x" label="样本特征 x（二维 JSON 数组）" rules={[arrayRule]}>
          <Input.TextArea rows={3} placeholder='如 [[1,2],[1.5,1.8],[5,8],[8,8]]' />
        </Form.Item>
        <Form.Item name="labels" label="簇标签 labels（JSON 数组）" rules={[arrayRule]}>
          <Input.TextArea rows={2} placeholder='如 [0,0,1,1]' />
        </Form.Item>
        <Auth code="ml:evaluation:create">
          <Button type="primary" onClick={handleSubmit}>
            计算聚类指标
          </Button>
        </Auth>
      </Form>
      {error && <Alert type="error" showIcon message="计算失败" description={error} style={{ marginTop: 16 }} />}
      {result && <div style={{ marginTop: 24 }}><ClusteringView m={result} /></div>}
      {!result && !error && !loading && <Empty description="尚未计算" style={{ marginTop: 48 }} />}
    </Spin>
  );
}
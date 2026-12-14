/**
 * 算法中心（契约 §9：/ml/algorithms，透传 ml-api catalog，非分页）
 * 框架过滤 + 名称搜索（前端过滤）+ 算法卡片表格 + 参数说明详情。只读目录，无写操作。
 * 注意：算法元数据 task_type 为 snake_case，params 使用 default/choices/min/max 命名。
 */
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Empty, Input, Select, Space, Spin, Table, Tag } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import * as mlApi from '@/api/ml';
import type { MlAlgorithmMeta, MlAlgorithmParamSpec } from '@/types/ml';

/** 框架选项 */
const FRAMEWORKS = ['sklearn', 'xgboost', 'pytorch', 'spark-ml'].map((v) => ({ label: v, value: v }));
/** 框架标签颜色 */
const FRAMEWORK_COLOR: Record<string, string> = { sklearn: 'blue', xgboost: 'orange', pytorch: 'red', 'spark-ml': 'purple' };
/** 任务类型中文 */
const TASK_TYPE_TEXT: Record<string, string> = { classification: '分类', regression: '回归', clustering: '聚类', 'deep-learning': '深度学习' };

export default function MlAlgorithmsPage() {
  const [framework, setFramework] = useState<string | undefined>();
  const [keyword, setKeyword] = useState('');
  const [data, setData] = useState<MlAlgorithmMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<MlAlgorithmMeta | null>(null);

  /** 加载算法列表（framework 过滤由后端处理） */
  const load = useCallback((fw?: string) => {
    setLoading(true);
    setError(null);
    mlApi
      .listAlgorithms(fw)
      .then((res) => setData(res ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : '算法列表加载失败'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(framework);
  }, [framework, load]);

  /** 打开参数详情（拉取单个算法完整元数据） */
  const openDetail = (record: MlAlgorithmMeta) => {
    setDetail(record);
    setDrawerOpen(true);
    mlApi
      .getAlgorithm(record.name)
      .then((full) => setDetail(full))
      .catch(() => {
        // 保留列表行数据
      });
  };

  // 名称/描述前端过滤
  const filtered = data.filter((a) => !keyword || a.name.toLowerCase().includes(keyword.toLowerCase()) || (a.description ?? '').toLowerCase().includes(keyword.toLowerCase()));

  const columns: ColumnsType<MlAlgorithmMeta> = [
    { title: '算法名称', dataIndex: 'name', width: 200 },
    { title: '框架', dataIndex: 'framework', width: 120, render: (v) => <Tag color={FRAMEWORK_COLOR[v] ?? 'default'}>{v}</Tag> },
    { title: '任务类型', dataIndex: 'task_type', width: 120, render: (v) => <Tag>{TASK_TYPE_TEXT[v] ?? v}</Tag> },
    { title: '描述', dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    { title: '参数个数', width: 100, render: (_, r) => r.params?.length ?? 0 },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 120,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => openDetail(record)}>
          参数说明
        </Button>
      ),
    },
  ];

  const paramColumns: ColumnsType<MlAlgorithmParamSpec> = [
    { title: '参数名', dataIndex: 'name', width: 160 },
    { title: '类型', dataIndex: 'type', width: 100, render: (v) => <Tag>{v}</Tag> },
    { title: '默认值', dataIndex: 'default', width: 120, render: (v) => (v === undefined || v === null ? '-' : String(v)) },
    { title: '取值范围', width: 160, render: (_, r) => (r.min !== undefined || r.max !== undefined ? `${r.min ?? '-∞'} ~ ${r.max ?? '+∞'` : '-') },
    { title: '可选值', dataIndex: 'choices', width: 180, render: (v: unknown[] | undefined) => (v?.length ? v.map((c) => String(c)).join(', ') : '-') },
    { title: '说明', dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
  ];

  return (
    <PageContainer title="算法中心" description="平台内置算法目录（sklearn / xgboost / pytorch / spark-ml），训练任务据此选择算法与超参数">
      <Space style={{ marginBottom: 16 }} wrap>
        <Select allowClear placeholder="按框架过滤" style={{ width: 180 }} options={FRAMEWORKS} value={framework} onChange={(v) => setFramework(v)} />
        <Input allowClear placeholder="搜索算法名称/描述" style={{ width: 240 }} prefix={<SearchOutlined />} value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        <Button icon={<ReloadOutlined />} onClick={() => load(framework)}>
          刷新
        </Button>
      </Space>

      {error && <Alert type="error" showIcon message="算法列表加载失败" description={error} style={{ marginBottom: 16 }} action={<Button size="small" onClick={() => load(framework)}>重试</Button>} />}

      <Spin spinning={loading}>
        <Table<MlAlgorithmMeta>
          rowKey="name"
          columns={columns}
          dataSource={filtered}
          pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `共 ${t} 个算法` }}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: <Empty description="暂无算法" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        />
      </Spin>

      {/* 参数说明抽屉 */}
      <Drawer title={`算法参数${detail ? ` - ${detail.name}` : ''}`} width={760} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <>
            <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
              <Descriptions.Item label="框架">
                <Tag color={FRAMEWORK_COLOR[detail.framework] ?? 'default'}>{detail.framework}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="任务类型">{TASK_TYPE_TEXT[detail.task_type] ?? detail.task_type}</Descriptions.Item>
              <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            </Descriptions>
            <Table<MlAlgorithmParamSpec>
              rowKey="name"
              size="small"
              title={() => '超参数说明'}
              columns={paramColumns}
              dataSource={detail.params ?? []}
              pagination={false}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <Empty description="该算法无可配置参数" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
          </>
        )}
      </Drawer>
    </PageContainer>
  );
}
/**
 * Kafka 管理（契约 §9 kafka：AdminClient 实时查询）
 * Topic 列表/创建/删除 + Partition 信息 + Consumer Group + 消息积压（lag）+ 消息抽样（JSON 格式化）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as kafkaApi from '@/api/kafka';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type {
  KafkaConsumerGroup,
  KafkaMessage,
  KafkaPartition,
  KafkaTopic,
} from '@/types/datasource';
import type { KafkaLag, KafkaLagPartition, KafkaTopicForm } from '@/types/ingestion';

/** 消费组状态映射（Kafka 原生状态） */
const GROUP_STATE_MAP = {
  Stable: ['稳定', 'green'],
  Empty: ['空闲', 'default'],
  Dead: ['已消亡', 'red'],
  PreparingRebalance: ['再平衡中', 'processing'],
  CompletingRebalance: ['再平衡中', 'processing'],
} as Record<string, [string, string]>;

/** 消息值 JSON 格式化（非 JSON 原样展示） */
function formatMessageValue(value?: string): string {
  if (value === undefined || value === null || value === '') return '（空消息）';
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export default function KafkaPage() {
  const topicActionRef = useRef<SearchTableAction>();
  const [createForm] = Form.useForm<KafkaTopicForm>();

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  /* ---------- 消费组 ---------- */
  const [groups, setGroups] = useState<KafkaConsumerGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState('');

  /* ---------- 分区抽屉 ---------- */
  const [partTopic, setPartTopic] = useState<KafkaTopic | null>(null);
  const [partitions, setPartitions] = useState<KafkaPartition[]>([]);
  const [partLoading, setPartLoading] = useState(false);
  const [partError, setPartError] = useState<string | null>(null);

  /* ---------- 积压抽屉 ---------- */
  const [lagTopic, setLagTopic] = useState<KafkaTopic | null>(null);
  const [lagGroup, setLagGroup] = useState<string>('');
  const [lag, setLag] = useState<KafkaLag | null>(null);
  const [lagLoading, setLagLoading] = useState(false);
  const [lagError, setLagError] = useState<string | null>(null);

  /* ---------- 消息抽样抽屉 ---------- */
  const [msgTopic, setMsgTopic] = useState<KafkaTopic | null>(null);
  const [msgLimit, setMsgLimit] = useState(10);
  const [messages, setMessages] = useState<KafkaMessage[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);

  /** 消费组加载（消费组 Tab 与积压抽屉共用） */
  const loadGroups = useCallback(async () => {
    setGroupsLoading(true);
    setGroupsError(null);
    try {
      const res = await kafkaApi.listConsumerGroups();
      setGroups(res ?? []);
    } catch (e) {
      setGroupsError(e instanceof Error ? e.message : '消费组加载失败');
      setGroups([]);
    } finally {
      setGroupsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  /** Topic 列表：AdminClient 全量返回，前端按名称过滤 + 分页（真实数据） */
  const topicFetcher = useCallback(async (q: PageParams<{ name?: string }>) => {
    const all = await kafkaApi.listTopics();
    const list = (all ?? []).map((t) => ({ ...t, name: t.name ?? t.topicName ?? '' }));
    const keyword = q.name ? String(q.name).toLowerCase() : '';
    const filtered = keyword ? list.filter((t) => t.name.toLowerCase().includes(keyword)) : list;
    const start = (q.page - 1) * q.size;
    return { records: filtered.slice(start, start + q.size), total: filtered.length, page: q.page, size: q.size };
  }, []);

  /* ---------- Topic 创建 / 删除 ---------- */

  const openCreate = () => {
    createForm.resetFields();
    createForm.setFieldsValue({ partitions: 3, replicationFactor: 1, cleanupPolicy: 'delete', retentionMs: 604800000 });
    setCreateOpen(true);
  };

  const handleCreate = async () => {
    let values: KafkaTopicForm;
    try {
      values = await createForm.validateFields();
    } catch {
      return;
    }
    setCreating(true);
    try {
      await kafkaApi.createTopic(values);
      message.success(`Topic「${values.name}」创建成功`);
      setCreateOpen(false);
      topicActionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (name: string) => {
    try {
      await kafkaApi.deleteTopic(name);
      message.success(`Topic「${name}」已删除`);
      topicActionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /* ---------- 分区 / 积压 / 消息 ---------- */

  const loadPartitions = async (topic: KafkaTopic) => {
    setPartLoading(true);
    setPartError(null);
    try {
      const res = await kafkaApi.getPartitions(topic.name);
      setPartitions(res ?? []);
    } catch (e) {
      setPartError(e instanceof Error ? e.message : '分区信息加载失败');
      setPartitions([]);
    } finally {
      setPartLoading(false);
    }
  };

  const openPartitions = (topic: KafkaTopic) => {
    setPartTopic(topic);
    setPartitions([]);
    void loadPartitions(topic);
  };

  const loadLag = async (topic: KafkaTopic, group: string) => {
    setLagLoading(true);
    setLagError(null);
    try {
      const res = await kafkaApi.getLag(topic.name, group);
      setLag(res ?? null);
    } catch (e) {
      setLagError(e instanceof Error ? e.message : '积压信息加载失败');
      setLag(null);
    } finally {
      setLagLoading(false);
    }
  };

  const openLag = (topic: KafkaTopic) => {
    setLagTopic(topic);
    setLagGroup('');
    setLag(null);
    setLagError(null);
    if (groups.length === 0) void loadGroups();
  };

  const loadMessages = async (topic: KafkaTopic, limit: number) => {
    setMsgLoading(true);
    setMsgError(null);
    try {
      const res = await kafkaApi.getMessages(topic.name, limit);
      setMessages(res ?? []);
    } catch (e) {
      setMsgError(e instanceof Error ? e.message : '消息抽样失败');
      setMessages([]);
    } finally {
      setMsgLoading(false);
    }
  };

  const openMessages = (topic: KafkaTopic) => {
    setMsgTopic(topic);
    setMessages([]);
    setMsgLimit(10);
    void loadMessages(topic, 10);
  };

  /* ---------- 表格列定义 ---------- */

  const topicColumns: ColumnsType<KafkaTopic> = [
    { title: 'Topic 名称', dataIndex: 'name', width: 220, render: (v) => <Typography.Text strong>{v}</Typography.Text> },
    { title: '分区数', dataIndex: 'partitions', width: 90 },
    { title: '副本因子', dataIndex: 'replicationFactor', width: 100 },
    { title: '消息总量', dataIndex: 'messageCount', width: 110, render: (v) => (v != null ? v : '-') },
    { title: '清理策略', dataIndex: 'cleanupPolicy', width: 100, render: (v) => v ?? '-' },
    { title: '描述', dataIndex: 'description', width: 180, render: (v) => v || '-' },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 260,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openPartitions(record)}>
            分区
          </Button>
          <Button type="link" size="small" onClick={() => openLag(record)}>
            积压
          </Button>
          <Button type="link" size="small" onClick={() => openMessages(record)}>
            消息抽样
          </Button>
          <Auth code="de:kafka:delete">
            <Popconfirm
              title={`确认删除 Topic「${record.name}」？`}
              description="删除后消息不可恢复"
              onConfirm={() => handleDelete(record.name)}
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

  const partitionColumns: ColumnsType<KafkaPartition> = [
    { title: '分区', dataIndex: 'partition', width: 70 },
    { title: 'Leader', dataIndex: 'leader', width: 80, render: (v) => v ?? '-' },
    { title: '副本', dataIndex: 'replicas', width: 110, render: (v: number[] | undefined) => v?.join(', ') ?? '-' },
    { title: 'ISR', dataIndex: 'isr', width: 110, render: (v: number[] | undefined) => v?.join(', ') ?? '-' },
    { title: '起始偏移', dataIndex: 'beginningOffset', width: 110, render: (v) => v ?? '-' },
    { title: '末尾偏移', dataIndex: 'endOffset', width: 110, render: (v) => v ?? '-' },
  ];

  const groupColumns: ColumnsType<KafkaConsumerGroup> = [
    { title: '消费组', dataIndex: 'groupId', width: 240 },
    { title: 'Topic', dataIndex: 'topic', width: 180, render: (v) => v || '-' },
    { title: '状态', dataIndex: 'state', width: 110, render: (v) => <StatusTag status={v} map={GROUP_STATE_MAP} /> },
    { title: '成员数', dataIndex: 'members', width: 90, render: (v) => v ?? '-' },
    {
      title: '积压（lag）',
      dataIndex: 'lag',
      width: 110,
      render: (v) => (v != null ? <Typography.Text type={v > 10000 ? 'danger' : undefined}>{v}</Typography.Text> : '-'),
    },
  ];

  const lagPartitionColumns: ColumnsType<KafkaLagPartition> = [
    { title: '分区', dataIndex: 'partition', width: 70 },
    { title: '消费偏移', dataIndex: 'currentOffset', width: 120, render: (v) => v ?? '-' },
    { title: '末尾偏移', dataIndex: 'endOffset', width: 120, render: (v) => v ?? '-' },
    {
      title: '积压',
      dataIndex: 'lag',
      width: 100,
      render: (v) => (v != null ? <Typography.Text type={v > 0 ? 'warning' : 'success'}>{v}</Typography.Text> : '-'),
    },
  ];

  const filteredGroups = groupFilter ? groups.filter((g) => g.groupId.toLowerCase().includes(groupFilter.toLowerCase())) : groups;

  return (
    <PageContainer title="Kafka 管理" description="Topic / 分区 / 消费组 / 消息积压 / 消息抽样（AdminClient 实时数据）">
      <Tabs
        defaultActiveKey="topics"
        items={[
          {
            key: 'topics',
            label: 'Topic 管理',
            children: (
              <SearchTable<KafkaTopic, { name?: string }>
                columns={topicColumns}
                fetcher={topicFetcher}
                actionRef={topicActionRef}
                rowKey="name"
                searchItems={[{ name: 'name', label: 'Topic 名称', placeholder: '如 ods.orders' }]}
                toolbar={
                  <Auth code="de:kafka:create">
                    <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                      创建 Topic
                    </Button>
                  </Auth>
                }
              />
            ),
          },
          {
            key: 'groups',
            label: '消费组',
            children: (
              <div>
                <Space style={{ marginBottom: 16 }}>
                  <Input.Search
                    allowClear
                    placeholder="按消费组 ID 过滤"
                    style={{ width: 260 }}
                    onSearch={(v) => setGroupFilter(v)}
                    onChange={(e) => !e.target.value && setGroupFilter('')}
                  />
                  <Button icon={<ReloadOutlined />} loading={groupsLoading} onClick={loadGroups}>
                    刷新
                  </Button>
                </Space>
                {groupsError && (
                  <Alert type="error" showIcon message="消费组加载失败" description={groupsError} action={<Button size="small" onClick={loadGroups}>重试</Button>} style={{ marginBottom: 16 }} />
                )}
                <Table<KafkaConsumerGroup>
                  rowKey="groupId"
                  columns={groupColumns}
                  dataSource={filteredGroups}
                  loading={groupsLoading}
                  pagination={{ pageSize: 10, showTotal: (t) => `共 ${t} 条` }}
                  locale={{ emptyText: <Empty description="暂无消费组" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                  scroll={{ x: 'max-content' }}
                />
              </div>
            ),
          },
        ]}
      />

      {/* 分区信息抽屉 */}
      <Drawer
        title={`分区信息${partTopic ? ` - ${partTopic.name}` : ''}`}
        width={640}
        open={!!partTopic}
        onClose={() => setPartTopic(null)}
        extra={
          <Button size="small" icon={<ReloadOutlined />} loading={partLoading} onClick={() => partTopic && loadPartitions(partTopic)}>
            刷新
          </Button>
        }
      >
        {partLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!partLoading && partError && <Alert type="error" showIcon message="加载失败" description={partError} />}
        {!partLoading && !partError && (
          <Table<KafkaPartition>
            rowKey="partition"
            size="small"
            columns={partitionColumns}
            dataSource={partitions}
            pagination={false}
            locale={{ emptyText: <Empty description="暂无分区信息" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        )}
      </Drawer>

      {/* 消息积压抽屉 */}
      <Drawer
        title={`消息积压${lagTopic ? ` - ${lagTopic.name}` : ''}`}
        width={640}
        open={!!lagTopic}
        onClose={() => setLagTopic(null)}
      >
        <Space style={{ marginBottom: 16 }} wrap>
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="选择消费组"
            style={{ width: 280 }}
            value={lagGroup || undefined}
            options={groups.map((g) => ({ label: g.groupId, value: g.groupId }))}
            onChange={(v) => {
              setLagGroup(v);
              if (lagTopic) void loadLag(lagTopic, v);
            }}
            notFoundContent={groupsLoading ? <Spin size="small" /> : <Empty description="暂无消费组" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          />
          <Button icon={<ReloadOutlined />} loading={groupsLoading} onClick={loadGroups}>
            刷新消费组
          </Button>
          <Button
            icon={<ReloadOutlined />}
            disabled={!lagGroup}
            loading={lagLoading}
            onClick={() => lagTopic && lagGroup && loadLag(lagTopic, lagGroup)}
          >
            刷新积压
          </Button>
        </Space>
        {!lagGroup && <Empty description="请先选择消费组" />}
        {lagGroup && lagLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {lagGroup && !lagLoading && lagError && <Alert type="error" showIcon message="加载失败" description={lagError} />}
        {lagGroup && !lagLoading && !lagError && lag && (
          <>
            <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Topic">{lag.topic ?? lagTopic?.name}</Descriptions.Item>
              <Descriptions.Item label="消费组">{lag.group ?? lagGroup}</Descriptions.Item>
              <Descriptions.Item label="总积压" span={2}>
                <Statistic value={lag.totalLag ?? 0} valueStyle={{ fontSize: 20, color: (lag.totalLag ?? 0) > 0 ? '#faad14' : '#52c41a' }} />
              </Descriptions.Item>
            </Descriptions>
            <Table
              rowKey="partition"
              size="small"
              columns={lagPartitionColumns}
              dataSource={lag.partitions ?? []}
              pagination={false}
              locale={{ emptyText: <Empty description="暂无分区积压明细" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
          </>
        )}
        {lagGroup && !lagLoading && !lagError && !lag && <Empty description="暂无积压数据" />}
      </Drawer>

      {/* 消息抽样抽屉 */}
      <Drawer
        title={`消息抽样${msgTopic ? ` - ${msgTopic.name}` : ''}`}
        width={760}
        open={!!msgTopic}
        onClose={() => setMsgTopic(null)}
        extra={
          <Space>
            <InputNumber min={1} max={100} value={msgLimit} onChange={(v) => setMsgLimit(v ?? 10)} size="small" addonBefore="条数" />
            <Button size="small" icon={<ReloadOutlined />} loading={msgLoading} onClick={() => msgTopic && loadMessages(msgTopic, msgLimit)}>
              抽样
            </Button>
          </Space>
        }
      >
        {msgLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!msgLoading && msgError && <Alert type="error" showIcon message="抽样失败" description={msgError} />}
        {!msgLoading && !msgError && messages.length === 0 && <Empty description="暂无消息（Topic 可能为空）" />}
        {!msgLoading && !msgError && messages.length > 0 && (
          <List
            dataSource={messages}
            renderItem={(m) => (
              <List.Item style={{ display: 'block' }}>
                <Space size={8} wrap style={{ marginBottom: 8 }}>
                  <Tag color="blue">分区 {m.partition}</Tag>
                  <Tag>偏移 {m.offset}</Tag>
                  {m.timestamp != null && <Typography.Text type="secondary">{formatDateTime(m.timestamp)}</Typography.Text>}
                  {m.key && <Typography.Text type="secondary">key: {m.key}</Typography.Text>}
                </Space>
                <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'rgba(0,0,0,0.04)', padding: 10, borderRadius: 6, maxHeight: 260, overflow: 'auto' }}>
                  {formatMessageValue(m.value)}
                </pre>
              </List.Item>
            )}
          />
        )}
      </Drawer>

      {/* 创建 Topic 弹窗 */}
      <Modal
        title="创建 Topic"
        open={createOpen}
        onOk={handleCreate}
        onCancel={() => setCreateOpen(false)}
        confirmLoading={creating}
        okText="创建"
        cancelText="取消"
        destroyOnClose
        width={520}
      >
        <Form form={createForm} layout="vertical" preserve={false}>
          <Form.Item
            name="name"
            label="Topic 名称"
            rules={[
              { required: true, message: '请输入 Topic 名称' },
              { max: 255, message: '名称不超过 255 个字符' },
              { pattern: /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/, message: '仅允许字母/数字/._-，且以字母数字开头' },
            ]}
          >
            <Input placeholder="如 ods.orders / dwd.order_detail" allowClear />
          </Form.Item>
          <Space size={12} wrap>
            <Form.Item name="partitions" label="分区数" rules={[{ required: true, message: '请输入分区数' }, { type: 'number', min: 1, max: 1000, message: '分区数 1-1000' }]}>
              <InputNumber min={1} max={1000} style={{ width: 140 }} />
            </Form.Item>
            <Form.Item
              name="replicationFactor"
              label="副本因子"
              rules={[{ required: true, message: '请输入副本因子' }, { type: 'number', min: 1, max: 3, message: '副本因子 1-3（单节点为 1）' }]}
            >
              <InputNumber min={1} max={3} style={{ width: 160 }} />
            </Form.Item>
            <Form.Item name="cleanupPolicy" label="清理策略">
              <Select
                style={{ width: 140 }}
                options={[
                  { label: 'delete（删除）', value: 'delete' },
                  { label: 'compact（压缩）', value: 'compact' },
                ]}
              />
            </Form.Item>
          </Space>
          <Form.Item name="retentionMs" label="保留时长（毫秒）" rules={[{ type: 'number', min: -1, message: '-1 表示永久保留' }]} extra="默认 604800000（7 天），-1 表示永久保留">
            <InputNumber min={-1} step={86400000} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
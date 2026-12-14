/**
 * 数据源管理（契约 §9 datasource）
 * CRUD + 连接测试（结果反馈）+ 数据库/表/字段三级元数据浏览抽屉 + 按钮级权限
 */
import { useCallback, useRef, useState } from 'react';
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
  Tag,
  Typography,
  message,
} from 'antd';
import { DatabaseOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as datasourceApi from '@/api/datasource';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type {
  ColumnInfo,
  DatabaseInfo,
  Datasource,
  DatasourceForm,
  DatasourceQuery,
  DatasourceType,
  TableInfo,
} from '@/types/datasource';

/** 启用/禁用状态映射（de_datasource.status：1 启用 0 禁用） */
const STATUS_MAP = { '1': ['启用', 'green'], '0': ['禁用', 'red'] } as Record<string, [string, string]>;
/** 最近测试结果映射 */
const TEST_RESULT_MAP = { '1': ['成功', 'green'], '0': ['失败', 'red'] } as Record<string, [string, string]>;

/** 数据源类型选项（契约 §11：MySQL/PostgreSQL/Doris 为主） */
const TYPE_OPTIONS: { label: string; value: DatasourceType }[] = [
  { label: 'MySQL', value: 'MYSQL' },
  { label: 'PostgreSQL', value: 'POSTGRESQL' },
  { label: 'Doris', value: 'DORIS' },
  { label: 'Kafka', value: 'KAFKA' },
  { label: 'Iceberg', value: 'ICEBERG' },
  { label: '其他', value: 'OTHER' },
];

/** 类型 → 展示色 */
const TYPE_COLOR: Record<string, string> = {
  MYSQL: 'blue',
  POSTGRESQL: 'geekblue',
  DORIS: 'purple',
  KAFKA: 'orange',
  ICEBERG: 'cyan',
  OTHER: 'default',
};

/** 库/表列表规范化：兼容字符串数组与对象数组 */
const toName = (item: string | { name: string }): string => (typeof item === 'string' ? item : item.name);

export default function DatasourcePage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<DatasourceForm>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Datasource | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<Datasource | null>(null);
  const [testingId, setTestingId] = useState<number | null>(null);

  /* ---------- 三级元数据浏览状态 ---------- */
  const [metaTarget, setMetaTarget] = useState<Datasource | null>(null);
  const [databases, setDatabases] = useState<string[]>([]);
  const [dbLoading, setDbLoading] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [selectedDb, setSelectedDb] = useState<string | null>(null);
  const [tables, setTables] = useState<(string | TableInfo)[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [colLoading, setColLoading] = useState(false);
  const [colError, setColError] = useState<string | null>(null);

  const fetcher = useCallback((q: PageParams<DatasourceQuery>) => datasourceApi.listDatasources(q), []);

  /* ---------- CRUD ---------- */

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ type: 'MYSQL', port: 3306, status: 1 });
    setModalOpen(true);
  };

  const openEdit = (record: Datasource) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      name: record.name,
      type: record.type,
      host: record.host,
      port: record.port,
      databaseName: record.databaseName,
      username: record.username,
      jdbcParams: record.jdbcParams,
      description: record.description,
      status: typeof record.status === 'number' ? record.status : 1,
    });
    setModalOpen(true);
  };

  const openDetail = (record: Datasource) => {
    setDetail(record);
    setDrawerOpen(true);
    datasourceApi
      .getDatasource(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  const handleSubmit = async () => {
    let values: DatasourceForm;
    try {
      values = await form.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    // 编辑时密码留空表示不修改
    if (editing && !values.password) delete values.password;
    setSubmitting(true);
    try {
      if (editing) {
        await datasourceApi.updateDatasource(editing.id, values);
        message.success('数据源更新成功');
      } else {
        await datasourceApi.createDatasource(values);
        message.success('数据源创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await datasourceApi.deleteDatasource(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 连接测试：结果即时反馈并刷新列表（最近测试时间/结果） */
  const handleTest = async (record: Datasource) => {
    setTestingId(record.id);
    try {
      const res = await datasourceApi.testDatasource(record.id);
      if (res?.connected) {
        message.success(`「${record.name}」连接成功${res.costMs != null ? `（耗时 ${res.costMs}ms）` : ''}`);
      } else {
        message.error(`「${record.name}」连接失败：${res?.message || '未知原因'}`);
      }
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setTestingId(null);
    }
  };

  /* ---------- 三级元数据浏览 ---------- */

  const loadDatabases = async (ds: Datasource) => {
    setDbLoading(true);
    setDbError(null);
    try {
      const res = await datasourceApi.listDatabases(ds.id);
      setDatabases((res ?? []).map(toName));
    } catch (e) {
      setDbError(e instanceof Error ? e.message : '数据库列表加载失败');
      setDatabases([]);
    } finally {
      setDbLoading(false);
    }
  };

  const openMetadata = (record: Datasource) => {
    setMetaTarget(record);
    setSelectedDb(null);
    setTables([]);
    setSelectedTable(null);
    setColumns([]);
    setTableError(null);
    setColError(null);
    void loadDatabases(record);
  };

  const selectDatabase = async (db: string) => {
    if (!metaTarget) return;
    setSelectedDb(db);
    setSelectedTable(null);
    setColumns([]);
    setColError(null);
    setTableLoading(true);
    setTableError(null);
    try {
      const res = await datasourceApi.listTables(metaTarget.id, db);
      setTables(res ?? []);
    } catch (e) {
      setTableError(e instanceof Error ? e.message : '表列表加载失败');
      setTables([]);
    } finally {
      setTableLoading(false);
    }
  };

  const selectTable = async (table: string) => {
    if (!metaTarget || !selectedDb) return;
    setSelectedTable(table);
    setColLoading(true);
    setColError(null);
    try {
      const res = await datasourceApi.listColumns(metaTarget.id, selectedDb, table);
      setColumns(res ?? []);
    } catch (e) {
      setColError(e instanceof Error ? e.message : '字段列表加载失败');
      setColumns([]);
    } finally {
      setColLoading(false);
    }
  };

  /* ---------- 表格列 ---------- */

  const columnsDef: ColumnsType<Datasource> = [
    { title: '名称', dataIndex: 'name', width: 160 },
    {
      title: '类型',
      dataIndex: 'type',
      width: 110,
      render: (v: string) => <Tag color={TYPE_COLOR[v] ?? 'default'}>{v}</Tag>,
    },
    {
      title: '地址',
      key: 'address',
      width: 200,
      render: (_, r) => `${r.host}:${r.port}`,
    },
    { title: '默认库', dataIndex: 'databaseName', width: 120, render: (v) => v || '-' },
    { title: '用户名', dataIndex: 'username', width: 120, render: (v) => v || '-' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v) => <StatusTag status={v} map={STATUS_MAP} />,
    },
    {
      title: '最近测试',
      key: 'lastTest',
      width: 180,
      render: (_, r) =>
        r.lastTestTime ? (
          <Space size={4}>
            <StatusTag status={r.lastTestResult} map={TEST_RESULT_MAP} />
            <span>{formatDateTime(r.lastTestTime)}</span>
          </Space>
        ) : (
          '-'
        ),
    },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 300,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Button type="link" size="small" onClick={() => openMetadata(record)}>
            元数据
          </Button>
          <Auth code="de:datasource:test">
            <Button type="link" size="small" loading={testingId === record.id} onClick={() => handleTest(record)}>
              测试
            </Button>
          </Auth>
          <Auth code="de:datasource:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="de:datasource:delete">
            <Popconfirm
              title="确认删除该数据源？"
              description="删除后不可恢复，关联采集任务可能受影响"
              onConfirm={() => handleDelete(record.id)}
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

  /** 字段表格列 */
  const columnCols: ColumnsType<ColumnInfo> = [
    { title: '字段名', dataIndex: 'name', width: 140 },
    { title: '类型', dataIndex: 'type', width: 120 },
    {
      title: '主键',
      dataIndex: 'primaryKey',
      width: 70,
      render: (v) => (v ? <Tag color="gold">PK</Tag> : '-'),
    },
    {
      title: '可空',
      dataIndex: 'nullable',
      width: 70,
      render: (v) => (v === undefined ? '-' : v ? '是' : '否'),
    },
    { title: '注释', dataIndex: 'comment', render: (v) => v || '-' },
  ];

  return (
    <PageContainer
      title="数据源管理"
      description="MySQL/PostgreSQL/Doris 等数据源登记、连接测试与元数据浏览"
      extra={
        <Auth code="de:datasource:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增数据源
          </Button>
        </Auth>
      }
    >
      <SearchTable<Datasource, DatasourceQuery>
        columns={columnsDef}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'name', label: '名称', placeholder: '数据源名称' },
          { name: 'type', label: '类型', type: 'select', options: TYPE_OPTIONS },
          {
            name: 'status',
            label: '状态',
            type: 'select',
            options: [
              { label: '启用', value: 1 },
              { label: '禁用', value: 0 },
            ],
          },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="数据源详情" width={480} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="类型">
              <Tag color={TYPE_COLOR[detail.type] ?? 'default'}>{detail.type}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="地址">{`${detail.host}:${detail.port}`}</Descriptions.Item>
            <Descriptions.Item label="默认库">{detail.databaseName || '-'}</Descriptions.Item>
            <Descriptions.Item label="用户名">{detail.username || '-'}</Descriptions.Item>
            <Descriptions.Item label="JDBC 参数">{detail.jdbcParams || '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="最近测试时间">{formatDateTime(detail.lastTestTime)}</Descriptions.Item>
            <Descriptions.Item label="最近测试结果">
              <StatusTag status={detail.lastTestResult} map={TEST_RESULT_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 三级元数据浏览抽屉：数据库 → 表 → 字段 */}
      <Drawer
        title={
          <Space>
            <DatabaseOutlined />
            <span>元数据浏览{metaTarget ? ` - ${metaTarget.name}` : ''}</span>
          </Space>
        }
        width={860}
        open={!!metaTarget}
        onClose={() => setMetaTarget(null)}
      >
        <Row gutter={12}>
          {/* 一级：数据库 */}
          <Col span={6}>
            <Typography.Text strong>数据库</Typography.Text>
            <div style={{ marginTop: 8, maxHeight: 480, overflow: 'auto' }}>
              {dbLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
              {!dbLoading && dbError && (
                <Alert
                  type="error"
                  showIcon
                  message="加载失败"
                  description={dbError}
                  action={
                    metaTarget && (
                      <Button size="small" icon={<ReloadOutlined />} onClick={() => loadDatabases(metaTarget)}>
                        重试
                      </Button>
                    )
                  }
                />
              )}
              {!dbLoading && !dbError && databases.length === 0 && <Empty description="暂无数据库" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
              {!dbLoading && !dbError && (
                <List
                  size="small"
                  dataSource={databases}
                  renderItem={(db) => (
                    <List.Item
                      onClick={() => selectDatabase(db)}
                      style={{
                        cursor: 'pointer',
                        background: selectedDb === db ? 'rgba(22,119,255,0.08)' : undefined,
                        padding: '6px 8px',
                      }}
                    >
                      <Typography.Text ellipsis style={{ maxWidth: 150 }}>
                        {db}
                      </Typography.Text>
                    </List.Item>
                  )}
                />
              )}
            </div>
          </Col>

          {/* 二级：表 */}
          <Col span={8}>
            <Typography.Text strong>表{selectedDb ? `（${selectedDb}）` : ''}</Typography.Text>
            <div style={{ marginTop: 8, maxHeight: 480, overflow: 'auto' }}>
              {!selectedDb && <Empty description="请先选择数据库" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
              {selectedDb && tableLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
              {selectedDb && !tableLoading && tableError && (
                <Alert type="error" showIcon message="加载失败" description={tableError} />
              )}
              {selectedDb && !tableLoading && !tableError && tables.length === 0 && (
                <Empty description="暂无表" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
              {selectedDb && !tableLoading && !tableError && (
                <List
                  size="small"
                  dataSource={tables}
                  renderItem={(t) => {
                    const name = toName(t);
                    const comment = typeof t === 'string' ? undefined : t.comment;
                    return (
                      <List.Item
                        onClick={() => selectTable(name)}
                        style={{
                          cursor: 'pointer',
                          background: selectedTable === name ? 'rgba(22,119,255,0.08)' : undefined,
                          padding: '6px 8px',
                        }}
                      >
                        <div>
                          <Typography.Text ellipsis style={{ maxWidth: 200 }}>
                            {name}
                          </Typography.Text>
                          {comment && (
                            <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                              {comment}
                            </Typography.Text>
                          )}
                        </div>
                      </List.Item>
                    );
                  }}
                />
              )}
            </div>
          </Col>

          {/* 三级：字段 */}
          <Col span={10}>
            <Typography.Text strong>字段{selectedTable ? `（${selectedTable}）` : ''}</Typography.Text>
            <div style={{ marginTop: 8 }}>
              {!selectedTable && <Empty description="请先选择表" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
              {selectedTable && (
                <Table<ColumnInfo>
                  rowKey="name"
                  size="small"
                  columns={columnCols}
                  dataSource={columns}
                  loading={colLoading}
                  pagination={false}
                  scroll={{ y: 420 }}
                  locale={{
                    emptyText: colError ? (
                      <Alert type="error" showIcon message="加载失败" description={colError} />
                    ) : (
                      <Empty description="暂无字段" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                    ),
                  }}
                />
              )}
            </div>
          </Col>
        </Row>
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑数据源' : '新增数据源'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={600}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入数据源名称' }, { max: 128, message: '名称不超过 128 个字符' }]}>
            <Input placeholder="如 shop-mysql" allowClear />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="type" label="类型" rules={[{ required: true, message: '请选择类型' }]}>
                <Select options={TYPE_OPTIONS} placeholder="请选择" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
                <Radio.Group>
                  <Radio value={1}>启用</Radio>
                  <Radio value={0}>禁用</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={16}>
              <Form.Item name="host" label="主机地址" rules={[{ required: true, message: '请输入主机地址' }, { max: 255, message: '地址不超过 255 个字符' }]}>
                <Input placeholder="服务名或 IP，如 mysql" allowClear />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="port"
                label="端口"
                rules={[
                  { required: true, message: '请输入端口' },
                  { type: 'number', min: 1, max: 65535, message: '端口范围 1-65535' },
                ]}
              >
                <InputNumber style={{ width: '100%' }} placeholder="3306" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="databaseName" label="默认数据库" rules={[{ max: 128, message: '库名不超过 128 个字符' }]}>
                <Input placeholder="如 shop" allowClear />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="username" label="用户名" rules={[{ max: 128, message: '用户名不超过 128 个字符' }]}>
                <Input placeholder="连接用户名" allowClear />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="password"
            label="密码"
            rules={editing ? [] : [{ required: true, message: '请输入连接密码' }]}
            extra={editing ? '留空表示不修改密码' : undefined}
          >
            <Input.Password placeholder={editing ? '留空保持不变' : '连接密码'} autoComplete="new-password" />
          </Form.Item>
          <Form.Item name="jdbcParams" label="JDBC 附加参数" rules={[{ max: 512, message: '参数不超过 512 个字符' }]}>
            <Input placeholder="如 useSSL=false&serverTimezone=Asia/Shanghai" allowClear />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
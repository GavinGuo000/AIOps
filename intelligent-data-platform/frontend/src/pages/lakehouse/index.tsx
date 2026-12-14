/**
 * Iceberg 湖仓管理（契约 §9 lakehouse：JdbcCatalog + MinIO）
 * Catalog 管理 + 库/表树 + 表详情（Schema/分区/快照 Tabs）+ 数据预览 + SQL 查询（Monaco）+ 维护任务触发
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Key } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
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
  Tabs,
  Tag,
  Tree,
  Typography,
  message,
} from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { DataNode } from 'antd/es/tree';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import PageContainer from '@/components/PageContainer';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as lakehouseApi from '@/api/lakehouse';
import { useAppStore } from '@/stores/app';
import { formatDateTime } from '@/utils/format';
import type { ColumnInfo, IcebergCatalog, IcebergSnapshot, IcebergTable, QueryResult } from '@/types/datasource';
import type { CatalogForm, MaintenanceAction, MaintenanceResult } from '@/types/lakehouse';

// 使用本地 monaco-editor 运行时，避免 CDN 加载（离线容器可用）
loader.config({ monaco });

/** Catalog 表单（properties 以 JSON 文本编辑） */
interface CatalogFormValues extends Omit<CatalogForm, 'properties'> {
  propertiesText?: string;
}

/** 查询结果 → antd 表格（以列序号为 dataIndex，避免重复列名冲突） */
function toResultTable(result: QueryResult): { cols: ColumnsType<Record<string, unknown>>; rows: Record<string, unknown>[] } {
  const columns = result.columns ?? [];
  const cols: ColumnsType<Record<string, unknown>> = columns.map((c, i) => ({
    title: c,
    dataIndex: `c${i}`,
    key: `c${i}`,
    ellipsis: true,
    render: (v: unknown) => (v === null || v === undefined ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v)),
  }));
  const rows = (result.rows ?? []).map((r, idx) => {
    const o: Record<string, unknown> = { __key: idx };
    columns.forEach((_, i) => {
      o[`c${i}`] = r[i];
    });
    return o;
  });
  return { cols, rows };
}

/** 查询结果表格渲染（预览/SQL 查询共用） */
function ResultTable({ result }: { result: QueryResult }) {
  const { cols, rows } = toResultTable(result);
  return (
    <Table<Record<string, unknown>>
      rowKey="__key"
      size="small"
      columns={cols}
      dataSource={rows}
      pagination={{ pageSize: 20, showSizeChanger: true, showTotal: (t) => `共 ${t} 条` }}
      scroll={{ x: 'max-content', y: 360 }}
      locale={{ emptyText: <Empty description="查询结果为空" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
    />
  );
}

export default function LakehousePage() {
  const isDark = useAppStore((s) => s.theme) === 'dark';
  const [catalogForm] = Form.useForm<CatalogFormValues>();
  const [maintForm] = Form.useForm<{ action: MaintenanceAction; retainLast?: number; olderThanHours?: number }>();

  /* ---------- Catalog ---------- */
  const [catalogs, setCatalogs] = useState<IcebergCatalog[]>([]);
  const [catalogsLoading, setCatalogsLoading] = useState(false);
  const [selectedCatalogId, setSelectedCatalogId] = useState<number | null>(null);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<IcebergCatalog | null>(null);
  const [catalogSubmitting, setCatalogSubmitting] = useState(false);

  /* ---------- 库/表树 ---------- */
  const [treeData, setTreeData] = useState<DataNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const tableMapRef = useRef<Record<string, IcebergTable>>({});

  /* ---------- 表详情 ---------- */
  const [selectedTable, setSelectedTable] = useState<IcebergTable | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('detail');

  /* ---------- 数据预览 ---------- */
  const [previewLimit, setPreviewLimit] = useState(20);
  const [previewResult, setPreviewResult] = useState<QueryResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  /* ---------- SQL 查询 ---------- */
  const [sql, setSql] = useState('SELECT * FROM dwd.order_detail LIMIT 20');
  const [queryLimit, setQueryLimit] = useState(100);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  /* ---------- 维护 ---------- */
  const [maintResult, setMaintResult] = useState<MaintenanceResult | null>(null);
  const [maintLoading, setMaintLoading] = useState(false);

  /** 加载 Catalog 列表 */
  const loadCatalogs = useCallback(async (autoSelect = false) => {
    setCatalogsLoading(true);
    try {
      const res = await lakehouseApi.listCatalogs({ page: 1, size: 200 });
      const list = res.records ?? [];
      setCatalogs(list);
      if (autoSelect && list.length > 0) {
        setSelectedCatalogId((prev) => prev ?? list[0].id);
      }
    } catch {
      setCatalogs([]);
    } finally {
      setCatalogsLoading(false);
    }
  }, []);

  /** 加载 Catalog 下数据库 → 树根节点 */
  const loadDatabases = useCallback(async (catalogId: number) => {
    setTreeLoading(true);
    setTreeData([]);
    tableMapRef.current = {};
    try {
      const res = await lakehouseApi.listDatabases(catalogId);
      const names = (res ?? []).map((d) => (typeof d === 'string' ? d : d.name));
      setTreeData(names.map((db) => ({ key: `db:${db}`, title: db, isLeaf: false })));
    } catch {
      setTreeData([]);
    } finally {
      setTreeLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalogs(true);
  }, [loadCatalogs]);

  // 选中 Catalog 变化时加载库树
  useEffect(() => {
    if (selectedCatalogId != null) {
      void loadDatabases(selectedCatalogId);
      setSelectedTable(null);
      setPreviewResult(null);
      setQueryResult(null);
      setMaintResult(null);
    }
  }, [selectedCatalogId, loadDatabases]);

  /** 树异步加载：展开库节点时加载表 */
  const onLoadTreeData = async (node: DataNode) => {
    const key = String(node.key);
    if (!key.startsWith('db:') || selectedCatalogId == null) return;
    const db = key.slice(3);
    try {
      const res = await lakehouseApi.listTables(selectedCatalogId, db);
      const children: DataNode[] = (res ?? []).map((t) => {
        // 兼容字符串表名与登记对象；未登记表 id=0，仅展示基本信息
        const table: IcebergTable =
          typeof t === 'string'
            ? { id: 0, catalogId: selectedCatalogId, database: db, name: t }
            : { ...t, name: t.name ?? t.tableName ?? '', database: t.database ?? db };
        const nodeKey = `tbl:${db}:${table.name}`;
        tableMapRef.current[nodeKey] = table;
        return { key: nodeKey, title: table.name, isLeaf: true };
      });
      setTreeData((prev) => prev.map((n) => (n.key === key ? { ...n, children } : n)));
    } catch {
      // 拦截器已提示；保留节点可重试
      setTreeData((prev) => prev.map((n) => (n.key === key ? { ...n, children: [] } : n)));
    }
  };

  /** 选中表节点 → 拉取表详情 */
  const handleTreeSelect = async (_keys: Key[], info: { node: DataNode }) => {
    const key = String(info.node.key);
    if (!key.startsWith('tbl:')) return;
    const table = tableMapRef.current[key];
    if (!table) return;
    setActiveTab('detail');
    setPreviewResult(null);
    setPreviewError(null);
    setQueryResult(null);
    setQueryError(null);
    setMaintResult(null);
    setSelectedTable(table);
    if (table.id > 0) {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const full = await lakehouseApi.getTable(table.id);
        setSelectedTable({ ...table, ...full, name: full.name ?? full.tableName ?? table.name });
      } catch (e) {
        setDetailError(e instanceof Error ? e.message : '表详情加载失败');
      } finally {
        setDetailLoading(false);
      }
    }
  };

  /* ---------- Catalog CRUD ---------- */

  const openCatalogCreate = () => {
    setEditingCatalog(null);
    catalogForm.resetFields();
    catalogForm.setFieldsValue({
      type: 'JDBC',
      uri: 'jdbc:postgresql://postgres:5432/iceberg_catalog',
      warehouse: 's3://warehouse/',
      status: 1,
    });
    setCatalogModalOpen(true);
  };

  const openCatalogEdit = (catalog: IcebergCatalog) => {
    setEditingCatalog(catalog);
    catalogForm.resetFields();
    catalogForm.setFieldsValue({
      name: catalog.name,
      type: (catalog.type ?? 'JDBC').toUpperCase(),
      uri: catalog.uri,
      warehouse: catalog.warehouse,
      s3Endpoint: catalog.s3Endpoint,
      propertiesText: catalog.properties ? JSON.stringify(catalog.properties, null, 2) : undefined,
      description: catalog.description,
      status: catalog.status ?? 1,
    });
    setCatalogModalOpen(true);
  };

  const handleCatalogSubmit = async () => {
    let values: CatalogFormValues;
    try {
      values = await catalogForm.validateFields();
    } catch {
      return;
    }
    const { propertiesText, ...rest } = values;
    const data: CatalogForm = { ...rest };
    if (propertiesText) {
      try {
        data.properties = JSON.parse(propertiesText) as Record<string, string>;
      } catch {
        message.error('附加属性不是合法 JSON');
        return;
      }
    }
    setCatalogSubmitting(true);
    try {
      if (editingCatalog) {
        await lakehouseApi.updateCatalog(editingCatalog.id, data);
        message.success('Catalog 更新成功');
      } else {
        await lakehouseApi.createCatalog(data);
        message.success('Catalog 创建成功');
      }
      setCatalogModalOpen(false);
      void loadCatalogs();
    } catch {
      // 拦截器已提示
    } finally {
      setCatalogSubmitting(false);
    }
  };

  const handleCatalogDelete = async (catalog: IcebergCatalog) => {
    try {
      await lakehouseApi.deleteCatalog(catalog.id);
      message.success('Catalog 删除成功');
      if (selectedCatalogId === catalog.id) {
        setSelectedCatalogId(null);
        setTreeData([]);
        setSelectedTable(null);
      }
      void loadCatalogs();
    } catch {
      // 拦截器已提示
    }
  };

  /* ---------- 预览 / 查询 / 维护 ---------- */

  const handlePreview = async () => {
    if (!selectedTable || selectedTable.id <= 0) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await lakehouseApi.previewTable(selectedTable.id, previewLimit);
      setPreviewResult(res ?? null);
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : '数据预览失败');
      setPreviewResult(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleQuery = async () => {
    if (!sql.trim()) {
      message.warning('请输入 SQL');
      return;
    }
    setQueryLoading(true);
    setQueryError(null);
    try {
      const res = await lakehouseApi.query({ catalogId: selectedCatalogId ?? undefined, sql, limit: queryLimit });
      setQueryResult(res ?? null);
    } catch (e) {
      setQueryError(e instanceof Error ? e.message : '查询执行失败');
      setQueryResult(null);
    } finally {
      setQueryLoading(false);
    }
  };

  const handleMaintenance = async () => {
    if (!selectedTable || selectedTable.id <= 0) return;
    let values: { action: MaintenanceAction; retainLast?: number; olderThanHours?: number };
    try {
      values = await maintForm.validateFields();
    } catch {
      return;
    }
    setMaintLoading(true);
    setMaintResult(null);
    try {
      const res = await lakehouseApi.maintenance(selectedTable.id, {
        action: values.action,
        retainLast: values.retainLast,
        olderThanMs: values.olderThanHours != null ? values.olderThanHours * 3600000 : undefined,
      });
      setMaintResult(res ?? { success: true, message: '维护任务已触发' });
      message.success('维护任务已触发');
    } catch {
      // 拦截器已提示
    } finally {
      setMaintLoading(false);
    }
  };

  /* ---------- 详情子表格列 ---------- */

  const schemaCols: ColumnsType<ColumnInfo> = [
    { title: '字段名', dataIndex: 'name', width: 160 },
    { title: '类型', dataIndex: 'type', width: 140 },
    { title: '主键', dataIndex: 'primaryKey', width: 70, render: (v) => (v ? <Tag color="gold">PK</Tag> : '-') },
    { title: '可空', dataIndex: 'nullable', width: 70, render: (v) => (v === undefined ? '-' : v ? '是' : '否') },
    { title: '注释', dataIndex: 'comment', render: (v) => v || '-' },
  ];

  const snapshotCols: ColumnsType<IcebergSnapshot> = [
    { title: '快照 ID', dataIndex: 'snapshotId', width: 180 },
    { title: '父快照', dataIndex: 'parentId', width: 180, render: (v) => v ?? '-' },
    { title: '时间', dataIndex: 'timestampMs', width: 180, render: (v) => formatDateTime(v) },
    { title: '操作', dataIndex: 'operation', width: 110, render: (v) => (v ? <Tag>{v}</Tag> : '-') },
  ];

  const selectedCatalog = catalogs.find((c) => c.id === selectedCatalogId) ?? null;

  return (
    <PageContainer title="Iceberg 湖仓管理" description="JdbcCatalog（PostgreSQL）+ MinIO 仓库；分层 warehouse/{ods,dwd,dim,dws,ads}">
      <Row gutter={16}>
        {/* 左侧：Catalog 管理 + 库/表树 */}
        <Col xs={24} lg={7} xl={6}>
          <Card
            size="small"
            title="Catalog"
            extra={
              <Auth code="de:iceberg:create">
                <Button size="small" type="primary" icon={<PlusOutlined />} onClick={openCatalogCreate}>
                  新建
                </Button>
              </Auth>
            }
          >
            <List
              size="small"
              loading={catalogsLoading}
              dataSource={catalogs}
              locale={{ emptyText: <Empty description="暂无 Catalog" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              renderItem={(c) => (
                <List.Item
                  onClick={() => setSelectedCatalogId(c.id)}
                  style={{
                    cursor: 'pointer',
                    background: selectedCatalogId === c.id ? 'rgba(22,119,255,0.08)' : undefined,
                    padding: '8px 8px',
                  }}
                  actions={[
                    <Auth key="edit" code="de:iceberg:edit">
                      <Button
                        type="link"
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCatalogEdit(c);
                        }}
                      >
                        编辑
                      </Button>
                    </Auth>,
                    <Auth key="del" code="de:iceberg:delete">
                      <Popconfirm
                        title={`确认删除 Catalog「${c.name}」？`}
                        onConfirm={() => handleCatalogDelete(c)}
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                      >
                        <Button type="link" size="small" danger onClick={(e) => e.stopPropagation()}>
                          删除
                        </Button>
                      </Popconfirm>
                    </Auth>,
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <Space size={6}>
                        <span>{c.name}</span>
                        <Tag>{(c.type ?? 'JDBC').toUpperCase()}</Tag>
                      </Space>
                    }
                    description={
                      <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, maxWidth: 180 }}>
                        {c.warehouse ?? c.uri ?? '-'}
                      </Typography.Text>
                    }
                  />
                </List.Item>
              )}
            />
          </Card>

          <Card
            size="small"
            title={`库 / 表${selectedCatalog ? `（${selectedCatalog.name}）` : ''}`}
            style={{ marginTop: 12 }}
            extra={
              <Button
                size="small"
                icon={<ReloadOutlined />}
                disabled={selectedCatalogId == null}
                loading={treeLoading}
                onClick={() => selectedCatalogId != null && loadDatabases(selectedCatalogId)}
              >
                刷新
              </Button>
            }
          >
            {selectedCatalogId == null && <Empty description="请先选择 Catalog" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
            {selectedCatalogId != null && treeLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
            {selectedCatalogId != null && !treeLoading && treeData.length === 0 && (
              <Empty description="暂无数据库" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
            {selectedCatalogId != null && !treeLoading && treeData.length > 0 && (
              <Tree treeData={treeData} loadData={onLoadTreeData} onSelect={handleTreeSelect} blockNode />
            )}
          </Card>
        </Col>

        {/* 右侧：表详情 / 预览 / SQL / 维护 */}
        <Col xs={24} lg={17} xl={18}>
          <Card size="small">
            {!selectedTable && <Empty description="请在左侧选择表查看详情" style={{ padding: '60px 0' }} />}
            {selectedTable && (
              <>
                <Space style={{ marginBottom: 12 }} wrap>
                  <Typography.Title level={5} style={{ margin: 0 }}>
                    {selectedTable.database}.{selectedTable.name}
                  </Typography.Title>
                  {selectedTable.layer && <Tag color="blue">{selectedTable.layer}</Tag>}
                  {selectedTable.id <= 0 && <Tag color="orange">未登记（仅基本信息）</Tag>}
                </Space>
                {detailLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
                {detailError && (
                  <Alert
                    type="error"
                    showIcon
                    message="表详情加载失败"
                    description={detailError}
                    style={{ marginBottom: 12 }}
                    action={
                      <Button size="small" onClick={() => handleTreeSelect([], { node: { key: `tbl:${selectedTable.database}:${selectedTable.name}` } as DataNode })}>
                        重试
                      </Button>
                    }
                  />
                )}
                <Tabs
                  activeKey={activeTab}
                  onChange={setActiveTab}
                  items={[
                    {
                      key: 'detail',
                      label: '表详情',
                      children: (
                        <>
                          <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
                            <Descriptions.Item label="存储路径" span={2}>
                              {selectedTable.location ?? '-'}
                            </Descriptions.Item>
                            <Descriptions.Item label="主键">{selectedTable.primaryKeys ?? '-'}</Descriptions.Item>
                            <Descriptions.Item label="格式版本">{selectedTable.formatVersion ?? '-'}</Descriptions.Item>
                            <Descriptions.Item label="当前快照">{selectedTable.currentSnapshotId ?? '-'}</Descriptions.Item>
                            <Descriptions.Item label="记录数">{selectedTable.recordCount ?? '-'}</Descriptions.Item>
                            <Descriptions.Item label="分区规格">{selectedTable.partitionSpec ?? '-'}</Descriptions.Item>
                            <Descriptions.Item label="状态">
                              <StatusTag status={selectedTable.status} map={{ '1': ['正常', 'green'], '0': ['停用', 'red'] }} />
                            </Descriptions.Item>
                            <Descriptions.Item label="描述" span={2}>
                              {selectedTable.description ?? '-'}
                            </Descriptions.Item>
                          </Descriptions>
                          <Tabs
                            size="small"
                            items={[
                              {
                                key: 'schema',
                                label: 'Schema',
                                children: (
                                  <Table<ColumnInfo>
                                    rowKey="name"
                                    size="small"
                                    columns={schemaCols}
                                    dataSource={selectedTable.schema ?? []}
                                    pagination={false}
                                    scroll={{ y: 320 }}
                                    locale={{ emptyText: <Empty description="暂无 Schema 信息" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                                  />
                                ),
                              },
                              {
                                key: 'partitions',
                                label: '分区',
                                children:
                                  (selectedTable.partitions ?? []).length > 0 ? (
                                    <Space wrap>
                                      {(selectedTable.partitions ?? []).map((p) => (
                                        <Tag key={p}>{p}</Tag>
                                      ))}
                                    </Space>
                                  ) : (
                                    <Empty description="非分区表或暂无分区信息" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                                  ),
                              },
                              {
                                key: 'snapshots',
                                label: '快照',
                                children: (
                                  <Table<IcebergSnapshot>
                                    rowKey="snapshotId"
                                    size="small"
                                    columns={snapshotCols}
                                    dataSource={selectedTable.snapshots ?? []}
                                    pagination={{ pageSize: 10 }}
                                    scroll={{ y: 320 }}
                                    expandable={{
                                      expandedRowRender: (record) => (
                                        <pre style={{ margin: 0, fontSize: 12, maxHeight: 200, overflow: 'auto' }}>
                                          {JSON.stringify(record.summary ?? {}, null, 2)}
                                        </pre>
                                      ),
                                      rowExpandable: (record) => !!record.summary && Object.keys(record.summary).length > 0,
                                    }}
                                    locale={{ emptyText: <Empty description="暂无快照" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                                  />
                                ),
                              },
                            ]}
                          />
                        </>
                      ),
                    },
                    {
                      key: 'preview',
                      label: '数据预览',
                      children: (
                        <>
                          <Space style={{ marginBottom: 12 }}>
                            <InputNumber min={1} max={1000} value={previewLimit} onChange={(v) => setPreviewLimit(v ?? 20)} addonBefore="行数" />
                            <Auth code="de:iceberg:query">
                              <Button type="primary" loading={previewLoading} disabled={selectedTable.id <= 0} onClick={handlePreview}>
                                预览数据
                              </Button>
                            </Auth>
                            {previewResult && (
                              <Typography.Text type="secondary">
                                返回 {previewResult.rowCount ?? previewResult.rows?.length ?? 0} 行
                                {previewResult.costMs != null ? ` · 耗时 ${previewResult.costMs}ms` : ''}
                              </Typography.Text>
                            )}
                          </Space>
                          {previewError && <Alert type="error" showIcon message="预览失败" description={previewError} style={{ marginBottom: 12 }} />}
                          {previewLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
                          {!previewLoading && previewResult && <ResultTable result={previewResult} />}
                          {!previewLoading && !previewResult && !previewError && <Empty description="点击「预览数据」扫描表数据（Parquet limit）" />}
                        </>
                      ),
                    },
                    {
                      key: 'query',
                      label: 'SQL 查询',
                      children: (
                        <>
                          <div style={{ border: '1px solid rgba(128,128,128,0.25)', borderRadius: 6, overflow: 'hidden', marginBottom: 12 }}>
                            <Editor
                              height={240}
                              defaultLanguage="sql"
                              value={sql}
                              onChange={(v) => setSql(v ?? '')}
                              theme={isDark ? 'vs-dark' : 'light'}
                              options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true }}
                            />
                          </div>
                          <Space style={{ marginBottom: 12 }}>
                            <InputNumber min={1} max={10000} value={queryLimit} onChange={(v) => setQueryLimit(v ?? 100)} addonBefore="LIMIT" />
                            <Auth code="de:iceberg:query">
                              <Button type="primary" loading={queryLoading} onClick={handleQuery}>
                                执行查询
                              </Button>
                            </Auth>
                            {queryResult && (
                              <Typography.Text type="secondary">
                                返回 {queryResult.rowCount ?? queryResult.rows?.length ?? 0} 行
                                {queryResult.costMs != null ? ` · 耗时 ${queryResult.costMs}ms` : ''}
                              </Typography.Text>
                            )}
                          </Space>
                          {queryError && <Alert type="error" showIcon message="查询失败" description={queryError} style={{ marginBottom: 12 }} />}
                          {queryLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
                          {!queryLoading && queryResult && <ResultTable result={queryResult} />}
                        </>
                      ),
                    },
                    {
                      key: 'maintenance',
                      label: '表维护',
                      children: (
                        <>
                          <Form form={maintForm} layout="inline" initialValues={{ action: 'COMPACT', retainLast: 5, olderThanHours: 72 }} style={{ marginBottom: 16, rowGap: 8 }}>
                            <Form.Item name="action" label="维护动作" rules={[{ required: true, message: '请选择维护动作' }]}>
                              <Select
                                style={{ width: 220 }}
                                options={[
                                  { label: '合并小文件（COMPACT）', value: 'COMPACT' },
                                  { label: '快照过期（EXPIRE_SNAPSHOTS）', value: 'EXPIRE_SNAPSHOTS' },
                                  { label: '孤儿文件清理（REMOVE_ORPHAN_FILES）', value: 'REMOVE_ORPHAN_FILES' },
                                ]}
                              />
                            </Form.Item>
                            <Form.Item name="retainLast" label="保留快照数" rules={[{ type: 'number', min: 1, message: '至少保留 1 个快照' }]}>
                              <InputNumber min={1} style={{ width: 120 }} />
                            </Form.Item>
                            <Form.Item name="olderThanHours" label="过期阈值（小时）" rules={[{ type: 'number', min: 1, message: '阈值不小于 1 小时' }]}>
                              <InputNumber min={1} style={{ width: 140 }} />
                            </Form.Item>
                            <Form.Item>
                              <Auth code="de:iceberg:maintenance">
                                <Button type="primary" loading={maintLoading} disabled={selectedTable.id <= 0} onClick={handleMaintenance}>
                                  触发维护
                                </Button>
                              </Auth>
                            </Form.Item>
                          </Form>
                          {maintResult && (
                            <Alert
                              type={maintResult.success === false ? 'error' : 'success'}
                              showIcon
                              message={maintResult.success === false ? '维护失败' : '维护任务已触发'}
                              description={
                                <>
                                  {maintResult.message && <div>{maintResult.message}</div>}
                                  {maintResult.detail && (
                                    <pre style={{ margin: '8px 0 0', fontSize: 12, maxHeight: 200, overflow: 'auto' }}>{maintResult.detail}</pre>
                                  )}
                                </>
                              }
                            />
                          )}
                          {!maintResult && <Empty description="选择维护动作后触发（compaction / 快照过期 / 孤儿清理）" />}
                        </>
                      ),
                    },
                  ]}
                />
              </>
            )}
          </Card>
        </Col>
      </Row>

      {/* Catalog 新增/编辑弹窗 */}
      <Modal
        title={editingCatalog ? '编辑 Catalog' : '新建 Catalog'}
        open={catalogModalOpen}
        onOk={handleCatalogSubmit}
        onCancel={() => setCatalogModalOpen(false)}
        confirmLoading={catalogSubmitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={600}
      >
        <Form form={catalogForm} layout="vertical" preserve={false}>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入 Catalog 名称' }, { max: 128, message: '名称不超过 128 个字符' }]}>
            <Input placeholder="如 iceberg" allowClear />
          </Form.Item>
          <Form.Item name="type" label="类型" rules={[{ required: true, message: '请选择类型' }]}>
            <Select
              options={[
                { label: 'JDBC（契约固定方案）', value: 'JDBC' },
                { label: 'HADOOP', value: 'HADOOP' },
                { label: 'HIVE', value: 'HIVE' },
              ]}
            />
          </Form.Item>
          <Form.Item name="uri" label="URI" rules={[{ required: true, message: '请输入 Catalog URI' }, { max: 512, message: 'URI 不超过 512 个字符' }]}>
            <Input placeholder="jdbc:postgresql://postgres:5432/iceberg_catalog" allowClear />
          </Form.Item>
          <Form.Item name="warehouse" label="仓库路径" rules={[{ required: true, message: '请输入仓库路径' }, { max: 512, message: '路径不超过 512 个字符' }]}>
            <Input placeholder="s3://warehouse/" allowClear />
          </Form.Item>
          <Form.Item name="s3Endpoint" label="S3 端点（MinIO）" rules={[{ max: 512, message: '端点不超过 512 个字符' }]}>
            <Input placeholder="http://minio:9000" allowClear />
          </Form.Item>
          <Form.Item
            name="propertiesText"
            label="附加属性（JSON）"
            extra='如 {"s3.path-style-access":"true"}；密钥从环境变量读取，不落库'
            rules={[
              {
                validator(_, value: string) {
                  if (!value) return Promise.resolve();
                  try {
                    JSON.parse(value);
                    return Promise.resolve();
                  } catch {
                    return Promise.reject(new Error('请输入合法的 JSON'));
                  }
                },
              },
            ]}
          >
            <Input.TextArea rows={3} placeholder='{"s3.path-style-access":"true"}' style={{ fontFamily: 'monospace' }} />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
            <Radio.Group>
              <Radio value={1}>启用</Radio>
              <Radio value={0}>禁用</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 255, message: '描述不超过 255 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
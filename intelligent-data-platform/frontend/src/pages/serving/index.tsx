/**
 * Doris 数据服务（契约 §9 serving）
 * 左侧库/表浏览（表结构抽屉）+ 右侧 Tabs：SQL 查询（Monaco）/ 查询历史（复用回填）/ Stream Load 写入
 * 查询走后端只读账号（强制 SELECT + LIMIT + 超时），写入走 Stream Load（FE 8030 → BE 307）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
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
  InputNumber,
  List,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Typography,
  message,
} from 'antd';
import { CaretRightOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as servingApi from '@/api/serving';
import { useAppStore } from '@/stores/app';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { ColumnInfo, QueryHistory, QueryResult, TableInfo } from '@/types/datasource';
import type { QueryHistoryQuery, StreamLoadRequest, StreamLoadResult } from '@/types/serving';

// 使用本地 monaco-editor 运行时，避免 CDN 加载（离线容器可用）
loader.config({ monaco });

/** Stream Load 结果状态映射（Doris 返回 Success/Fail） */
const STREAM_STATUS_MAP = { Success: ['成功', 'green'], Fail: ['失败', 'red'] } as Record<string, [string, string]>;

/** 库/表列表规范化：兼容字符串数组与对象数组 */
const toName = (item: string | { name: string }): string => (typeof item === 'string' ? item : item.name);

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

/** 查询结果表格渲染 */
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

export default function ServingPage() {
  const isDark = useAppStore((s) => s.theme) === 'dark';
  const [streamForm] = Form.useForm<StreamLoadRequest>();
  const historyRef = useRef<SearchTableAction>();

  /* ---------- 库/表浏览 ---------- */
  const [databases, setDatabases] = useState<string[]>([]);
  const [dbLoading, setDbLoading] = useState(false);
  const [selectedDb, setSelectedDb] = useState<string | null>(null);
  const [tables, setTables] = useState<(string | TableInfo)[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);

  /* ---------- 表结构抽屉 ---------- */
  const [schemaTarget, setSchemaTarget] = useState<{ database: string; table: string } | null>(null);
  const [schemaColumns, setSchemaColumns] = useState<ColumnInfo[]>([]);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  /* ---------- SQL 查询 ---------- */
  const [activeTab, setActiveTab] = useState('query');
  const [sql, setSql] = useState('SELECT 1');
  const [queryLimit, setQueryLimit] = useState(100);
  const [queryTimeout, setQueryTimeout] = useState(30);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  /* ---------- Stream Load ---------- */
  const [streamSubmitting, setStreamSubmitting] = useState(false);
  const [streamResult, setStreamResult] = useState<StreamLoadResult | null>(null);

  /** 加载 Doris 数据库列表（默认选中第一个） */
  const loadDatabases = useCallback(async () => {
    setDbLoading(true);
    try {
      const res = await servingApi.listDatabases();
      const names = (res ?? []).map(toName);
      setDatabases(names);
      setSelectedDb((prev) => prev ?? names[0] ?? null);
    } catch {
      // 拦截器已提示
      setDatabases([]);
    } finally {
      setDbLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDatabases();
  }, [loadDatabases]);

  /** 加载选中库的表列表 */
  const loadTables = useCallback(async (db: string) => {
    setTableLoading(true);
    setTableError(null);
    try {
      const res = await servingApi.listTables(db);
      setTables(res ?? []);
    } catch (e) {
      setTableError(e instanceof Error ? e.message : '表列表加载失败');
      setTables([]);
    } finally {
      setTableLoading(false);
    }
  }, []);

  // 选中库变化时加载表列表
  useEffect(() => {
    if (!selectedDb) {
      setTables([]);
      return;
    }
    void loadTables(selectedDb);
  }, [selectedDb, loadTables]);

  /** 点击表 → 表结构抽屉 */
  const openSchema = async (table: string) => {
    if (!selectedDb) return;
    setSchemaTarget({ database: selectedDb, table });
    setSchemaColumns([]);
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const res = await servingApi.getTableSchema(selectedDb, table);
      setSchemaColumns(res ?? []);
    } catch (e) {
      setSchemaError(e instanceof Error ? e.message : '表结构加载失败');
    } finally {
      setSchemaLoading(false);
    }
  };

  /* ---------- SQL 查询 ---------- */

  const handleExecute = async () => {
    if (!sql.trim()) {
      message.warning('请输入 SQL 语句');
      return;
    }
    setQueryLoading(true);
    setQueryError(null);
    try {
      const res = await servingApi.executeQuery({
        sql,
        database: selectedDb ?? undefined,
        limit: queryLimit,
        timeoutSeconds: queryTimeout,
      });
      setQueryResult(res);
      // 查询成功后刷新历史列表
      historyRef.current?.refresh();
    } catch (e) {
      setQueryResult(null);
      setQueryError(e instanceof Error ? e.message : '查询执行失败');
    } finally {
      setQueryLoading(false);
    }
  };

  /** 历史复用：回填 SQL 与数据库并切到查询 Tab */
  const handleReuse = (record: QueryHistory) => {
    setSql(record.sql);
    if (record.database) setSelectedDb(record.database);
    setActiveTab('query');
    message.success('SQL 已回填到编辑器');
  };

  const historyFetcher = useCallback((q: PageParams<QueryHistoryQuery>) => servingApi.listQueryHistory(q), []);

  const historyColumns: ColumnsType<QueryHistory> = [
    { title: 'SQL', dataIndex: 'sql', width: 280, ellipsis: true },
    { title: '数据库', dataIndex: 'database', width: 120, render: (v) => v || '-' },
    { title: '执行人', dataIndex: 'username', width: 110, render: (v) => v || '-' },
    { title: '状态', dataIndex: 'status', width: 90, render: (v) => <StatusTag status={v} /> },
    { title: '行数', dataIndex: 'rowCount', width: 80, render: (v) => v ?? '-' },
    { title: '耗时(ms)', dataIndex: 'costMs', width: 90, render: (v) => v ?? '-' },
    { title: '执行时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 80,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => handleReuse(record)}>
          复用
        </Button>
      ),
    },
  ];

  /* ---------- Stream Load ---------- */

  /** JSON 格式校验（format=json 时数据必须为合法 JSON） */
  const dataValidator = {
    validator(_: unknown, value: string) {
      if (!value) return Promise.resolve();
      if (streamForm.getFieldValue('format') === 'json') {
        try {
          JSON.parse(value);
        } catch {
          return Promise.reject(new Error('JSON 格式数据必须为合法 JSON（对象或数组）'));
        }
      }
      return Promise.resolve();
    },
  };

  const handleStreamLoad = async () => {
    let values: StreamLoadRequest;
    try {
      values = await streamForm.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    setStreamSubmitting(true);
    try {
      const res = await servingApi.streamLoad(values);
      setStreamResult(res);
      if (res?.status === 'Success') {
        message.success(`导入成功${res.numberLoadedRows != null ? `（${res.numberLoadedRows} 行）` : ''}`);
      } else {
        message.error(`导入失败：${res?.message || '未知原因'}`);
      }
    } catch {
      // 拦截器已提示
      setStreamResult(null);
    } finally {
      setStreamSubmitting(false);
    }
  };

  /* ---------- 表结构表格列 ---------- */
  const schemaCols: ColumnsType<ColumnInfo> = [
    { title: '字段名', dataIndex: 'name', width: 160 },
    { title: '类型', dataIndex: 'type', width: 140 },
    { title: '主键', dataIndex: 'primaryKey', width: 70, render: (v) => (v ? '是' : '-') },
    { title: '可空', dataIndex: 'nullable', width: 70, render: (v) => (v === undefined ? '-' : v ? '是' : '否') },
    { title: '注释', dataIndex: 'comment', render: (v) => v || '-' },
  ];

  return (
    <PageContainer title="Doris 数据服务" description="Doris 库表浏览、只读 SQL 查询（强制 SELECT + LIMIT + 超时）与 Stream Load 写入">
      <Row gutter={16}>
        {/* 左侧：库/表浏览 */}
        <Col span={6}>
          <Card size="small" title="数据库 / 表" styles={{ body: { padding: 12 } }}>
            <Select
              style={{ width: '100%', marginBottom: 12 }}
              placeholder="选择数据库"
              loading={dbLoading}
              value={selectedDb ?? undefined}
              onChange={(v) => setSelectedDb(v)}
              options={databases.map((d) => ({ label: d, value: d }))}
              showSearch
              allowClear
            />
            {tableLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
            {!tableLoading && tableError && (
              <Alert
                type="error"
                showIcon
                message="加载失败"
                description={tableError}
                action={
                  <Button size="small" icon={<ReloadOutlined />} onClick={() => selectedDb && loadTables(selectedDb)}>
                    重试
                  </Button>
                }
              />
            )}
            {!tableLoading && !tableError && tables.length === 0 && (
              <Empty description={selectedDb ? '暂无表' : '请先选择数据库'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
            {!tableLoading && !tableError && tables.length > 0 && (
              <List
                size="small"
                dataSource={tables}
                style={{ maxHeight: 520, overflow: 'auto' }}
                renderItem={(t) => {
                  const name = toName(t);
                  const comment = typeof t === 'string' ? undefined : t.comment;
                  return (
                    <List.Item onClick={() => openSchema(name)} style={{ cursor: 'pointer', padding: '6px 8px' }}>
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
          </Card>
        </Col>

        {/* 右侧：查询 / 历史 / Stream Load */}
        <Col span={18}>
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
              {
                key: 'query',
                label: 'SQL 查询',
                children: (
                  <>
                    <Space style={{ marginBottom: 12 }} wrap>
                      <span>数据库：</span>
                      <Select
                        style={{ width: 160 }}
                        placeholder="默认库"
                        allowClear
                        value={selectedDb ?? undefined}
                        onChange={(v) => setSelectedDb(v ?? null)}
                        options={databases.map((d) => ({ label: d, value: d }))}
                      />
                      <span>行数上限：</span>
                      <InputNumber min={1} max={10000} value={queryLimit} onChange={(v) => setQueryLimit(v ?? 100)} style={{ width: 100 }} />
                      <span>超时（秒）：</span>
                      <InputNumber min={1} max={300} value={queryTimeout} onChange={(v) => setQueryTimeout(v ?? 30)} style={{ width: 90 }} />
                      <Auth code="de:doris:query">
                        <Button type="primary" icon={<CaretRightOutlined />} loading={queryLoading} onClick={handleExecute}>
                          执行查询
                        </Button>
                      </Auth>
                    </Space>
                    <div style={{ border: '1px solid rgba(128,128,128,0.25)', borderRadius: 6, overflow: 'hidden', marginBottom: 12 }}>
                      <Editor
                        height={220}
                        defaultLanguage="sql"
                        value={sql}
                        onChange={(v) => setSql(v ?? '')}
                        theme={isDark ? 'vs-dark' : 'light'}
                        options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true }}
                      />
                    </div>
                    {queryLoading && <Spin style={{ display: 'block', margin: '24px auto' }} />}
                    {!queryLoading && queryError && (
                      <Alert
                        type="error"
                        showIcon
                        message="查询失败"
                        description={queryError}
                        action={
                          <Button size="small" onClick={handleExecute}>
                            重试
                          </Button>
                        }
                        style={{ marginBottom: 12 }}
                      />
                    )}
                    {!queryLoading && !queryError && queryResult && (
                      <>
                        <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                          共 {queryResult.rowCount} 行{queryResult.costMs != null ? ` · 耗时 ${queryResult.costMs}ms` : ''}
                        </Typography.Text>
                        <ResultTable result={queryResult} />
                      </>
                    )}
                    {!queryLoading && !queryError && !queryResult && (
                      <Empty description="输入 SQL 后执行查询（仅允许 SELECT，后端强制 LIMIT 与超时）" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                    )}
                  </>
                ),
              },
              {
                key: 'history',
                label: '查询历史',
                children: (
                  <SearchTable<QueryHistory, QueryHistoryQuery>
                    columns={historyColumns}
                    fetcher={historyFetcher}
                    actionRef={historyRef}
                    searchItems={[
                      { name: 'database', label: '数据库' },
                      { name: 'username', label: '执行人' },
                      {
                        name: 'status',
                        label: '状态',
                        type: 'select',
                        options: [
                          { label: '成功', value: 'SUCCESS' },
                          { label: '失败', value: 'FAILED' },
                        ],
                      },
                    ]}
                  />
                ),
              },
              {
                key: 'stream-load',
                label: 'Stream Load',
                children: (
                  <Row gutter={16}>
                    <Col span={12}>
                      <Form form={streamForm} layout="vertical" initialValues={{ format: 'json', columnSeparator: ',' }}>
                        <Form.Item name="database" label="目标数据库" rules={[{ required: true, message: '请选择目标数据库' }]}>
                          <Select placeholder="选择数据库" options={databases.map((d) => ({ label: d, value: d }))} showSearch />
                        </Form.Item>
                        <Form.Item name="table" label="目标表" rules={[{ required: true, message: '请输入目标表名' }]}>
                          <Input placeholder="如 ads.order_stat" allowClear />
                        </Form.Item>
                        <Form.Item name="format" label="数据格式" rules={[{ required: true }]}>
                          <Radio.Group>
                            <Radio value="json">JSON</Radio>
                            <Radio value="csv">CSV</Radio>
                          </Radio.Group>
                        </Form.Item>
                        <Form.Item name="label" label="导入标签" extra="可选，幂等去重（同 label 不重复导入）">
                          <Input placeholder="如 order_stat_20261214" allowClear />
                        </Form.Item>
                        <Form.Item name="columns" label="列映射" extra="可选，CSV 列映射，如 id,name,amount">
                          <Input placeholder="id,name,amount" allowClear />
                        </Form.Item>
                        <Form.Item name="columnSeparator" label="列分隔符" extra="仅 CSV 生效，默认逗号">
                          <Input style={{ width: 120 }} placeholder="," />
                        </Form.Item>
                        <Form.Item
                          name="data"
                          label="数据内容"
                          rules={[{ required: true, message: '请输入待导入数据' }, dataValidator]}
                          extra='JSON：对象或数组，如 [{"id":1,"name":"a"}]；CSV：按分隔符的文本行'
                        >
                          <Input.TextArea rows={8} placeholder='[{"id":1,"name":"订单A","amount":99.5}]' />
                        </Form.Item>
                        <Auth code="de:doris:stream-load">
                          <Button type="primary" icon={<UploadOutlined />} loading={streamSubmitting} onClick={handleStreamLoad}>
                            开始导入
                          </Button>
                        </Auth>
                      </Form>
                    </Col>
                    <Col span={12}>
                      <Typography.Text strong>导入结果</Typography.Text>
                      {streamResult ? (
                        <Descriptions bordered column={1} size="small" style={{ marginTop: 12 }}>
                          <Descriptions.Item label="状态">
                            <StatusTag status={streamResult.status} map={STREAM_STATUS_MAP} />
                          </Descriptions.Item>
                          <Descriptions.Item label="信息">{streamResult.message || '-'}</Descriptions.Item>
                          <Descriptions.Item label="标签">{streamResult.label || '-'}</Descriptions.Item>
                          <Descriptions.Item label="事务 ID">{streamResult.txnId ?? '-'}</Descriptions.Item>
                          <Descriptions.Item label="总行数">{streamResult.numberTotalRows ?? '-'}</Descriptions.Item>
                          <Descriptions.Item label="导入行数">{streamResult.numberLoadedRows ?? '-'}</Descriptions.Item>
                          <Descriptions.Item label="过滤行数">{streamResult.numberFilteredRows ?? '-'}</Descriptions.Item>
                          <Descriptions.Item label="未选中行数">{streamResult.numberUnselectedRows ?? '-'}</Descriptions.Item>
                          <Descriptions.Item label="字节数">{streamResult.loadBytes ?? '-'}</Descriptions.Item>
                          <Descriptions.Item label="耗时(ms)">{streamResult.loadTimeMs ?? '-'}</Descriptions.Item>
                        </Descriptions>
                      ) : (
                        <Empty description="提交导入后展示结果" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ marginTop: 24 }} />
                      )}
                    </Col>
                  </Row>
                ),
              },
            ]}
          />
        </Col>
      </Row>

      {/* 表结构抽屉 */}
      <Drawer
        title={`表结构${schemaTarget ? ` - ${schemaTarget.database}.${schemaTarget.table}` : ''}`}
        width={640}
        open={!!schemaTarget}
        onClose={() => setSchemaTarget(null)}
      >
        {schemaLoading && <Spin style={{ display: 'block', margin: '48px auto' }} />}
        {!schemaLoading && schemaError && (
          <Alert
            type="error"
            showIcon
            message="加载失败"
            description={schemaError}
            action={
              <Button size="small" onClick={() => schemaTarget && openSchema(schemaTarget.table)}>
                重试
              </Button>
            }
          />
        )}
        {!schemaLoading && !schemaError && (
          <Table<ColumnInfo>
            rowKey="name"
            size="small"
            columns={schemaCols}
            dataSource={schemaColumns}
            pagination={false}
            scroll={{ y: 480 }}
            locale={{ emptyText: <Empty description="暂无字段" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        )}
      </Drawer>
    </PageContainer>
  );
}
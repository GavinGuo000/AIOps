/**
 * 通用查询表格：查询条件 + 工具栏 + 表格 + 分页 + 加载/错误/空状态（规范 8.4）
 * 业务页面只需提供 columns / fetcher / searchItems 即可获得完整列表能力；
 * 通过 actionRef.refresh() 在 CRUD 后刷新表格。
 */
import { useEffect } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import { Alert, Button, DatePicker, Empty, Form, Input, Select, Space, Table } from 'antd';
import type { ColumnsType, TableProps } from 'antd/es/table';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useTable } from '@/hooks/useTable';
import type { PageParams, PageResult } from '@/types/api';

/** 查询条件项配置 */
export interface SearchItem {
  name: string;
  label: string;
  /** 控件类型，默认 input */
  type?: 'input' | 'select' | 'dateRange';
  options?: { label: string; value: string | number }[];
  placeholder?: string;
}

/** 暴露给父组件的操作句柄 */
export interface SearchTableAction {
  /** 按当前条件与页码刷新 */
  refresh: () => void;
}

export interface SearchTableProps<T extends object, Q = Record<string, unknown>> {
  columns: ColumnsType<T>;
  /** 分页查询函数（拦截器已解包 R） */
  fetcher: (query: PageParams<Q>) => Promise<PageResult<T>>;
  searchItems?: SearchItem[];
  rowKey?: string | ((record: T) => string);
  /** 表格上方右侧工具栏（如新增按钮） */
  toolbar?: ReactNode;
  /** 操作句柄：父组件用 ref 触发刷新 */
  actionRef?: MutableRefObject<SearchTableAction | undefined>;
  defaultQuery?: Partial<Q>;
  defaultPageSize?: number;
  /** 查询值转换（如 dateRange → startTime/endTime） */
  transformValues?: (values: Record<string, any>) => Partial<Q>;
  /** 透传 antd Table 其余属性 */
  tableProps?: Partial<TableProps<T>>;
}

export default function SearchTable<T extends object, Q = Record<string, unknown>>({
  columns,
  fetcher,
  searchItems = [],
  rowKey = 'id',
  toolbar,
  actionRef,
  defaultQuery,
  defaultPageSize,
  transformValues,
  tableProps,
}: SearchTableProps<T, Q>) {
  const [form] = Form.useForm();
  const { data, loading, error, pagination, search, reset, refresh } = useTable<T, Q>(fetcher, {
    defaultQuery,
    defaultPageSize,
  });

  // 向父组件暴露刷新句柄
  useEffect(() => {
    if (actionRef) {
      actionRef.current = { refresh };
    }
  }, [actionRef, refresh]);

  const handleSearch = () => {
    const values = form.getFieldsValue();
    const q = transformValues ? transformValues(values) : (values as Partial<Q>);
    search(q);
  };

  const handleReset = () => {
    form.resetFields();
    reset();
  };

  return (
    <div>
      {searchItems.length > 0 && (
        <Form form={form} layout="inline" onFinish={handleSearch} style={{ marginBottom: 16, rowGap: 8, flexWrap: 'wrap' }}>
          {searchItems.map((item) => (
            <Form.Item key={item.name} name={item.name} label={item.label} style={{ marginBottom: 8 }}>
              {item.type === 'select' ? (
                <Select allowClear options={item.options} placeholder={item.placeholder ?? '请选择'} style={{ width: 160 }} />
              ) : item.type === 'dateRange' ? (
                <DatePicker.RangePicker showTime allowClear />
              ) : (
                <Input allowClear placeholder={item.placeholder ?? '请输入'} style={{ width: 180 }} />
              )}
            </Form.Item>
          ))}
          <Form.Item style={{ marginBottom: 8 }}>
            <Space>
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
                查询
              </Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>
                重置
              </Button>
            </Space>
          </Form.Item>
        </Form>
      )}

      {toolbar && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>{toolbar}</div>
      )}

      {error && (
        <Alert
          type="error"
          showIcon
          message="数据加载失败"
          description={error}
          action={
            <Button size="small" onClick={refresh}>
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      <Table<T>
        rowKey={rowKey}
        columns={columns}
        dataSource={data}
        loading={loading}
        pagination={pagination}
        locale={{ emptyText: <Empty description="暂无数据" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        scroll={{ x: 'max-content' }}
        {...tableProps}
      />
    </div>
  );
}

/**
 * 操作日志（契约 §9：/system/logs 查询）
 * 日志为审计数据，只读：查询条件 + 表格 + 详情抽屉（完整请求/响应/错误信息）
 */
import { useCallback, useRef, useState } from 'react';
import { Button, Descriptions, Drawer, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import * as systemApi from '@/api/system';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { LogQuery, SysOperationLog } from '@/types/system';

export default function LogsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<SysOperationLog | null>(null);

  const fetcher = useCallback((q: PageParams<LogQuery>) => systemApi.listLogs(q), []);

  /** 打开详情：先用列表行展示，再拉取完整日志（含请求参数/响应） */
  const openDetail = (record: SysOperationLog) => {
    setDetail(record);
    setDrawerOpen(true);
    systemApi
      .getLog(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  /** 查询值转换：时间范围 → startTime/endTime */
  const transformValues = (values: Record<string, any>): Partial<LogQuery> => {
    const { timeRange, ...rest } = values;
    const query: Partial<LogQuery> = { ...rest };
    if (timeRange && timeRange[0] && timeRange[1]) {
      query.startTime = dayjs(timeRange[0]).format('YYYY-MM-DD HH:mm:ss');
      query.endTime = dayjs(timeRange[1]).format('YYYY-MM-DD HH:mm:ss');
    }
    return query;
  };

  const columns: ColumnsType<SysOperationLog> = [
    { title: '操作人', dataIndex: 'username', width: 120, render: (v) => v || '-' },
    { title: '模块', dataIndex: 'module', width: 130, render: (v) => v || '-' },
    { title: '操作', dataIndex: 'operation', width: 160, render: (v) => v || '-' },
    { title: '请求方法', dataIndex: 'requestMethod', width: 100, render: (v) => v || '-' },
    { title: '请求地址', dataIndex: 'url', width: 240, ellipsis: true, render: (v) => v || '-' },
    { title: 'IP', dataIndex: 'ip', width: 140, render: (v) => v || '-' },
    { title: '状态', dataIndex: 'status', width: 90, render: (v) => <StatusTag status={v} /> },
    { title: '耗时(ms)', dataIndex: 'costMs', width: 100, render: (v) => v ?? '-' },
    { title: '操作时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 90,
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => openDetail(record)}>
          详情
        </Button>
      ),
    },
  ];

  return (
    <PageContainer title="操作日志" description="平台操作审计记录（默认保留 90 天，只读）">
      <SearchTable<SysOperationLog, LogQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        transformValues={transformValues}
        searchItems={[
          { name: 'username', label: '操作人' },
          { name: 'module', label: '模块' },
          {
            name: 'status',
            label: '状态',
            type: 'select',
            options: [
              { label: '成功', value: 'SUCCESS' },
              { label: '失败', value: 'FAILED' },
            ],
          },
          { name: 'timeRange', label: '时间范围', type: 'dateRange' },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="日志详情" width={560} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <>
            <Descriptions bordered column={1} size="small">
              <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
              <Descriptions.Item label="操作人">{detail.username || '-'}</Descriptions.Item>
              <Descriptions.Item label="模块">{detail.module || '-'}</Descriptions.Item>
              <Descriptions.Item label="操作">{detail.operation || '-'}</Descriptions.Item>
              <Descriptions.Item label="请求方法">{detail.requestMethod || '-'}</Descriptions.Item>
              <Descriptions.Item label="请求地址">{detail.url || '-'}</Descriptions.Item>
              <Descriptions.Item label="IP">{detail.ip || '-'}</Descriptions.Item>
              <Descriptions.Item label="状态">
                <StatusTag status={detail.status} />
              </Descriptions.Item>
              <Descriptions.Item label="耗时">{detail.costMs ?? '-'} ms</Descriptions.Item>
              <Descriptions.Item label="TraceId">{detail.traceId || '-'}</Descriptions.Item>
              <Descriptions.Item label="操作时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            </Descriptions>
            {detail.params && (
              <div style={{ marginTop: 16 }}>
                <Typography.Text strong>请求参数</Typography.Text>
                <pre style={{ marginTop: 8, padding: 12, background: 'rgba(0,0,0,0.04)', borderRadius: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 200, overflow: 'auto' }}>
                  {detail.params}
                </pre>
              </div>
            )}
            {detail.result && (
              <div style={{ marginTop: 16 }}>
                <Typography.Text strong>响应结果</Typography.Text>
                <pre style={{ marginTop: 8, padding: 12, background: 'rgba(0,0,0,0.04)', borderRadius: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 200, overflow: 'auto' }}>
                  {detail.result}
                </pre>
              </div>
            )}
            {detail.errorMsg && (
              <div style={{ marginTop: 16 }}>
                <Typography.Text strong type="danger">
                  错误信息
                </Typography.Text>
                <pre style={{ marginTop: 8, padding: 12, background: 'rgba(255,77,79,0.06)', borderRadius: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 200, overflow: 'auto' }}>
                  {detail.errorMsg}
                </pre>
              </div>
            )}
          </>
        )}
      </Drawer>
    </PageContainer>
  );
}

/**
 * 权限管理（契约 §9：/system/permissions CRUD）
 * 查询条件 + 表格 + 详情抽屉 + 新增/编辑弹窗 + 删除 + 按钮级权限
 */
import { useCallback, useRef, useState } from 'react';
import { Button, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Select, Space, Tag, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import Auth from '@/components/Auth';
import * as systemApi from '@/api/system';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { PermissionForm, PermissionQuery, PermissionType, SysPermission } from '@/types/system';

/** 权限类型展示映射 */
const TYPE_MAP: Record<PermissionType, [string, string]> = {
  MENU: ['菜单', 'blue'],
  BUTTON: ['按钮', 'green'],
  API: ['接口', 'purple'],
};

export default function PermissionsPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<PermissionForm>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SysPermission | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<SysPermission | null>(null);

  const fetcher = useCallback((q: PageParams<PermissionQuery>) => systemApi.listPermissions(q), []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ type: 'API' });
    setModalOpen(true);
  };

  const openEdit = (record: SysPermission) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({ code: record.code, name: record.name, type: record.type ?? 'API', description: record.description });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: PermissionForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await systemApi.updatePermission(editing.id, values);
        message.success('权限更新成功');
      } else {
        await systemApi.createPermission(values);
        message.success('权限创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await systemApi.deletePermission(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  const columns: ColumnsType<SysPermission> = [
    {
      title: '权限编码',
      dataIndex: 'code',
      width: 240,
      render: (v) => <Typography.Text code>{v}</Typography.Text>,
    },
    { title: '权限名称', dataIndex: 'name', width: 180 },
    {
      title: '类型',
      dataIndex: 'type',
      width: 100,
      render: (v: PermissionType | undefined) => {
        const hit = v ? TYPE_MAP[v] : undefined;
        return hit ? <Tag color={hit[1]}>{hit[0]}</Tag> : <Tag>未分类</Tag>;
      },
    },
    { title: '描述', dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 180,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => { setDetail(record); setDrawerOpen(true); }}>
            详情
          </Button>
          <Auth code="system:permission:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="system:permission:delete">
            <Popconfirm title="确认删除该权限？" description="已分配该权限的角色将同步失效" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Auth>
        </Space>
      ),
    },
  ];

  return (
    <PageContainer
      title="权限管理"
      description="权限编码定义（形如 system:user:list / de:datasource:edit）"
      extra={
        <Auth code="system:permission:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增权限
          </Button>
        </Auth>
      }
    >
      <SearchTable<SysPermission, PermissionQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'code', label: '权限编码' },
          { name: 'name', label: '权限名称' },
          {
            name: 'type',
            label: '类型',
            type: 'select',
            options: [
              { label: '菜单', value: 'MENU' },
              { label: '按钮', value: 'BUTTON' },
              { label: '接口', value: 'API' },
            ],
          },
        ]}
      />

      {/* 详情抽屉 */}
      <Drawer title="权限详情" width={440} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="权限编码">
              <Typography.Text code>{detail.code}</Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label="权限名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="类型">
              {detail.type && TYPE_MAP[detail.type] ? <Tag color={TYPE_MAP[detail.type][1]}>{TYPE_MAP[detail.type][0]}</Tag> : '未分类'}
            </Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑权限' : '新增权限'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={520}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="code"
            label="权限编码"
            rules={[
              { required: true, message: '请输入权限编码' },
              { pattern: /^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*){1,2}$/, message: '格式如 system:user:list（2-3 段小写编码）' },
            ]}
          >
            <Input placeholder="如 system:user:list" disabled={!!editing} allowClear />
          </Form.Item>
          <Form.Item name="name" label="权限名称" rules={[{ required: true, message: '请输入权限名称' }, { max: 64, message: '名称不超过 64 个字符' }]}>
            <Input placeholder="如 用户查询" allowClear />
          </Form.Item>
          <Form.Item name="type" label="类型" rules={[{ required: true, message: '请选择类型' }]}>
            <Select
              options={[
                { label: '菜单', value: 'MENU' },
                { label: '按钮', value: 'BUTTON' },
                { label: '接口', value: 'API' },
              ]}
            />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 200, message: '描述不超过 200 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

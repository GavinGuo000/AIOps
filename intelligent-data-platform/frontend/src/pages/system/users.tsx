/**
 * 用户管理（契约 §9：/system/users CRUD + PUT /{id}/password）
 * 查询条件 + 表格 + 详情抽屉 + 新增/编辑弹窗 + 重置密码 + 删除 + 按钮级权限
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Radio, Select, Space, Tag, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as systemApi from '@/api/system';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { SysRole, SysUser, UserForm, UserQuery } from '@/types/system';

/** 启用/禁用状态标签映射 */
const STATUS_MAP = { '1': ['启用', 'green'], '0': ['禁用', 'red'] } as Record<string, [string, string]>;

export default function UsersPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<UserForm>();
  const [pwdForm] = Form.useForm<{ password: string; confirm: string }>();

  const [roles, setRoles] = useState<SysRole[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SysUser | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<SysUser | null>(null);
  const [pwdTarget, setPwdTarget] = useState<SysUser | null>(null);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);

  // 角色选项（用于分配角色下拉）
  useEffect(() => {
    systemApi
      .listRoles({ page: 1, size: 500 })
      .then((res) => setRoles(res.records ?? []))
      .catch(() => {
        // 错误已由拦截器统一提示
      });
  }, []);

  const fetcher = useCallback((q: PageParams<UserQuery>) => systemApi.listUsers(q), []);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ status: 1, roleIds: [] });
    setModalOpen(true);
  };

  const openEdit = (record: SysUser) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      username: record.username,
      nickname: record.nickname,
      email: record.email,
      phone: record.phone,
      status: record.status,
      roleIds: record.roleIds ?? [],
      remark: record.remark,
    });
    setModalOpen(true);
  };

  const openDetail = (record: SysUser) => {
    setDetail(record);
    setDrawerOpen(true);
    // 拉取完整详情（含角色 ID）
    systemApi
      .getUser(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 详情接口失败时保留列表行数据
      });
  };

  /** 新增/编辑提交 */
  const handleSubmit = async () => {
    let values: UserForm;
    try {
      values = await form.validateFields();
    } catch {
      return; // 表单校验失败，antd 已展示字段错误
    }
    setSubmitting(true);
    try {
      if (editing) {
        await systemApi.updateUser(editing.id, values);
        message.success('用户更新成功');
      } else {
        await systemApi.createUser(values);
        message.success('用户创建成功');
      }
      setModalOpen(false);
      actionRef.current?.refresh();
    } catch {
      // 业务错误已由拦截器统一提示
    } finally {
      setSubmitting(false);
    }
  };

  /** 删除用户 */
  const handleDelete = async (id: number) => {
    try {
      await systemApi.deleteUser(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 重置密码提交 */
  const handleResetPassword = async () => {
    if (!pwdTarget) return;
    let values: { password: string; confirm: string };
    try {
      values = await pwdForm.validateFields();
    } catch {
      return;
    }
    setPwdSubmitting(true);
    try {
      await systemApi.resetUserPassword(pwdTarget.id, values.password);
      message.success(`已重置 ${pwdTarget.username} 的密码`);
      setPwdTarget(null);
      pwdForm.resetFields();
    } catch {
      // 拦截器已提示
    } finally {
      setPwdSubmitting(false);
    }
  };

  const columns: ColumnsType<SysUser> = [
    { title: '用户名', dataIndex: 'username', width: 140 },
    { title: '昵称', dataIndex: 'nickname', width: 140 },
    { title: '邮箱', dataIndex: 'email', width: 200, render: (v) => v || '-' },
    { title: '手机号', dataIndex: 'phone', width: 140, render: (v) => v || '-' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v) => <StatusTag status={v} map={STATUS_MAP} />,
    },
    {
      title: '角色',
      dataIndex: 'roleNames',
      width: 180,
      render: (names: string[] | undefined, record) => {
        const list = names ?? record.roleIds?.map((id) => roles.find((r) => r.id === id)?.name ?? String(id)) ?? [];
        return list.length ? list.map((n) => <Tag key={n}>{n}</Tag>) : '-';
      },
    },
    { title: '创建时间', dataIndex: 'createTime', width: 180, render: (v) => formatDateTime(v) },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 260,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Auth code="system:user:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
            <Button type="link" size="small" onClick={() => setPwdTarget(record)}>
              重置密码
            </Button>
          </Auth>
          <Auth code="system:user:delete">
            <Popconfirm title="确认删除该用户？" description="删除后不可恢复" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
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
      title="用户管理"
      description="平台账号的创建、角色分配与状态管理"
      extra={
        <Auth code="system:user:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增用户
          </Button>
        </Auth>
      }
    >
      <SearchTable<SysUser, UserQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'username', label: '用户名' },
          { name: 'nickname', label: '昵称' },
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
      <Drawer title="用户详情" width={480} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="用户名">{detail.username}</Descriptions.Item>
            <Descriptions.Item label="昵称">{detail.nickname}</Descriptions.Item>
            <Descriptions.Item label="邮箱">{detail.email || '-'}</Descriptions.Item>
            <Descriptions.Item label="手机号">{detail.phone || '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="角色">
              {(detail.roleNames ?? detail.roleIds?.map((id) => roles.find((r) => r.id === id)?.name ?? String(id)) ?? []).map((n) => (
                <Tag key={n}>{n}</Tag>
              )) || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="备注">{detail.remark || '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑用户' : '新增用户'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        confirmLoading={submitting}
        okText="保存"
        cancelText="取消"
        destroyOnClose
        width={560}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="username"
            label="用户名"
            rules={[
              { required: true, message: '请输入用户名' },
              { pattern: /^[a-zA-Z][a-zA-Z0-9_]{2,31}$/, message: '字母开头，3-32 位字母/数字/下划线' },
            ]}
          >
            <Input placeholder="登录账号" disabled={!!editing} allowClear />
          </Form.Item>
          <Form.Item name="nickname" label="昵称" rules={[{ required: true, message: '请输入昵称' }, { max: 32, message: '昵称不超过 32 个字符' }]}>
            <Input placeholder="展示名称" allowClear />
          </Form.Item>
          {!editing && (
            <Form.Item
              name="password"
              label="初始密码"
              rules={[
                { required: true, message: '请输入初始密码' },
                { min: 6, message: '密码至少 6 位' },
                { max: 64, message: '密码不超过 64 位' },
              ]}
            >
              <Input.Password placeholder="至少 6 位" autoComplete="new-password" />
            </Form.Item>
          )}
          <Form.Item name="email" label="邮箱" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
            <Input placeholder="可选" allowClear />
          </Form.Item>
          <Form.Item name="phone" label="手机号" rules={[{ pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确' }]}>
            <Input placeholder="可选" allowClear />
          </Form.Item>
          <Form.Item name="roleIds" label="角色">
            <Select
              mode="multiple"
              allowClear
              placeholder="分配角色"
              options={roles.map((r) => ({ label: `${r.name}（${r.code}）`, value: r.id }))}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
            <Radio.Group>
              <Radio value={1}>启用</Radio>
              <Radio value={0}>禁用</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item name="remark" label="备注" rules={[{ max: 200, message: '备注不超过 200 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 重置密码弹窗 */}
      <Modal
        title={`重置密码${pwdTarget ? ` - ${pwdTarget.username}` : ''}`}
        open={!!pwdTarget}
        onOk={handleResetPassword}
        onCancel={() => {
          setPwdTarget(null);
          pwdForm.resetFields();
        }}
        confirmLoading={pwdSubmitting}
        okText="确认重置"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={pwdForm} layout="vertical" preserve={false}>
          <Form.Item
            name="password"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 6, message: '密码至少 6 位' },
              { max: 64, message: '密码不超过 64 位' },
            ]}
          >
            <Input.Password placeholder="至少 6 位" autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            name="confirm"
            label="确认新密码"
            dependencies={['password']}
            rules={[
              { required: true, message: '请再次输入新密码' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('password') === value) return Promise.resolve();
                  return Promise.reject(new Error('两次输入的密码不一致'));
                },
              }),
            ]}
          >
            <Input.Password placeholder="再次输入" autoComplete="new-password" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

/**
 * 角色管理（契约 §9：/system/roles CRUD + PUT /{id}/permissions）
 * 查询条件 + 表格 + 详情抽屉 + 新增/编辑弹窗 + 权限分配（树形勾选）+ 删除 + 按钮级权限
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Descriptions, Drawer, Empty, Form, Input, Modal, Popconfirm, Radio, Space, Spin, Tag, Tree, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { DataNode } from 'antd/es/tree';
import PageContainer from '@/components/PageContainer';
import SearchTable from '@/components/SearchTable';
import type { SearchTableAction } from '@/components/SearchTable';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as systemApi from '@/api/system';
import { formatDateTime } from '@/utils/format';
import type { PageParams } from '@/types/api';
import type { RoleForm, RoleQuery, SysPermission, SysRole } from '@/types/system';

const STATUS_MAP = { '1': ['启用', 'green'], '0': ['禁用', 'red'] } as Record<string, [string, string]>;

/** 权限域中文名（按权限编码第一段分组） */
const DOMAIN_LABELS: Record<string, string> = {
  system: '系统管理',
  de: '数据工程',
  ml: '机器学习',
  ai: '人工智能',
  scheduler: '任务调度',
  monitoring: '系统监控',
};

export default function RolesPage() {
  const actionRef = useRef<SearchTableAction>();
  const [form] = Form.useForm<RoleForm>();

  const [permissions, setPermissions] = useState<SysPermission[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SysRole | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<SysRole | null>(null);

  // 权限分配弹窗
  const [assignTarget, setAssignTarget] = useState<SysRole | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<string[]>([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSubmitting, setAssignSubmitting] = useState(false);

  // 全量权限（用于分配树与详情展示）
  useEffect(() => {
    systemApi
      .listPermissions({ page: 1, size: 1000 })
      .then((res) => setPermissions(res.records ?? []))
      .catch(() => {
        // 拦截器已提示
      });
  }, []);

  const fetcher = useCallback((q: PageParams<RoleQuery>) => systemApi.listRoles(q), []);

  /** 权限树：按域分组，叶子 key 为 p:{id} */
  const permissionTree: DataNode[] = useMemo(() => {
    const groups = new Map<string, SysPermission[]>();
    for (const p of permissions) {
      const domain = p.code.split(':')[0] || 'other';
      if (!groups.has(domain)) groups.set(domain, []);
      groups.get(domain)!.push(p);
    }
    return Array.from(groups.entries()).map(([domain, list]) => ({
      key: `d:${domain}`,
      title: DOMAIN_LABELS[domain] ?? domain,
      selectable: false,
      children: list.map((p) => ({
        key: `p:${p.id}`,
        title: `${p.name}（${p.code}）`,
      })),
    }));
  }, [permissions]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ status: 1 });
    setModalOpen(true);
  };

  const openEdit = (record: SysRole) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({ code: record.code, name: record.name, description: record.description, status: record.status });
    setModalOpen(true);
  };

  const openDetail = (record: SysRole) => {
    setDetail(record);
    setDrawerOpen(true);
    systemApi
      .getRole(record.id)
      .then((full) => setDetail(full))
      .catch(() => {
        // 保留列表行数据
      });
  };

  /** 打开权限分配：拉取角色已关联权限 */
  const openAssign = async (record: SysRole) => {
    setAssignTarget(record);
    setCheckedKeys([]);
    setAssignLoading(true);
    try {
      const full = await systemApi.getRole(record.id);
      setCheckedKeys((full.permissionIds ?? []).map((id) => `p:${id}`));
    } catch {
      // 拦截器已提示
    } finally {
      setAssignLoading(false);
    }
  };

  const handleSubmit = async () => {
    let values: RoleForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await systemApi.updateRole(editing.id, values);
        message.success('角色更新成功');
      } else {
        await systemApi.createRole(values);
        message.success('角色创建成功');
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
      await systemApi.deleteRole(id);
      message.success('删除成功');
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    }
  };

  /** 提交权限分配 */
  const handleAssign = async () => {
    if (!assignTarget) return;
    const permissionIds = checkedKeys.filter((k) => k.startsWith('p:')).map((k) => Number(k.slice(2)));
    setAssignSubmitting(true);
    try {
      await systemApi.assignRolePermissions(assignTarget.id, permissionIds);
      message.success('权限分配成功');
      setAssignTarget(null);
      actionRef.current?.refresh();
    } catch {
      // 拦截器已提示
    } finally {
      setAssignSubmitting(false);
    }
  };

  const columns: ColumnsType<SysRole> = [
    { title: '角色编码', dataIndex: 'code', width: 160, render: (v) => <Tag>{v}</Tag> },
    { title: '角色名称', dataIndex: 'name', width: 160 },
    { title: '描述', dataIndex: 'description', ellipsis: true, render: (v) => v || '-' },
    { title: '状态', dataIndex: 'status', width: 90, render: (v) => <StatusTag status={v} map={STATUS_MAP} /> },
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
          <Auth code="system:role:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="system:role:assign">
            <Button type="link" size="small" onClick={() => openAssign(record)}>
              分配权限
            </Button>
          </Auth>
          <Auth code="system:role:delete">
            <Popconfirm title="确认删除该角色？" description="已关联用户的角色将失效" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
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
      title="角色管理"
      description="角色定义与权限分配（RBAC）"
      extra={
        <Auth code="system:role:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增角色
          </Button>
        </Auth>
      }
    >
      <SearchTable<SysRole, RoleQuery>
        columns={columns}
        fetcher={fetcher}
        actionRef={actionRef}
        searchItems={[
          { name: 'code', label: '角色编码' },
          { name: 'name', label: '角色名称' },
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
      <Drawer title="角色详情" width={520} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="角色编码">{detail.code}</Descriptions.Item>
            <Descriptions.Item label="角色名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="描述">{detail.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <StatusTag status={detail.status} map={STATUS_MAP} />
            </Descriptions.Item>
            <Descriptions.Item label="已关联权限">
              {(detail.permissionIds ?? []).length === 0
                ? '-'
                : (detail.permissionIds ?? []).map((id) => {
                    const p = permissions.find((x) => x.id === id);
                    return <Tag key={id}>{p ? p.code : id}</Tag>;
                  })}
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{formatDateTime(detail.updateTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑角色' : '新增角色'}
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
            label="角色编码"
            rules={[
              { required: true, message: '请输入角色编码' },
              { pattern: /^[a-zA-Z][a-zA-Z0-9_-]{1,63}$/, message: '字母开头，2-64 位字母/数字/下划线/中划线' },
            ]}
          >
            <Input placeholder="如 data_engineer" disabled={!!editing} allowClear />
          </Form.Item>
          <Form.Item name="name" label="角色名称" rules={[{ required: true, message: '请输入角色名称' }, { max: 32, message: '名称不超过 32 个字符' }]}>
            <Input placeholder="如 数据工程师" allowClear />
          </Form.Item>
          <Form.Item name="description" label="描述" rules={[{ max: 200, message: '描述不超过 200 个字符' }]}>
            <Input.TextArea rows={2} placeholder="可选" />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true, message: '请选择状态' }]}>
            <Radio.Group>
              <Radio value={1}>启用</Radio>
              <Radio value={0}>禁用</Radio>
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>

      {/* 权限分配弹窗 */}
      <Modal
        title={`分配权限${assignTarget ? ` - ${assignTarget.name}` : ''}`}
        open={!!assignTarget}
        onOk={handleAssign}
        onCancel={() => setAssignTarget(null)}
        confirmLoading={assignSubmitting}
        okText="保存"
        cancelText="取消"
        width={560}
      >
        <Spin spinning={assignLoading}>
          {permissionTree.length === 0 ? (
            <Empty description="暂无可分配权限，请先在权限管理中创建" />
          ) : (
            <Tree
              checkable
              defaultExpandAll
              treeData={permissionTree}
              checkedKeys={checkedKeys}
              onCheck={(checked) => {
                // 仅保留叶子权限节点（过滤分组节点）
                const keys = Array.isArray(checked) ? checked : checked.checked;
                setCheckedKeys(keys.map(String).filter((k) => k.startsWith('p:')));
              }}
              height={400}
            />
          )}
        </Spin>
      </Modal>
    </PageContainer>
  );
}

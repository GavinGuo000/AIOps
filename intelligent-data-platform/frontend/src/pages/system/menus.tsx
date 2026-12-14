/**
 * 菜单管理（契约 §9：/system/menus tree + CRUD）
 * 树形表格 + 名称查询 + 详情抽屉 + 新增/编辑弹窗（上级菜单树选择）+ 删除 + 按钮级权限
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Empty, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Table, Tag, TreeSelect, Typography, message } from 'antd';
import { PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import PageContainer from '@/components/PageContainer';
import StatusTag from '@/components/StatusTag';
import Auth from '@/components/Auth';
import * as systemApi from '@/api/system';
import { formatDateTime } from '@/utils/format';
import type { MenuForm, MenuType, SysMenu } from '@/types/system';

/** 菜单类型展示映射 */
const TYPE_MAP: Record<MenuType, [string, string]> = {
  DIR: ['目录', 'blue'],
  MENU: ['菜单', 'green'],
  BUTTON: ['按钮', 'orange'],
};

export default function MenusPage() {
  const [form] = Form.useForm<MenuForm>();
  const [treeData, setTreeData] = useState<SysMenu[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [searchName, setSearchName] = useState('');
  // 数据刷新后强制重新展开全部行
  const [expandKey, setExpandKey] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SysMenu | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<SysMenu | null>(null);

  const load = useCallback(async (name?: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await systemApi.getMenuTree(name ? { name } : undefined);
      setTreeData(data ?? []);
      setExpandKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '菜单树加载失败');
      setTreeData([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** 上级菜单树选择数据（含虚拟根节点） */
  const parentTreeData = useMemo(() => {
    const convert = (nodes: SysMenu[]): any[] =>
      nodes.map((n) => ({
        title: n.name,
        value: n.id,
        key: n.id,
        children: n.children?.length ? convert(n.children) : undefined,
      }));
    return [{ title: '根目录', value: 0, key: 0, children: convert(treeData) }];
  }, [treeData]);

  const openCreate = (parentId = 0) => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ parentId, type: 'MENU', sort: 0, visible: 1 });
    setModalOpen(true);
  };

  const openEdit = (record: SysMenu) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      parentId: record.parentId ?? 0,
      name: record.name,
      type: record.type,
      path: record.path,
      component: record.component,
      icon: record.icon,
      permission: record.permission,
      sort: record.sort ?? 0,
      visible: record.visible ?? 1,
    });
    setModalOpen(true);
  };

  const handleSubmit = async () => {
    let values: MenuForm;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await systemApi.updateMenu(editing.id, values);
        message.success('菜单更新成功');
      } else {
        await systemApi.createMenu(values);
        message.success('菜单创建成功');
      }
      setModalOpen(false);
      void load(searchName || undefined);
    } catch {
      // 拦截器已提示
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await systemApi.deleteMenu(id);
      message.success('删除成功');
      void load(searchName || undefined);
    } catch {
      // 拦截器已提示
    }
  };

  const columns: ColumnsType<SysMenu> = [
    { title: '菜单名称', dataIndex: 'name', width: 220 },
    {
      title: '类型',
      dataIndex: 'type',
      width: 90,
      render: (v: MenuType) => (TYPE_MAP[v] ? <Tag color={TYPE_MAP[v][1]}>{TYPE_MAP[v][0]}</Tag> : <Tag>{v}</Tag>),
    },
    { title: '路由路径', dataIndex: 'path', width: 200, render: (v) => v || '-' },
    {
      title: '权限编码',
      dataIndex: 'permission',
      width: 200,
      render: (v) => (v ? <Typography.Text code>{v}</Typography.Text> : '-'),
    },
    { title: '图标', dataIndex: 'icon', width: 140, render: (v) => v || '-' },
    { title: '排序', dataIndex: 'sort', width: 80, render: (v) => v ?? 0 },
    {
      title: '可见',
      dataIndex: 'visible',
      width: 90,
      render: (v) => <StatusTag status={v ?? 1} map={{ '1': ['显示', 'green'], '0': ['隐藏', 'default'] }} />,
    },
    {
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 240,
      render: (_, record) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => { setDetail(record); setDrawerOpen(true); }}>
            详情
          </Button>
          <Auth code="system:menu:edit">
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          </Auth>
          <Auth code="system:menu:create">
            <Button type="link" size="small" onClick={() => openCreate(record.id)}>
              新增子级
            </Button>
          </Auth>
          <Auth code="system:menu:delete">
            <Popconfirm title="确认删除该菜单？" description="存在子菜单时请先处理子级" onConfirm={() => handleDelete(record.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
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
      title="菜单管理"
      description="平台菜单树维护（目录 / 菜单 / 按钮）"
      extra={
        <Auth code="system:menu:create">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate(0)}>
            新增菜单
          </Button>
        </Auth>
      }
    >
      {/* 查询条件 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <Input
          allowClear
          placeholder="菜单名称"
          style={{ width: 200 }}
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          onPressEnter={() => {
            setSearchName(nameInput.trim());
            void load(nameInput.trim() || undefined);
          }}
        />
        <Button
          type="primary"
          icon={<SearchOutlined />}
          onClick={() => {
            setSearchName(nameInput.trim());
            void load(nameInput.trim() || undefined);
          }}
        >
          查询
        </Button>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            setNameInput('');
            setSearchName('');
            void load();
          }}
        >
          重置
        </Button>
      </Space>

      {error && (
        <Alert
          type="error"
          showIcon
          message="菜单树加载失败"
          description={error}
          action={
            <Button size="small" onClick={() => load(searchName || undefined)}>
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      <Table<SysMenu>
        key={expandKey}
        rowKey="id"
        columns={columns}
        dataSource={treeData}
        loading={loading}
        pagination={false}
        expandable={{ defaultExpandAllRows: true }}
        locale={{ emptyText: <Empty description="暂无菜单数据" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        scroll={{ x: 'max-content' }}
      />

      {/* 详情抽屉 */}
      <Drawer title="菜单详情" width={460} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {detail && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="上级菜单 ID">{detail.parentId ?? 0}</Descriptions.Item>
            <Descriptions.Item label="菜单名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="类型">
              {TYPE_MAP[detail.type] ? <Tag color={TYPE_MAP[detail.type][1]}>{TYPE_MAP[detail.type][0]}</Tag> : detail.type}
            </Descriptions.Item>
            <Descriptions.Item label="路由路径">{detail.path || '-'}</Descriptions.Item>
            <Descriptions.Item label="组件路径">{detail.component || '-'}</Descriptions.Item>
            <Descriptions.Item label="图标">{detail.icon || '-'}</Descriptions.Item>
            <Descriptions.Item label="权限编码">{detail.permission || '-'}</Descriptions.Item>
            <Descriptions.Item label="排序">{detail.sort ?? 0}</Descriptions.Item>
            <Descriptions.Item label="子菜单数">{detail.children?.length ?? 0}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{formatDateTime(detail.createTime)}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '编辑菜单' : '新增菜单'}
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
          <Form.Item name="parentId" label="上级菜单" rules={[{ required: true, message: '请选择上级菜单' }]}>
            <TreeSelect treeData={parentTreeData} treeDefaultExpandAll placeholder="选择上级菜单（根目录为顶级）" />
          </Form.Item>
          <Form.Item name="type" label="菜单类型" rules={[{ required: true, message: '请选择菜单类型' }]}>
            <Select
              options={[
                { label: '目录', value: 'DIR' },
                { label: '菜单', value: 'MENU' },
                { label: '按钮', value: 'BUTTON' },
              ]}
            />
          </Form.Item>
          <Form.Item name="name" label="菜单名称" rules={[{ required: true, message: '请输入菜单名称' }, { max: 32, message: '名称不超过 32 个字符' }]}>
            <Input placeholder="如 用户管理" allowClear />
          </Form.Item>
          <Form.Item
            name="path"
            label="路由路径"
            dependencies={['type']}
            rules={[
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (getFieldValue('type') !== 'MENU' || (value && String(value).startsWith('/'))) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error('菜单类型必须填写以 / 开头的路由路径'));
                },
              }),
            ]}
          >
            <Input placeholder="如 /system/users" allowClear />
          </Form.Item>
          <Form.Item name="component" label="组件路径" rules={[{ max: 128, message: '不超过 128 个字符' }]}>
            <Input placeholder="如 system/users（可选）" allowClear />
          </Form.Item>
          <Form.Item name="icon" label="图标" rules={[{ max: 64, message: '不超过 64 个字符' }]}>
            <Input placeholder="antd 图标名，如 UserOutlined（可选）" allowClear />
          </Form.Item>
          <Form.Item name="permission" label="权限编码" rules={[{ max: 128, message: '不超过 128 个字符' }]}>
            <Input placeholder="如 system:user:list（可选）" allowClear />
          </Form.Item>
          <Form.Item name="sort" label="排序" rules={[{ required: true, message: '请输入排序值' }]}>
            <InputNumber min={0} max={9999} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="visible" label="是否显示" rules={[{ required: true, message: '请选择是否显示' }]}>
            <Radio.Group>
              <Radio value={1}>显示</Radio>
              <Radio value={0}>隐藏</Radio>
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

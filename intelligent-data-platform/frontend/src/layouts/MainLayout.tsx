/**
 * 主布局（规范 8.1）：左侧导航（按权限过滤）+ 顶部（面包屑/主题/用户下拉/退出）+ 内容区
 * 菜单树与规范 8.3 一致，来源于 router/menu.tsx 单一数据源
 */
import { useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Breadcrumb, Button, ConfigProvider, Dropdown, Layout, Menu, Space, Tag, theme as antdTheme, Typography } from 'antd';
import type { MenuProps } from 'antd';
import { BulbOutlined, LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined, UserOutlined } from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import { useAuthStore } from '@/stores/auth';
import { useAppStore } from '@/stores/app';
import { findMenuChain, menuTree } from '@/router/menu';
import type { MenuNode } from '@/router/menu';

const { Header, Sider, Content, Footer } = Layout;

export default function MainLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const logout = useAuthStore((s) => s.logout);
  const { sidebarCollapsed, theme, toggleSidebar, setSidebarCollapsed, toggleTheme } = useAppStore();
  const isDark = theme === 'dark';

  /** 菜单树 → antd Menu items（按权限过滤，隐藏 hideInMenu 节点） */
  const menuItems = useMemo(() => {
    const toItems = (nodes: MenuNode[]): NonNullable<MenuProps['items']> => {
      const items: NonNullable<MenuProps['items']> = [];
      for (const node of nodes) {
        if (node.hideInMenu) continue;
        if (node.permission && !hasPermission(node.permission)) continue;
        if (node.children) {
          const children = toItems(node.children);
          // 分组下无可见子菜单时整组隐藏
          if (children.length === 0) continue;
          items.push({ key: node.path, icon: node.icon, label: node.name, children });
        } else {
          items.push({ key: node.path, icon: node.icon, label: node.name });
        }
      }
      return items;
    };
    return toItems(menuTree);
  }, [hasPermission]);

  // 当前路径的菜单链：用于面包屑与选中态
  const chain = useMemo(() => findMenuChain(location.pathname), [location.pathname]);

  // 展开当前路径所属分组（保留用户手动展开的其他分组）
  const [openKeys, setOpenKeys] = useState<string[]>(() => (chain ?? []).slice(0, -1).map((n) => n.path));
  useEffect(() => {
    const groupKeys = (findMenuChain(location.pathname) ?? []).slice(0, -1).map((n) => n.path);
    setOpenKeys((prev) => Array.from(new Set([...prev, ...groupKeys])));
  }, [location.pathname]);

  /** 退出登录：清理认证态并回到登录页 */
  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const userMenu: MenuProps = {
    items: [
      {
        key: 'info',
        label: (
          <Space direction="vertical" size={0} style={{ padding: '4px 0' }}>
            <Typography.Text strong>{user?.nickname || user?.username || '未知用户'}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {user?.roles?.join(' / ') || '普通用户'}
            </Typography.Text>
          </Space>
        ),
        disabled: true,
      },
      { type: 'divider' },
      { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true },
    ],
    onClick: ({ key }) => {
      if (key === 'logout') void handleLogout();
    },
  };

  return (
    <ConfigProvider locale={zhCN} theme={{ algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm }}>
      <Layout style={{ minHeight: '100vh' }}>
        <Sider
          width={220}
          collapsible
          collapsed={sidebarCollapsed}
          trigger={null}
          breakpoint="lg"
          onBreakpoint={(broken) => setSidebarCollapsed(broken)}
          theme={isDark ? 'dark' : 'light'}
          style={{ borderRight: isDark ? 'none' : '1px solid rgba(5,5,5,0.06)' }}
        >
          <div
            style={{
              height: 56,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontWeight: 700,
              fontSize: sidebarCollapsed ? 16 : 18,
              color: isDark ? '#fff' : '#1677ff',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {sidebarCollapsed ? 'IDAP' : 'IDAP 智能数据平台'}
          </div>
          <Menu
            mode="inline"
            theme={isDark ? 'dark' : 'light'}
            items={menuItems}
            selectedKeys={[location.pathname]}
            openKeys={openKeys}
            onOpenChange={(keys) => setOpenKeys(keys as string[])}
            onClick={({ key }) => navigate(key)}
            style={{ borderInlineEnd: 'none' }}
          />
        </Sider>
        <Layout>
          <Header
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 16px',
              background: isDark ? '#141414' : '#fff',
              borderBottom: isDark ? '1px solid #303030' : '1px solid rgba(5,5,5,0.06)',
              position: 'sticky',
              top: 0,
              zIndex: 10,
            }}
          >
            <Space size={12}>
              <Button
                type="text"
                icon={sidebarCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                onClick={toggleSidebar}
                aria-label="切换侧栏"
              />
              <Breadcrumb
                items={[
                  { title: '首页' },
                  ...(chain ?? []).map((node) => ({ title: node.name })),
                ]}
              />
            </Space>
            <Space size={12}>
              <Button
                type="text"
                icon={<BulbOutlined />}
                onClick={toggleTheme}
                aria-label="切换主题"
                title={isDark ? '切换为亮色主题' : '切换为暗色主题'}
              />
              <Dropdown menu={userMenu} placement="bottomRight">
                <Space style={{ cursor: 'pointer' }}>
                  <Avatar size="small" icon={<UserOutlined />} src={user?.avatar} />
                  <span>{user?.nickname || user?.username || '用户'}</span>
                  {user?.roles?.includes('admin') && <Tag color="gold">管理员</Tag>}
                </Space>
              </Dropdown>
            </Space>
          </Header>
          <Content style={{ margin: 16, minHeight: 280 }}>
            <Outlet />
          </Content>
          <Footer style={{ textAlign: 'center', padding: '12px 16px', opacity: 0.65 }}>
            IDAP 智能数据平台 · 数据工程 / 机器学习 / 人工智能 一体化门户
          </Footer>
        </Layout>
      </Layout>
    </ConfigProvider>
  );
}

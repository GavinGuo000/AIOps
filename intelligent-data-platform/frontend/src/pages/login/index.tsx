/**
 * 登录页（契约 §6：POST /auth/login，默认账号 admin/admin123）
 * 表单校验 + 错误提示 + 登录成功回跳来源页
 */
import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Form, Input, Typography } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { useAuthStore } from '@/stores/auth';
import type { LoginParams } from '@/types/system';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const login = useAuthStore((s) => s.login);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  /** 登录成功后回跳：redirect 查询参数 > 路由守卫记录的来源 > 工作台 */
  const resolveTarget = (): string => {
    const redirect = searchParams.get('redirect');
    if (redirect) return redirect;
    const from = (location.state as { from?: string } | null)?.from;
    return from || '/dashboard';
  };

  const handleSubmit = async (values: LoginParams) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await login(values.username.trim(), values.password);
      navigate(resolveTarget(), { replace: true });
    } catch (e) {
      // 拦截器已统一 message.error，这里在表单上方保留可读错误信息
      setErrorMsg(e instanceof Error ? e.message : '登录失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #1677ff 0%, #69b1ff 50%, #e6f4ff 100%)',
        padding: 16,
      }}
    >
      <Card style={{ width: 400, maxWidth: '100%', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <Typography.Title level={3} style={{ marginBottom: 4 }}>
            IDAP 智能数据平台
          </Typography.Title>
          <Typography.Text type="secondary">数据工程 · 机器学习 · 人工智能 统一门户</Typography.Text>
        </div>

        {errorMsg && (
          <Alert type="error" showIcon message="登录失败" description={errorMsg} style={{ marginBottom: 16 }} closable onClose={() => setErrorMsg(null)} />
        )}

        <Form<LoginParams> name="login" size="large" onFinish={handleSubmit} autoComplete="off">
          <Form.Item
            name="username"
            rules={[
              { required: true, message: '请输入用户名' },
              { min: 2, message: '用户名至少 2 个字符' },
            ]}
          >
            <Input prefix={<UserOutlined />} placeholder="用户名（默认 admin）" allowClear autoFocus />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[
              { required: true, message: '请输入密码' },
              { min: 6, message: '密码至少 6 位' },
            ]}
          >
            <Input.Password prefix={<LockOutlined />} placeholder="密码（默认 admin123）" allowClear />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Button type="primary" htmlType="submit" block loading={submitting}>
              登 录
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}

import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { Button, Card, Form, Input, Typography, message } from 'antd';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginRequestSchema } from '@volunteerfleet/shared';
import { authApi } from '../../api/auth.api';
import { useAuth } from '../../stores/auth.store';

export function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuth((s) => s.setAuth);
  const user = useAuth((s) => s.user);
  const [form] = Form.useForm();

  useEffect(() => {
    if (user) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, navigate]);

  const onFinish = async (values: { email: string; password: string }) => {
    const parsed = loginRequestSchema.safeParse(values);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0];
      message.error(firstError?.message ?? 'Невірні дані');
      return;
    }
    try {
      const data = await authApi.login(parsed.data);
      setAuth(data);
      navigate('/dashboard', { replace: true });
    } catch {
      message.error('Невірний email або пароль');
    }
  };

  return (
    <div className="login-page">
      <Card className="login-card">
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <img src="/volunteer-fleet-login-logo.png" alt="VolunteerFleet" className="login-logo" />
          <br />
          <Typography.Text type="secondary">Платформа обліку транспорту ЗСУ</Typography.Text>
        </div>

        <Form
          form={form}
          name="login"
          layout="vertical"
          onFinish={onFinish}
          autoComplete="off"
          requiredMark={false}
        >
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: 'Введіть email' },
              { type: 'email', message: 'Невірний формат email' },
            ]}
          >
            <Input
              prefix={<UserOutlined style={{ color: '#bfbfbf' }} />}
              placeholder="admin@example.com"
              size="large"
            />
          </Form.Item>

          <Form.Item
            label="Пароль"
            name="password"
            rules={[{ required: true, message: 'Введіть пароль' }]}
          >
            <Input.Password
              prefix={<LockOutlined style={{ color: '#bfbfbf' }} />}
              placeholder="••••••••"
              size="large"
            />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0, marginTop: 8 }}>
            <Button type="primary" htmlType="submit" block size="large">
              Увійти
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}

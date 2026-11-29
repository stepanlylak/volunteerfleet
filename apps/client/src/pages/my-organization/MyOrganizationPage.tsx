import { useState } from 'react';
import { DeleteOutlined, EditOutlined, UserAddOutlined } from '@ant-design/icons';
import {
  Button,
  Descriptions,
  Divider,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Skeleton,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { ORG_ROLES } from '@volunteerfleet/shared';
import type {
  OrgRole,
  OrganizationMemberResponse,
  OrganizationUpdate,
} from '@volunteerfleet/shared';
import {
  useAddMyOrganizationMember,
  useMyOrganization,
  useRemoveMyOrganizationMember,
  useUpdateMyOrganization,
  useUpdateMyOrganizationMemberRole,
} from '../../hooks/useMyOrganization';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useAuth, useOrgRole } from '../../stores/auth.store';
import { DocumentTemplatesSection } from './DocumentTemplatesSection';
import { Navigate } from 'react-router-dom';

type MemberWithUser = OrganizationMemberResponse & {
  user: { id: string; email: string; fullName: string };
};

export function MyOrganizationPage() {
  const user = useAuth((s) => s.user);
  const orgRole = useOrgRole();
  const isMobile = useIsMobile();
  const isCoordinator = orgRole === 'coordinator';

  const [editOrgModalOpen, setEditOrgModalOpen] = useState(false);
  const [addMemberModalOpen, setAddMemberModalOpen] = useState(false);

  const [orgForm] = Form.useForm<OrganizationUpdate>();
  const [memberForm] = Form.useForm<{ email: string; role: OrgRole }>();

  const { data: org, isFetching: isFetchingOrg } = useMyOrganization();
  const updateOrg = useUpdateMyOrganization();
  const addMember = useAddMyOrganizationMember();
  const updateRole = useUpdateMyOrganizationMemberRole();
  const removeMember = useRemoveMyOrganizationMember();

  if (!user || !user.activeOrgId) {
    return <Navigate to="/dashboard" replace />;
  }

  if (!isCoordinator) {
    return <Navigate to="/403" replace />;
  }

  const handleUpdateOrg = async (values: OrganizationUpdate) => {
    try {
      await updateOrg.mutateAsync(values);
      message.success('Організацію оновлено');
      setEditOrgModalOpen(false);
    } catch {
      message.error('Не вдалося оновити організацію');
    }
  };

  const handleAddMember = async (values: { email: string; role: OrgRole }) => {
    try {
      await addMember.mutateAsync(values);
      message.success('Учасника додано');
      setAddMemberModalOpen(false);
      memberForm.resetFields();
    } catch {
      message.error(
        'Не вдалося додати учасника. Можливо, він вже є в цій організації або email не знайдено.',
      );
    }
  };

  const openEditOrgModal = () => {
    if (org) {
      orgForm.setFieldsValue({
        name: org.name,
        description: org.description,
      });
      setEditOrgModalOpen(true);
    }
  };

  const handleRoleChange = async (userId: string, newRole: OrgRole) => {
    try {
      await updateRole.mutateAsync({ userId, data: { role: newRole } });
      message.success('Роль оновлено');
    } catch {
      message.error('Не вдалося оновити роль');
    }
  };

  const handleRemoveMember = async (userId: string) => {
    try {
      await removeMember.mutateAsync(userId);
      message.success('Учасника видалено');
    } catch {
      message.error('Не вдалося видалити учасника');
    }
  };

  const members = (org?.members as MemberWithUser[]) ?? [];

  const columns: ColumnsType<MemberWithUser> = [
    { title: 'Email', dataIndex: ['user', 'email'] },
    { title: 'ПІБ', dataIndex: ['user', 'fullName'] },
    {
      title: 'Роль в організації',
      dataIndex: 'role',
      render: (value: OrgRole, record) => (
        <Select
          value={value}
          onChange={(newRole) => void handleRoleChange(record.userId, newRole)}
          options={ORG_ROLES.map((r) => ({ value: r, label: r }))}
          style={{ width: 140 }}
        />
      ),
    },
    {
      title: 'Додано',
      dataIndex: 'createdAt',
      render: (value: string) => dayjs(value).format('DD.MM.YYYY HH:mm'),
    },
    {
      title: 'Дії',
      key: 'actions',
      render: (_, record) => (
        <Popconfirm
          title="Видалити учасника?"
          okText="Видалити"
          cancelText="Скасувати"
          onConfirm={() => void handleRemoveMember(record.userId)}
        >
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            disabled={record.userId === user?.id}
            aria-label="Видалити учасника"
          >
            {!isMobile && 'Видалити'}
          </Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Space wrap align="center" style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Налаштування організації
        </Typography.Title>
      </Space>

      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Space wrap align="center" style={{ justifyContent: 'space-between', width: '100%' }}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              Інформація про організацію
            </Typography.Title>
            <Button icon={<EditOutlined />} onClick={openEditOrgModal} aria-label="Редагувати">
              {!isMobile && 'Редагувати'}
            </Button>
          </Space>
          {isFetchingOrg ? (
            <Skeleton active />
          ) : (
            org && (
              <Descriptions column={1}>
                <Descriptions.Item label="Назва">{org.name}</Descriptions.Item>
                <Descriptions.Item label="Опис">{org.description || '—'}</Descriptions.Item>
                <Descriptions.Item label="Статус">
                  {org.isActive ? 'Активна' : 'Неактивна'}
                </Descriptions.Item>
              </Descriptions>
            )
          )}
        </Space>

        <Divider />

        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Space wrap align="center" style={{ justifyContent: 'space-between', width: '100%' }}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              Учасники
            </Typography.Title>
            <Button
              type="primary"
              icon={<UserAddOutlined />}
              onClick={() => setAddMemberModalOpen(true)}
              aria-label="Додати учасника"
            >
              {!isMobile && 'Додати учасника'}
            </Button>
          </Space>
          <Table
            rowKey="id"
            loading={isFetchingOrg}
            columns={columns}
            dataSource={members}
            scroll={{ x: 'max-content' }}
            pagination={false}
          />
        </Space>

        <Divider />

        <DocumentTemplatesSection />
      </Space>

      {/* Edit Organization Modal */}
      <Modal
        title="Редагувати організацію"
        open={editOrgModalOpen}
        onCancel={() => setEditOrgModalOpen(false)}
        onOk={() => orgForm.submit()}
        confirmLoading={updateOrg.isPending}
      >
        <Form form={orgForm} layout="vertical" onFinish={handleUpdateOrg}>
          <Form.Item
            name="name"
            label="Назва"
            rules={[{ required: true, message: 'Введіть назву організації' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item name="description" label="Опис">
            <Input.TextArea rows={4} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Add Member Modal */}
      <Modal
        title="Додати учасника"
        open={addMemberModalOpen}
        onCancel={() => setAddMemberModalOpen(false)}
        onOk={() => memberForm.submit()}
        confirmLoading={addMember.isPending}
      >
        <Form form={memberForm} layout="vertical" onFinish={handleAddMember}>
          <Form.Item
            name="email"
            label="Email користувача"
            rules={[
              { required: true, message: 'Введіть email' },
              { type: 'email', message: 'Некоректний email' },
            ]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="role"
            label="Роль"
            initialValue="viewer"
            rules={[{ required: true, message: 'Оберіть роль' }]}
          >
            <Select options={ORG_ROLES.map((r) => ({ value: r, label: r }))} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}

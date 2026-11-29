import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Empty, Popconfirm, Space, Table, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DocumentTemplateResponse } from '@volunteerfleet/shared';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  useCreateDocumentTemplate,
  useDeleteDocumentTemplate,
  useDocumentTemplates,
  useUpdateDocumentTemplate,
} from '../../hooks/useDocumentTemplates';
import { useIsMobile } from '../../hooks/useIsMobile';
import { DocumentTemplateFormModal } from '../../modals/DocumentTemplateFormModal';
import { templateDeleteErrorMessage } from './documentTemplateErrors';

export function templatePath(id: string, editVersionId?: string): string {
  const path = `/my-organization/templates/${id}`;
  return editVersionId ? `${path}?edit=${editVersionId}` : path;
}

export function DocumentTemplatesSection() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { data, isFetching } = useDocumentTemplates({ page: 1, pageSize: 100 });
  const createTemplate = useCreateDocumentTemplate();
  const updateTemplate = useUpdateDocumentTemplate();
  const deleteTemplate = useDeleteDocumentTemplate();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentTemplateResponse | null>(null);

  const templates = data?.items ?? [];

  const columns: ColumnsType<DocumentTemplateResponse> = [
    {
      title: 'Назва',
      dataIndex: 'name',
      render: (name: string, record) => <Link to={templatePath(record.id)}>{name}</Link>,
    },
    ...(isMobile
      ? []
      : [
          {
            title: 'Опис',
            dataIndex: 'description',
            render: (value: string | null) => value || '—',
          },
        ]),
    {
      title: 'Версія',
      dataIndex: ['latestVersion', 'version'],
      render: (value: number | undefined) => value ?? '—',
    },
    {
      title: 'Змінено',
      dataIndex: 'updatedAt',
      render: (value: string) => dayjs(value).format('DD.MM.YYYY HH:mm'),
    },
    {
      title: 'Дії',
      key: 'actions',
      render: (_, record) => (
        <Space>
          <Button
            size="small"
            icon={<EditOutlined />}
            aria-label="Перейменувати шаблон"
            onClick={() => setEditing(record)}
          >
            {!isMobile && 'Перейменувати'}
          </Button>
          <Popconfirm
            title="Видалити шаблон?"
            description="Наявні документи на ньому лишаються."
            okText="Видалити"
            cancelText="Скасувати"
            onConfirm={() =>
              deleteTemplate.mutateAsync(record.id).then(
                () => void message.success('Шаблон видалено'),
                (error: unknown) => void message.error(templateDeleteErrorMessage(error)),
              )
            }
          >
            <Button size="small" danger icon={<DeleteOutlined />} aria-label="Видалити шаблон">
              {!isMobile && 'Видалити'}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap align="center" style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Шаблони документів
        </Typography.Title>
        {templates.length > 0 && (
          <Button icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            {!isMobile && 'Створити шаблон'}
          </Button>
        )}
      </Space>

      {!isFetching && templates.length === 0 ? (
        <Empty description="Шаблонів ще немає">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            Створити шаблон
          </Button>
        </Empty>
      ) : (
        <Table
          rowKey="id"
          columns={columns}
          dataSource={templates}
          loading={isFetching}
          pagination={false}
          scroll={{ x: 'max-content' }}
          size={isMobile ? 'small' : 'middle'}
        />
      )}

      <DocumentTemplateFormModal
        open={createOpen}
        title="Новий шаблон"
        okText="Створити"
        confirmLoading={createTemplate.isPending}
        onCancel={() => setCreateOpen(false)}
        onSubmit={(values) =>
          createTemplate.mutateAsync(values).then(
            (created) => {
              setCreateOpen(false);
              navigate(templatePath(created.id, created.versions[0]?.id));
            },
            () => void message.error('Не вдалося створити шаблон'),
          )
        }
      />
      <DocumentTemplateFormModal
        open={!!editing}
        title="Перейменувати шаблон"
        okText="Зберегти"
        initialValues={editing ?? undefined}
        confirmLoading={updateTemplate.isPending}
        onCancel={() => setEditing(null)}
        onSubmit={(values) =>
          updateTemplate.mutateAsync({ id: editing!.id, dto: values }).then(
            () => {
              setEditing(null);
              void message.success('Шаблон оновлено');
            },
            () => void message.error('Не вдалося оновити шаблон'),
          )
        }
      />
    </Space>
  );
}

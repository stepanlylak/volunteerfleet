import { ArrowLeftOutlined, DeleteOutlined, EditOutlined, FormOutlined } from '@ant-design/icons';
import {
  Button,
  Descriptions,
  Popconfirm,
  Result,
  Skeleton,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DocumentTemplateVersionSummary } from '@volunteerfleet/shared';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  useDeleteDocumentTemplate,
  useDocumentTemplate,
  useUpdateDocumentTemplate,
} from '../../hooks/useDocumentTemplates';
import { useIsMobile } from '../../hooks/useIsMobile';
import { DocumentTemplateFormModal } from '../../modals/DocumentTemplateFormModal';
import { TemplateVersionEditorModal } from '../../modals/TemplateVersionEditorModal';
import { useAuth, useOrgRole } from '../../stores/auth.store';
import { templateDeleteErrorMessage } from './documentTemplateErrors';

const formatDate = (value: string) => dayjs(value).format('DD.MM.YYYY HH:mm');

export function DocumentTemplatePage() {
  const { id } = useParams<{ id: string }>();
  const user = useAuth((s) => s.user);
  const orgRole = useOrgRole();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const editVersionId = searchParams.get('edit');
  const { data: template, isLoading, isError } = useDocumentTemplate(id);
  const updateTemplate = useUpdateDocumentTemplate();
  const deleteTemplate = useDeleteDocumentTemplate();
  const [renameOpen, setRenameOpen] = useState(false);

  if (!user || !user.activeOrgId) return <Navigate to="/dashboard" replace />;
  if (orgRole !== 'coordinator') return <Navigate to="/403" replace />;

  const back = (
    <Link to="/my-organization">
      <ArrowLeftOutlined /> Налаштування організації
    </Link>
  );

  if (isLoading) return <Skeleton active />;
  if (isError || !template) {
    return <Result status="404" title="Шаблон не знайдено" extra={back} />;
  }

  const openEditor = (versionId: string) => setSearchParams({ edit: versionId });

  const columns: ColumnsType<DocumentTemplateVersionSummary> = [
    { title: 'Версія', dataIndex: 'version' },
    { title: 'Створено', dataIndex: 'createdAt', render: formatDate },
    ...(isMobile ? [] : [{ title: 'Змінено', dataIndex: 'updatedAt', render: formatDate }]),
    { title: 'Документів', dataIndex: 'documentsCount' },
    {
      title: 'Дії',
      key: 'actions',
      render: (_, record) => (
        <Button
          size="small"
          icon={<FormOutlined />}
          aria-label={`Редагувати версію ${record.version}`}
          onClick={() => openEditor(record.id)}
        >
          {!isMobile && 'Редагувати'}
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      {back}
      <Space wrap align="center" style={{ justifyContent: 'space-between', width: '100%' }}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          {template.name}
        </Typography.Title>
        <Space>
          <Button
            icon={<EditOutlined />}
            onClick={() => setRenameOpen(true)}
            aria-label="Перейменувати"
          >
            {!isMobile && 'Перейменувати'}
          </Button>
          <Popconfirm
            title="Видалити шаблон?"
            description="Наявні документи на ньому лишаються."
            okText="Видалити"
            cancelText="Скасувати"
            onConfirm={() =>
              deleteTemplate.mutateAsync(template.id).then(
                () => {
                  void message.success('Шаблон видалено');
                  navigate('/my-organization');
                },
                (error: unknown) => void message.error(templateDeleteErrorMessage(error)),
              )
            }
          >
            <Button danger icon={<DeleteOutlined />} aria-label="Видалити">
              {!isMobile && 'Видалити'}
            </Button>
          </Popconfirm>
        </Space>
      </Space>

      <Descriptions column={1}>
        <Descriptions.Item label="Опис">{template.description || '—'}</Descriptions.Item>
      </Descriptions>

      <Typography.Title level={4} style={{ margin: 0 }}>
        Версії
      </Typography.Title>
      <Table
        rowKey="id"
        columns={columns}
        dataSource={template.versions}
        pagination={false}
        size={isMobile ? 'small' : 'middle'}
      />

      <TemplateVersionEditorModal
        templateId={template.id}
        templateName={template.name}
        versionId={editVersionId}
        onClose={() => setSearchParams({})}
        onOpenVersion={openEditor}
      />
      <DocumentTemplateFormModal
        open={renameOpen}
        title="Перейменувати шаблон"
        okText="Зберегти"
        initialValues={template}
        confirmLoading={updateTemplate.isPending}
        onCancel={() => setRenameOpen(false)}
        onSubmit={(values) =>
          updateTemplate.mutateAsync({ id: template.id, dto: values }).then(
            () => {
              setRenameOpen(false);
              void message.success('Шаблон оновлено');
            },
            () => void message.error('Не вдалося оновити шаблон'),
          )
        }
      />
    </Space>
  );
}

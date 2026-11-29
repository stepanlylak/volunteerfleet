import { Form, Input, Modal } from 'antd';
import type { DocumentTemplateCreate } from '@volunteerfleet/shared';
import { useEffect } from 'react';

interface DocumentTemplateFormModalProps {
  open: boolean;
  title: string;
  okText: string;
  initialValues?: { name: string; description: string | null };
  confirmLoading?: boolean;
  onSubmit: (values: DocumentTemplateCreate) => void;
  onCancel: () => void;
}

export function DocumentTemplateFormModal({
  open,
  title,
  okText,
  initialValues,
  confirmLoading,
  onSubmit,
  onCancel,
}: DocumentTemplateFormModalProps) {
  const [form] = Form.useForm<{ name: string; description?: string }>();

  useEffect(() => {
    if (!open) return;
    form.setFieldsValue({
      name: initialValues?.name ?? '',
      description: initialValues?.description ?? '',
    });
  }, [open, initialValues, form]);

  return (
    <Modal
      open={open}
      title={title}
      okText={okText}
      cancelText="Скасувати"
      confirmLoading={confirmLoading}
      onOk={() => form.submit()}
      onCancel={onCancel}
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) =>
          onSubmit({ name: values.name.trim(), description: values.description?.trim() || null })
        }
      >
        <Form.Item
          name="name"
          label="Назва"
          rules={[{ required: true, whitespace: true, message: 'Вкажіть назву шаблону' }]}
        >
          <Input maxLength={255} placeholder="Акт приймання-передачі" />
        </Form.Item>
        <Form.Item name="description" label="Опис">
          <Input.TextArea maxLength={2000} autoSize={{ minRows: 2 }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

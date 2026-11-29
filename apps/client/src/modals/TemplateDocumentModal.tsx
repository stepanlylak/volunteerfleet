import { PrinterOutlined, SaveOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Empty,
  Flex,
  Input,
  Modal,
  Select,
  Skeleton,
  Tabs,
  Typography,
  message,
} from 'antd';
import type { DocumentResponse, VehicleResponse } from '@volunteerfleet/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DocumentRenderer,
  type DocumentRendererHandle,
} from '../components/templates/DocumentRenderer';
import { TemplateSchemaForm } from '../components/templates/TemplateSchemaForm';
import { useCreateTemplateDocument, useUpdateTemplateDocument } from '../hooks/useDocuments';
import {
  useDocumentTemplate,
  useDocumentTemplates,
  useDocumentTemplateVersion,
} from '../hooks/useDocumentTemplates';
import { useIsMobile } from '../hooks/useIsMobile';
import { useOrgRole } from '../stores/auth.store';
import { parseTemplate } from '../templates/engine';
import { parseTemplateSchema, type TemplateSchema } from '../templates/schema';
import {
  applyVehicleUpdate,
  buildRenderContext,
  diffVehicleValues,
  initialFieldValues,
  switchVersion,
  type FieldValues,
} from '../templates/values';

interface TemplateDocumentModalProps {
  open: boolean;
  vehicle: VehicleResponse;
  // A saved template document to edit; without it the modal creates a new one.
  document?: DocumentResponse;
  onClose: () => void;
}

const EMPTY_SCHEMA: TemplateSchema = { sections: [] };

function schemaOf(body: string | undefined): { schema: TemplateSchema; error: string | null } {
  if (body === undefined) return { schema: EMPTY_SCHEMA, error: null };
  const parsed = parseTemplate(body);
  if (!parsed.ok) return { schema: EMPTY_SCHEMA, error: parsed.error.message };
  const result = parseTemplateSchema(parsed.value);
  return { schema: result.schema, error: result.errors[0]?.message ?? null };
}

export function TemplateDocumentModal({
  open,
  vehicle,
  document,
  onClose,
}: TemplateDocumentModalProps) {
  const editing = document?.kind === 'template' ? document : undefined;
  const isMobile = useIsMobile();
  const orgRole = useOrgRole();
  const [modal, modalContext] = Modal.useModal();
  const rendererRef = useRef<DocumentRendererHandle>(null);

  const [templateId, setTemplateId] = useState<string>();
  const [versionId, setVersionId] = useState<string>();
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [values, setValues] = useState<FieldValues | null>(null);
  const [dirty, setDirty] = useState(false);
  const appliedVersionId = useRef<string | null>(null);

  const { data: templatesPage, isLoading: templatesLoading } = useDocumentTemplates({
    page: 1,
    pageSize: 100,
  });
  const templates = templatesPage?.items ?? [];
  const { data: template, isError: templateMissing } = useDocumentTemplate(templateId);
  const { data: version } = useDocumentTemplateVersion(templateId, versionId);
  const createDocument = useCreateTemplateDocument(vehicle.id);
  const updateDocument = useUpdateTemplateDocument();
  // A deleted template still serves its versions, but its version list is gone.
  const templateDeleted = !!editing && templateMissing;

  const { schema, error: schemaError } = useMemo(() => schemaOf(version?.body), [version?.body]);

  // Each loaded version gets values: fresh ones for a new template, carried over for a version switch.
  useEffect(() => {
    if (!version || version.id !== versionId || appliedVersionId.current === version.id) return;
    appliedVersionId.current = version.id;
    setValues((current) =>
      current ? switchVersion(current, schema, vehicle) : initialFieldValues(schema, vehicle),
    );
  }, [version, versionId, schema, vehicle]);

  // The latest version is the default once the template details arrive.
  useEffect(() => {
    if (template && template.id === templateId && !versionId) {
      setVersionId(template.versions[0]?.id);
      if (!nameTouched) setName(template.name);
    }
  }, [template, templateId, versionId, nameTouched]);

  const reset = () => {
    setDirty(false);
    if (editing) {
      // Values come from the snapshot, not from the current vehicle.
      setTemplateId(editing.templateVersion?.templateId);
      setVersionId(editing.templateVersionId ?? undefined);
      setName(editing.name);
      setNameTouched(true);
      setValues(editing.fieldValues ?? { vehicle: {}, custom: {} });
      appliedVersionId.current = editing.templateVersionId ?? null;
      return;
    }
    setTemplateId(undefined);
    setVersionId(undefined);
    setName('');
    setNameTouched(false);
    setValues(null);
    appliedVersionId.current = null;
  };

  useEffect(() => {
    if (open) reset();
  }, [open]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const chooseTemplate = (id: string) => {
    setTemplateId(id);
    setVersionId(undefined);
    setValues(null);
    appliedVersionId.current = null;
    setDirty(true);
  };

  const chooseVersion = (id: string) => {
    setVersionId(id);
    setDirty(true);
  };

  const close = () => {
    if (!dirty) return onClose();
    void modal.confirm({
      title: 'Закрити без збереження?',
      content: 'Заповнені дані документа буде втрачено.',
      okText: 'Закрити',
      okButtonProps: { danger: true },
      cancelText: 'Продовжити',
      onOk: onClose,
    });
  };

  const ready = !!values && !!version && version.id === versionId && !schemaError;
  const canSave = ready && name.trim().length > 0;

  const save = () => {
    if (!canSave) return;
    const request = editing
      ? updateDocument.mutateAsync({
          id: editing.id,
          dto: { name: name.trim(), templateVersionId: version.id, fieldValues: values },
        })
      : createDocument.mutateAsync({
          name: name.trim(),
          templateVersionId: version.id,
          fieldValues: values,
          vehicleId: vehicle.id,
        });
    request.then(
      () => {
        void message.success('Документ збережено');
        onClose();
      },
      () => void message.error('Не вдалося зберегти документ'),
    );
  };

  const context = useMemo(() => (values ? buildRenderContext(values) : {}), [values]);
  const vehicleDiff = useMemo(
    () => (values ? diffVehicleValues(schema, values, vehicle) : []),
    [schema, values, vehicle],
  );

  const form = values ? (
    <TemplateSchemaForm
      schema={schema}
      value={values}
      onChange={(next) => {
        setValues(next);
        setDirty(true);
      }}
      vehicleDiff={vehicleDiff}
      onUpdateVehicle={(keys) => {
        setValues(applyVehicleUpdate(values, schema, vehicle, keys));
        setDirty(true);
      }}
    />
  ) : (
    <Skeleton active />
  );

  const preview = version ? (
    <DocumentRenderer ref={rendererRef} body={version.body} context={context} />
  ) : (
    <Skeleton active />
  );

  const noTemplates = !editing && !templatesLoading && templates.length === 0;
  const templateOptions = editing
    ? [{ value: templateId, label: editing.templateVersion?.templateName ?? 'Шаблон' }]
    : templates.map((t) => ({ value: t.id, label: t.name }));
  const versionOptions = template
    ? template.versions.map((v, index) => ({
        value: v.id,
        label: index === 0 ? `${v.version} (найсвіжіша)` : String(v.version),
      }))
    : editing?.templateVersion
      ? [{ value: editing.templateVersion.id, label: String(editing.templateVersion.version) }]
      : [];

  const fields = (
    <div className="doc-editor__fields">
      <label className="doc-editor__field">
        <Typography.Text type="secondary">Шаблон</Typography.Text>
        <Select
          aria-label="Шаблон"
          placeholder="Оберіть шаблон"
          showSearch
          optionFilterProp="label"
          value={templateId}
          onChange={chooseTemplate}
          loading={templatesLoading}
          disabled={!!editing}
          options={templateOptions}
        />
      </label>
      <label className="doc-editor__field">
        <Typography.Text type="secondary">Версія</Typography.Text>
        <Select
          aria-label="Версія"
          disabled={!template}
          value={versionId}
          onChange={chooseVersion}
          options={versionOptions}
        />
      </label>
      <label className="doc-editor__field">
        <Typography.Text type="secondary">Назва документа</Typography.Text>
        <Input
          aria-label="Назва документа"
          maxLength={255}
          value={name}
          status={templateId && !name.trim() ? 'error' : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setNameTouched(true);
            setDirty(true);
          }}
        />
      </label>
      {templateDeleted && (
        <Alert
          type="info"
          showIcon
          message="Шаблон цього документа видалено: дані можна редагувати, але версію змінити не можна"
        />
      )}
      {schemaError && (
        <Alert
          type="error"
          showIcon
          message="Шаблон містить помилку — документ не можна зберегти"
          description={schemaError}
        />
      )}
    </div>
  );

  const actions = (
    <div className="doc-editor__actions">
      <Button
        icon={<PrinterOutlined />}
        onClick={() => rendererRef.current?.print(name.trim() || template?.name)}
        disabled={!ready}
      >
        Друк
      </Button>
      <Flex gap={8}>
        <Button onClick={close}>Скасувати</Button>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          onClick={save}
          disabled={!canSave}
          loading={createDocument.isPending || updateDocument.isPending}
        >
          Зберегти
        </Button>
      </Flex>
    </div>
  );

  const choosePrompt = <Empty description="Оберіть шаблон, щоб заповнити документ" />;

  let content;
  if (noTemplates) {
    content = (
      <Empty description="В організації ще немає шаблонів документів">
        {orgRole === 'coordinator' ? (
          <Link to="/my-organization">Створити шаблон у «Налаштуваннях організації»</Link>
        ) : (
          <Typography.Text type="secondary">
            Попросіть координатора створити шаблон.
          </Typography.Text>
        )}
      </Empty>
    );
  } else if (isMobile) {
    content = (
      <Flex vertical gap={12}>
        {fields}
        {templateId ? (
          <Tabs
            items={[
              { key: 'form', label: 'Форма', children: form },
              // Mounted up front so printing works before the preview tab is opened.
              { key: 'preview', label: 'Перегляд', children: preview, forceRender: true },
            ]}
          />
        ) : (
          choosePrompt
        )}
        {actions}
      </Flex>
    );
  } else {
    // Same frame as the document viewer: fields, form and buttons on the left, the document on the right.
    content = (
      <div className="doc-viewer doc-viewer--fullscreen doc-viewer--editor">
        <aside className="doc-viewer__aside doc-editor__aside">
          {/* Fields scroll together with the form; only the buttons stay pinned. */}
          <div className="doc-editor__form">
            {fields}
            {templateId ? form : null}
          </div>
          {actions}
        </aside>
        <section className="doc-viewer__stage doc-viewer__stage--sheet" aria-label="Перегляд">
          {templateId ? preview : <div className="doc-viewer__center">{choosePrompt}</div>}
        </section>
      </div>
    );
  }

  return (
    <Modal
      open={open}
      title={editing ? 'Редагувати документ' : 'Створити документ'}
      onCancel={close}
      maskClosable={false}
      destroyOnClose
      footer={null}
      width="calc(100vw - 16px)"
      style={{ top: 8, maxWidth: 'calc(100vw - 16px)', paddingBottom: 0 }}
    >
      {modalContext}
      {content}
    </Modal>
  );
}

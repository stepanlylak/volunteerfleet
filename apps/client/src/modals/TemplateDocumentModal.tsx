import { PrinterOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Flex,
  Input,
  Modal,
  Select,
  Skeleton,
  Tabs,
  Tooltip,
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
import { parseTemplate, type ParsedTemplate } from '../templates/engine';
import { FILE_NAME_MAX_LENGTH, renderFileName } from '../templates/file-name';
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

function templateOf(body: string | undefined): {
  parsed: ParsedTemplate | null;
  schema: TemplateSchema;
  error: string | null;
} {
  if (body === undefined) return { parsed: null, schema: EMPTY_SCHEMA, error: null };
  const parsed = parseTemplate(body);
  if (!parsed.ok) return { parsed: null, schema: EMPTY_SCHEMA, error: parsed.error.message };
  const result = parseTemplateSchema(parsed.value);
  return { parsed: parsed.value, schema: result.schema, error: result.errors[0]?.message ?? null };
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
  // The typed name; until it is typed, the name is generated from the template.
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [values, setValues] = useState<FieldValues | null>(null);
  const [dirty, setDirty] = useState(false);
  const [textEditable, setTextEditable] = useState(false);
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

  const {
    parsed,
    schema,
    error: schemaError,
  } = useMemo(() => templateOf(version?.body), [version?.body]);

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
    }
  }, [template, templateId, versionId]);

  const reset = () => {
    setDirty(false);
    setTextEditable(false);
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

  const context = useMemo(() => (values ? buildRenderContext(values) : {}), [values]);
  const templateFileName = useMemo(
    () => (parsed && values ? renderFileName(parsed, context) : null),
    [parsed, values, context],
  );
  const generatedName =
    templateFileName ?? template?.name ?? editing?.templateVersion?.templateName ?? '';
  const documentName = (nameTouched ? name : generatedName).trim();
  const regenerateName = () => {
    setNameTouched(false);
    setDirty(true);
  };

  const ready = !!values && !!version && version.id === versionId && !schemaError;
  const canSave = ready && documentName.length > 0;

  const save = () => {
    if (!canSave) return;
    const request = editing
      ? updateDocument.mutateAsync({
          id: editing.id,
          dto: { name: documentName, templateVersionId: version.id, fieldValues: values },
        })
      : createDocument.mutateAsync({
          name: documentName,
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
    <>
      {/* Pinned to the top right corner of the preview while it scrolls. */}
      <div className="doc-editor__overlay">
        <Tooltip
          placement="left"
          title="Правити текст перед друком. Правки не зберігаються й скидаються, коли змінюються поля форми."
        >
          <Checkbox
            className="doc-editor__text-toggle"
            aria-label="Правити текст перед друком"
            checked={textEditable}
            disabled={!ready}
            onChange={(event) => setTextEditable(event.target.checked)}
          />
        </Tooltip>
      </div>
      <DocumentRenderer
        ref={rendererRef}
        body={version.body}
        context={context}
        editable={textEditable}
      />
    </>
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
          maxLength={FILE_NAME_MAX_LENGTH}
          value={nameTouched ? name : generatedName}
          status={templateId && !documentName ? 'error' : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setNameTouched(true);
            setDirty(true);
          }}
          // Always set: an Input that gains a suffix while typing remounts and loses focus.
          suffix={
            nameTouched && templateFileName && documentName !== templateFileName ? (
              <Tooltip title="Згенерувати назву за шаблоном">
                {/* An icon, not a Button: a button is taller than the text line and makes the field jump. */}
                <ReloadOutlined
                  role="button"
                  tabIndex={0}
                  aria-label="Згенерувати назву за шаблоном"
                  style={{ cursor: 'pointer' }}
                  onClick={regenerateName}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      regenerateName();
                    }
                  }}
                />
              </Tooltip>
            ) : (
              <span />
            )
          }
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
        onClick={() => rendererRef.current?.print(documentName || template?.name)}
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

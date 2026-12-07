import {
  CheckCircleFilled,
  CloseOutlined,
  CloseCircleFilled,
  CopyOutlined,
  FormatPainterOutlined,
  PrinterOutlined,
  SaveOutlined,
  WarningFilled,
} from '@ant-design/icons';
import { Alert, Button, Modal, Select, Skeleton, Space, Tooltip, Typography, message } from 'antd';
import type { VehicleResponse } from '@volunteerfleet/shared';
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  DocumentRenderer,
  type DocumentRendererHandle,
} from '../components/templates/DocumentRenderer';
import {
  useCreateDocumentTemplateVersion,
  useDocumentTemplateVersion,
  useUpdateDocumentTemplateVersion,
} from '../hooks/useDocumentTemplates';
import { useIsMobile } from '../hooks/useIsMobile';
import { useVehicles } from '../hooks/useVehicles';
import { analyzeTemplateBody } from '../templates/analysis';
import { parseTemplate, type ParsedTemplate } from '../templates/engine';
import { checkFileName, renderFileName } from '../templates/file-name';
import { formatTemplateBody } from '../templates/format';
import { parseTemplateSchema, type TemplateSchema } from '../templates/schema';
import { buildRenderContext, initialFieldValues } from '../templates/values';
import { TEMPLATE_VEHICLE_KEYS } from '../templates/vehicle-keys';

interface TemplateVersionEditorModalProps {
  templateId: string;
  templateName: string;
  versionId: string | null;
  onClose: () => void;
  onOpenVersion: (versionId: string) => void;
}

export interface EditorIssue {
  level: 'error' | 'warning';
  message: string;
  line?: number;
  col?: number;
}

// CodeMirror is loaded only when a template version is edited.
const TemplateCodeEditor = lazy(() => import('../components/templates/TemplateCodeEditor'));

const EMPTY_SCHEMA: TemplateSchema = { sections: [] };

// Parse error, schema issues (006) and body issues (007) in one list, errors first.
export function checkTemplateBody(body: string): {
  parsed: ParsedTemplate | null;
  schema: TemplateSchema;
  issues: EditorIssue[];
} {
  const parsed = parseTemplate(body);
  if (!parsed.ok) {
    return {
      parsed: null,
      schema: EMPTY_SCHEMA,
      issues: [
        {
          level: 'error',
          message: parsed.error.message,
          line: parsed.error.line,
          col: parsed.error.col,
        },
      ],
    };
  }
  const schemaResult = parseTemplateSchema(parsed.value);
  const bodyIssues = analyzeTemplateBody(parsed.value, schemaResult.schema, TEMPLATE_VEHICLE_KEYS);
  const issues: EditorIssue[] = [
    ...schemaResult.errors.map((i) => ({
      level: 'error' as const,
      message: i.message,
      line: i.line,
      col: i.col,
    })),
    ...schemaResult.warnings.map((i) => ({
      level: 'warning' as const,
      message: i.message,
      line: i.line,
      col: i.col,
    })),
    ...checkFileName(parsed.value).map((i) => ({ level: 'error' as const, ...i })),
    ...bodyIssues.map((i) => ({ level: i.level, message: i.message, line: i.line, col: i.col })),
  ];
  issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return { parsed: parsed.value, schema: schemaResult.schema, issues };
}

function vehicleLabel(vehicle: VehicleResponse): string {
  return `${vehicle.identifier} · ${vehicle.brand} ${vehicle.model}`;
}

// One icon next to the version: green when clean, red when there are errors, amber for warnings only.
// The tooltip lists every message with its line.
function CheckStatus({ issues }: { issues: EditorIssue[] }) {
  if (issues.length === 0) {
    return (
      <Tooltip title="Помилок і попереджень немає">
        <CheckCircleFilled
          className="doc-version__status"
          style={{ color: '#52c41a' }}
          aria-label="Помилок і попереджень немає"
          tabIndex={0}
        />
      </Tooltip>
    );
  }
  const errors = issues.filter((issue) => issue.level === 'error').length;
  const warnings = issues.length - errors;
  const summary = [
    errors > 0 ? `помилок: ${errors}` : null,
    warnings > 0 ? `попереджень: ${warnings}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const Icon = errors > 0 ? CloseCircleFilled : WarningFilled;
  return (
    <Tooltip
      overlayStyle={{ maxWidth: 520 }}
      title={
        <ul className="doc-version__issues">
          {issues.map((issue, index) => (
            <li key={index}>
              {issue.line !== undefined && `Рядок ${issue.line}: `}
              {issue.message}
            </li>
          ))}
        </ul>
      }
    >
      <Icon
        className="doc-version__status"
        style={{ color: errors > 0 ? '#ff4d4f' : '#faad14' }}
        aria-label={`Перевірка шаблону — ${summary}`}
        tabIndex={0}
      />
    </Tooltip>
  );
}

export function TemplateVersionEditorModal({
  templateId,
  templateName,
  versionId,
  onClose,
  onOpenVersion,
}: TemplateVersionEditorModalProps) {
  const isMobile = useIsMobile();
  const [modal, modalContext] = Modal.useModal();
  const rendererRef = useRef<DocumentRendererHandle>(null);
  const { data: version, isLoading } = useDocumentTemplateVersion(
    templateId,
    versionId ?? undefined,
  );
  const updateVersion = useUpdateDocumentTemplateVersion();
  const createVersion = useCreateDocumentTemplateVersion();
  const { data: vehiclesPage } = useVehicles({ page: 1, pageSize: 100 });
  const vehicles = vehiclesPage?.items ?? [];

  const [draft, setDraft] = useState('');
  const [vehicleId, setVehicleId] = useState<string | undefined>();
  const [formatting, setFormatting] = useState(false);
  const loadedVersionId = useRef<string | null>(null);

  // Load the body once per opened version; refetches after saving must not overwrite typing.
  useEffect(() => {
    if (version && loadedVersionId.current !== version.id) {
      loadedVersionId.current = version.id;
      setDraft(version.body);
    }
  }, [version]);

  useEffect(() => {
    if (!vehicleId && vehicles[0]) setVehicleId(vehicles[0].id);
  }, [vehicleId, vehicles]);

  const dirty = !!version && draft !== version.body;
  // Checks and preview follow the deferred text so typing stays responsive on large templates.
  const checkedDraft = useDeferredValue(draft);
  const { parsed, schema, issues } = useMemo(() => checkTemplateBody(checkedDraft), [checkedDraft]);
  const checksPending = checkedDraft !== draft;
  const errorCount = issues.filter((issue) => issue.level === 'error').length;
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const context = useMemo(
    () => buildRenderContext(initialFieldValues(schema, vehicle ?? {})),
    [schema, vehicle],
  );
  const fileName = useMemo(
    () => (parsed ? renderFileName(parsed, context) : null),
    [parsed, context],
  );

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const close = () => {
    if (!dirty) {
      loadedVersionId.current = null;
      onClose();
      return;
    }
    void modal.confirm({
      title: 'Закрити без збереження?',
      content: 'Незбережені зміни буде втрачено.',
      okText: 'Закрити',
      okButtonProps: { danger: true },
      cancelText: 'Продовжити редагування',
      onOk: () => {
        loadedVersionId.current = null;
        onClose();
      },
    });
  };

  const persist = () =>
    updateVersion
      .mutateAsync({ id: templateId, versionId: version!.id, dto: { body: draft } })
      .then(
        () => void message.success('Версію збережено'),
        () => void message.error('Не вдалося зберегти версію'),
      );

  const save = () => {
    if (!version) return;
    if (version.documentsCount === 0) return void persist();
    void modal.confirm({
      title: 'Зберегти зміни?',
      content: `На цій версії ${version.documentsCount} документ(ів) — після збереження вони виглядатимуть інакше.`,
      okText: 'Зберегти',
      cancelText: 'Скасувати',
      onOk: persist,
    });
  };

  const saveAsNewVersion = () =>
    createVersion
      .mutateAsync({ id: templateId, dto: { body: draft, copyFromVersionId: version!.id } })
      .then(
        (created) => {
          void message.success(`Створено версію ${created.version}`);
          onOpenVersion(created.id);
        },
        () => void message.error('Не вдалося створити версію'),
      );

  const format = () => {
    setFormatting(true);
    formatTemplateBody(draft)
      .then(setDraft, (error: unknown) => {
        const reason = error instanceof Error ? error.message.split('\n')[0] : '';
        void message.error(`Не вдалося відформатувати код${reason ? `: ${reason}` : ''}`);
      })
      .finally(() => setFormatting(false));
  };

  const blockedReason = errorCount > 0 ? 'Спершу виправте помилки шаблону' : undefined;

  // One line: only the template name is cut, so version, status and buttons never wrap.
  const header = (
    <div className="doc-version__header">
      <div className="doc-version__title">
        <Typography.Text strong className="doc-version__name" ellipsis={{ tooltip: templateName }}>
          {templateName}
        </Typography.Text>
        {version && <Typography.Text type="secondary"> v{version.version}</Typography.Text>}
        <CheckStatus issues={issues} />
        {dirty && <Typography.Text type="warning">· не збережено</Typography.Text>}
      </div>
      <Space className="doc-version__buttons">
        {/* Prettier closes unclosed tags on its own, so broken templates are not formatted. */}
        <Tooltip title={blockedReason ?? (isMobile ? 'Форматувати код' : undefined)}>
          <Button
            icon={<FormatPainterOutlined />}
            aria-label="Форматувати код"
            onClick={format}
            disabled={!version || errorCount > 0 || checksPending}
            loading={formatting}
          >
            {!isMobile && 'Форматувати'}
          </Button>
        </Tooltip>
        <Button
          icon={<PrinterOutlined />}
          onClick={() =>
            rendererRef.current?.print(
              fileName ?? (version ? `${templateName} — версія ${version.version}` : templateName),
            )
          }
          disabled={!version || errorCount > 0 || checksPending}
        >
          {!isMobile && 'Друк'}
        </Button>
        <Tooltip title={blockedReason ?? 'Нова версія з поточного тексту; ця версія не зміниться'}>
          <Button
            icon={<CopyOutlined />}
            onClick={saveAsNewVersion}
            disabled={!version || errorCount > 0 || checksPending}
            loading={createVersion.isPending}
          >
            {!isMobile && 'Нова версія'}
          </Button>
        </Tooltip>
        <Tooltip title={blockedReason}>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={save}
            disabled={!dirty || errorCount > 0 || checksPending}
            loading={updateVersion.isPending}
          >
            Зберегти
          </Button>
        </Tooltip>
      </Space>
    </div>
  );

  return (
    <Modal
      open={!!versionId}
      title={header}
      onCancel={close}
      closeIcon={<CloseOutlined aria-label="Закрити редактор" />}
      footer={null}
      width="calc(100vw - 16px)"
      style={{ top: 8, maxWidth: 'calc(100vw - 16px)', paddingBottom: 0 }}
      destroyOnClose
      maskClosable={false}
    >
      {modalContext}
      {isLoading || !version ? (
        <Skeleton active />
      ) : (
        // Same full-screen frame as the document viewer: code on the left, the document on the right.
        <div className="doc-viewer doc-viewer--fullscreen doc-viewer--version">
          <div className="doc-version__code">
            <Suspense fallback={<Skeleton active />}>
              <TemplateCodeEditor
                ariaLabel="Тіло шаблону"
                value={draft}
                onChange={setDraft}
                issues={issues}
              />
            </Suspense>
          </div>
          <div className="doc-version__preview">
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Авто для перегляду"
              aria-label="Авто для перегляду"
              value={vehicleId}
              onChange={setVehicleId}
              options={vehicles.map((v) => ({ value: v.id, label: vehicleLabel(v) }))}
              notFoundContent="В організації немає авто"
            />
            {fileName && (
              <Typography.Text type="secondary" ellipsis={{ tooltip: fileName }}>
                Назва документа: {fileName}
              </Typography.Text>
            )}
            {vehicles.length === 0 && (
              <Alert
                type="info"
                showIcon
                message="Перегляд без даних авто: в організації ще немає авто"
              />
            )}
            <section className="doc-viewer__stage doc-viewer__stage--sheet" aria-label="Перегляд">
              <DocumentRenderer ref={rendererRef} body={checkedDraft} context={context} />
            </section>
          </div>
        </div>
      )}
    </Modal>
  );
}

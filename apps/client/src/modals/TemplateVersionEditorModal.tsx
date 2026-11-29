import {
  CloseOutlined,
  CloseCircleFilled,
  CopyOutlined,
  PrinterOutlined,
  SaveOutlined,
  WarningFilled,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Flex,
  Modal,
  Select,
  Skeleton,
  Space,
  Tooltip,
  Typography,
  message,
} from 'antd';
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
import { parseTemplate } from '../templates/engine';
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
export function checkTemplateBody(body: string): { schema: TemplateSchema; issues: EditorIssue[] } {
  const parsed = parseTemplate(body);
  if (!parsed.ok) {
    return {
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
    ...bodyIssues.map((i) => ({ level: i.level, message: i.message, line: i.line, col: i.col })),
  ];
  issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return { schema: schemaResult.schema, issues };
}

function vehicleLabel(vehicle: VehicleResponse): string {
  return `${vehicle.identifier} · ${vehicle.brand} ${vehicle.model}`;
}

function IssueList({ issues }: { issues: EditorIssue[] }) {
  if (issues.length === 0) {
    return <Typography.Text type="success">Помилок і попереджень немає</Typography.Text>;
  }
  return (
    <ul aria-label="Перевірка шаблону" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {issues.map((issue, index) => (
        <li
          key={index}
          style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '2px 0' }}
        >
          {issue.level === 'error' ? (
            <CloseCircleFilled style={{ color: '#ff4d4f' }} aria-label="Помилка" />
          ) : (
            <WarningFilled style={{ color: '#faad14' }} aria-label="Попередження" />
          )}
          <Typography.Text>
            {issue.line !== undefined && (
              <Typography.Text type="secondary">Рядок {issue.line}: </Typography.Text>
            )}
            {issue.message}
          </Typography.Text>
        </li>
      ))}
    </ul>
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
  const { schema, issues } = useMemo(() => checkTemplateBody(checkedDraft), [checkedDraft]);
  const checksPending = checkedDraft !== draft;
  const errorCount = issues.filter((issue) => issue.level === 'error').length;
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const context = useMemo(
    () => buildRenderContext(initialFieldValues(schema, vehicle ?? {})),
    [schema, vehicle],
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

  const blockedReason = errorCount > 0 ? 'Спершу виправте помилки шаблону' : undefined;

  const header = (
    <Flex wrap gap={8} align="center" justify="space-between" style={{ paddingRight: 32 }}>
      <Typography.Title level={5} style={{ margin: 0 }}>
        {templateName}
        {version && <Typography.Text type="secondary"> · версія {version.version}</Typography.Text>}
        {dirty && <Typography.Text type="warning"> · не збережено</Typography.Text>}
      </Typography.Title>
      <Space wrap>
        <Button
          icon={<PrinterOutlined />}
          onClick={() =>
            rendererRef.current?.print(
              version ? `${templateName} — версія ${version.version}` : templateName,
            )
          }
          disabled={!version}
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
    </Flex>
  );

  return (
    <Modal
      open={!!versionId}
      title={header}
      onCancel={close}
      closeIcon={<CloseOutlined aria-label="Закрити редактор" />}
      footer={null}
      width="100vw"
      style={{ top: 0, maxWidth: '100vw', margin: 0, paddingBottom: 0 }}
      styles={{ body: { height: 'calc(100vh - 110px)', overflow: 'hidden' } }}
      destroyOnClose
      maskClosable={false}
    >
      {modalContext}
      {isLoading || !version ? (
        <Skeleton active />
      ) : (
        <Flex vertical={isMobile} gap={16} style={{ height: '100%' }}>
          <Flex vertical gap={8} style={{ flex: 1, minWidth: 0, minHeight: isMobile ? 360 : 0 }}>
            <div style={{ flex: 1, minHeight: 0 }}>
              <Suspense fallback={<Skeleton active />}>
                <TemplateCodeEditor
                  ariaLabel="Тіло шаблону"
                  value={draft}
                  onChange={setDraft}
                  issues={issues}
                />
              </Suspense>
            </div>
            <div style={{ maxHeight: 180, overflow: 'auto' }}>
              <IssueList issues={issues} />
            </div>
          </Flex>
          <Flex vertical gap={8} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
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
            {vehicles.length === 0 && (
              <Alert
                type="info"
                showIcon
                message="Перегляд без даних авто: в організації ще немає авто"
              />
            )}
            <div style={{ flex: 1, overflow: 'auto' }}>
              <DocumentRenderer ref={rendererRef} body={checkedDraft} context={context} />
            </div>
          </Flex>
        </Flex>
      )}
    </Modal>
  );
}

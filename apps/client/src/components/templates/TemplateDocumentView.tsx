import { EditOutlined, PrinterOutlined } from '@ant-design/icons';
import { Alert, Button, Spin } from 'antd';
import type { DocumentResponse } from '@volunteerfleet/shared';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useDocumentGroup } from '../../hooks/useDocumentGroups';
import { useDocumentTemplateVersion } from '../../hooks/useDocumentTemplates';
import { useVehicle } from '../../hooks/useVehicles';
import { TemplateDocumentModal } from '../../modals/TemplateDocumentModal';
import { useAuth, useOrgRole } from '../../stores/auth.store';
import { buildRenderContext } from '../../templates/values';
import { DocumentRenderer, type DocumentRendererHandle } from './DocumentRenderer';

interface TemplateDocumentViewProps {
  doc: DocumentResponse;
  // The caller places the preview and the actions in its own layout.
  children: (parts: { preview: ReactNode; actions: ReactNode }) => ReactNode;
}

// A saved template document renders from its own version and snapshot, never from the current vehicle.
export function TemplateDocumentView({ doc, children }: TemplateDocumentViewProps) {
  const rendererRef = useRef<DocumentRendererHandle>(null);
  const userId = useAuth((s) => s.user?.id);
  const orgRole = useOrgRole();
  const [editing, setEditing] = useState(false);

  const {
    data: version,
    isLoading,
    isError,
  } = useDocumentTemplateVersion(
    doc.templateVersion?.templateId,
    doc.templateVersionId ?? undefined,
  );
  // The vehicle is needed only to compare the snapshot with it while editing.
  const { data: group } = useDocumentGroup(doc.groupId ?? undefined, !doc.vehicleId);
  const vehicleId = doc.vehicleId ?? group?.vehicleId;
  const { data: vehicle } = useVehicle(editing ? vehicleId : undefined);

  const context = useMemo(
    () => (doc.fieldValues ? buildRenderContext(doc.fieldValues) : {}),
    [doc.fieldValues],
  );

  const canEdit =
    !doc.deletedAt &&
    (orgRole === 'coordinator' || (orgRole === 'volunteer' && doc.createdBy.id === userId));

  let preview: ReactNode;
  if (isLoading) {
    preview = <Spin />;
  } else if (isError || !version) {
    preview = <Alert type="error" showIcon message="Не вдалося завантажити шаблон документа" />;
  } else {
    preview = <DocumentRenderer ref={rendererRef} body={version.body} context={context} />;
  }

  const actions = (
    <>
      <Button
        type="primary"
        icon={<PrinterOutlined />}
        disabled={!version}
        onClick={() => rendererRef.current?.print(doc.name)}
      >
        Друк
      </Button>
      {canEdit && (
        <Button icon={<EditOutlined />} onClick={() => setEditing(true)} disabled={!vehicleId}>
          Редагувати
        </Button>
      )}
    </>
  );

  return (
    <>
      {children({ preview, actions })}
      {editing && vehicle && (
        <TemplateDocumentModal
          open
          vehicle={vehicle}
          document={doc}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}

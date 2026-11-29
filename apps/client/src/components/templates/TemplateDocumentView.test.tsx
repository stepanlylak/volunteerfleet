import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DocumentResponse } from '@volunteerfleet/shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let orgRole = 'coordinator';
vi.mock('../../stores/auth.store', () => {
  const state = { user: { id: 'user-1' } };
  return {
    useAuth: vi.fn((selector: (s: typeof state) => unknown) => selector(state)),
    useOrgRole: vi.fn(() => orgRole),
  };
});
const versionHook = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useDocumentTemplates', () => ({ useDocumentTemplateVersion: versionHook }));
vi.mock('../../hooks/useDocumentGroups', () => ({ useDocumentGroup: () => ({ data: undefined }) }));
vi.mock('../../hooks/useVehicles', () => ({
  useVehicle: (id?: string) => ({ data: id ? { id, vin: 'NEWVIN' } : undefined }),
}));
vi.mock('../../modals/TemplateDocumentModal', () => ({
  TemplateDocumentModal: ({ document }: { document: DocumentResponse }) => (
    <div data-testid="edit-modal">{document.id}</div>
  ),
}));
vi.mock('../../api/documents.api', () => ({ documentsApi: { getDownloadUrl: vi.fn(() => '') } }));
vi.mock('../../hooks/useDocuments', () => ({ useDocument: vi.fn(() => ({ data: undefined })) }));

import { DocumentDetailsModal } from '../../modals/DocumentDetailsModal';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

const BODY =
  '{% schema %}[{"source":"vehicle","fields":[{"key":"vin","type":"string"}]}]{% endschema %}<p>VIN {{ vehicle.vin }}</p>';

function templateDocument(overrides: Partial<DocumentResponse> = {}): DocumentResponse {
  return {
    id: 'doc-1',
    name: 'Акт №7',
    kind: 'template',
    fileKey: null,
    url: null,
    mimeType: null,
    sizeBytes: null,
    vehicleId: 'veh-1',
    vehicle: null,
    groupId: null,
    group: null,
    templateVersionId: 'ver-1',
    templateVersion: { id: 'ver-1', version: 2026112901, templateId: 'tpl-1', templateName: 'Акт' },
    fieldValues: { vehicle: { vin: 'OLDVIN' }, custom: {} },
    createdBy: { id: 'user-1', fullName: 'Волонтер' },
    updatedBy: { id: 'user-1', fullName: 'Волонтер' },
    createdAt: '2026-11-29T10:00:00Z',
    updatedAt: '2026-11-29T10:00:00Z',
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

function renderDetails(doc = templateDocument()) {
  render(<DocumentDetailsModal open documents={[doc]} onClose={vi.fn()} />);
}

const preview = () =>
  (screen.getByTitle('Перегляд документа') as HTMLIFrameElement).contentDocument?.body.textContent;

beforeEach(() => {
  orgRole = 'coordinator';
  versionHook.mockReturnValue({
    data: { id: 'ver-1', body: BODY },
    isLoading: false,
    isError: false,
  });
});

describe('DocumentDetailsModal with a template document', () => {
  it('renders the snapshot, not the current vehicle, with the template info', async () => {
    renderDetails();
    await waitFor(() => expect(preview()).toBe('VIN OLDVIN'));
    expect(screen.getByText('Шаблон')).toBeInTheDocument();
    expect(screen.getByText('Акт, версія 2026112901')).toBeInTheDocument();
    expect(versionHook).toHaveBeenCalledWith('tpl-1', 'ver-1');
  });

  it('prints the document', async () => {
    renderDetails();
    await waitFor(() => expect(preview()).toBe('VIN OLDVIN'));
    const print = vi
      .spyOn((screen.getByTitle('Перегляд документа') as HTMLIFrameElement).contentWindow!, 'print')
      .mockImplementation(() => {});
    let printedTitle = '';
    print.mockImplementation(() => {
      printedTitle = document.title;
    });
    fireEvent.click(screen.getByRole('button', { name: /Друк/ }));
    expect(print).toHaveBeenCalled();
    expect(printedTitle).toBe('Акт №7');
  });

  it('opens the edit modal with the saved document', async () => {
    renderDetails();
    fireEvent.click(await screen.findByRole('button', { name: /Редагувати/ }));
    expect(await screen.findByTestId('edit-modal')).toHaveTextContent('doc-1');
  });

  it('lets a volunteer edit only their own documents and nobody edit deleted ones', () => {
    orgRole = 'volunteer';
    renderDetails(templateDocument({ createdBy: { id: 'someone-else', fullName: 'Інший' } }));
    expect(screen.queryByRole('button', { name: /Редагувати/ })).toBeNull();
  });

  it('hides editing for viewers and deleted documents', () => {
    orgRole = 'viewer';
    const { unmount } = render(
      <DocumentDetailsModal open documents={[templateDocument()]} onClose={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /Редагувати/ })).toBeNull();
    unmount();

    orgRole = 'coordinator';
    renderDetails(
      templateDocument({
        deletedAt: '2026-11-29T11:00:00Z',
        deletedBy: { id: 'user-1', fullName: 'Волонтер' },
      }),
    );
    expect(screen.queryByRole('button', { name: /Редагувати/ })).toBeNull();
  });

  it('reports a version that cannot be loaded', () => {
    versionHook.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    renderDetails();
    expect(screen.getByText('Не вдалося завантажити шаблон документа')).toBeInTheDocument();
  });
});
